import { json } from '@sveltejs/kit';
import { timingSafeEqual } from 'node:crypto';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';
import { ulid } from '$lib/db/ulid';
import { buildUpdatePayload, externalTypeChangeVerdict } from '$lib/features/shelter-import';
import {
	claimNextImportItem,
	assertImportItemClaim,
	IMPORT_LEASE_MS,
	listRunnableImportJobs,
	MAX_IMPORT_ATTEMPTS,
	recomputeImportJob,
	renewImportItemClaim,
	resumePendingImportRetry,
	updateImportItem,
	type ImportItemError
} from '$lib/features/shelter-import/server/job-store';
import { findMasterByName, nowIso, updateMaster } from '$lib/server/shelters.admin';
import { recordAuditedWrite } from '$lib/server/audit-log';
import { AUDIT_EVENTS } from '$lib/features/audit-log/server';
import { allocateShelterCode, provisionShelter } from '$lib/features/shelters/server/provisioner';
import { isShelterDeleted, validateSiteKindChange } from '$lib/features/shelters/server';
import { readMasterDoc } from '$lib/server/master-data-server';
import {
	acquireShelterNameLock,
	isShelterNameLockHeld,
	releaseShelterNameLock
} from '$lib/server/shelter-name-lock';

export const prerender = false;

function unauthorized() {
	return json(
		{ error: { code: 'UNAUTHORIZED', message: 'Invalid import worker token' } },
		{ status: 401 }
	);
}

/** CR-198 FR-7/FR-8 rejection: a verdict on the row, so the item is not retried. */
class SiteKindRejected extends Error {}

/** CR-252 FR-31 rejection: update would flip external <-> normal. A verdict on the row, not retried. */
class ExternalTypeRejected extends Error {}

/**
 * CR-277 FR-12: the row names a soft-deleted shelter (it keeps its name reserved, FR-13). Import
 * never revives or edits a deleted shelter. A verdict on the row, not retried.
 */
class DeletedShelterRejected extends Error {}

const DELETED_SHELTER_MESSAGE = 'ศูนย์นี้ถูกลบแล้ว';

function itemError(error: unknown): ImportItemError[] {
	return [
		{
			column: '-',
			message: error instanceof Error ? error.message : 'Import item failed'
		}
	];
}

function hasValidWorkerToken(request: Request, expected: string): boolean {
	const authorization = request.headers.get('authorization') ?? '';
	const prefix = 'Bearer ';
	if (!authorization.startsWith(prefix)) return false;
	const received = Buffer.from(authorization.slice(prefix.length), 'utf8');
	const required = Buffer.from(expected, 'utf8');
	return received.length === required.length && timingSafeEqual(received, required);
}

/**
 * Claim and process exactly one import item. This endpoint is intentionally
 * token-authenticated rather than cookie-authenticated: it is only reachable
 * by the private jobs-worker service (its `import-shelter` job, CR-270 phase 5) on the
 * compose network.
 */
export const POST: RequestHandler = async ({ request }) => {
	const expected = env.SHELTER_IMPORT_WORKER_TOKEN;
	if (!expected || !hasValidWorkerToken(request, expected)) {
		return unauthorized();
	}

	const rawWorkerId = request.headers.get('x-shelter-import-worker-id');
	const WORKER_ID_REGEX = /^[A-Za-z0-9._:-]{1,128}$/;
	if (rawWorkerId !== null && !WORKER_ID_REGEX.test(rawWorkerId)) {
		return json(
			{ error: { code: 'VALIDATION', message: 'Invalid x-shelter-import-worker-id header' } },
			{ status: 400 }
		);
	}
	const workerId = rawWorkerId || `import-worker-${ulid()}`;
	try {
		const jobs = await listRunnableImportJobs();
		for (const job of jobs) {
			const jobId = job._id.slice('shelter_import_job:'.length);
			const claimedItem = await claimNextImportItem(jobId, workerId);
			if (!claimedItem) {
				if (job.retry_pending === true) {
					const resumedJob = await resumePendingImportRetry(jobId);
					if (resumedJob.status === 'completed' || resumedJob.status === 'completed_with_errors') {
						return json(
							{ jobId, itemId: null, job: resumedJob },
							{ headers: { 'cache-control': 'no-store, max-age=0' } }
						);
					}
					continue;
				}
				// A retry changes the job before requeueing its items. If the request
				// is interrupted in that window, the next worker call must reconcile
				// the running job instead of leaving it orphaned forever.
				if (
					job.status === 'queued' ||
					job.status === 'running' ||
					((job.status === 'completed' || job.status === 'completed_with_errors') &&
						job.audit_logged !== true)
				) {
					const reconciledJob = await recomputeImportJob(jobId);
					if (
						reconciledJob.status === 'completed' ||
						reconciledJob.status === 'completed_with_errors'
					) {
						return json(
							{ jobId, itemId: null, job: reconciledJob },
							{ headers: { 'cache-control': 'no-store, max-age=0' } }
						);
					}
				}
				continue;
			}
			let item = claimedItem;
			let lockedName: string | undefined;
			let nameLockAcquired = false;
			let leaseLost = false;
			let renewingClaim: Promise<void> | null = null;
			let leaseRenewalTimer: ReturnType<typeof setInterval> | undefined;
			const claimToken = item.claim_token;
			const lockOwnerId = `import:${jobId}:${item._id}:${claimToken ?? workerId}`;
			const renewClaim = (): Promise<void> => {
				if (leaseLost) return Promise.reject(new Error('Import item lease is no longer active'));
				if (renewingClaim) return renewingClaim;
				const renewal = (async () => {
					const renewed = await renewImportItemClaim(item);
					const lockRenewed = await acquireShelterNameLock({
						name: item.input?.name ?? item.name ?? '',
						ownerId: lockOwnerId,
						leaseMs: IMPORT_LEASE_MS
					});
					if (!lockRenewed) throw new Error('Shelter name lock is no longer held');
					item = renewed;
				})()
					.catch((error) => {
						leaseLost = true;
						throw error;
					})
					.finally(() => {
						renewingClaim = null;
					});
				renewingClaim = renewal;
				return renewal;
			};
			const assertActiveClaim = async () => {
				if (leaseLost) throw new Error('Import item lease is no longer active');
				await assertImportItemClaim(item);
				await renewClaim();
				await assertImportItemClaim(item);
				if (
					!(await isShelterNameLockHeld({
						name: item.input?.name ?? item.name ?? '',
						ownerId: lockOwnerId
					}))
				) {
					throw new Error('Shelter name lock is no longer held');
				}
			};

			try {
				const input = item.input;
				if (!input) throw new Error('Missing validated shelter payload');
				lockedName = input.name;
				nameLockAcquired = await acquireShelterNameLock({
					name: input.name,
					ownerId: lockOwnerId
				});
				if (!nameLockAcquired) {
					await updateImportItem(item, {
						status: 'pending',
						attempts: Math.max(0, item.attempts - 1),
						lease_until: undefined,
						worker_id: undefined,
						claim_token: undefined
					});
					const updatedJob = await recomputeImportJob(jobId);
					return json(
						{ jobId, itemId: item._id, job: updatedJob },
						{ headers: { 'cache-control': 'no-store, max-age=0' } }
					);
				}
				leaseRenewalTimer = setInterval(
					() => {
						renewClaim().catch(() => undefined);
					},
					Math.max(1000, Math.floor(IMPORT_LEASE_MS / 3))
				);
				await assertActiveClaim();
				const siteKindItems = (await readMasterDoc('site_kind'))?.items ?? [];
				const checkSiteKind = (previous?: string) => {
					const message = validateSiteKindChange(input.site_kind, siteKindItems, previous);
					if (message) throw new SiteKindRejected(message);
				};
				const updateExisting = async (code: string) => {
					const written = await updateMaster(
						code,
						job.imported_by,
						(current) => {
							// CR-252 FR-31: authoritative check against the stored doc (the preview list may be stale).
							const typeMessage = externalTypeChangeVerdict(
								input.is_external === true,
								current.is_external === true
							);
							if (typeMessage) throw new ExternalTypeRejected(typeMessage);
							// A blank cell keeps the stored kind (CR-198 D-4), so there is nothing to check.
							if (item.site_kind_blank !== true) checkSiteKind(current.site_kind);
							return {
								patch: {
									...buildUpdatePayload(input, current, {
										foodDistributionPointsProvided: item.food_distribution_points_present === true,
										siteKindBlank: item.site_kind_blank === true
									}),
									updated_at: nowIso()
								}
							};
						},
						{ assertActive: assertActiveClaim }
					);
					return written;
				};
				const recordExistingUpdated = (
					code: string,
					written: Awaited<ReturnType<typeof updateExisting>>
				) =>
					recordAuditedWrite({
						actor: job.imported_by,
						event: AUDIT_EVENTS.shelterImported,
						action: 'update',
						entityType: 'shelter',
						entityId: code,
						label: written.after?.name ?? null,
						shelterCode: code,
						before: written.before,
						after: written.after
					});
				const duplicate = await findMasterByName(input.name);
				if (duplicate && isShelterDeleted(duplicate)) {
					throw new DeletedShelterRejected(DELETED_SHELTER_MESSAGE);
				}
				const resumingProvision = Boolean(item.code);

				if (duplicate && !resumingProvision && job.duplicate_action === 'skip') {
					await updateImportItem(item, {
						status: 'skipped',
						code: duplicate.code,
						lease_until: undefined,
						worker_id: undefined,
						claim_token: undefined
					});
				} else if (duplicate && !resumingProvision && job.duplicate_action === 'update') {
					await assertActiveClaim();
					const written = await updateExisting(duplicate.code);
					await updateImportItem(item, {
						status: 'updated',
						code: duplicate.code,
						lease_until: undefined,
						worker_id: undefined,
						claim_token: undefined
					});
					await recordExistingUpdated(duplicate.code, written);
				} else {
					// Re-read under the name lock immediately before allocating or
					// provisioning. A shelter may have been created after the first
					// duplicate scan while this item was being claimed.
					await assertActiveClaim();
					const duplicateBeforeProvision = resumingProvision
						? null
						: await findMasterByName(input.name);
					if (duplicateBeforeProvision && isShelterDeleted(duplicateBeforeProvision)) {
						throw new DeletedShelterRejected(DELETED_SHELTER_MESSAGE);
					}
					if (duplicateBeforeProvision && job.duplicate_action === 'skip') {
						await updateImportItem(item, {
							status: 'skipped',
							code: duplicateBeforeProvision.code,
							lease_until: undefined,
							worker_id: undefined,
							claim_token: undefined
						});
					} else if (duplicateBeforeProvision && job.duplicate_action === 'update') {
						await assertActiveClaim();
						const written = await updateExisting(duplicateBeforeProvision.code);
						await updateImportItem(item, {
							status: 'updated',
							code: duplicateBeforeProvision.code,
							lease_until: undefined,
							worker_id: undefined,
							claim_token: undefined
						});
						await recordExistingUpdated(duplicateBeforeProvision.code, written);
					} else {
						if (!resumingProvision) checkSiteKind();
						// Persist the code before touching the shelter DB. If the worker is
						// restarted after a partial provision, the retry must reuse this code.
						const allocatedCode = item.code ?? (await allocateShelterCode());
						await assertActiveClaim();
						if (item.code !== allocatedCode) {
							item = await updateImportItem(item, { code: allocatedCode });
							if (
								item.status !== 'running' ||
								item.worker_id !== workerId ||
								item.claim_token !== claimToken
							) {
								const updatedJob = await recomputeImportJob(jobId);
								return json(
									{ jobId, itemId: item._id, job: updatedJob },
									{ headers: { 'cache-control': 'no-store, max-age=0' } }
								);
							}
						}
						const result = await provisionShelter(input, job.imported_by, allocatedCode, {
							lockOwnerId,
							assertActive: assertActiveClaim
						});
						await updateImportItem(item, {
							status: 'created',
							code: result.code,
							lease_until: undefined,
							worker_id: undefined,
							claim_token: undefined
						});
						await recordAuditedWrite({
							actor: job.imported_by,
							event: AUDIT_EVENTS.shelterImported,
							action: 'create',
							entityType: 'shelter',
							entityId: result.code,
							label: input.name,
							shelterCode: result.code
						});
					}
				}
			} catch (error) {
				if (error instanceof SiteKindRejected) {
					await updateImportItem(item, {
						status: 'validation_error',
						errors: [{ column: 'site_kind', message: error.message }],
						lease_until: undefined,
						worker_id: undefined,
						claim_token: undefined
					});
				} else if (error instanceof DeletedShelterRejected) {
					await updateImportItem(item, {
						status: 'validation_error',
						errors: [{ column: 'ชื่อศูนย์', message: error.message }],
						lease_until: undefined,
						worker_id: undefined,
						claim_token: undefined
					});
				} else if (error instanceof ExternalTypeRejected) {
					await updateImportItem(item, {
						status: 'validation_error',
						errors: [{ column: 'ศูนย์จากระบบภายนอก', message: error.message }],
						lease_until: undefined,
						worker_id: undefined,
						claim_token: undefined
					});
				} else {
					const terminalAttempt = item.attempts >= (item.max_attempts ?? MAX_IMPORT_ATTEMPTS);
					await updateImportItem(item, {
						status: 'failed',
						errors: itemError(error),
						lease_until: undefined,
						worker_id: undefined,
						claim_token: undefined,
						...(terminalAttempt ? { dead_lettered_at: new Date().toISOString() } : {})
					});
				}
			} finally {
				if (leaseRenewalTimer) clearInterval(leaseRenewalTimer);
				// A timer callback may already be waiting on the name-lock CAS. Do
				// not release the lock until that renewal has settled, otherwise a
				// late renewal can reacquire it after cleanup and leave a stale lock.
				const pendingRenewal = renewingClaim as Promise<void> | null;
				if (pendingRenewal !== null) await pendingRenewal.catch(() => undefined);
				if (nameLockAcquired && lockedName) {
					await releaseShelterNameLock({ name: lockedName, ownerId: lockOwnerId }).catch(
						() => undefined
					);
				}
			}

			const updatedJob = await recomputeImportJob(jobId);
			return json(
				{ jobId, itemId: item._id, job: updatedJob },
				{ headers: { 'cache-control': 'no-store, max-age=0' } }
			);
		}

		return new Response(null, { status: 204 });
	} catch (error) {
		return json(
			{
				error: {
					code: 'INTERNAL',
					message: error instanceof Error ? error.message : 'Worker request failed'
				}
			},
			{ status: 500 }
		);
	}
};
