import { randomBytes } from 'node:crypto';
import { sha256Hex } from '$lib/db/hash';
import type {
	PortalCredential,
	ScheduleShift
} from '$lib/features/volunteer-portal/domain/volunteer';
import {
	findAllAsPublicWriter,
	findAsPublicWriter,
	getAsPublicWriter,
	putAsPublicWriter
} from '$lib/server/couch-public-writer';
import { adminRaw } from '$lib/server/couch-admin';
import { ServiceError } from '$lib/server/session-auth';
import { registrySheltersPath } from '$lib/server/registry-design';
import { shelterDbName } from '$lib/server/shelter-access-design';
import {
	formatMintedTicketToken,
	TRACKING_TOKEN_HASH_PREFIX,
	TRACKING_TOKEN_RANDOM_BYTES,
	trackingTokenHashFromPayload
} from '$lib/features/volunteer-portal/domain/volunteer';
import { isWithinDutyWindow } from '../domain/duty-window';
import { normalizeThaiPhone } from '$lib/db/model';
import { isShelterTombstone } from '$lib/features/shelters/server';

const MAX_WRITE_RETRIES = 5;
/** Assignment statuses still open: a check-in, withdraw or pass cancel may act on them. */
export const LIVE_ASSIGNMENT_STATUSES = ['assigned', 'standby'];

type CouchDoc = {
	_id: string;
	_rev?: string;
	type?: string;
	[key: string]: unknown;
};

type ShelterRef = {
	dbName: string;
	code: string;
	name: string;
};

export type ResolvedIdentity = {
	ref: ShelterRef;
	volunteerIds: Set<string>;
};

export type PublicScheduleAction = 'check_in' | 'check_out' | 'withdraw';

export type PublicScheduleActionResult = {
	success: true;
	assignment_id: string;
	status: string;
	requested_at: string;
};

export class PublicScheduleError extends Error {
	constructor(
		readonly code:
			| 'INVALID_CREDENTIAL'
			| 'SHIFT_NOT_FOUND'
			| 'SHIFT_NOT_READY_FOR_CHECK_IN'
			| 'SHIFT_NOT_CHECKED_IN'
			| 'SHIFT_NOT_WITHDRAWABLE'
			| 'ROLE_CARD_NOT_FOUND'
			| 'ROLE_CARD_WRITE_FAILED'
			| 'WRITE_FAILED'
			| 'ACCESS_STATUS_UNAVAILABLE'
			| 'SCHEDULE_UNAVAILABLE',
		readonly httpStatus = 409
	) {
		super(code);
		this.name = 'PublicScheduleError';
	}
}

function docsFrom(data: unknown): CouchDoc[] {
	if (!data || typeof data !== 'object' || !Array.isArray((data as { docs?: unknown }).docs)) {
		return [];
	}
	return (data as { docs: unknown[] }).docs.filter(
		(doc): doc is CouchDoc =>
			Boolean(doc) && typeof doc === 'object' && typeof (doc as CouchDoc)._id === 'string'
	);
}

function tokenHash(value: string): Promise<string> {
	const embeddedHash = trackingTokenHashFromPayload(value);
	return embeddedHash ? Promise.resolve(embeddedHash) : sha256Hex(value.trim().toUpperCase());
}

function assignmentDbFallback(): ShelterRef[] {
	return [{ dbName: shelterDbName('SH001'), code: 'SH001', name: 'ศูนย์พักพิงหลัก (SH001)' }];
}

/** Adds every shelter of the registry to `refs`. Throws when the registry cannot be read. */
async function addRegistryShelters(refs: Map<string, ShelterRef>): Promise<void> {
	const result = await adminRaw(registrySheltersPath(), 'GET');
	if (result.status >= 400) {
		throw new ServiceError('INTERNAL', 'Could not read the shelter registry');
	}
	const rows = (result.data as { rows?: { doc?: Record<string, unknown> }[] } | null)?.rows ?? [];
	for (const row of rows) {
		const doc = row.doc;
		if (doc?.type !== 'shelter' || typeof doc.code !== 'string') continue;
		// CR-277 FR-14: a hard-delete tombstone has no database to look in.
		if (isShelterTombstone(doc)) continue;
		const code = doc.code.toUpperCase();
		refs.set(shelterDbName(code), {
			dbName: shelterDbName(code),
			code,
			name: typeof doc.name === 'string' ? doc.name : code
		});
	}
}

function seededShelterRefs(): Map<string, ShelterRef> {
	return new Map(assignmentDbFallback().map((ref) => [ref.dbName, ref]));
}

export async function shelterRefs(): Promise<ShelterRef[]> {
	const refs = seededShelterRefs();
	try {
		await addRegistryShelters(refs);
	} catch {
		// The seeded SH001 fallback keeps local development usable when registry is offline.
	}
	return [...refs.values()];
}

/**
 * {@link shelterRefs} for a caller whose answer would be wrong with a shelter missing: an
 * unreadable registry is an error, not a list of SH001 alone.
 */
export async function shelterRefsStrict(): Promise<ShelterRef[]> {
	const refs = seededShelterRefs();
	await addRegistryShelters(refs);
	return [...refs.values()];
}

function filterPortalId(ids: Set<string>, portalId?: string): Set<string> {
	if (!portalId) return ids;
	return ids.has(portalId) ? new Set([portalId]) : new Set();
}

/**
 * The volunteer profiles a portal credential opens, per shelter. Shared with the access-status
 * read so both answer for exactly the same profiles.
 */
export async function resolveIdentities(credential: PortalCredential): Promise<ResolvedIdentity[]> {
	const refs = await shelterRefs();
	const identities: ResolvedIdentity[] = [];
	const phoneHash = credential.phone ? await sha256Hex(normalizeThaiPhone(credential.phone)) : null;
	const trackingHash = credential.token ? await tokenHash(credential.token) : null;

	for (const ref of refs) {
		const volunteerIds = new Set<string>();
		if (phoneHash) {
			const result = await findAsPublicWriter(
				ref.dbName,
				{ type: 'volunteer', phone_hash: phoneHash },
				{ limit: 100 }
			);
			for (const doc of docsFrom(result.data)) volunteerIds.add(doc._id);
		} else if (trackingHash && credential.token) {
			const appResult = await findAsPublicWriter(
				ref.dbName,
				{
					type: 'job_application',
					$or: [{ tracking_token_hash: trackingHash }, { tracking_token: credential.token }]
				},
				{ limit: 100 }
			);
			for (const doc of docsFrom(appResult.data)) {
				if (typeof doc.volunteer_id === 'string') volunteerIds.add(doc.volunteer_id);
			}
			const volunteerResult = await findAsPublicWriter(
				ref.dbName,
				{
					type: 'volunteer',
					$or: [{ tracking_token_hash: trackingHash }, { tracking_token: credential.token }]
				},
				{ limit: 100 }
			);
			for (const doc of docsFrom(volunteerResult.data)) volunteerIds.add(doc._id);
		}

		const scopedIds = filterPortalId(volunteerIds, credential.portal_id);
		if (scopedIds.size > 0) identities.push({ ref, volunteerIds: scopedIds });
	}
	return identities;
}

function isOwnedAssignment(
	doc: CouchDoc,
	identity: ResolvedIdentity,
	assignmentId: string
): boolean {
	return (
		doc._id === assignmentId &&
		doc.type === 'shift_assignment' &&
		typeof doc.volunteer_id === 'string' &&
		identity.volunteerIds.has(doc.volunteer_id)
	);
}

function actionError(action: PublicScheduleAction): PublicScheduleError {
	if (action === 'check_in') return new PublicScheduleError('SHIFT_NOT_READY_FOR_CHECK_IN');
	if (action === 'check_out') return new PublicScheduleError('SHIFT_NOT_CHECKED_IN');
	return new PublicScheduleError('SHIFT_NOT_WITHDRAWABLE');
}

function applyAssignmentAction(doc: CouchDoc, action: PublicScheduleAction, now: string): CouchDoc {
	const next = structuredClone(doc) as CouchDoc;
	next.updated_at = now;
	if (action === 'check_in') {
		next.status = 'checked_in';
		next.check_in_at = now;
		next.check_in_by = 'volunteer_portal';
		next.check_in_method = 'portal';
		next.check_in_reason = null;
	} else if (action === 'check_out') {
		next.status = 'completed';
		next.check_out_at = now;
		next.check_out_by = 'volunteer_portal';
		next.check_out_method = 'portal';
		next.check_out_reason = null;
	} else {
		next.status = 'cancelled';
	}
	return next;
}

async function writeAssignment(
	dbName: string,
	assignmentId: string,
	identity: ResolvedIdentity,
	action: PublicScheduleAction,
	now: string
): Promise<CouchDoc> {
	for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt++) {
		const currentResult = await getAsPublicWriter(dbName, assignmentId);
		if (currentResult.status !== 200 || !currentResult.data) {
			throw new PublicScheduleError('SHIFT_NOT_FOUND', 404);
		}
		const current = currentResult.data as CouchDoc;
		if (!isOwnedAssignment(current, identity, assignmentId)) {
			throw new PublicScheduleError('SHIFT_NOT_FOUND', 404);
		}
		if (current.dispatch_status === 'dispatched') throw actionError(action);
		if (action === 'check_in') {
			const rawWindow = current.duty_window;
			const dutyWindow =
				rawWindow &&
				typeof rawWindow === 'object' &&
				typeof (rawWindow as { start_ts?: unknown }).start_ts === 'string' &&
				typeof (rawWindow as { end_ts?: unknown }).end_ts === 'string'
					? {
							start_ts: (rawWindow as { start_ts: string }).start_ts,
							end_ts: (rawWindow as { end_ts: string }).end_ts
						}
					: null;
			if (!isWithinDutyWindow(now, dutyWindow)) {
				throw new PublicScheduleError('SHIFT_NOT_READY_FOR_CHECK_IN', 409);
			}
		}
		const allowed =
			(action === 'check_in' && LIVE_ASSIGNMENT_STATUSES.includes(String(current.status))) ||
			(action === 'check_out' && current.status === 'checked_in') ||
			(action === 'withdraw' && LIVE_ASSIGNMENT_STATUSES.includes(String(current.status)));
		if (!allowed) throw actionError(action);

		const next = applyAssignmentAction(current, action, now);
		const put = await putAsPublicWriter(dbName, assignmentId, next);
		if (put.status === 409) continue;
		if (put.status >= 400) throw new PublicScheduleError('WRITE_FAILED', 502);
		return next;
	}
	throw new PublicScheduleError('WRITE_FAILED', 409);
}

async function updateVolunteerAttendance(
	dbName: string,
	volunteerId: string,
	checkedIn: boolean,
	shelterCode: string,
	now: string,
	assignmentId: string
): Promise<void> {
	for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt++) {
		const currentResult = await getAsPublicWriter(dbName, volunteerId);
		if (currentResult.status !== 200 || !currentResult.data) {
			throw new PublicScheduleError('WRITE_FAILED', 502);
		}
		const current = currentResult.data as CouchDoc;
		if (current.type !== 'volunteer') throw new PublicScheduleError('WRITE_FAILED', 502);
		let effectiveCheckedIn = checkedIn;
		let effectiveShelterCode: string | null = checkedIn ? shelterCode : null;
		if (!checkedIn) {
			const activeResult = await findAsPublicWriter(
				dbName,
				{ type: 'shift_assignment', volunteer_id: volunteerId, status: 'checked_in' },
				{ limit: 100, fields: ['_id', 'shelter_code'] }
			);
			const otherActiveAssignment = docsFrom(activeResult.data).find(
				(doc) => doc._id !== assignmentId
			);
			if (otherActiveAssignment) {
				effectiveCheckedIn = true;
				effectiveShelterCode =
					typeof otherActiveAssignment.shelter_code === 'string'
						? otherActiveAssignment.shelter_code
						: shelterCode;
			}
		}
		const next = {
			...current,
			checked_in: effectiveCheckedIn,
			current_shelter_code: effectiveCheckedIn ? effectiveShelterCode : null,
			updated_at: now
		};
		const put = await putAsPublicWriter(dbName, volunteerId, next);
		if (put.status === 409) continue;
		if (put.status >= 400) throw new PublicScheduleError('WRITE_FAILED', 502);
		return;
	}
	throw new PublicScheduleError('WRITE_FAILED', 409);
}

/** `job` schema_v that introduced `released_application_ids` (CR-220). */
const JOB_LEDGER_SCHEMA_V = 4;

/**
 * Give one confirmed slot back to the job (and its shift).
 *
 * `idempotencyKey` (CR-220: the `job_application` `_id` of a ticket cancel) makes the release
 * once-only per key: every attempt re-reads the job, and a key already in
 * `released_application_ids` writes nothing and succeeds; otherwise the counters and the
 * key move in the same `_rev`-guarded write, so a retry after a lost response cannot release
 * twice. Without a key (portal withdraw) the ledger is left untouched.
 */
export async function releaseJobQuota(
	dbName: string,
	assignment: CouchDoc,
	now: string,
	idempotencyKey?: string
): Promise<void> {
	if (typeof assignment.job_id !== 'string') throw new PublicScheduleError('WRITE_FAILED', 502);
	for (let attempt = 0; attempt < MAX_WRITE_RETRIES; attempt++) {
		const jobResult = await getAsPublicWriter(dbName, assignment.job_id);
		if (jobResult.status !== 200 || !jobResult.data)
			throw new PublicScheduleError('WRITE_FAILED', 502);
		const job = structuredClone(jobResult.data) as CouchDoc;
		const released = Array.isArray(job.released_application_ids)
			? (job.released_application_ids as unknown[]).filter(
					(id): id is string => typeof id === 'string'
				)
			: [];
		if (idempotencyKey && released.includes(idempotencyKey)) return;
		const shifts = Array.isArray(job.shifts) ? (job.shifts as CouchDoc[]) : [];
		const shiftId = typeof assignment.shift_id === 'string' ? assignment.shift_id : null;
		const shift = shifts.find((item) => item.shift_id === shiftId || item.id === shiftId);
		if (shift) {
			const confirmed = Number(shift.slots_confirmed ?? 0);
			if (confirmed > 0) {
				shift.slots_confirmed = confirmed - 1;
				shift.slots_remaining = Number(shift.slots_remaining ?? 0) + 1;
			}
		}
		// Free a seat only when one is still counted (a staff reconcile may have zeroed it), and
		// reopen only a job that was full: a closed or paused job stays as it is.
		const jobConfirmed = Number(job.slots_confirmed ?? 0);
		if (jobConfirmed > 0) {
			job.slots_confirmed = jobConfirmed - 1;
			job.slots_remaining = Number(job.slots_remaining ?? 0) + 1;
			if (job.status === 'full') job.status = 'open';
		}
		job.updated_at = now;
		if (idempotencyKey) {
			job.released_application_ids = [...released, idempotencyKey];
			job.schema_v = Math.max(Number(job.schema_v ?? 0), JOB_LEDGER_SCHEMA_V);
		}
		const put = await putAsPublicWriter(dbName, assignment.job_id, job);
		if (put.status === 409) continue;
		if (put.status >= 400) throw new PublicScheduleError('WRITE_FAILED', 502);
		return;
	}
	throw new PublicScheduleError('WRITE_FAILED', 409);
}

export async function applyPublicScheduleAction(
	credential: PortalCredential,
	assignmentId: string,
	action: PublicScheduleAction
): Promise<PublicScheduleActionResult> {
	if (action === 'withdraw' && !credential.token) {
		throw new PublicScheduleError('INVALID_CREDENTIAL', 401);
	}
	const identities = await resolveIdentities(credential);
	if (identities.length === 0) throw new PublicScheduleError('SHIFT_NOT_FOUND', 404);
	const now = new Date().toISOString();

	for (const identity of identities) {
		const assignmentResult = await getAsPublicWriter(identity.ref.dbName, assignmentId);
		if (assignmentResult.status !== 200 || !assignmentResult.data) continue;
		const assignment = assignmentResult.data as CouchDoc;
		if (!isOwnedAssignment(assignment, identity, assignmentId)) continue;
		const saved = await writeAssignment(identity.ref.dbName, assignmentId, identity, action, now);
		if (action === 'check_in' || action === 'check_out') {
			await updateVolunteerAttendance(
				identity.ref.dbName,
				String(saved.volunteer_id),
				action === 'check_in',
				identity.ref.code,
				now,
				assignmentId
			);
		}
		if (action === 'withdraw') await releaseJobQuota(identity.ref.dbName, saved, now);
		return {
			success: true,
			assignment_id: assignmentId,
			status: String(saved.status),
			requested_at: now
		};
	}

	throw new PublicScheduleError('SHIFT_NOT_FOUND', 404);
}

function scheduleShift(
	assignment: CouchDoc,
	job: CouchDoc | null,
	shelter: ShelterRef
): ScheduleShift {
	const window = (assignment.duty_window ?? {}) as Record<string, unknown>;
	return {
		assignment_id: assignment._id,
		job_id: String(assignment.job_id ?? ''),
		shift_id: typeof assignment.shift_id === 'string' ? assignment.shift_id : null,
		job_title: typeof job?.title === 'string' ? job.title : '',
		shelter_code: shelter.code,
		shelter_name: shelter.name,
		date: String(assignment.date ?? ''),
		shift: String(assignment.shift ?? ''),
		station: String(assignment.station ?? ''),
		start_ts: typeof window.start_ts === 'string' ? window.start_ts : null,
		end_ts: typeof window.end_ts === 'string' ? window.end_ts : null,
		check_in_at: typeof assignment.check_in_at === 'string' ? assignment.check_in_at : null,
		check_out_at: typeof assignment.check_out_at === 'string' ? assignment.check_out_at : null,
		status: String(assignment.status ?? ''),
		dispatch_status:
			typeof assignment.dispatch_status === 'string' ? assignment.dispatch_status : null
	};
}

export async function readPublicVolunteerSchedule(
	credential: PortalCredential
): Promise<{ success: true; shifts: ScheduleShift[] }> {
	const identities = await resolveIdentities(credential);
	const rows = new Map<string, ScheduleShift>();
	for (const identity of identities) {
		// Every page (#1605): a volunteer with more than one page of shifts used to lose the rest.
		const result = await findAllAsPublicWriter(identity.ref.dbName, {
			type: 'shift_assignment',
			volunteer_id: { $in: [...identity.volunteerIds] }
		});
		// One read per job, not per shift: a volunteer often holds many shifts of the same job.
		const jobs = new Map<string, Promise<CouchDoc | null>>();
		for (const assignment of docsFrom({ docs: result.docs })) {
			if (
				!['assigned', 'standby', 'checked_in', 'completed', 'no_show'].includes(
					String(assignment.status)
				)
			)
				continue;
			let job: CouchDoc | null = null;
			if (typeof assignment.job_id === 'string') {
				const jobId = assignment.job_id;
				if (!jobs.has(jobId)) {
					jobs.set(
						jobId,
						getAsPublicWriter(identity.ref.dbName, jobId).then((res) => res.data as CouchDoc | null)
					);
				}
				job = await jobs.get(jobId)!;
			}
			rows.set(assignment._id, scheduleShift(assignment, job, identity.ref));
		}
	}
	const shifts = [...rows.values()].sort((left, right) =>
		(left.start_ts ?? left.date).localeCompare(right.start_ts ?? right.date)
	);
	return { success: true, shifts };
}

type RoleCardTokenResult = {
	token: string;
	generated: boolean;
};

function roleCardPayloadFromHash(hash: string): string {
	return `${TRACKING_TOKEN_HASH_PREFIX}${hash.trim().toUpperCase()}`;
}

function isValidTokenHash(value: unknown): value is string {
	return typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value.trim());
}

/**
 * Role-card credential of one volunteer document: the stored hash when present, a
 * backfilled hash for legacy plaintext, otherwise a freshly minted token. Never rotates
 * an existing hash.
 */
export async function ensureRoleCardToken(
	dbName: string,
	current: CouchDoc
): Promise<RoleCardTokenResult> {
	if (isValidTokenHash(current.tracking_token_hash)) {
		return {
			token: roleCardPayloadFromHash(current.tracking_token_hash),
			generated: false
		};
	}

	// Seed/legacy documents may still have the original plaintext. Preserve it and
	// backfill the hash so later role-card reads use the volunteer hash path.
	if (typeof current.tracking_token === 'string' && current.tracking_token.trim()) {
		const legacyToken = current.tracking_token.trim().toUpperCase();
		const updated = {
			...current,
			tracking_token_hash: await sha256Hex(legacyToken),
			updated_at: new Date().toISOString(),
			updated_by: 'volunteer_portal'
		};
		const put = await putAsPublicWriter(dbName, current._id, updated);
		if (put.status >= 200 && put.status < 300) {
			return { token: legacyToken, generated: false };
		}
		throw new PublicScheduleError('ROLE_CARD_WRITE_FAILED', 503);
	}

	const token = formatMintedTicketToken(randomBytes(TRACKING_TOKEN_RANDOM_BYTES));
	const updated = {
		...current,
		tracking_token_hash: await sha256Hex(token),
		updated_at: new Date().toISOString(),
		updated_by: 'volunteer_portal'
	};
	const put = await putAsPublicWriter(dbName, current._id, updated);
	if (put.status >= 200 && put.status < 300) {
		return { token, generated: true };
	}
	throw new PublicScheduleError('ROLE_CARD_WRITE_FAILED', 503);
}

/**
 * Resolve the role-card credential from the volunteer document itself.
 *
 * A stored SHA-256 cannot be reversed into the original bearer token. When the hash is
 * already present, the QR therefore carries an explicit hash payload and the staff-side
 * lookup compares that payload directly with `volunteer.tracking_token_hash`. A volunteer
 * created without a token gets one minted here; no job/application is required.
 */
export async function readOrMintRoleCardToken(
	credential: PortalCredential
): Promise<RoleCardTokenResult> {
	if (!credential.phone || !credential.portal_id || credential.token) {
		throw new PublicScheduleError('ROLE_CARD_NOT_FOUND', 422);
	}

	const identities = await resolveIdentities(credential);
	for (const identity of identities) {
		for (const volunteerId of identity.volunteerIds) {
			const currentResult = await getAsPublicWriter(identity.ref.dbName, volunteerId);
			if (currentResult.status !== 200 || !currentResult.data) continue;
			return ensureRoleCardToken(identity.ref.dbName, currentResult.data as CouchDoc);
		}
	}

	throw new PublicScheduleError('ROLE_CARD_NOT_FOUND', 404);
}
