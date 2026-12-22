import { z } from 'zod';
import { migrateVulnerableGroupCodes } from '$lib/features/people/server';

// ===== Enums (CR-008) =====

// CR-252 FR-3: `unknown` = an external shelter whose real status this system does not know.
// Never shown as open or closed.

// `cancelled` (draft-shelter-cancelled-status.md): set up by mistake / never opened — hidden
// from the whole public plane, unlike `closed`. Reversible: any other status re-lists it.
export const operationStatusSchema = z.enum([
	'standby',
	'active',
	'full_capacity',
	'closed',
	'cancelled',
	'unknown'
]);
export type OperationStatus = z.infer<typeof operationStatusSchema>;

// CR-067 / CR-198: one registry document is one site of a kind. The kind is a code of the global
// `master_data:site_kind`; the schema checks the format only, activeness is `validateSiteKindChange`.
export const siteKindSchema = z
	.string()
	.min(1, { message: 'กรุณาเลือกประเภทศูนย์', abort: true })
	.regex(/^[a-z0-9_]+$/, 'ประเภทศูนย์ไม่ถูกต้อง');
export type SiteKind = z.infer<typeof siteKindSchema>;

/**
 * Seed default, and what a doc without `site_kind` reads as (CR-067).
 * Mirrored in public-portal `domain/site-kind.ts`.
 */
export const DEFAULT_SITE_KIND = 'evacuation_center';
/** The one kind that keeps kind-specific behaviour (CR-198 out of scope: new codes act as a plain centre). */
export const HOST_HOUSE_SITE_KIND = 'host_house';

/**
 * FR-7 + FR-8. A kind that did not change is always accepted, even if its master item was
 * deactivated since; a new or changed kind must be an active item of `master_data:site_kind`.
 * Returns a Thai error naming the field, or `null` when the value is acceptable.
 */
export function validateSiteKindChange(
	next: string,
	items: readonly { code: string; status?: 'active' | 'inactive' }[],
	previous?: string | null
): string | null {
	if (previous != null && next === previous) return null;
	const item = items.find((i) => i.code === next);
	if (item && item.status !== 'inactive') return null;
	return `ประเภทศูนย์ "${next}" ไม่พร้อมใช้งาน กรุณาเลือกประเภทศูนย์ที่เปิดใช้อยู่`;
}

/**
 * Read a shelter master's operating status, tolerating the pre-CR-008 shape.
 *
 * schema_v 1/2 masters carry a legacy `status` (`open` | `closed`) instead of
 * `operation_status`. Mirrors `resolve_operation_status()` in
 * `worker/src/worker/projectors/shelter.py` so the CouchDB write path and the
 * Mongo projection agree on what a shelter's status is.
 */
export function resolveOperationStatus(doc: unknown): string | null {
	if (!doc || typeof doc !== 'object') return null;
	const d = doc as { operation_status?: unknown; status?: unknown };
	if (typeof d.operation_status === 'string' && d.operation_status) return d.operation_status;
	if (typeof d.status === 'string' && d.status) return d.status;
	return null;
}

/**
 * Is this shelter hidden from the public plane? (draft-shelter-cancelled-status.md)
 *
 * Mirrors `is_shelter_cancelled()` in `worker/src/worker/projectors/shelter.py` — the
 * worker purges a cancelled shelter's projections, and BFF routes that read the
 * registry directly must drop it the same way.
 */
export function isShelterCancelled(doc: unknown): boolean {
	return resolveOperationStatus(doc) === 'cancelled';
}

/** A non-empty string field of an untyped doc. */
function hasText(doc: unknown, key: string): boolean {
	if (!doc || typeof doc !== 'object') return false;
	const value = (doc as Record<string, unknown>)[key];
	return typeof value === 'string' && value.length > 0;
}

/**
 * Has this shelter been deleted? (CR-277 FR-3) True for a soft-deleted shelter (`deleted_at`) and
 * for the tombstone a hard delete leaves in `registry` (`hard_deleted_at`, FR-14 step 5). Every
 * list, picker and lookup that drops deleted shelters goes through this — never read the field.
 *
 * Mirrors `is_shelter_deleted()` in `worker/src/worker/projectors/shelter.py`.
 */
export function isShelterDeleted(doc: unknown): boolean {
	return hasText(doc, 'deleted_at') || hasText(doc, 'hard_deleted_at');
}

/** Is this the tombstone of a hard-deleted shelter? (CR-277 FR-14 step 5) — nothing to restore. */
export function isShelterTombstone(doc: unknown): boolean {
	return hasText(doc, 'hard_deleted_at');
}

/** Reads one `feature_flags` key off an untyped shelter doc. */
function readFlag(
	doc: unknown,
	key: 'public_visible' | 'accepts_referrals' | 'accepts_pre_registration'
): unknown {
	if (!doc || typeof doc !== 'object') return undefined;
	return (doc as { feature_flags?: Record<string, unknown> }).feature_flags?.[key];
}

/**
 * Is this shelter shown on the public plane? Not cancelled and `public_visible` not false.
 * Mirrors `project_shelter` in the worker, which purges hidden shelters like cancelled ones.
 */
export function isShelterPublicVisible(doc: unknown): boolean {
	return !isShelterCancelled(doc) && readFlag(doc, 'public_visible') !== false;
}

/** Does this shelter take new referrals? Missing flag = accepting (CR-251). */
export function isShelterAcceptingReferrals(doc: unknown): boolean {
	return readFlag(doc, 'accepts_referrals') !== false;
}

/**
 * Can the public book a place here? (CR-070 FR-72 / T-71 validation.)
 *
 * Hard blocks: missing status, `closed`, `cancelled`, or `feature_flags.accepts_pre_registration`
 * not explicitly true (missing/undefined fails closed — default off).
 * `full_capacity` and a dark-red occupancy health stay bookable and surface a
 * warning instead — matching the warning-only occupancy guardrail of T-51.
 */
export function isShelterBookable(doc: unknown): boolean {
	const status = resolveOperationStatus(doc);
	if (status === null) return false;
	if (status === 'closed' || status === 'cancelled') return false;
	if (!isShelterPublicVisible(doc)) return false;
	return readFlag(doc, 'accepts_pre_registration') === true;
}

/** CR-252 FR-3: label of `operation_status = unknown`. */
export const UNKNOWN_STATUS_LABEL = 'ไม่ทราบสถานะ';

/** CR-252: a shelter run in another system (`is_external`); a doc without the flag reads as `false`. */
export function isExternalShelter(doc: unknown): boolean {
	return (
		typeof doc === 'object' &&
		doc !== null &&
		(doc as { is_external?: unknown }).is_external === true
	);
}

/** CR-252 FR-18: the operational view of a shelter list — external shelters left out. */
export function withoutExternalShelters<T>(shelters: readonly T[]): T[] {
	return shelters.filter((s) => !isExternalShelter(s));
}

export interface ExternalInvariantInput {
	is_external?: boolean | null;
	operation_status?: string | null;
	capacity?: number | null;
}

export interface ExternalInvariantIssue {
	path: 'operation_status' | 'capacity';
	message: string;
}

/**
 * CR-252 FR-4/5/6 on the fields that were actually supplied (`undefined` = not sent, not checked).
 * External: status `unknown`, or `cancelled` (the system_admin takedown, FR-4; the role is checked by
 * the BFF). Non-external: `unknown` is rejected (FR-5), capacity is required (FR-6).
 * Shared by the Zod schema and the BFF PATCH, which checks only what the body sent.
 */
export function externalInvariantIssues(
	input: ExternalInvariantInput,
	opts: { requireCapacity?: boolean } = {}
): ExternalInvariantIssue[] {
	const issues: ExternalInvariantIssue[] = [];
	const status = input.operation_status;
	if (input.is_external === true) {
		if (status !== undefined && status !== null && status !== 'unknown' && status !== 'cancelled') {
			issues.push({
				path: 'operation_status',
				message: 'ศูนย์จากระบบภายนอกต้องมีสถานะ "ไม่ทราบสถานะ"'
			});
		}
	} else if (input.is_external === false) {
		if (status === 'unknown') {
			issues.push({
				path: 'operation_status',
				message: 'ศูนย์ปกติเลือกสถานะ "ไม่ทราบสถานะ" ไม่ได้'
			});
		}
		if (opts.requireCapacity && (input.capacity === undefined || input.capacity === null)) {
			issues.push({ path: 'capacity', message: 'กรุณาระบุความจุสูงสุด' });
		}
	}
	return issues;
}

export const zoneTypeSchema = z.enum([
	'general',
	'male',
	'female',
	'vulnerable',
	'pet',
	'quarantine'
]);
export type ZoneType = z.infer<typeof zoneTypeSchema>;

/** Thai zone-type names — one source for shelter settings and the Station 3 zone picker. */
export const ZONE_TYPE_LABELS: Record<ZoneType, string> = {
	general: 'ทั่วไป',
	male: 'ชายล้วน',
	female: 'หญิงล้วน',
	vulnerable: 'เปราะบาง',
	pet: 'สัตว์เลี้ยง',
	quarantine: 'กักโรค'
};

export const zoneStatusSchema = z.enum(['active', 'closed']);
export type ZoneStatus = z.infer<typeof zoneStatusSchema>;

export const powerSourceSchema = z.enum(['city_grid', 'generator', 'solar']);
export type PowerSource = z.infer<typeof powerSourceSchema>;

export const waterSourceSchema = z.enum(['city_water', 'water_tank', 'groundwater']);
export type WaterSource = z.infer<typeof waterSourceSchema>;

export const communicationChannelSchema = z.enum(['cellular', 'wifi', 'vhf_radio']);
export type CommunicationChannel = z.infer<typeof communicationChannelSchema>;

// CR-199: 4 → 7 values (baby_food/cooked_food/food_cold added); keys
// retained for the original 4 so pre-schema_v-8 data needs no key remap — only
// `medical_supplies`'s label changed ("ยา").
export const subStorageTypeSchema = z.enum([
	'general',
	'baby_food',
	'food_dry',
	'cooked_food',
	'food_cold',
	'medical_supplies',
	'drinking_water'
]);
export type SubStorageType = z.infer<typeof subStorageTypeSchema>;

// ===== Atomic schemas =====

export const locationSchema = z
	.object({
		address: z.string().trim().nullish(),
		lat: z.coerce.number().min(-90).max(90).nullish(),
		lng: z.coerce.number().min(-180).max(180).nullish()
	})
	.optional();
export type Location = z.infer<typeof locationSchema>;

export const contactSchema = z
	.object({
		name: z.string().trim().nullish(),
		phone: z.string().trim().nullish()
	})
	.optional();
export type Contact = z.infer<typeof contactSchema>;

/**
 * Named food distribution point (CR-128). Staff-only plane: a free-standing
 * spot with an optional coordinate, no zone linkage. `id` is a client-minted
 * ULID so rows survive reorder/removal without React-style key churn.
 */
export const foodDistributionPointSchema = z.object({
	id: z.string().trim().min(1),
	name: z.string().trim().min(1, { message: 'กรุณาระบุชื่อจุดแจกอาหาร' }),
	note: z.string().trim().nullish(),
	lat: z.coerce.number().min(-90).max(90).nullish(),
	lng: z.coerce.number().min(-180).max(180).nullish()
});
export type FoodDistributionPoint = z.infer<typeof foodDistributionPointSchema>;

// ===== Facilities (per-shelter, per image section 3b) =====

export const facilitiesSchema = z.object({
	toilets_male: z.coerce.number().int().min(0).nullish(),
	toilets_female: z.coerce.number().int().min(0).nullish(),
	toilets_unisex: z.coerce.number().int().min(0).nullish(),
	toilets_accessible: z.coerce.number().int().min(0).nullish(),
	showers: z.coerce.number().int().min(0).nullish(),
	showers_male: z.coerce.number().int().min(0).nullish(),
	showers_female: z.coerce.number().int().min(0).nullish(),
	showers_unisex: z.coerce.number().int().min(0).nullish(),
	water_points: z.coerce.number().int().min(0).nullish(),
	handwashing_stations: z.coerce.number().int().min(0).nullish(),
	car_toilet_accessible: z.boolean().nullish(),
	// CR-023 FR-23-6/7 — supported mobile toilets, gated on car_toilet_accessible (UI hides+clears).
	car_toilet_supported: z.coerce.number().int().min(0).nullish()
});
export type Facilities = z.infer<typeof facilitiesSchema>;

// ===== Common areas (per-shelter, per image section 3c) =====

/**
 * A shelter storage point ("จุดเก็บของ") — the master that stock ledger lots
 * point at via `lot.storage_point_id` (CR-139). `id` is a client-minted ULID,
 * or `legacy-<index>` back-filled on read for rows written before schema_v 7;
 * either way it is immutable once persisted.
 *
 * CR-199 (schema_v 8): `type` (single) → `types` (array, min 1).
 * Rows written before schema_v 8 carry `type` instead — the preprocess step below derives
 * `types: [type]` on read; the next save persists `types` and drops `type`.
 *
 * CR-205 (schema_v 9): a point can be a donation drop-off point. `accepts_donations` needs a
 * pinned `lat`/`lng` (never (0,0), the value of an unpinned map). Unticking keeps the pin and
 * note so ticking it back needs no new pin.
 */
export const SUB_STORAGE_NOTE_MAX = 200;

export const subStorageItemSchema = z.preprocess(
	(val) => {
		if (
			val &&
			typeof val === 'object' &&
			!Array.isArray(val) &&
			'type' in val &&
			!('types' in val)
		) {
			const { type, ...rest } = val as { type: unknown };
			return { ...rest, types: type == null ? [] : [type] };
		}
		return val;
	},
	z
		.object({
			id: z.string().trim().min(1),
			name: z.string().trim().min(1, 'ชื่อสถานที่จัดเก็บต้องไม่ว่าง'),
			types: z.array(subStorageTypeSchema).min(1, 'เลือกอย่างน้อย 1 ประเภท'),
			// CR-023 FR-23-11
			area_m2: z.coerce.number().min(0).nullish(),
			// CR-205 FR-DP-1..4
			accepts_donations: z.boolean().default(false),
			lat: z
				.number()
				.min(-90, 'ละติจูดต้องอยู่ระหว่าง -90 ถึง 90')
				.max(90, 'ละติจูดต้องอยู่ระหว่าง -90 ถึง 90')
				.nullable()
				.default(null),
			lng: z
				.number()
				.min(-180, 'ลองจิจูดต้องอยู่ระหว่าง -180 ถึง 180')
				.max(180, 'ลองจิจูดต้องอยู่ระหว่าง -180 ถึง 180')
				.nullable()
				.default(null),
			location_note: z
				.string()
				.trim()
				.max(SUB_STORAGE_NOTE_MAX, `ไม่เกิน ${SUB_STORAGE_NOTE_MAX} ตัวอักษร`)
				.nullable()
				.default(null)
				.transform((note) => note || null)
		})
		.superRefine((point, ctx) => {
			if (point.lat === 0 && point.lng === 0) {
				ctx.addIssue({
					code: 'custom',
					path: ['lat'],
					message: 'พิกัด 0, 0 ไม่ใช่ตำแหน่งจริง กรุณาปักหมุดใหม่'
				});
			} else if (point.accepts_donations && (point.lat === null || point.lng === null)) {
				ctx.addIssue({
					code: 'custom',
					path: ['lat'],
					message: 'จุดรับบริจาคต้องปักหมุดตำแหน่ง'
				});
			}
		})
);
export type SubStorageItem = z.infer<typeof subStorageItemSchema>;

export const commonAreasSchema = z.object({
	central_kitchen: z.boolean().nullish(),
	helipad: z.boolean().nullish(),
	parking_capacity: z.coerce.number().int().min(0).nullish(),
	sub_storage: z.array(subStorageItemSchema).optional().default([]),
	// CR-023 FR-23-8/9/10
	isolation_room: z.boolean().nullish(),
	women_child_friendly_space: z.boolean().nullish(),
	logistics_area_m2: z.coerce.number().min(0).nullish()
});
export type CommonAreas = z.infer<typeof commonAreasSchema>;

// ===== Utilities (per-shelter, per image section 4) =====

export const utilitiesBaseSchema = z.object({
	power_source: powerSourceSchema.nullish(),
	water_source: waterSourceSchema.nullish(),
	communications: z.array(communicationChannelSchema).optional().default([]),
	vhf_channel: z.string().trim().nullish().default(null)
});

export const utilitiesSchema = utilitiesBaseSchema.refine(
	(u) => !(u.vhf_channel && u.vhf_channel.length > 0 && !u.communications.includes('vhf_radio')),
	{
		message: 'ต้องเลือก VHF ในระบบสื่อสารก่อนระบุช่องสัญญาณ',
		path: ['vhf_channel']
	}
);
export type Utilities = z.infer<typeof utilitiesSchema>;

// ===== Risk (per-shelter, per image section 5 — EOC use case) =====

export const riskSchema = z.object({
	elevation_m: z.coerce.number().min(0).nullish(),
	entrance_description: z.string().trim().nullish(),
	constraints: z.string().trim().nullish(),
	// CR-023 FR-23-12
	secondary_muster_point: z.string().trim().nullish()
});
export type Risk = z.infer<typeof riskSchema>;

// ===== Zone (extended per CR-008) =====

export const zoneSchema = z.object({
	code: z.string().trim().min(1, 'รหัสโซน (Zone ID) ต้องไม่ว่าง'),
	name: z.string().trim().min(1, 'ชื่อโซนต้องไม่ว่าง'),
	capacity: z.coerce.number().int().positive('ความจุของโซนต้องมากกว่า 0'),
	type: zoneTypeSchema.default('general'),
	status: zoneStatusSchema.default('active'),
	closed_at: z.string().datetime().nullish().default(null),
	closed_by: z.string().nullish().default(null),
	reopened_at: z.string().datetime().nullish().default(null),
	reopened_by: z.string().nullish().default(null),
	reason: z.string().nullish().default(null),
	is_default: z.boolean().optional(),
	// CR-023 FR-23-4/5
	area_m2: z.coerce.number().min(0).nullish(),
	specifics: z.string().trim().nullish(),
	// draft-zone-short-name — optional abbreviation printed on the station QR label
	short_name: z.string().trim().max(10, 'ชื่อย่อโซนต้องไม่เกิน 10 ตัวอักษร').nullish()
});
export type Zone = z.infer<typeof zoneSchema>;

// ===== CR-023 v4 — enums (section 1/2) =====

/** Building/space type — hardcoded enum (CR-023 FR-23-0d). */
export const areaTypeSchema = z.enum(['indoor', 'outdoor', 'hybrid']);
export type AreaType = z.infer<typeof areaTypeSchema>;

/** Shelter tier — hardcoded enum (CR-023 FR-23-1). */
export const projectLevelSchema = z.enum(['community', 'lao', 'provincial']);
export type ProjectLevel = z.infer<typeof projectLevelSchema>;

/** Key personnel per shelter (CR-023 FR-23-2/3). */
export const keyPersonContactSchema = z.object({
	name: z.string().nullish(),
	phone: z.string().trim().nullish()
});
export type KeyPersonContact = z.infer<typeof keyPersonContactSchema>;

export const keyPersonnelSchema = z.object({
	eoc_liaison: keyPersonContactSchema.nullish(),
	medical_lead: keyPersonContactSchema.nullish(),
	kitchen_lead: keyPersonContactSchema.nullish()
});
export type KeyPersonnel = z.infer<typeof keyPersonnelSchema>;

// ===== CR-023 section 6 — Admission & pet policy (v4.1 nested pet) =====

/** Pet categories allowed when policy = conditional (CR-023 Addendum A FR-23-21). */
export const petCategorySchema = z.enum(['small_general', 'large_dog', 'livestock']);
export type PetCategory = z.infer<typeof petCategorySchema>;

/**
 * Per-category condition whitelists (CR-023 Addendum A, D-A2 revised —
 * differentiated per category instead of one shared 5-item list).
 */
export const smallGeneralConditionSchema = z.enum([
	'bring_own_cage',
	'caged_or_leashed',
	'vaccine_book',
	'owner_hygiene',
	'closed_system_only'
]);
export type SmallGeneralCondition = z.infer<typeof smallGeneralConditionSchema>;

export const largeDogConditionSchema = z.enum([
	'muzzle_and_leash',
	'designated_zone_only',
	'vaccine_book_mandatory',
	'aggressive_behavior_expel_right'
]);
export type LargeDogCondition = z.infer<typeof largeDogConditionSchema>;

export const livestockConditionSchema = z.enum([
	'owner_provides_feed',
	'tethered_designated_area_only'
]);
export type LivestockCondition = z.infer<typeof livestockConditionSchema>;

/** Union of all per-category conditions — for generic label-lookup helpers only; runtime validation is per-category via the discriminated union below. */
export type PetCondition = SmallGeneralCondition | LargeDogCondition | LivestockCondition;

const smallGeneralEntrySchema = z.object({
	category: z.literal('small_general'),
	conditions: z.array(smallGeneralConditionSchema).optional().default([]),
	other: z.string().trim().nullish()
});
const largeDogEntrySchema = z.object({
	category: z.literal('large_dog'),
	conditions: z.array(largeDogConditionSchema).optional().default([]),
	other: z.string().trim().nullish()
});
/** Livestock adds capacity + location fields not applicable to the other categories. */
const livestockEntrySchema = z.object({
	category: z.literal('livestock'),
	max_capacity: z.number().int().nonnegative().nullish(),
	location: z.string().trim().nullish(),
	conditions: z.array(livestockConditionSchema).optional().default([]),
	other: z.string().trim().nullish()
});

export const petCategoryEntrySchema = z.discriminatedUnion('category', [
	smallGeneralEntrySchema,
	largeDogEntrySchema,
	livestockEntrySchema
]);
export type PetCategoryEntry = z.infer<typeof petCategoryEntrySchema>;

/** Nested pet policy — supersedes flat enum[] of CR-023 core (Addendum A FR-23-20/23). */
export const petPolicySchema = z.object({
	policy: z.enum(['no_pets', 'conditional']).nullish(),
	categories: z.array(petCategoryEntrySchema).optional().default([])
});
export type PetPolicy = z.infer<typeof petPolicySchema>;

export const admissionPolicySchema = z.object({
	// master_data:vulnerable_group codes (CR-023 FR-23-14, Option A);
	// CR-112 hard-migrates legacy elderly/disabled on parse.
	supported_vulnerable_groups: z
		.array(z.string())
		.optional()
		.default([])
		.transform(migrateVulnerableGroupCodes),
	pet_policy: petPolicySchema.optional().default({ policy: null, categories: [] })
});
export type AdmissionPolicy = z.infer<typeof admissionPolicySchema>;

// ===== CR-023 section 7 — Valuables & luggage policy (Addendum A) =====

/** Standard luggage/property rules — hardcoded whitelist (Appendix C.2). */
export const luggageRuleSchema = z.enum([
	'valuables_self_responsibility',
	'no_hazardous_items',
	'no_large_appliances',
	'has_temp_storage_service'
]);
export type LuggageRule = z.infer<typeof luggageRuleSchema>;

export const luggagePolicySchema = z.object({
	limitation: z.enum(['no_limit', 'limited']).nullish(),
	// gated on limitation === 'limited' (UI hides+clears)
	max_per_family: z.coerce.number().int().min(0).nullish(),
	rules: z.array(luggageRuleSchema).optional().default([]),
	rules_other: z.string().trim().nullish()
});
export type LuggagePolicy = z.infer<typeof luggagePolicySchema>;

// ===== CR-023 section 8 — Vehicle & parking policy (Addendum A) =====

export const vehicleTypeSchema = z.enum(['motorcycle', 'car', 'truck', 'boat']);
export type VehicleType = z.infer<typeof vehicleTypeSchema>;

/** Parking rules — hardcoded whitelist (Appendix C.3). */
export const parkingRuleSchema = z.enum([
	'no_liability',
	'first_come_first_served',
	'key_deposit_required',
	'no_blocking_emergency_lane',
	'ev_emergency_charging'
]);
export type ParkingRule = z.infer<typeof parkingRuleSchema>;

export const supportedVehicleSchema = z.object({
	type: vehicleTypeSchema,
	max_capacity: z.coerce.number().int().min(0).nullish()
});
export type SupportedVehicle = z.infer<typeof supportedVehicleSchema>;

export const parkingPolicySchema = z.object({
	availability: z.enum(['none', 'available']).nullish(),
	// cleared to [] when availability !== 'available' (FR-23-30, D-A5)
	supported_vehicles: z.array(supportedVehicleSchema).optional().default([]),
	rules: z.array(parkingRuleSchema).optional().default([]),
	rules_other: z.string().trim().nullish()
});
export type ParkingPolicy = z.infer<typeof parkingPolicySchema>;

/**
 * Named parking pin (#1352, CR-253). Same shape as a food point (FR-7) plus the vehicle types and
 * capacity this point takes (FR-5); a type may appear once per point (FR-6).
 */
export const parkingPointSchema = foodDistributionPointSchema
	.extend({
		name: z.string().trim().min(1, { message: 'กรุณาระบุชื่อที่จอดรถ' }),
		vehicles: z.array(supportedVehicleSchema).optional().default([])
	})
	.superRefine((point, ctx) => {
		const seen = new Set<string>();
		point.vehicles.forEach((v, i) => {
			if (seen.has(v.type)) {
				ctx.addIssue({
					code: 'custom',
					path: ['vehicles', i, 'type'],
					message: 'ประเภทรถซ้ำในจุดเดียวกัน'
				});
			}
			seen.add(v.type);
		});
	});
export type ParkingPoint = z.infer<typeof parkingPointSchema>;

/**
 * Vehicle types and capacity a shelter really offers (CR-253 FR-9..FR-11), computed on read.
 * Parking points win once any point names a vehicle (capacity = sum of `max_capacity`, nulls
 * skipped, all-null stays null); otherwise the legacy `parking_policy.supported_vehicles`.
 * `availability = 'none'` means no parking at all (FR-11) — the saved points are kept.
 */
export function effectiveParkingVehicles(
	master: Pick<ShelterMaster, 'parking_points' | 'parking_policy'>
): SupportedVehicle[] {
	if (master.parking_policy?.availability === 'none') return [];
	const points = master.parking_points ?? [];
	if (!points.some((p) => (p.vehicles ?? []).length > 0)) {
		return master.parking_policy?.supported_vehicles ?? [];
	}
	const totals = new Map<VehicleType, number | null>();
	for (const p of points) {
		for (const v of p.vehicles ?? []) {
			const cur = totals.get(v.type) ?? null;
			const add = v.max_capacity ?? null;
			totals.set(v.type, add === null ? cur : (cur ?? 0) + add);
		}
	}
	return vehicleTypeSchema.options
		.filter((t) => totals.has(t))
		.map((t) => ({ type: t, max_capacity: totals.get(t) ?? null }));
}

// ===== Feature Flags (CR-016, CR-052, CR-106, draft kiosk phone toggle) =====

export const shelterFeatureFlagsSchema = z.object({
	allow_pets: z.boolean().default(false),
	allow_vehicles: z.boolean().default(false),
	allow_assets: z.boolean().default(false),
	public_donations_enabled: z.boolean().default(true),
	enable_medical_screening: z.boolean().default(false),
	accepts_pre_registration: z.boolean().default(false),
	kiosk_phone_check_in_enabled: z.boolean().default(false),
	kiosk_thaid_check_in_enabled: z.boolean().default(false),
	kiosk_walk_in_registration_enabled: z.boolean().default(false),
	public_visible: z.boolean().default(true),
	accepts_referrals: z.boolean().default(true)
});
export type ShelterFeatureFlags = z.infer<typeof shelterFeatureFlagsSchema>;

export const DEFAULT_SHELTER_FEATURE_FLAGS: ShelterFeatureFlags = {
	allow_pets: false,
	allow_vehicles: false,
	allow_assets: false,
	public_donations_enabled: true,
	enable_medical_screening: false,
	accepts_pre_registration: false,
	kiosk_phone_check_in_enabled: false,
	kiosk_thaid_check_in_enabled: false,
	kiosk_walk_in_registration_enabled: false,
	public_visible: true,
	accepts_referrals: true
};

// ===== Main shelter schemas (CR-008 + CR-023 v4/v4.1) =====

/** CR-252 FR-2: only `https://`; blank / whitespace-only becomes `null` before validation. */
export const externalUrlSchema = z.preprocess(
	(v) => (typeof v === 'string' ? v.trim() || null : v),
	z
		.string()
		.max(2048, 'ลิงก์ยาวเกินไป')
		.refine((v) => {
			if (!/^https:\/\//i.test(v)) return false;
			try {
				return new URL(v).protocol === 'https:';
			} catch {
				return false;
			}
		}, 'ลิงก์ต้องขึ้นต้นด้วย https://')
		.nullable()
);

/**
 * Optional free text: trimmed, blank / whitespace-only becomes `null`. No `.default(null)` — the
 * shelter-import update path parses with `createShelterSchema` and then shallow-merges, so a
 * default would wipe the stored value on every import.
 */
function optionalTextSchema(max: number, tooLong: string) {
	return z
		.preprocess(
			(v) => (typeof v === 'string' ? v.trim() || null : v),
			z.string().max(max, tooLong).nullable()
		)
		.nullish();
}

export const shelterBaseSchema = z.object({
	name: z.string().trim().min(1, 'ชื่อศูนย์พักพิงต้องไม่ว่าง'),
	// Short name for map labels.
	name_short: optionalTextSchema(64, 'ชื่อย่อต้องไม่เกิน 64 ตัวอักษร'),
	// The agency that runs the shelter.
	operating_org: optionalTextSchema(200, 'ชื่อหน่วยงานที่ดูแลต้องไม่เกิน 200 ตัวอักษร'),
	// Access limits for delivery vehicles, e.g. "no trucks over 6 wheels".
	delivery_note: optionalTextSchema(
		500,
		'ข้อจำกัดการเข้าถึงสำหรับรถส่งของต้องไม่เกิน 500 ตัวอักษร'
	),
	site_kind: siteKindSchema,
	operation_status: operationStatusSchema.default('standby'),
	// CR-252 FR-1/2/8/9: set at creation by system_admin only, immutable afterwards (BFF).
	is_external: z.boolean().default(false),
	external_url: externalUrlSchema.optional().default(null),
	// code จาก master_data:shelter_type (CR-023 FR-23-0a) — persist string code
	shelter_type: z.string().trim().nullish(),
	floor_count: z.coerce
		.number()
		.int('จำนวนชั้นต้องเป็นจำนวนเต็ม')
		.min(1, 'จำนวนชั้นต้องอย่างน้อย 1 ชั้น')
		.nullish(),
	project_level: projectLevelSchema.nullish(),
	location: locationSchema.optional(),
	contact: contactSchema.optional(),
	// Structured address (CR-023 FR-23-0b/0c, CR-011 style)
	municipality_zone: z.string().trim().nullish(),
	community: z.string().trim().nullish(),
	address_no: z.string().trim().nullish(),
	village_no: z.string().trim().nullish(),
	subdistrict: z.string().trim().nullish(),
	district: z.string().trim().nullish(),
	province: z.string().trim().nullish(),
	postal_code: z.string().trim().nullish(),
	key_personnel: keyPersonnelSchema.nullish(),
	capacity: z.preprocess(
		// A cleared number input arrives as '' / null; `z.coerce.number` would turn that into 0
		// and fail `positive` for an External shelter that left capacity blank.
		(v) => (v === '' || v === null ? undefined : v),
		z.coerce
			.number({ error: 'กรุณาระบุความจุสูงสุด' })
			.int('ความจุสูงสุดต้องเป็นจำนวนเต็ม')
			.min(0, 'ความจุสูงสุดต้องไม่ติดลบ')
			// CR-252 FR-6: optional here; `refineExternalInvariants` requires it for a non-external shelter.
			.optional()
	),
	area_m2: z.coerce.number().min(0).nullish(),
	area_type: areaTypeSchema.nullish(),
	facilities: facilitiesSchema,
	common_areas: commonAreasSchema,
	utilities: utilitiesSchema,
	risk: riskSchema,
	zones: z.array(zoneSchema),
	// CR-128 — named food distribution points (staff-only, optional coords)
	food_distribution_points: z.array(foodDistributionPointSchema).optional().default([]),
	// #1352 — named parking pins (staff-only, optional coords)
	parking_points: z.array(parkingPointSchema).optional().default([]),
	admission_policy: admissionPolicySchema
		.optional()
		.default({ supported_vulnerable_groups: [], pet_policy: { policy: null, categories: [] } }),
	luggage_policy: luggagePolicySchema
		.optional()
		.default({ limitation: null, max_per_family: null, rules: [], rules_other: null }),
	parking_policy: parkingPolicySchema
		.optional()
		.default({ availability: null, supported_vehicles: [], rules: [], rules_other: null }),
	feature_flags: shelterFeatureFlagsSchema.optional().default(DEFAULT_SHELTER_FEATURE_FLAGS),
	// CR-183 FR-14: stamped by the PATCH route, never trusted from the client. Must stay
	// `.optional()` — `.nullish().default(null)` would make `.partial()` reset it on every edit.
	closed_at: z.string().datetime().nullable().optional()
});

/** CR-252 FR-4/5/6 as a Zod refinement; reapply it after `.extend()` (a refined object cannot be extended). */
export function refineExternalInvariants(
	value: ExternalInvariantInput,
	ctx: z.RefinementCtx
): void {
	for (const issue of externalInvariantIssues(value, { requireCapacity: true })) {
		ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message });
	}
	const capacity = (value as { capacity?: number | null }).capacity;
	if (typeof capacity === 'number' && capacity <= 0) {
		ctx.addIssue({ code: 'custom', path: ['capacity'], message: 'ความจุสูงสุดต้องมากกว่า 0' });
	}
}

export const shelterSchema = shelterBaseSchema.superRefine(refineExternalInvariants);
export type Shelter = z.infer<typeof shelterSchema>;

// ===== Server-side create (server auto-mints code) =====

export const createShelterSchema = shelterSchema;
export type CreateShelterInput = Shelter;

// ===== Server-side update (partial PATCH body) =====
// Cross-field invariants are not in the schema: `.partial()` still fills `.default()`s, so they would
// fire on fields the body never sent. The PATCH route checks them against the stored doc.

export const updateShelterSchema = shelterBaseSchema.partial();
export type UpdateShelterInput = z.infer<typeof updateShelterSchema>;

// ===== v2 → current migration helper =====

export interface ShelterMasterV2 {
	_id: string;
	_rev?: string;
	type: 'shelter';
	schema_v: number;
	code: string;
	name: string;
	zones?: Array<{
		code: string;
		name: string;
		capacity: number;
	}>;
	items?: unknown;
	rules?: unknown;
	sops?: unknown;
	status: string;
	capacity?: number;
	area_m2?: number | null;
	facilities?: {
		toilets_female?: number;
		toilets_male?: number;
		toilets_accessible?: number;
		showers?: number;
		water_points?: number;
		handwashing_stations?: number;
	};
	location?: { address?: string; lat?: number; lng?: number };
	contact?: { name?: string; phone?: string };
	created_at: string;
	updated_at: string;
}

/** Type guard for shelter master docs in the `registry` database. */
export function isShelterMasterDoc(d: unknown): d is ShelterMasterV2 | ShelterMaster {
	return (
		typeof d === 'object' &&
		d !== null &&
		(d as { type?: string }).type === 'shelter' &&
		typeof (d as { code?: string }).code === 'string'
	);
}

export interface ShelterMaster {
	_id: string;
	_rev?: string;
	type: 'shelter';
	schema_v: number;
	code: string;
	name: string;
	site_kind: SiteKind;
	operation_status?: OperationStatus;
	is_external?: boolean;
	external_url?: string | null;
	/** Short name for map labels (schema_v 12). */
	name_short?: string | null;
	/** The agency that runs the shelter (schema_v 12). */
	operating_org?: string | null;
	/** Access limits for delivery vehicles (schema_v 12). */
	delivery_note?: string | null;
	shelter_type?: string | null;
	floor_count?: number | null;
	project_level?: ProjectLevel | null;
	capacity?: number;
	area_m2?: number | null;
	area_type?: AreaType | string | null;
	// Structured address (CR-023 v4)
	municipality_zone?: string | null;
	community?: string | null;
	address_no?: string | null;
	village_no?: string | null;
	subdistrict?: string | null;
	district?: string | null;
	province?: string | null;
	postal_code?: string | null;
	key_personnel?: KeyPersonnel | null;
	facilities?: {
		toilets_male?: number | null;
		toilets_female?: number | null;
		toilets_accessible?: number | null;
		showers?: number | null;
		water_points?: number | null;
		handwashing_stations?: number | null;
		car_toilet_accessible?: boolean | null;
		car_toilet_supported?: number | null;
	};
	common_areas?: CommonAreas;
	utilities?: {
		power_source?: PowerSource | null;
		water_source?: WaterSource | null;
		communications?: CommunicationChannel[];
		vhf_channel?: string | null;
	};
	risk?: {
		elevation_m?: number | null;
		entrance_description?: string | null;
		constraints?: string | null;
		secondary_muster_point?: string | null;
	};
	zones?: Zone[];
	// CR-128 — named food distribution points (staff-only plane)
	food_distribution_points?: FoodDistributionPoint[];
	// #1352 — named parking pins (staff-only plane)
	parking_points?: ParkingPoint[];
	admission_policy?: AdmissionPolicy;
	luggage_policy?: LuggagePolicy;
	parking_policy?: ParkingPolicy;
	feature_flags?: ShelterFeatureFlags;
	location?: { address?: string | null; lat?: number | null; lng?: number | null };
	contact?: { name?: string | null; phone?: string | null };
	edge_url?: string | null;
	opened_at?: string;
	closed_at?: string | null;
	/** Soft delete time, ISO UTC (CR-277, schema_v 13). Absent/`null` = not deleted. BFF-only. */
	deleted_at?: string | null;
	/** `_users` name of who soft-deleted it (CR-277); cleared on restore. */
	deleted_by?: string | null;
	/** Set only on a hard-delete tombstone (CR-277 FR-14 step 5) — see `ShelterTombstone`. */
	hard_deleted_at?: string | null;
	hard_deleted_by?: string | null;
	created_at: string;
	updated_at: string;
	created_by?: string | null;
	updated_by?: string | null;
}

/** Default-fill for CR-023 v4 policy objects — used by migration + read paths. */
export const EMPTY_ADMISSION_POLICY: AdmissionPolicy = {
	supported_vulnerable_groups: [],
	pet_policy: { policy: null, categories: [] }
};
export const EMPTY_LUGGAGE_POLICY: LuggagePolicy = {
	limitation: null,
	max_per_family: null,
	rules: [],
	rules_other: null
};
export const EMPTY_PARKING_POLICY: ParkingPolicy = {
	availability: null,
	supported_vehicles: [],
	rules: [],
	rules_other: null
};

/** v3 → v4 default-fill (CR-023). Additive: fills new optional fields on read. */
function migrateV3ToV4(v3: ShelterMaster): ShelterMaster {
	return {
		...v3,
		schema_v: 4 as const,
		floor_count: v3.floor_count ?? null,
		project_level: v3.project_level ?? null,
		municipality_zone: v3.municipality_zone ?? null,
		community: v3.community ?? null,
		address_no: v3.address_no ?? null,
		village_no: v3.village_no ?? null,
		subdistrict: v3.subdistrict ?? null,
		district: v3.district ?? null,
		province: v3.province ?? null,
		postal_code: v3.postal_code ?? null,
		key_personnel: v3.key_personnel ?? null,
		facilities: {
			...v3.facilities,
			car_toilet_supported: v3.facilities?.car_toilet_supported ?? null
		},
		common_areas: {
			central_kitchen: v3.common_areas?.central_kitchen ?? null,
			helipad: v3.common_areas?.helipad ?? null,
			parking_capacity: v3.common_areas?.parking_capacity ?? null,
			sub_storage: (v3.common_areas?.sub_storage ?? []).map((s) => ({
				...s,
				area_m2: s.area_m2 ?? null
			})),
			isolation_room: v3.common_areas?.isolation_room ?? null,
			women_child_friendly_space: v3.common_areas?.women_child_friendly_space ?? null,
			logistics_area_m2: v3.common_areas?.logistics_area_m2 ?? null
		},
		risk: {
			...v3.risk,
			secondary_muster_point: v3.risk?.secondary_muster_point ?? null
		},
		zones: (v3.zones ?? []).map((z) => ({
			...z,
			area_m2: z.area_m2 ?? null,
			specifics: z.specifics ?? null
		})),
		admission_policy: v3.admission_policy ?? { ...EMPTY_ADMISSION_POLICY },
		luggage_policy: v3.luggage_policy ?? { ...EMPTY_LUGGAGE_POLICY },
		parking_policy: v3.parking_policy ?? { ...EMPTY_PARKING_POLICY },
		feature_flags: v3.feature_flags ?? { ...DEFAULT_SHELTER_FEATURE_FLAGS }
	};
}

/**
 * Current persisted shelter master schema version. Bump alongside a new
 * `migrateVxToVy` step so migration runners (`scripts/migrate-shelter.ts`) stop
 * skipping docs that are behind by less than a whole major shape change.
 */
export const SHELTER_MASTER_SCHEMA_V = 13;

/** v4 → v5 default-fill (CR-067). Old registry docs are evacuation centers. */
function migrateV4ToV5(v4: ShelterMaster): ShelterMaster {
	return {
		...v4,
		schema_v: 5 as const,
		site_kind: v4.site_kind ?? DEFAULT_SITE_KIND
	};
}

/** v5 → v6 default-fill (CR-128). Food distribution points start empty. */
function migrateV5ToV6(v5: ShelterMaster): ShelterMaster {
	return {
		...v5,
		schema_v: 6 as const,
		food_distribution_points: v5.food_distribution_points ?? []
	};
}

type LegacySubStorageItem = Omit<SubStorageItem, 'id'> & { id?: string | null };

/** True when any storage point still lacks an `id` (written before schema_v 7). */
function hasSubStorageWithoutId(master: ShelterMaster): boolean {
	const items = (master.common_areas?.sub_storage ?? []) as LegacySubStorageItem[];
	return items.some((item) => !item.id);
}

/**
 * Back-fill `sub_storage[].id` as `legacy-<index>`. Deterministic on purpose: a
 * ULID minted here would change on every read until the doc is next written, so
 * a ledger lot could reference an id that never lands on the shelter doc.
 */
function fillSubStorageIds(master: ShelterMaster): ShelterMaster {
	if (!master.common_areas) return master;
	const items = (master.common_areas.sub_storage ?? []) as LegacySubStorageItem[];
	return {
		...master,
		common_areas: {
			...master.common_areas,
			sub_storage: items.map((item, i) => ({ ...item, id: item.id || `legacy-${i}` }))
		}
	};
}

/** v6 → v7 (CR-139). Storage points get a stable `id`. */
function migrateV6ToV7(v6: ShelterMaster): ShelterMaster {
	return { ...fillSubStorageIds(v6), schema_v: 7 as const };
}

type LegacySubStorageItemPreV8 = {
	id?: string | null;
	name: string;
	type?: SubStorageType;
	types?: SubStorageType[];
	area_m2?: number | null;
};

/** True when any storage point still carries the pre-schema_v-8 single `type`. */
function hasLegacySubStorageType(master: ShelterMaster): boolean {
	const items = (master.common_areas?.sub_storage ?? []) as unknown as LegacySubStorageItemPreV8[];
	return items.some((item) => !Array.isArray(item.types) && item.type != null);
}

/**
 * Convert `sub_storage[].type` → `.types` (CR-199). Deterministic: a lone
 * `type` becomes `types: [type]`, matching the Zod preprocess read path in
 * `subStorageItemSchema` so the migration runner and the normal read path agree.
 */
function migrateSubStorageTypes(master: ShelterMaster): ShelterMaster {
	if (!master.common_areas) return master;
	const items = (master.common_areas.sub_storage ?? []) as unknown as LegacySubStorageItemPreV8[];
	return {
		...master,
		common_areas: {
			...master.common_areas,
			sub_storage: items.map(({ type, types, ...rest }) => ({
				...rest,
				types: types ?? (type ? [type] : [])
			})) as SubStorageItem[]
		}
	};
}

/**
 * v7 → v8 (CR-199). Storage points move from single `type` to
 * `types[]`. Stamps its own number: stamping the current constant would let a v7 doc skip
 * `migrateV8ToV9`.
 */
function migrateV7ToV8(v7: ShelterMaster): ShelterMaster {
	return { ...migrateSubStorageTypes(v7), schema_v: 8 as const };
}

type SubStoragePreV9 = Partial<
	Pick<SubStorageItem, 'accepts_donations' | 'lat' | 'lng' | 'location_note'>
>;

/** True when any storage point lacks one of the CR-205 keys (judged by key, not `schema_v`). */
function hasSubStorageWithoutDropOffKeys(master: ShelterMaster): boolean {
	const items = (master.common_areas?.sub_storage ?? []) as SubStoragePreV9[];
	return items.some(
		(item) =>
			item.accepts_donations === undefined ||
			item.lat === undefined ||
			item.lng === undefined ||
			item.location_note === undefined
	);
}

function fillSubStorageDropOff(master: ShelterMaster): ShelterMaster {
	if (!master.common_areas) return master;
	const items = (master.common_areas.sub_storage ?? []) as SubStoragePreV9[];
	return {
		...master,
		common_areas: {
			...master.common_areas,
			sub_storage: items.map((item) => ({
				...item,
				accepts_donations: item.accepts_donations ?? false,
				lat: item.lat ?? null,
				lng: item.lng ?? null,
				location_note: item.location_note ?? null
			})) as SubStorageItem[]
		}
	};
}

/**
 * v8 → v9 (CR-205). Storage drop-off fields are filled by `normalizeCurrent` at the end of the
 * chain. Stamps its own number so a v8 doc cannot skip `migrateV9ToV10`.
 */
function migrateV8ToV9(v8: ShelterMaster): ShelterMaster {
	return { ...v8, schema_v: 9 };
}

/**
 * v9 → v10 (CR-252 owns v10). Only stamps its own number so a v9 doc cannot skip it; when CR-252
 * merges its field work belongs here and this stub is replaced.
 */
export function migrateV9ToV10(v9: ShelterMaster): ShelterMaster {
	return { ...v9, schema_v: 10 };
}

/**
 * v10 → v11 (CR-253). Parking points start empty (filled by `normalizeCurrent` at the end of the
 * chain); additive, no backfill script. Stamps its own number so a v10 doc cannot skip
 * `migrateV11ToV12`.
 */
export function migrateV10ToV11(v10: ShelterMaster): ShelterMaster {
	return { ...v10, schema_v: 11 };
}

/**
 * v11 → v12. `name_short` / `operating_org` / `delivery_note` are optional and stay absent until
 * set, so this only stamps. Stamps its own number so a v11 doc cannot skip `migrateV12ToV13`.
 */
export function migrateV11ToV12(v11: ShelterMaster): ShelterMaster {
	return { ...v11, schema_v: 12 };
}

/**
 * v12 → v13 (CR-277). `deleted_at` / `deleted_by` are absent until a soft delete (absent = not
 * deleted), so this only stamps — no backfill. Tail of the chain: runs the default-fills of the
 * current version.
 */
export function migrateV12ToV13(v12: ShelterMaster): ShelterMaster {
	return normalizeCurrent({ ...v12, schema_v: 13 });
}

/** Tail of the chain: v7 → v8 → v9 → v10 → v11 → v12 → v13. */
function migrateV7ToCurrent(v7: ShelterMaster): ShelterMaster {
	return migrateV12ToV13(
		migrateV11ToV12(migrateV10ToV11(migrateV9ToV10(migrateV8ToV9(migrateV7ToV8(v7)))))
	);
}

/**
 * Normalize a doc already stamped at (or past) the current version. Additive
 * fields can be missing when a doc was written before the field existed but
 * stamped current by a partial migration, so re-apply the default-fills here.
 *
 * Identity-preserving: returns the same object when nothing is missing, so
 * callers can use `===` to mean "nothing to write" (see `updateMaster`).
 */
function normalizeCurrent(master: ShelterMaster): ShelterMaster {
	const hasSiteKind = 'site_kind' in master && !!master.site_kind;
	const missingSubStorageId = hasSubStorageWithoutId(master);
	const legacySubStorageType = hasLegacySubStorageType(master);
	const missingDropOffKeys = hasSubStorageWithoutDropOffKeys(master);
	if (
		hasSiteKind &&
		Array.isArray(master.food_distribution_points) &&
		Array.isArray(master.parking_points) &&
		master.parking_points.every((p) => Array.isArray(p.vehicles)) &&
		!missingSubStorageId &&
		!legacySubStorageType &&
		!missingDropOffKeys
	) {
		return master;
	}
	let filled = missingSubStorageId ? fillSubStorageIds(master) : master;
	filled = legacySubStorageType ? migrateSubStorageTypes(filled) : filled;
	filled = missingDropOffKeys ? fillSubStorageDropOff(filled) : filled;
	return {
		...filled,
		site_kind: filled.site_kind ?? DEFAULT_SITE_KIND,
		food_distribution_points: filled.food_distribution_points ?? [],
		parking_points: (filled.parking_points ?? []).map((p) =>
			Array.isArray(p.vehicles) ? p : { ...p, vehicles: [] }
		)
	};
}

/** Idempotent v2 → current migration. Safe to call multiple times. */
export function migrateShelterV2ToCurrent(master: ShelterMasterV2 | ShelterMaster): ShelterMaster {
	if (master.schema_v >= SHELTER_MASTER_SCHEMA_V) {
		return normalizeCurrent(master as ShelterMaster);
	}
	if (master.schema_v === 12) return migrateV12ToV13(master as unknown as ShelterMaster);
	if (master.schema_v === 11)
		return migrateV12ToV13(migrateV11ToV12(master as unknown as ShelterMaster));
	if (master.schema_v === 10)
		return migrateV12ToV13(migrateV11ToV12(migrateV10ToV11(master as unknown as ShelterMaster)));
	if (master.schema_v === 9)
		return migrateV12ToV13(
			migrateV11ToV12(migrateV10ToV11(migrateV9ToV10(master as unknown as ShelterMaster)))
		);
	if (master.schema_v === 8)
		return migrateV12ToV13(
			migrateV11ToV12(
				migrateV10ToV11(migrateV9ToV10(migrateV8ToV9(master as unknown as ShelterMaster)))
			)
		);
	if (master.schema_v === 7) return migrateV7ToCurrent(master as unknown as ShelterMaster);
	if (master.schema_v === 6)
		return migrateV7ToCurrent(migrateV6ToV7(master as unknown as ShelterMaster));
	if (master.schema_v === 5)
		return migrateV7ToCurrent(migrateV6ToV7(migrateV5ToV6(master as unknown as ShelterMaster)));
	if (master.schema_v === 4)
		return migrateV7ToCurrent(
			migrateV6ToV7(migrateV5ToV6(migrateV4ToV5(master as unknown as ShelterMaster)))
		);
	if (master.schema_v === 3)
		return migrateV7ToCurrent(
			migrateV6ToV7(migrateV5ToV6(migrateV4ToV5(migrateV3ToV4(master as unknown as ShelterMaster))))
		);
	const v2 = master as ShelterMasterV2;
	// Backfill shelter capacity: v2 stored capacity at the top level but v3 zones
	// are the source of truth, so sum zone capacity (>= 0) and fall back to 100
	// when there are no zones (a single empty shelter shouldn't display 0).
	const zoneSum = (v2.zones ?? []).reduce(
		(sum, z) => sum + (Number.isFinite(z.capacity) ? z.capacity : 0),
		0
	);
	const backfilledCapacity =
		typeof v2.capacity === 'number' && v2.capacity > 0 ? v2.capacity : zoneSum > 0 ? zoneSum : 100;
	const v3 = {
		...v2,
		schema_v: 3 as const,
		operation_status:
			v2.status === 'open' ? ('active' as OperationStatus) : (v2.status as OperationStatus),
		shelter_type: null,
		floor_count: null,
		area_type: null,
		capacity: backfilledCapacity,
		facilities: {
			toilets_male: v2.facilities?.toilets_male ?? null,
			toilets_female: v2.facilities?.toilets_female ?? null,
			toilets_accessible: v2.facilities?.toilets_accessible ?? null,
			showers: v2.facilities?.showers ?? null,
			water_points: v2.facilities?.water_points ?? null,
			handwashing_stations: v2.facilities?.handwashing_stations ?? null,
			car_toilet_accessible: null
		},
		common_areas: {
			central_kitchen: null,
			helipad: null,
			parking_capacity: null,
			sub_storage: []
		},
		utilities: {
			power_source: null,
			water_source: null,
			communications: [],
			vhf_channel: null
		},
		risk: {
			elevation_m: null,
			entrance_description: null,
			constraints: null
		},
		zones: (v2.zones ?? []).map((z) => ({
			...z,
			type: 'general' as ZoneType,
			status: 'active' as ZoneStatus,
			closed_at: null,
			closed_by: null,
			reopened_at: null,
			reopened_by: null,
			reason: null
		}))
	};
	// v2-only fields are not part of v3 — drop them rather than carry dead data.
	delete (v3 as Record<string, unknown>).status;
	delete (v3 as Record<string, unknown>).items;
	delete (v3 as Record<string, unknown>).rules;
	delete (v3 as Record<string, unknown>).sops;
	// Chain v2→v3→…→v12 so a v2 doc lands on the current shape in one call.
	return migrateV7ToCurrent(
		migrateV6ToV7(migrateV5ToV6(migrateV4ToV5(migrateV3ToV4(v3 as unknown as ShelterMaster))))
	);
}
