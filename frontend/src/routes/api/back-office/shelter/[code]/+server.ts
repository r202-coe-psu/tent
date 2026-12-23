import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	ServiceError,
	serviceOrHttpError,
	requireShelterScopeOrSA,
	requireShelterManagerOrSA,
	requireSystemAdmin
} from '$lib/server/couch-admin';
import {
	updateShelterSchema,
	EMPTY_ADMISSION_POLICY,
	EMPTY_LUGGAGE_POLICY,
	EMPTY_PARKING_POLICY,
	DEFAULT_SHELTER_FEATURE_FLAGS,
	DEFAULT_SITE_KIND,
	resolveOperationStatus,
	isExternalShelter,
	externalInvariantIssues,
	sumOpenZoneCapacity,
	zoneRuleIssues,
	type ShelterMaster,
	validateSiteKindChange
} from '$lib/features/shelters/server';
import { readMasterDoc } from '$lib/server/master-data-server';
import { findMasterByCode, migrate, updateMaster } from '$lib/server/shelters.admin';
import { getDisplayNames } from '$lib/server/user-service';
import { recordAuditedWrite } from '$lib/server/audit-log';
import { AUDIT_EVENTS } from '$lib/features/audit-log/server';
import { getShelterCloseStore } from '$lib/server/shelter-close-job-runtime';
import {
	hardDeleteAuditReason,
	hardDeleteShelter,
	ShelterHardDeleteFailedError,
	type HardDeleteResult
} from '$lib/server/shelter-hard-delete';

export const prerender = false;

export const GET: RequestHandler = async ({ request, params }) => {
	const code = params.code;
	if (!code) return error(400, { message: 'Missing code' });

	try {
		const caller = await requireShelterScopeOrSA(request.headers.get('cookie'), code);

		// CR-277 FR-11/FR-21: a deleted shelter is "not found", except for the SA's read-only view
		// page (`?include_deleted=1`). A hard-delete tombstone stays not found.
		const includeDeleted =
			caller.isSA && new URL(request.url).searchParams.get('include_deleted') === '1';
		const master = await findMasterByCode(code, {
			includeDeleted: includeDeleted ? 'soft' : false
		});
		if (!master) return error(404, { message: `Shelter "${code}" not found` });

		const migrated = migrate(master);
		const createdBy = migrated.created_by ?? null;
		const updatedBy = migrated.updated_by ?? null;
		const displayNames = await getDisplayNames(
			[createdBy, updatedBy].filter((n): n is string => Boolean(n))
		).catch(() => new Map<string, string>());
		const displayName = (name: string | null) => (name ? (displayNames.get(name) ?? name) : null);
		return json({
			code: migrated.code,
			_rev: migrated._rev,
			name: migrated.name,
			site_kind: migrated.site_kind ?? DEFAULT_SITE_KIND,
			db: `shelter_${migrated.code.toLowerCase()}`,
			operation_status: migrated.operation_status ?? 'standby',
			is_external: migrated.is_external === true,
			external_url: migrated.external_url ?? null,
			name_short: migrated.name_short ?? null,
			operating_org: migrated.operating_org ?? null,
			delivery_note: migrated.delivery_note ?? null,
			// External shelters may have no capacity; don't invent 0 (fails `positive` on re-save).
			capacity: migrated.is_external ? migrated.capacity : (migrated.capacity ?? 0),
			shelter_type: migrated.shelter_type ?? null,
			floor_count: migrated.floor_count ?? null,
			project_level: migrated.project_level ?? null,
			location: migrated.location ?? {},
			contact: migrated.contact ?? {},
			municipality_zone: migrated.municipality_zone ?? null,
			community: migrated.community ?? null,
			address_no: migrated.address_no ?? null,
			village_no: migrated.village_no ?? null,
			subdistrict: migrated.subdistrict ?? null,
			district: migrated.district ?? null,
			province: migrated.province ?? null,
			postal_code: migrated.postal_code ?? null,
			key_personnel: migrated.key_personnel ?? null,
			area_m2: migrated.area_m2 ?? null,
			area_type: migrated.area_type ?? null,
			facilities: migrated.facilities ?? {},
			common_areas: migrated.common_areas ?? { sub_storage: [] },
			utilities: migrated.utilities ?? { communications: [] },
			risk: migrated.risk ?? {},
			zones: migrated.zones ?? [],
			food_distribution_points: migrated.food_distribution_points ?? [],
			parking_points: migrated.parking_points ?? [],
			admission_policy: migrated.admission_policy ?? EMPTY_ADMISSION_POLICY,
			luggage_policy: migrated.luggage_policy ?? EMPTY_LUGGAGE_POLICY,
			parking_policy: migrated.parking_policy ?? EMPTY_PARKING_POLICY,
			feature_flags: migrated.feature_flags ?? { ...DEFAULT_SHELTER_FEATURE_FLAGS },
			created_at: migrated.created_at ?? '',
			updated_at: migrated.updated_at ?? '',
			created_by: createdBy,
			updated_by: updatedBy,
			created_by_name: displayName(createdBy),
			updated_by_name: displayName(updatedBy),
			deleted_at: migrated.deleted_at ?? null,
			deleted_by: migrated.deleted_by ?? null
		});
	} catch (e) {
		return serviceOrHttpError(e);
	}
};

/**
 * CR-252 FR-4/5/9/10 against the stored doc (the schema cannot: `.partial()` fills defaults).
 * `patch` holds only the keys the body sent. Resending the stored `is_external` / status is fine —
 * the edit form always sends both.
 */
function assertExternalPatchAllowed(
	current: ShelterMaster,
	patch: Record<string, unknown>,
	isSA: boolean
): void {
	const external = isExternalShelter(current);
	if ('is_external' in patch && (patch.is_external === true) !== external) {
		throw new ServiceError('FORBIDDEN', 'เปลี่ยนชนิดศูนย์ภายนอกหลังสร้างไม่ได้');
	}
	const nextStatus = patch.operation_status as string | undefined;
	if (nextStatus === undefined) return;
	if (external && !isSA && nextStatus !== resolveOperationStatus(current)) {
		throw new ServiceError('FORBIDDEN', 'เฉพาะ system_admin เปลี่ยนสถานะศูนย์ภายนอกได้');
	}
	const [issue] = externalInvariantIssues({ is_external: external, operation_status: nextStatus });
	if (issue) throw new ServiceError('VALIDATION', issue.message);
}

export const PATCH: RequestHandler = async ({ request, params }) => {
	const code = params.code;
	if (!code) return error(400, { message: 'Missing code' });

	try {
		const caller = await requireShelterManagerOrSA(request.headers.get('cookie'), code);

		const body = (await request.json().catch(() => ({}))) as unknown;
		const parsed = updateShelterSchema.safeParse(body);
		if (!parsed.success) {
			throw new ServiceError('VALIDATION', parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง');
		}
		const input = parsed.data;
		// zod 4 `.partial()` still fills field `.default()`s, so a body without
		// `operation_status` or `feature_flags` would reset them; patch only what was sent.
		const sent = body !== null && typeof body === 'object' ? body : {};
		const patch: Record<string, unknown> = Object.fromEntries(
			Object.entries(input).filter(([key]) => key in sent)
		);
		// `updateShelterSchema` strips `_rev`; read it raw. It is a precondition, never part of the patch.
		const rev = (sent as { _rev?: unknown })._rev;
		if (rev !== undefined && typeof rev !== 'string') {
			throw new ServiceError('VALIDATION', '_rev ต้องเป็นข้อความ');
		}
		// `commonAreasSchema.sub_storage` defaults to [] and PATCH replaces `common_areas` wholesale,
		// so decide from the raw body whether the form sent the storage points at all.
		const rawCommonAreas = (sent as { common_areas?: unknown }).common_areas;
		const sentSubStorage =
			rawCommonAreas !== null &&
			typeof rawCommonAreas === 'object' &&
			'sub_storage' in rawCommonAreas;

		const siteKindItems = input.site_kind ? ((await readMasterDoc('site_kind'))?.items ?? []) : [];

		// CR-243 FR-9: while a close job is queued / running the status is frozen (read once, before
		// the updateMaster retries; a save that keeps the current value is still fine).
		const closeJobActive =
			patch.operation_status !== undefined
				? (await getShelterCloseStore().getActiveJob(code)) !== null
				: false;

		// updateMaster re-reads the doc + retries 409s internally
		// (skill: couchdb-pouchdb-bestpractices §3) and owns `closed_at`.
		const {
			rev: newRev,
			before,
			after
		} = await updateMaster(code, caller.name, (current) => {
			// Optimistic concurrency: re-checked against the fresh doc on every updateMaster retry.
			if (rev !== undefined && current._rev !== rev) {
				throw new ServiceError(
					'CONFLICT',
					'ข้อมูลศูนย์ถูกแก้ไขโดยผู้อื่น กรุณาโหลดใหม่แล้วลองอีกครั้ง'
				);
			}
			assertExternalPatchAllowed(current, patch, caller.isSA);
			// CR-219 FR-22: closing must go through the close route, which checks people out first.
			// A save that keeps an already-closed shelter closed is fine.
			if (patch.operation_status === 'closed' && resolveOperationStatus(current) !== 'closed') {
				error(400, {
					message: 'ปิดศูนย์ต้องทำผ่าน POST /api/back-office/shelter/[code]/close'
				});
			}
			if (
				closeJobActive &&
				patch.operation_status !== undefined &&
				patch.operation_status !== resolveOperationStatus(current)
			) {
				throw new ServiceError('CONFLICT', 'กำลังปิดศูนย์อยู่ เปลี่ยนสถานะศูนย์ไม่ได้ในขณะนี้');
			}
			if (input.site_kind) {
				// FR-8: compared with the stored kind of the doc being written, so a retry sees the winner's value.
				const siteKindError = validateSiteKindChange(
					input.site_kind,
					siteKindItems,
					current.site_kind
				);
				if (siteKindError) throw new ServiceError('VALIDATION', siteKindError);
			}
			const next: Record<string, unknown> = { ...patch };
			if (input.zones !== undefined && current.is_external !== true) {
				const issue = zoneRuleIssues({ is_external: false, zones: input.zones })[0];
				if (issue) throw new ServiceError('VALIDATION', issue.message);
				next.capacity = sumOpenZoneCapacity(input.zones);
			} else if (current.is_external !== true) {
				delete next.capacity;
			}
			if (input.common_areas && !sentSubStorage) {
				// Keep the points added elsewhere (e.g. via /storage-points) since the form loaded.
				next.common_areas = {
					...input.common_areas,
					sub_storage: current.common_areas?.sub_storage ?? []
				};
			}
			return { patch: next as Partial<ShelterMaster> };
		});

		await recordAuditedWrite({
			actor: caller.name,
			event: AUDIT_EVENTS.shelterUpdated,
			action: 'update',
			entityType: 'shelter',
			entityId: code,
			label: after?.name ?? null,
			shelterCode: code,
			before: before,
			after: after,
			onlyWhenChanged: true
		});
		return json({ ok: true, code, rev: newRev });
	} catch (e) {
		// The guard's 403 / the close-block 400 keep their status (CR-219 FR-22).
		return serviceOrHttpError(e);
	}
};

/**
 * DELETE /api/back-office/shelter/[code] — hard delete a soft-deleted shelter (CR-277 FR-10, FR-14).
 *
 * System admin only. Body `{ confirm_code }` must be the shelter code. 200 `{ ok, code, steps }`;
 * 404 unknown / already hard-deleted; 409 not soft-deleted; 400 wrong `confirm_code`; 500 with
 * `steps` when a step failed — pressing again picks up from there.
 *
 * `shelter.hard_deleted` is audited for a failed run too (reason "ลบถาวรไม่สำเร็จ …"): the steps
 * before the failure cannot be undone, and only that run knows how many accounts it stripped.
 */
export const DELETE: RequestHandler = async ({ request, params }) => {
	const noStore = { 'cache-control': 'no-store' };
	let actor: string | null = null;
	const audit = (result: HardDeleteResult) =>
		recordAuditedWrite({
			actor: actor ?? 'unknown',
			event: AUDIT_EVENTS.shelterHardDeleted,
			action: 'delete',
			entityType: 'shelter',
			entityId: result.code,
			label: result.name,
			// Not the shelter's own database: this delete drops it, and the entry with it.
			shelterCode: null,
			reason: hardDeleteAuditReason(result)
		});
	try {
		const caller = await requireSystemAdmin(request.headers.get('cookie'));
		actor = caller.name;
		const code = params.code?.trim().toUpperCase();
		if (!code) error(400, { message: 'Missing code' });

		const body = (await request.json().catch(() => ({}))) as { confirm_code?: unknown } | null;
		const result = await hardDeleteShelter(code, caller.name, body?.confirm_code);
		await audit(result);
		return json(
			{ ok: true, code: result.code, steps: result.steps, users_stripped: result.users_stripped },
			{ headers: noStore }
		);
	} catch (e) {
		if (e instanceof ShelterHardDeleteFailedError) {
			await audit(e.result);
			return json(
				{ error: { code: 'INTERNAL', message: e.message }, steps: e.result.steps },
				{ status: 500, headers: noStore }
			);
		}
		return serviceOrHttpError(e);
	}
};
