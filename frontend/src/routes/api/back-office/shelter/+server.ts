import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	requireShelterScopeOrSA,
	requireSystemAdmin,
	ServiceError,
	serviceError
} from '$lib/server/couch-admin';
import {
	createShelterSchema,
	EMPTY_ADMISSION_POLICY,
	EMPTY_LUGGAGE_POLICY,
	EMPTY_PARKING_POLICY,
	DEFAULT_SHELTER_FEATURE_FLAGS,
	DEFAULT_SITE_KIND,
	validateSiteKindChange,
	sumOpenZoneCapacity,
	zoneRuleIssues,
	type ShelterMaster
} from '$lib/features/shelters/server';
import { shelterCodesFromRoles } from '$lib/auth/roles';
import { readMasterDoc } from '$lib/server/master-data-server';
import { migrate, listShelterMasters } from '$lib/server/shelters.admin';
import { shelterDbName } from '$lib/server/shelter-access-design';
import { provisionShelter } from '$lib/features/shelters/server/provisioner';
import { recordAuditedWrite } from '$lib/server/audit-log';
import { AUDIT_EVENTS } from '$lib/features/audit-log/server';

export const prerender = false;

type ZoneList = Parameters<typeof sumOpenZoneCapacity>[0];

function internalZones(body: unknown): ZoneList | null {
	if (!body || typeof body !== 'object') return null;
	const record = body as Record<string, unknown>;
	if (record.is_external === true || !Array.isArray(record.zones)) return null;
	return record.zones as ZoneList;
}

function withDerivedCapacity(body: unknown): unknown {
	const zones = internalZones(body);
	if (!zones) return body;
	if (zones.some((zone) => !zone || typeof zone !== 'object')) return body;
	const zoneIssue = zoneRuleIssues({ is_external: false, zones: zones as never })[0];
	if (zoneIssue) throw new ServiceError('VALIDATION', zoneIssue.message);
	const capacity = sumOpenZoneCapacity(zones);
	if (capacity <= 0) {
		throw new ServiceError(
			'VALIDATION',
			'ความจุศูนย์คำนวณจากผลรวมความจุโซนที่เปิด — ต้องมีโซนที่เปิดและมีความจุรวมมากกว่า 0'
		);
	}
	return { ...(body as Record<string, unknown>), capacity };
}

/**
 * POST shelter (5-section v3 schema) — provision a shelter; code is auto-assigned.
 * SA (`system_admin`) or Couch `_admin` — provisioning itself runs on admin credentials.
 */
export const POST: RequestHandler = async ({ request }) => {
	const caller = await requireSystemAdmin(request.headers.get('cookie'));
	try {
		const body = (await request.json().catch(() => ({}))) as unknown;
		const parsed = createShelterSchema.safeParse(withDerivedCapacity(body));
		if (!parsed.success) {
			// Zod re-validation on the server (CR-252 FR-5): a 4xx naming the first problem, not a 500.
			throw new ServiceError('VALIDATION', parsed.error.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง');
		}
		const zoneIssue = zoneRuleIssues(parsed.data)[0];
		if (zoneIssue) throw new ServiceError('VALIDATION', zoneIssue.message);
		const input = parsed.data;
		const siteKindError = validateSiteKindChange(
			input.site_kind,
			(await readMasterDoc('site_kind'))?.items ?? []
		);
		if (siteKindError) throw new ServiceError('VALIDATION', siteKindError);
		const result = await provisionShelter(input, caller.name);
		await recordAuditedWrite({
			module: 'facility',
			actor: caller.name,
			event: AUDIT_EVENTS.shelterCreated,
			action: 'create',
			entityType: 'shelter',
			entityId: result.code,
			label: input.name,
			shelterCode: result.code
		});
		return json(result);
	} catch (e) {
		return serviceError(e);
	}
};
/** GET — list provisioned shelters from the registry. */
export const GET: RequestHandler = async ({ request }) => {
	try {
		const caller = await requireShelterScopeOrSA(request.headers.get('cookie'));
		const masters = await listShelterMasters();
		// SA sees every shelter; a shelter-scoped user sees every shelter they hold a
		// `shelter:{code}` role for (not just the first), so a multi-shelter user can switch (#477).
		const own = new Set(shelterCodesFromRoles(caller.roles));
		const visible = caller.isSA ? masters : masters.filter((m) => own.has(m.code));
		return json(
			visible.map((m) => {
				const migrated = migrate(m as ShelterMaster);
				return {
					code: migrated.code,
					name: migrated.name,
					site_kind: migrated.site_kind ?? DEFAULT_SITE_KIND,
					db: shelterDbName(migrated.code),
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
					updated_at: migrated.updated_at ?? ''
				};
			}),
			{ headers: { 'cache-control': 'no-store, max-age=0' } }
		);
	} catch (e) {
		return serviceError(e);
	}
};
