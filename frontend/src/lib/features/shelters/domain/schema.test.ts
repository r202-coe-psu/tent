import { describe, it, expect } from 'vitest';
import {
	shelterBaseSchema,
	shelterSchema,
	createShelterSchema,
	updateShelterSchema,
	zoneSchema,
	facilitiesSchema,
	commonAreasSchema,
	utilitiesSchema,
	utilitiesBaseSchema,
	riskSchema,
	subStorageItemSchema,
	foodDistributionPointSchema,
	migrateShelterV2ToCurrent,
	isShelterBookable,
	isShelterCancelled,
	isShelterDeleted,
	isShelterTombstone,
	migrateV12ToV13,
	isShelterPublicVisible,
	isShelterAcceptingReferrals,
	shelterFeatureFlagsSchema,
	DEFAULT_SHELTER_FEATURE_FLAGS,
	operationStatusSchema,
	isExternalShelter,
	withoutExternalShelters,
	externalInvariantIssues,
	externalUrlSchema,
	UNKNOWN_STATUS_LABEL,
	validateSiteKindChange,
	DEFAULT_SITE_KIND,
	SHELTER_MASTER_SCHEMA_V,
	parkingPointSchema,
	effectiveParkingVehicles,
	type ShelterMaster,
	type ShelterMasterV2
} from './schema';

// ===== Test fixtures =====

const validShelterInput = {
	name: 'โรงเรียนบ้านค่าย',
	site_kind: 'evacuation_center' as const,
	operation_status: 'standby' as const,
	capacity: 150,
	facilities: {},
	common_areas: {},
	utilities: {},
	risk: {},
	zones: []
};

const NO_DROP_OFF = { accepts_donations: false, lat: null, lng: null, location_note: null };

describe('shelterSchema', () => {
	it('accepts minimal valid shelter', () => {
		const s = shelterSchema.parse(validShelterInput);
		expect(s.name).toBe('โรงเรียนบ้านค่าย');
		expect(s.site_kind).toBe('evacuation_center');
		expect(s.operation_status).toBe('standby');
		expect(s.capacity).toBe(150);
		expect(s.facilities).toEqual({});
		expect(s.common_areas).toEqual({ sub_storage: [] });
		expect(s.utilities).toEqual({ communications: [], vhf_channel: null });
		expect(s.risk).toEqual({});
		expect(s.zones).toEqual([]);
		// CR-128 — omitted food points default to an empty array.
		expect(s.food_distribution_points).toEqual([]);
	});

	it('supports feature_flags with enable_medical_screening defaulting to false', () => {
		const s = shelterSchema.parse(validShelterInput);
		expect(s.feature_flags).toBeDefined();
		expect(s.feature_flags?.kiosk_phone_check_in_enabled).toBe(false);
		expect(s.feature_flags?.enable_medical_screening).toBe(false);
		expect(s.feature_flags?.accepts_pre_registration).toBe(false);

		const withScreening = shelterSchema.parse({
			...validShelterInput,
			feature_flags: { enable_medical_screening: true }
		});
		expect(withScreening.feature_flags?.enable_medical_screening).toBe(true);
		// Partial feature_flags must not wipe sibling defaults (e.g. public_donations_enabled).
		expect(withScreening.feature_flags?.public_donations_enabled).toBe(true);
		expect(withScreening.feature_flags?.allow_pets).toBe(false);
		expect(withScreening.feature_flags?.accepts_pre_registration).toBe(false);
		expect(withScreening.feature_flags?.kiosk_phone_check_in_enabled).toBe(false);
		expect(withScreening.feature_flags?.kiosk_walk_in_registration_enabled).toBe(false);
	});

	it('defaults kiosk flags off for old shelter feature flags and accepts true', () => {
		const oldFlags = shelterSchema.parse({
			...validShelterInput,
			feature_flags: {
				allow_pets: false,
				allow_vehicles: false,
				allow_assets: false,
				public_donations_enabled: true,
				enable_medical_screening: false,
				accepts_pre_registration: false
			}
		});
		const enabled = shelterSchema.parse({
			...validShelterInput,
			feature_flags: { kiosk_phone_check_in_enabled: true }
		});

		expect(oldFlags.feature_flags?.kiosk_phone_check_in_enabled).toBe(false);
		expect(enabled.feature_flags?.kiosk_phone_check_in_enabled).toBe(true);
		expect(enabled.feature_flags?.kiosk_walk_in_registration_enabled).toBe(false);
		const walkInEnabled = shelterSchema.parse({
			...validShelterInput,
			feature_flags: { kiosk_walk_in_registration_enabled: true }
		});
		expect(walkInEnabled.feature_flags?.kiosk_walk_in_registration_enabled).toBe(true);
	});

	it('defaults kiosk_thaid_check_in_enabled to false for docs lacking the key and accepts true', () => {
		const oldFlags = shelterSchema.parse({
			...validShelterInput,
			feature_flags: { kiosk_phone_check_in_enabled: true }
		});
		const enabled = shelterSchema.parse({
			...validShelterInput,
			feature_flags: { kiosk_thaid_check_in_enabled: true }
		});

		expect(oldFlags.feature_flags?.kiosk_thaid_check_in_enabled).toBe(false);
		expect(enabled.feature_flags?.kiosk_thaid_check_in_enabled).toBe(true);
	});

	it('preserves sibling feature_flags when enable_medical_screening is toggled in a full object', () => {
		const parsed = shelterSchema.parse({
			...validShelterInput,
			feature_flags: {
				allow_pets: true,
				allow_vehicles: true,
				allow_assets: false,
				public_donations_enabled: false,
				enable_medical_screening: true,
				accepts_pre_registration: true,
				kiosk_phone_check_in_enabled: false,
				kiosk_thaid_check_in_enabled: false,
				kiosk_walk_in_registration_enabled: false
			}
		});
		expect(parsed.feature_flags).toEqual({
			allow_pets: true,
			allow_vehicles: true,
			allow_assets: false,
			public_donations_enabled: false,
			enable_medical_screening: true,
			accepts_pre_registration: true,
			kiosk_phone_check_in_enabled: false,
			kiosk_thaid_check_in_enabled: false,
			kiosk_walk_in_registration_enabled: false,
			public_visible: true,
			accepts_referrals: true
		});
	});

	it('requires site_kind for new shelter input', () => {
		const result = shelterSchema.safeParse({ ...validShelterInput, site_kind: undefined });
		expect(result.success).toBe(false);
	});

	it('accepts any well-formed master code and rejects malformed site kinds', () => {
		for (const site_kind of ['host_house', 'field_hospital']) {
			expect(shelterSchema.parse({ ...validShelterInput, site_kind }).site_kind).toBe(site_kind);
		}
		for (const site_kind of ['', 'Host House', 'host-house', 'ศูนย์พักพิง']) {
			expect(() => shelterSchema.parse({ ...validShelterInput, site_kind })).toThrow();
		}
	});

	it('asks to pick a site kind, once, when it is empty', () => {
		const result = shelterSchema.safeParse({ ...validShelterInput, site_kind: '' });
		expect(result.success).toBe(false);
		const messages = result.error?.issues
			.filter((i) => i.path[0] === 'site_kind')
			.map((i) => i.message);
		expect(messages).toEqual(['กรุณาเลือกประเภทศูนย์']);
	});

	it('rejects empty name', () => {
		expect(() => shelterSchema.parse({ ...validShelterInput, name: '  ' })).toThrow();
	});

	it('rejects missing capacity with a Thai message', () => {
		const result = shelterSchema.safeParse({ ...validShelterInput, capacity: undefined });
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.some((i) => i.path.includes('capacity'))).toBe(true);
			expect(result.error.issues.find((i) => i.path.includes('capacity'))?.message).toMatch(
				/ความจุ|กรุณาระบุ/
			);
		}
	});

	it('rejects capacity of 0 on create/import, where zones are never all closed', () => {
		expect(() => shelterSchema.parse({ ...validShelterInput, capacity: 0 })).toThrow();
	});

	it('lets the base schema carry capacity 0 (every zone closed)', () => {
		expect(shelterBaseSchema.parse({ ...validShelterInput, capacity: 0 }).capacity).toBe(0);
	});

	it('rejects negative capacity', () => {
		expect(() => shelterSchema.parse({ ...validShelterInput, capacity: -1 })).toThrow();
	});

	it('coerces capacity from string', () => {
		const s = shelterSchema.parse({ ...validShelterInput, capacity: '200' });
		expect(s.capacity).toBe(200);
	});

	it('rejects invalid operation_status', () => {
		expect(() =>
			shelterSchema.parse({ ...validShelterInput, operation_status: 'invalid' })
		).toThrow();
	});

	it('accepts all 4 operation_status values', () => {
		const statuses = ['standby', 'active', 'full_capacity', 'closed'] as const;
		for (const op of statuses) {
			const s = shelterSchema.parse({ ...validShelterInput, operation_status: op });
			expect(s.operation_status).toBe(op);
		}
	});

	it('accepts lat within range', () => {
		const s = shelterSchema.parse({
			...validShelterInput,
			location: { address: 'test', lat: 7.5, lng: 100.5 }
		});
		expect(s.location?.lat).toBe(7.5);
	});

	it('rejects lat > 90', () => {
		expect(() => shelterSchema.parse({ ...validShelterInput, location: { lat: 91 } })).toThrow();
	});

	it('rejects lat < -90', () => {
		expect(() => shelterSchema.parse({ ...validShelterInput, location: { lat: -91 } })).toThrow();
	});

	it('rejects lng > 180', () => {
		expect(() => shelterSchema.parse({ ...validShelterInput, location: { lng: 181 } })).toThrow();
	});
});

describe('zoneSchema', () => {
	it('accepts minimal zone', () => {
		const z = zoneSchema.parse({ code: 'Z1', name: 'โซน A', capacity: 50 });
		expect(z.type).toBe('general');
		expect(z.status).toBe('active');
		expect(z.closed_at).toBeNull();
		expect(z.closed_by).toBeNull();
		expect(z.reopened_at).toBeNull();
		expect(z.reopened_by).toBeNull();
		expect(z.reason).toBeNull();
	});

	it('rejects empty code', () => {
		expect(() => zoneSchema.parse({ code: '', name: 'X', capacity: 1 })).toThrow();
	});

	it('rejects zero capacity', () => {
		expect(() => zoneSchema.parse({ code: 'Z1', name: 'X', capacity: 0 })).toThrow();
	});

	it('accepts all 6 zone types', () => {
		const types = ['general', 'male', 'female', 'vulnerable', 'pet', 'quarantine'] as const;
		for (const t of types) {
			const z = zoneSchema.parse({ code: 'Z1', name: 'X', capacity: 10, type: t });
			expect(z.type).toBe(t);
		}
	});

	it('rejects invalid closed_at (not a datetime)', () => {
		expect(() =>
			zoneSchema.parse({ code: 'Z1', name: 'X', capacity: 1, closed_at: 'not-a-date' })
		).toThrow();
	});
});

describe('facilitiesSchema', () => {
	it('accepts empty object', () => {
		expect(facilitiesSchema.parse({})).toEqual({});
	});
	it('accepts full facilities', () => {
		const f = facilitiesSchema.parse({
			toilets_male: 10,
			toilets_female: 15,
			toilets_accessible: 2,
			showers: 8,
			water_points: 3,
			handwashing_stations: 6,
			car_toilet_accessible: true
		});
		expect(f.car_toilet_accessible).toBe(true);
	});
	it('rejects negative toilet count', () => {
		expect(() => facilitiesSchema.parse({ toilets_male: -1 })).toThrow();
	});
});

describe('commonAreasSchema', () => {
	it('accepts empty object and defaults sub_storage to []', () => {
		const c = commonAreasSchema.parse({});
		expect(c.sub_storage).toEqual([]);
	});

	it('rejects empty sub_storage name', () => {
		expect(() =>
			commonAreasSchema.parse({ sub_storage: [{ id: 's1', name: '', types: ['general'] }] })
		).toThrow();
	});

	it('accepts sub_storage items (CR-199 types[])', () => {
		const c = commonAreasSchema.parse({
			sub_storage: [{ id: 's1', name: 'อาหารแห้ง', types: ['food_dry', 'drinking_water'] }]
		});
		expect(c.sub_storage?.[0]?.types).toEqual(['food_dry', 'drinking_water']);
	});

	it('accepts legacy single `type` and migrates it to `types` (CR-199 read-time fallback)', () => {
		const c = commonAreasSchema.parse({
			sub_storage: [{ id: 's1', name: 'อาหารแห้ง', type: 'food_dry' }]
		});
		expect(c.sub_storage?.[0]?.types).toEqual(['food_dry']);
		expect((c.sub_storage?.[0] as Record<string, unknown>).type).toBeUndefined();
	});
});

describe('subStorageItemSchema', () => {
	it('rejects empty name', () => {
		expect(() => subStorageItemSchema.parse({ id: 's1', name: '', types: ['general'] })).toThrow();
	});

	it('requires a non-empty id (schema_v 7 — ledger lots reference it)', () => {
		expect(() => subStorageItemSchema.parse({ name: 'คลังยา', types: ['general'] })).toThrow();
		expect(() =>
			subStorageItemSchema.parse({ id: '  ', name: 'คลังยา', types: ['general'] })
		).toThrow();
		expect(subStorageItemSchema.parse({ id: 's1', name: 'คลังยา', types: ['general'] }).id).toBe(
			's1'
		);
	});

	it('requires at least one type (CR-199)', () => {
		expect(() => subStorageItemSchema.parse({ id: 's1', name: 'คลังยา', types: [] })).toThrow();
	});

	it('accepts multiple types per storage point (CR-199)', () => {
		const parsed = subStorageItemSchema.parse({
			id: 's1',
			name: 'ห้องเก็บของกลาง',
			types: ['food_dry', 'drinking_water', 'medical_supplies']
		});
		expect(parsed.types).toEqual(['food_dry', 'drinking_water', 'medical_supplies']);
	});

	it('migrates a legacy single `type` to `types: [type]`', () => {
		const parsed = subStorageItemSchema.parse({
			id: 's1',
			name: 'คลังยา',
			type: 'medical_supplies'
		});
		expect(parsed.types).toEqual(['medical_supplies']);
	});
});

// ===== CR-128 — food distribution points =====

describe('CR-128 foodDistributionPointSchema', () => {
	it('accepts a full point with lat/lng', () => {
		const p = foodDistributionPointSchema.parse({
			id: 'p1',
			name: 'จุดแจกหน้าศาลา',
			note: 'แจกข้าวกล่อง',
			lat: 7.5,
			lng: 100.5
		});
		expect(p.lat).toBe(7.5);
		expect(p.lng).toBe(100.5);
		expect(p.note).toBe('แจกข้าวกล่อง');
	});

	it('allows omitting note/lat/lng', () => {
		const p = foodDistributionPointSchema.parse({ id: 'p1', name: 'จุด A' });
		expect(p.note).toBeUndefined();
		expect(p.lat).toBeUndefined();
		expect(p.lng).toBeUndefined();
	});

	it('rejects empty / whitespace-only name', () => {
		expect(() => foodDistributionPointSchema.parse({ id: 'p1', name: '' })).toThrow();
		expect(() => foodDistributionPointSchema.parse({ id: 'p1', name: '   ' })).toThrow();
	});

	it('rejects empty id', () => {
		expect(() => foodDistributionPointSchema.parse({ id: '', name: 'จุด A' })).toThrow();
	});

	it('rejects out-of-range lat/lng', () => {
		expect(() => foodDistributionPointSchema.parse({ id: 'p1', name: 'A', lat: 91 })).toThrow();
		expect(() => foodDistributionPointSchema.parse({ id: 'p1', name: 'A', lat: -91 })).toThrow();
		expect(() => foodDistributionPointSchema.parse({ id: 'p1', name: 'A', lng: 181 })).toThrow();
		expect(() => foodDistributionPointSchema.parse({ id: 'p1', name: 'A', lng: -181 })).toThrow();
	});

	it('coerces lat/lng from strings (numeric inputs)', () => {
		const p = foodDistributionPointSchema.parse({ id: 'p1', name: 'A', lat: '7.5', lng: '100' });
		expect(p.lat).toBe(7.5);
		expect(p.lng).toBe(100);
	});
});

describe('CR-128 shelterSchema food_distribution_points', () => {
	it('defaults to [] when omitted', () => {
		expect(shelterSchema.parse(validShelterInput).food_distribution_points).toEqual([]);
	});

	it('accepts a list of points', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			food_distribution_points: [
				{ id: 'p1', name: 'จุด A', note: null, lat: null, lng: null },
				{ id: 'p2', name: 'จุด B', lat: 7.5, lng: 100.5 }
			]
		});
		expect(r.food_distribution_points).toHaveLength(2);
		expect(r.food_distribution_points[1].lat).toBe(7.5);
	});

	it('rejects a point with an empty name', () => {
		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				food_distribution_points: [{ id: 'p1', name: '  ' }]
			})
		).toThrow();
	});
});

describe('utilitiesSchema', () => {
	it('accepts empty utilities', () => {
		expect(utilitiesSchema.parse({})).toEqual({ communications: [], vhf_channel: null });
	});

	it('rejects vhf_channel without vhf_radio in communications', () => {
		expect(() =>
			utilitiesSchema.parse({ communications: ['cellular'], vhf_channel: 'CH-16' })
		).toThrow();
	});

	it('accepts vhf_channel when vhf_radio is in communications', () => {
		const u = utilitiesSchema.parse({
			communications: ['vhf_radio'],
			vhf_channel: 'CH-16'
		});
		expect(u.vhf_channel).toBe('CH-16');
	});

	it('accepts empty vhf_channel', () => {
		const u = utilitiesSchema.parse({ communications: ['cellular'] });
		expect(u.vhf_channel).toBeNull();
	});

	it('utilitiesBaseSchema has no refinement', () => {
		expect(() =>
			utilitiesBaseSchema.parse({ communications: ['cellular'], vhf_channel: 'CH-16' })
		).not.toThrow();
	});
});

describe('riskSchema', () => {
	it('accepts empty object', () => {
		expect(riskSchema.parse({})).toEqual({});
	});
	it('rejects negative elevation', () => {
		expect(() => riskSchema.parse({ elevation_m: -10 })).toThrow();
	});
});

describe('createShelterSchema / updateShelterSchema', () => {
	it('createShelterSchema accepts full shelter', () => {
		const s = createShelterSchema.parse({
			...validShelterInput,
			shelter_type: 'โรงเรียน',
			area_m2: 1200,
			facilities: {
				toilets_male: 10,
				toilets_female: 15,
				toilets_accessible: 2,
				showers: 8,
				car_toilet_accessible: true
			},
			common_areas: {
				central_kitchen: true,
				helipad: false,
				parking_capacity: 30,
				sub_storage: [{ id: 's1', name: 'อาหารแห้ง', types: ['food_dry'] }]
			},
			zones: [{ code: 'Z1', name: 'โซน A', capacity: 100, type: 'general' }]
		});
		expect(s.zones).toHaveLength(1);
	});

	it('updateShelterSchema allows partial input', () => {
		const u = updateShelterSchema.parse({ name: 'new name' });
		expect(u.name).toBe('new name');
		expect(u.capacity).toBeUndefined();
	});

	it('accepts and validates floor_count in shelterSchema', () => {
		const parsed = shelterSchema.parse({
			...validShelterInput,
			floor_count: 2
		});
		expect(parsed.floor_count).toBe(2);

		const parsedNull = shelterSchema.parse({
			...validShelterInput,
			floor_count: null
		});
		expect(parsedNull.floor_count).toBeNull();

		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				floor_count: 0
			})
		).toThrow('จำนวนชั้นต้องอย่างน้อย 1 ชั้น');

		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				floor_count: 2.5
			})
		).toThrow('จำนวนชั้นต้องเป็นจำนวนเต็ม');
	});
});

describe('migrateShelterV2ToCurrent', () => {
	const v2Master: ShelterMasterV2 = {
		_id: 'shelter:test',
		_rev: '1-abc',
		type: 'shelter',
		schema_v: 2,
		code: 'SH001',
		name: 'Test',
		status: 'open',
		zones: [{ code: 'Z1', name: 'Zone 1', capacity: 50 }],
		area_m2: 1200,
		facilities: {
			toilets_female: 10,
			toilets_male: 10,
			toilets_accessible: 2,
			showers: 8,
			water_points: 3,
			handwashing_stations: 6
		},
		location: { address: 'test addr', lat: 7, lng: 100 },
		contact: { name: 'Admin', phone: '0812345678' },
		created_at: '2024-01-01T00:00:00Z',
		updated_at: '2024-01-01T00:00:00Z'
	};

	it('migrates status open → operation_status active', () => {
		const migrated = migrateShelterV2ToCurrent(v2Master);
		expect(migrated.operation_status).toBe('active');
		expect(migrated.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(migrated.site_kind).toBe('evacuation_center');
	});

	it('migrates status closed → operation_status closed', () => {
		const migrated = migrateShelterV2ToCurrent({ ...v2Master, status: 'closed' });
		expect(migrated.operation_status).toBe('closed');
	});

	it('preserves facilities (but adds car_toilet_accessible=null)', () => {
		const migrated = migrateShelterV2ToCurrent(v2Master);
		expect(migrated.facilities?.toilets_male).toBe(10);
		expect(migrated.facilities?.car_toilet_accessible).toBeNull();
	});

	it('adds new fields with safe defaults', () => {
		const migrated = migrateShelterV2ToCurrent(v2Master);
		expect(migrated.shelter_type).toBeNull();
		expect(migrated.floor_count).toBeNull();
		expect(migrated.area_type).toBeNull();
		expect(migrated.facilities?.car_toilet_accessible).toBeNull();
		expect(migrated.common_areas?.sub_storage).toEqual([]);
		expect(migrated.utilities?.communications).toEqual([]);
		expect(migrated.risk?.elevation_m).toBeNull();
	});

	it('expands zones with type/status/closed metadata', () => {
		const migrated = migrateShelterV2ToCurrent(v2Master);
		const z = migrated.zones?.[0];
		expect(z?.type).toBe('general');
		expect(z?.status).toBe('active');
		expect(z?.closed_at).toBeNull();
		expect(z?.closed_by).toBeNull();
		expect(z?.reopened_at).toBeNull();
		expect(z?.reopened_by).toBeNull();
		expect(z?.reason).toBeNull();
	});

	it('backfills capacity from v2 top-level when present', () => {
		const migrated = migrateShelterV2ToCurrent({ ...v2Master, capacity: 250 });
		expect(migrated.capacity).toBe(250);
	});

	it('backfills capacity from sum of zones when v2 top-level missing or zero', () => {
		const without = migrateShelterV2ToCurrent({ ...v2Master, capacity: undefined });
		// 50 (single zone)
		expect(without.capacity).toBe(50);
		const zero = migrateShelterV2ToCurrent({ ...v2Master, capacity: 0 });
		expect(zero.capacity).toBe(50);
		const multi = migrateShelterV2ToCurrent({
			...v2Master,
			capacity: undefined,
			zones: [
				{ code: 'Z1', name: 'A', capacity: 30 },
				{ code: 'Z2', name: 'B', capacity: 70 }
			]
		});
		expect(multi.capacity).toBe(100);
	});

	it('falls back to 100 capacity when no zones and no v2 capacity', () => {
		const noZones = migrateShelterV2ToCurrent({ ...v2Master, zones: [], capacity: undefined });
		expect(noZones.capacity).toBe(100);
	});

	it('drops v2-only fields (status, items, rules, sops)', () => {
		const migrated = migrateShelterV2ToCurrent({
			...v2Master,
			items: [] as never,
			rules: [] as never,
			sops: [] as never
		});
		expect((migrated as unknown as Record<string, unknown>).status).toBeUndefined();
		expect((migrated as unknown as Record<string, unknown>).items).toBeUndefined();
		expect((migrated as unknown as Record<string, unknown>).rules).toBeUndefined();
		expect((migrated as unknown as Record<string, unknown>).sops).toBeUndefined();
	});

	it('is idempotent — calling twice on v2 produces same result', () => {
		const first = migrateShelterV2ToCurrent(v2Master);
		const second = migrateShelterV2ToCurrent(first);
		expect(second.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(second.operation_status).toBe(first.operation_status);
	});

	it('is idempotent — calling on current version returns as-is', () => {
		const current = migrateShelterV2ToCurrent(v2Master);
		const again = migrateShelterV2ToCurrent(current);
		expect(again).toBe(current);
	});
});

// ===== CR-023 v4 / Addendum A (v4.1) =====

describe('CR-023 v4 — section 1/2 enums & fields', () => {
	it('accepts area_type + project_level enums', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			area_type: 'indoor',
			project_level: 'lao'
		});
		expect(r.area_type).toBe('indoor');
		expect(r.project_level).toBe('lao');
	});

	it('rejects area_type / project_level outside enum', () => {
		expect(() => shelterSchema.parse({ ...validShelterInput, area_type: 'castle' })).toThrow();
		expect(() => shelterSchema.parse({ ...validShelterInput, project_level: 'galaxy' })).toThrow();
	});

	it('accepts structured address + key personnel', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			municipality_zone: 'MZ1',
			community: 'C1',
			address_no: '99/1',
			postal_code: '90110',
			key_personnel: { eoc_liaison: { name: 'A', phone: '08' } }
		});
		expect(r.municipality_zone).toBe('MZ1');
		expect(r.key_personnel?.eoc_liaison?.name).toBe('A');
	});
});

describe('CR-023 — empty submit fills policy defaults', () => {
	it('defaults admission/luggage/parking policies when omitted', () => {
		const r = shelterSchema.parse(validShelterInput);
		expect(r.admission_policy).toEqual({
			supported_vulnerable_groups: [],
			pet_policy: { policy: null, categories: [] }
		});
		expect(r.luggage_policy).toEqual({
			limitation: null,
			max_per_family: null,
			rules: [],
			rules_other: null
		});
		expect(r.parking_policy).toEqual({
			availability: null,
			supported_vehicles: [],
			rules: [],
			rules_other: null
		});
	});

	it('hard-migrates admission_policy legacy VG codes elderly/disabled', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			admission_policy: {
				supported_vulnerable_groups: ['elderly', 'disabled', 'pregnant'],
				pet_policy: { policy: null, categories: [] }
			}
		});
		expect(r.admission_policy.supported_vulnerable_groups).toEqual([
			'elderly_dependent',
			'disability_other',
			'pregnant'
		]);
	});
});

describe('CR-023 Addendum A — section 6 nested pet policy', () => {
	it('accepts conditional policy with categories + conditions + other', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			admission_policy: {
				supported_vulnerable_groups: ['V1', 'V2'],
				pet_policy: {
					policy: 'conditional',
					categories: [
						{
							category: 'small_general',
							conditions: ['vaccine_book', 'caged_or_leashed'],
							other: 'x'
						},
						{ category: 'livestock', conditions: [], other: null }
					]
				}
			}
		});
		expect(r.admission_policy.pet_policy.policy).toBe('conditional');
		expect(r.admission_policy.pet_policy.categories).toHaveLength(2);
		expect(r.admission_policy.supported_vulnerable_groups).toEqual(['V1', 'V2']);
	});

	it('rejects pet category / condition outside whitelist', () => {
		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				admission_policy: {
					pet_policy: { policy: 'conditional', categories: [{ category: 'dragon' }] }
				}
			})
		).toThrow();
		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				admission_policy: {
					pet_policy: {
						policy: 'conditional',
						categories: [{ category: 'small_general', conditions: ['must_be_cute'] }]
					}
				}
			})
		).toThrow();
	});

	it('rejects a condition from another category (per-category whitelist, D-A2 revised)', () => {
		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				admission_policy: {
					pet_policy: {
						policy: 'conditional',
						// muzzle_and_leash is a large_dog condition, not valid for small_general.
						categories: [{ category: 'small_general', conditions: ['muzzle_and_leash'] }]
					}
				}
			})
		).toThrow();
	});

	it('accepts large_dog with its own condition whitelist', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			admission_policy: {
				pet_policy: {
					policy: 'conditional',
					categories: [
						{
							category: 'large_dog',
							conditions: ['muzzle_and_leash', 'aggressive_behavior_expel_right'],
							other: null
						}
					]
				}
			}
		});
		expect(r.admission_policy.pet_policy.categories[0]).toEqual({
			category: 'large_dog',
			conditions: ['muzzle_and_leash', 'aggressive_behavior_expel_right'],
			other: null
		});
	});

	it('accepts livestock with max_capacity + location + its own condition whitelist', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			admission_policy: {
				pet_policy: {
					policy: 'conditional',
					categories: [
						{
							category: 'livestock',
							max_capacity: 5,
							location: 'สนามหญ้าหลังอาคารเรียน',
							conditions: ['owner_provides_feed'],
							other: null
						}
					]
				}
			}
		});
		const entry = r.admission_policy.pet_policy.categories[0];
		expect(entry).toMatchObject({
			category: 'livestock',
			max_capacity: 5,
			location: 'สนามหญ้าหลังอาคารเรียน',
			conditions: ['owner_provides_feed']
		});
	});
});

describe('CR-023 Addendum A — section 7 luggage policy', () => {
	it('accepts limited + max_per_family + rules', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			luggage_policy: {
				limitation: 'limited',
				max_per_family: 5,
				rules: ['no_hazardous_items', 'has_temp_storage_service'],
				rules_other: 'note'
			}
		});
		expect(r.luggage_policy.max_per_family).toBe(5);
		expect(r.luggage_policy.rules).toContain('no_hazardous_items');
	});

	it('rejects luggage rule outside whitelist', () => {
		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				luggage_policy: { rules: ['free_pizza'] }
			})
		).toThrow();
	});
});

describe('CR-023 Addendum A — section 8 parking policy', () => {
	it('accepts available + supported vehicles + rules', () => {
		const r = shelterSchema.parse({
			...validShelterInput,
			parking_policy: {
				availability: 'available',
				supported_vehicles: [
					{ type: 'car', max_capacity: 20 },
					{ type: 'boat', max_capacity: null }
				],
				rules: ['no_liability', 'ev_emergency_charging'],
				rules_other: null
			}
		});
		expect(r.parking_policy.supported_vehicles).toHaveLength(2);
		expect(r.parking_policy.rules).toContain('ev_emergency_charging');
	});

	it('rejects vehicle type / parking rule outside whitelist', () => {
		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				parking_policy: { supported_vehicles: [{ type: 'spaceship' }] }
			})
		).toThrow();
		expect(() =>
			shelterSchema.parse({
				...validShelterInput,
				parking_policy: { rules: ['free_valet'] }
			})
		).toThrow();
	});
});

describe('CR-023 — zone / facilities / common-area additions', () => {
	it('accepts zone area_m2 + specifics', () => {
		const r = zoneSchema.parse({
			code: 'Z1',
			name: 'A',
			capacity: 10,
			area_m2: 50,
			specifics: 'x'
		});
		expect(r.area_m2).toBe(50);
		expect(r.specifics).toBe('x');
	});

	it('accepts facilities.car_toilet_supported + common-area additions', () => {
		const f = facilitiesSchema.parse({ car_toilet_accessible: true, car_toilet_supported: 2 });
		expect(f.car_toilet_supported).toBe(2);
		const c = commonAreasSchema.parse({
			isolation_room: true,
			women_child_friendly_space: false,
			logistics_area_m2: 150,
			sub_storage: [{ id: 's1', name: 'S', type: 'general', area_m2: 20 }]
		});
		expect(c.logistics_area_m2).toBe(150);
		expect(c.sub_storage[0].area_m2).toBe(20);
	});

	it('accepts risk.secondary_muster_point', () => {
		const r = riskSchema.parse({ secondary_muster_point: 'field B' });
		expect(r.secondary_muster_point).toBe('field B');
	});
});

describe('draft-zone-short-name — optional zone short name for QR labels', () => {
	it('leaves short_name absent when not given (old docs stay valid)', () => {
		const z = zoneSchema.parse({ code: 'Z1', name: 'โซน A', capacity: 10 });
		expect(z.short_name).toBeUndefined();
	});

	it('accepts null and a trimmed short name', () => {
		expect(
			zoneSchema.parse({ code: 'Z1', name: 'A', capacity: 1, short_name: null }).short_name
		).toBe(null);
		expect(
			zoneSchema.parse({ code: 'Z1', name: 'A', capacity: 1, short_name: '  A1 ' }).short_name
		).toBe('A1');
	});

	it('rejects a short name longer than 10 characters', () => {
		expect(() =>
			zoneSchema.parse({ code: 'Z1', name: 'A', capacity: 1, short_name: 'ABCDEFGHIJK' })
		).toThrow();
		expect(
			zoneSchema.parse({ code: 'Z1', name: 'A', capacity: 1, short_name: 'ABCDEFGHIJ' }).short_name
		).toBe('ABCDEFGHIJ');
	});

	it('keeps short_name through updateShelterSchema (PATCH body is not stripped)', () => {
		const r = updateShelterSchema.parse({
			zones: [{ code: 'Z1', name: 'A', capacity: 1, short_name: 'ก1' }]
		});
		expect(r.zones?.[0].short_name).toBe('ก1');
	});
});

describe('CR-023 — migrate v3 → v4 default-fill', () => {
	it('fills new v4 fields on a v3 doc without them', () => {
		const v3doc = {
			_id: 'shelter:x',
			type: 'shelter' as const,
			schema_v: 3,
			code: 'SH001',
			name: 'X',
			operation_status: 'standby' as const,
			capacity: 10,
			facilities: { toilets_male: 1 },
			common_areas: { sub_storage: [{ name: 'S', type: 'general' }] },
			utilities: { communications: [] },
			risk: { elevation_m: 5 },
			zones: [{ code: 'Z1', name: 'A', capacity: 10 }],
			created_at: '2024-01-01T00:00:00Z',
			updated_at: '2024-01-01T00:00:00Z'
		} as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(v3doc);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.project_level).toBeNull();
		expect(m.municipality_zone).toBeNull();
		expect(m.admission_policy).toEqual({
			supported_vulnerable_groups: [],
			pet_policy: { policy: null, categories: [] }
		});
		expect(m.luggage_policy?.limitation).toBeNull();
		expect(m.parking_policy?.availability).toBeNull();
		expect(m.facilities?.car_toilet_supported).toBeNull();
		expect(m.risk?.secondary_muster_point).toBeNull();
		expect(m.zones?.[0].area_m2).toBeNull();
		expect(m.common_areas?.sub_storage).toEqual([
			{ id: 'legacy-0', name: 'S', types: ['general'], area_m2: null, ...NO_DROP_OFF }
		]);
	});
});

describe('CR-067 — migrate v4 → v5 site_kind back-fill', () => {
	const v4doc = {
		_id: 'shelter:x',
		type: 'shelter' as const,
		schema_v: 4,
		code: 'SH001',
		name: 'X',
		operation_status: 'standby' as const,
		capacity: 10,
		zones: [],
		created_at: '2024-01-01T00:00:00Z',
		updated_at: '2024-01-01T00:00:00Z'
	} as unknown as ShelterMasterV2;

	it('defaults a v4 doc to evacuation_center', () => {
		const m = migrateShelterV2ToCurrent(v4doc);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.site_kind).toBe('evacuation_center');
	});

	it('back-fills a doc already stamped at the current version but missing site_kind', () => {
		// The exact shape `scripts/migrate-shelter.ts` used to skip: version is
		// current, the additive field never landed.
		const stamped = { ...v4doc, schema_v: SHELTER_MASTER_SCHEMA_V } as unknown as ShelterMasterV2;
		expect(migrateShelterV2ToCurrent(stamped).site_kind).toBe('evacuation_center');
	});

	it('preserves an explicit host_house', () => {
		const host = { ...v4doc, site_kind: 'host_house' } as unknown as ShelterMasterV2;
		expect(migrateShelterV2ToCurrent(host).site_kind).toBe('host_house');
	});
});

describe('CR-128 — migrate v5 → v6 food_distribution_points back-fill', () => {
	const v5doc = {
		_id: 'shelter:x',
		type: 'shelter' as const,
		schema_v: 5,
		code: 'SH001',
		name: 'X',
		site_kind: 'evacuation_center' as const,
		operation_status: 'standby' as const,
		capacity: 10,
		zones: [],
		created_at: '2024-01-01T00:00:00Z',
		updated_at: '2024-01-01T00:00:00Z'
	} as unknown as ShelterMasterV2;

	it('bumps a v5 doc to the current version and back-fills []', () => {
		const m = migrateShelterV2ToCurrent(v5doc);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.food_distribution_points).toEqual([]);
	});

	it('back-fills a doc already stamped current but missing food_distribution_points', () => {
		const stamped = { ...v5doc, schema_v: SHELTER_MASTER_SCHEMA_V } as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(stamped);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.food_distribution_points).toEqual([]);
	});

	it('does not clobber existing food_distribution_points', () => {
		const withPoints = {
			...v5doc,
			schema_v: SHELTER_MASTER_SCHEMA_V,
			food_distribution_points: [{ id: 'p1', name: 'จุด A' }]
		} as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(withPoints);
		expect(m.food_distribution_points).toEqual([{ id: 'p1', name: 'จุด A' }]);
	});

	it('is idempotent — running twice does not duplicate or clobber', () => {
		const first = migrateShelterV2ToCurrent(v5doc);
		const second = migrateShelterV2ToCurrent(first);
		expect(second.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(second.food_distribution_points).toEqual([]);
		// Nothing missing → identity return (no write needed downstream).
		expect(second).toBe(first);
	});
});

describe('isShelterBookable', () => {
	it('requires accepts_pre_registration === true and a non-closed status', () => {
		expect(
			isShelterBookable({
				operation_status: 'active',
				feature_flags: { accepts_pre_registration: true }
			})
		).toBe(true);
		expect(
			isShelterBookable({
				operation_status: 'full_capacity',
				feature_flags: { accepts_pre_registration: true }
			})
		).toBe(true);
		expect(
			isShelterBookable({
				operation_status: 'standby',
				feature_flags: { accepts_pre_registration: true }
			})
		).toBe(true);
	});

	it('fails closed when the flag is missing, false, or status is closed', () => {
		expect(isShelterBookable({ operation_status: 'active' })).toBe(false);
		expect(
			isShelterBookable({
				operation_status: 'active',
				feature_flags: { accepts_pre_registration: false }
			})
		).toBe(false);
		expect(
			isShelterBookable({
				operation_status: 'closed',
				feature_flags: { accepts_pre_registration: true }
			})
		).toBe(false);
		expect(isShelterBookable(null)).toBe(false);
		expect(isShelterBookable({})).toBe(false);
	});

	it('blocks a cancelled shelter even with the flag on (draft-shelter-cancelled-status)', () => {
		expect(
			isShelterBookable({
				operation_status: 'cancelled',
				feature_flags: { accepts_pre_registration: true }
			})
		).toBe(false);
	});
});

describe('CR-251 shelter visibility + referral intake — public_visible / accepts_referrals', () => {
	it('FR-1 defaults both new flags to true in the schema and the default object', () => {
		expect(DEFAULT_SHELTER_FEATURE_FLAGS.public_visible).toBe(true);
		expect(DEFAULT_SHELTER_FEATURE_FLAGS.accepts_referrals).toBe(true);
		const parsed = shelterFeatureFlagsSchema.parse({});
		expect(parsed.public_visible).toBe(true);
		expect(parsed.accepts_referrals).toBe(true);
	});

	it('FR-2 reads a stored flags object without the new keys as true (not false)', () => {
		const oldFlags = shelterSchema.parse({
			...validShelterInput,
			feature_flags: { accepts_pre_registration: true, enable_medical_screening: false }
		});
		expect(oldFlags.feature_flags?.public_visible).toBe(true);
		expect(oldFlags.feature_flags?.accepts_referrals).toBe(true);
		expect(isShelterPublicVisible({ feature_flags: {} })).toBe(true);
		expect(isShelterAcceptingReferrals({ feature_flags: {} })).toBe(true);
	});

	it('FR-2 only a real boolean false takes effect', () => {
		const hidden = shelterSchema.parse({
			...validShelterInput,
			feature_flags: { public_visible: false, accepts_referrals: false }
		});
		expect(hidden.feature_flags?.public_visible).toBe(false);
		expect(hidden.feature_flags?.accepts_referrals).toBe(false);
		expect(isShelterPublicVisible({ feature_flags: { public_visible: true } })).toBe(true);
		expect(isShelterAcceptingReferrals({ feature_flags: { accepts_referrals: true } })).toBe(true);
	});

	it('FR-3 isShelterPublicVisible is false only when public_visible === false', () => {
		expect(
			isShelterPublicVisible({
				operation_status: 'active',
				feature_flags: { public_visible: false }
			})
		).toBe(false);
		expect(
			isShelterPublicVisible({
				operation_status: 'active',
				feature_flags: { public_visible: true }
			})
		).toBe(true);
		expect(isShelterPublicVisible({ operation_status: 'active' })).toBe(true);
		expect(isShelterPublicVisible(null)).toBe(true);
	});

	it('FR-3 a cancelled shelter stays hidden regardless of public_visible', () => {
		expect(
			isShelterPublicVisible({
				operation_status: 'cancelled',
				feature_flags: { public_visible: true }
			})
		).toBe(false);
	});

	it('FR-4 isShelterAcceptingReferrals is false only when accepts_referrals === false', () => {
		expect(isShelterAcceptingReferrals({ feature_flags: { accepts_referrals: false } })).toBe(
			false
		);
		expect(isShelterAcceptingReferrals({ feature_flags: { accepts_referrals: true } })).toBe(true);
		expect(isShelterAcceptingReferrals({ operation_status: 'active' })).toBe(true);
	});

	it('FR-5 isShelterBookable is false when the shelter is hidden, even with pre-registration on', () => {
		expect(
			isShelterBookable({
				operation_status: 'active',
				feature_flags: { accepts_pre_registration: true, public_visible: false }
			})
		).toBe(false);
		expect(
			isShelterBookable({
				operation_status: 'active',
				feature_flags: { accepts_pre_registration: true, public_visible: true }
			})
		).toBe(true);
	});

	it('FR-6 the two flags are independent of operation_status in both directions', () => {
		// Hidden shelter stays hidden when status changes; status does not reset the flag.
		expect(
			isShelterPublicVisible({
				operation_status: 'standby',
				feature_flags: { public_visible: false }
			})
		).toBe(false);
		expect(
			isShelterPublicVisible({
				operation_status: 'full_capacity',
				feature_flags: { public_visible: false }
			})
		).toBe(false);
		// accepts_referrals does not touch public visibility or bookability.
		expect(
			isShelterPublicVisible({
				operation_status: 'active',
				feature_flags: { accepts_referrals: false }
			})
		).toBe(true);
		expect(
			isShelterBookable({
				operation_status: 'active',
				feature_flags: { accepts_pre_registration: true, accepts_referrals: false }
			})
		).toBe(true);
	});
});

describe('isShelterCancelled', () => {
	it('is true only for operation_status cancelled', () => {
		expect(isShelterCancelled({ operation_status: 'cancelled' })).toBe(true);
		expect(isShelterCancelled({ operation_status: 'closed' })).toBe(false);
		expect(isShelterCancelled({ operation_status: 'active' })).toBe(false);
		expect(isShelterCancelled(null)).toBe(false);
	});

	it('is accepted by the operation_status enum (reversible like any other status)', () => {
		expect(operationStatusSchema.parse('cancelled')).toBe('cancelled');
	});
});

describe('isShelterDeleted / isShelterTombstone (CR-277 FR-3)', () => {
	it('is false for a shelter without deleted_at', () => {
		expect(isShelterDeleted({ operation_status: 'active' })).toBe(false);
		expect(isShelterDeleted({ deleted_at: null, deleted_by: null })).toBe(false);
		expect(isShelterDeleted({ deleted_at: '' })).toBe(false);
		expect(isShelterDeleted(null)).toBe(false);
		expect(isShelterDeleted('shelter')).toBe(false);
	});

	it('is true for a soft-deleted shelter whatever its operation_status', () => {
		for (const operation_status of ['active', 'standby', 'closed', 'cancelled']) {
			expect(isShelterDeleted({ operation_status, deleted_at: '2026-12-14T00:00:00.000Z' })).toBe(
				true
			);
		}
	});

	it('is true for the tombstone a hard delete leaves, which is not restorable', () => {
		const tombstone = {
			_id: 'shelter:01J',
			type: 'shelter',
			code: 'SH009',
			name: 'ศูนย์ทดสอบ',
			deleted_at: '2026-12-01T00:00:00.000Z',
			deleted_by: 'sa01',
			hard_deleted_at: '2026-12-14T00:00:00.000Z',
			hard_deleted_by: 'sa01',
			schema_v: 13
		};
		expect(isShelterDeleted(tombstone)).toBe(true);
		expect(isShelterTombstone(tombstone)).toBe(true);
		expect(isShelterTombstone({ deleted_at: '2026-12-01T00:00:00.000Z' })).toBe(false);
	});

	it('does not count a cancelled shelter as deleted (cancelled stays in staff lists)', () => {
		expect(isShelterDeleted({ operation_status: 'cancelled' })).toBe(false);
	});
});

describe('CR-277 — migrate v12 → v13', () => {
	const v12 = {
		_id: 'shelter:x',
		type: 'shelter' as const,
		schema_v: 12,
		code: 'SH001',
		name: 'X',
		site_kind: 'evacuation_center' as const,
		operation_status: 'active' as const,
		capacity: 10,
		zones: [],
		food_distribution_points: [],
		parking_points: [],
		created_at: '2024-01-01T00:00:00Z',
		updated_at: '2024-01-01T00:00:00Z'
	};

	it('only stamps schema_v 13 — no deleted_at backfill', () => {
		const m = migrateShelterV2ToCurrent(v12 as unknown as ShelterMasterV2);
		expect(m.schema_v).toBe(13);
		expect('deleted_at' in m).toBe(false);
		expect('deleted_by' in m).toBe(false);
		expect(isShelterDeleted(m)).toBe(false);
		expect(m.operation_status).toBe('active');
	});

	it('keeps deleted_at / deleted_by of a soft-deleted doc', () => {
		const m = migrateV12ToV13({
			...v12,
			deleted_at: '2026-12-14T00:00:00.000Z',
			deleted_by: 'sa01'
		} as unknown as ShelterMaster);
		expect(m).toMatchObject({
			schema_v: 13,
			deleted_at: '2026-12-14T00:00:00.000Z',
			deleted_by: 'sa01'
		});
	});

	it('a v11 doc goes through v12 → v13', () => {
		const m = migrateShelterV2ToCurrent({ ...v12, schema_v: 11 } as unknown as ShelterMasterV2);
		expect(m.schema_v).toBe(13);
	});
});

describe('draft-shelter-storage-points — migrate v6 → v7 sub_storage id back-fill', () => {
	const v6doc = {
		_id: 'shelter:x',
		type: 'shelter' as const,
		schema_v: 6,
		code: 'SH001',
		name: 'X',
		site_kind: 'evacuation_center' as const,
		operation_status: 'standby' as const,
		capacity: 10,
		zones: [],
		food_distribution_points: [],
		common_areas: {
			sub_storage: [
				{ id: '01J0000000000000000000000A', name: 'คลังยา', type: 'medical_supplies' },
				{ name: 'สนามปิงปอง', type: 'food_dry' }
			]
		},
		created_at: '2024-01-01T00:00:00Z',
		updated_at: '2024-01-01T00:00:00Z'
	} as unknown as ShelterMasterV2;

	it('bumps a v6 doc to current and fills only the missing ids with legacy-<index>', () => {
		const m = migrateShelterV2ToCurrent(v6doc);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.common_areas?.sub_storage?.map((p) => p.id)).toEqual([
			'01J0000000000000000000000A',
			'legacy-1'
		]);
	});

	it('is deterministic — two reads of the same unwritten doc agree on ids', () => {
		const a = migrateShelterV2ToCurrent(v6doc);
		const b = migrateShelterV2ToCurrent(v6doc);
		expect(a.common_areas?.sub_storage).toEqual(b.common_areas?.sub_storage);
	});

	it('back-fills a doc already stamped v7 that still lacks an id', () => {
		const stamped = { ...v6doc, schema_v: SHELTER_MASTER_SCHEMA_V } as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(stamped);
		expect(m).not.toBe(stamped);
		expect(m.common_areas?.sub_storage?.[1]?.id).toBe('legacy-1');
	});

	it('returns the same object once every id is present (nothing to write)', () => {
		const first = migrateShelterV2ToCurrent(v6doc);
		expect(migrateShelterV2ToCurrent(first)).toBe(first);
	});

	it('leaves a doc without common_areas alone', () => {
		const bare = { ...v6doc, common_areas: undefined } as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(bare);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.common_areas).toBeUndefined();
	});
});

describe('CR-199 — migrate v7 → v8 sub_storage type → types[]', () => {
	const v7doc = {
		_id: 'shelter:x',
		type: 'shelter' as const,
		schema_v: 7,
		code: 'SH001',
		name: 'X',
		site_kind: 'evacuation_center' as const,
		operation_status: 'standby' as const,
		capacity: 10,
		zones: [],
		food_distribution_points: [],
		common_areas: {
			sub_storage: [
				{ id: 's1', name: 'คลังยา', type: 'medical_supplies', area_m2: null },
				{ id: 's2', name: 'ห้องเก็บของกลาง', type: 'food_dry' }
			]
		},
		created_at: '2024-01-01T00:00:00Z',
		updated_at: '2024-01-01T00:00:00Z'
	} as unknown as ShelterMasterV2;

	it('bumps a v7 doc to current and derives `types: [type]` deterministically', () => {
		const m = migrateShelterV2ToCurrent(v7doc);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.common_areas?.sub_storage).toEqual([
			{ id: 's1', name: 'คลังยา', types: ['medical_supplies'], area_m2: null, ...NO_DROP_OFF },
			{ id: 's2', name: 'ห้องเก็บของกลาง', types: ['food_dry'], ...NO_DROP_OFF }
		]);
	});

	it('back-fills a doc already stamped current that still carries legacy `type`', () => {
		const stamped = { ...v7doc, schema_v: SHELTER_MASTER_SCHEMA_V } as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(stamped);
		expect(m).not.toBe(stamped);
		expect(m.common_areas?.sub_storage?.[0]?.types).toEqual(['medical_supplies']);
	});

	it('returns the same object once every item already carries `types` (nothing to write)', () => {
		const first = migrateShelterV2ToCurrent(v7doc);
		expect(migrateShelterV2ToCurrent(first)).toBe(first);
	});

	it('is a no-op key remap — the 4 pre-existing enum keys are unchanged', () => {
		const m = migrateShelterV2ToCurrent(v7doc);
		const keys = (m.common_areas?.sub_storage ?? []).flatMap((p) => p.types);
		expect(keys).toEqual(['medical_supplies', 'food_dry']);
	});
});

describe('CR-198 — validateSiteKindChange', () => {
	const items = [
		{ code: 'evacuation_center', status: 'active' as const },
		{ code: 'host_house' },
		{ code: 'field_hospital', status: 'inactive' as const }
	];

	it('accepts a new shelter whose kind is an active item (missing status counts as active)', () => {
		expect(validateSiteKindChange('evacuation_center', items)).toBeNull();
		expect(validateSiteKindChange('host_house', items)).toBeNull();
	});

	it('accepts an unchanged kind even when its item was deactivated since (FR-8)', () => {
		expect(validateSiteKindChange('field_hospital', items, 'field_hospital')).toBeNull();
	});

	it('rejects a kind changed to an inactive item, naming the field', () => {
		expect(validateSiteKindChange('field_hospital', items, 'host_house')).toContain('ประเภทศูนย์');
	});

	it('rejects a kind that is not in the master', () => {
		expect(validateSiteKindChange('unknown_kind', items, 'host_house')).toContain('ประเภทศูนย์');
		expect(validateSiteKindChange('unknown_kind', items)).not.toBeNull();
	});

	it('rejects every new kind when the master doc is missing', () => {
		expect(validateSiteKindChange(DEFAULT_SITE_KIND, [])).not.toBeNull();
	});

	it('still accepts an unchanged kind when the master doc is missing', () => {
		expect(validateSiteKindChange(DEFAULT_SITE_KIND, [], DEFAULT_SITE_KIND)).toBeNull();
	});
});

describe('CR-205 — storage point drop-off fields', () => {
	const base = { id: 's1', name: 'โรงยิม', types: ['general'] };

	it('defaults missing keys to not accepting donations, no pin, no note (AC-1)', () => {
		expect(subStorageItemSchema.parse(base)).toMatchObject(NO_DROP_OFF);
	});

	it('accepts a ticked point with a pin and trims the note (AC-3)', () => {
		const p = subStorageItemSchema.parse({
			...base,
			accepts_donations: true,
			lat: 7.0086,
			lng: 100.4747,
			location_note: '  ประตู 2  '
		});
		expect(p).toMatchObject({ accepts_donations: true, lat: 7.0086, lng: 100.4747 });
		expect(p.location_note).toBe('ประตู 2');
	});

	it('turns a blank note into null (FR-DP-4)', () => {
		expect(subStorageItemSchema.parse({ ...base, location_note: '   ' }).location_note).toBeNull();
	});

	it('rejects a note over 200 characters', () => {
		const r = subStorageItemSchema.safeParse({ ...base, location_note: 'ก'.repeat(201) });
		expect(r.success).toBe(false);
	});

	it('refuses a ticked point without a pin, error path .lat (AC-2)', () => {
		for (const pin of [{}, { lat: 7, lng: null }, { lat: null, lng: 100 }]) {
			const r = subStorageItemSchema.safeParse({ ...base, accepts_donations: true, ...pin });
			expect(r.success).toBe(false);
			expect(r.error?.issues.map((i) => i.path.join('.'))).toContain('lat');
		}
	});

	it('allows an unticked point with no pin', () => {
		expect(subStorageItemSchema.safeParse({ ...base, accepts_donations: false }).success).toBe(
			true
		);
	});

	it('refuses coordinates out of range (FR-DP-3)', () => {
		expect(subStorageItemSchema.safeParse({ ...base, lat: 91, lng: 0 }).success).toBe(false);
		expect(subStorageItemSchema.safeParse({ ...base, lat: 0, lng: 181 }).success).toBe(false);
		expect(subStorageItemSchema.safeParse({ ...base, lat: -90, lng: -180 }).success).toBe(true);
	});

	it('refuses (0, 0) whether or not the point is ticked (AC-9)', () => {
		for (const accepts_donations of [true, false]) {
			const r = subStorageItemSchema.safeParse({ ...base, accepts_donations, lat: 0, lng: 0 });
			expect(r.success).toBe(false);
			expect(r.error?.issues.map((i) => i.path.join('.'))).toContain('lat');
		}
		expect(subStorageItemSchema.safeParse({ ...base, lat: 0, lng: 100 }).success).toBe(true);
	});

	it('keeps the pin and note when unticked (AC-4)', () => {
		const p = subStorageItemSchema.parse({
			...base,
			accepts_donations: false,
			lat: 7,
			lng: 100,
			location_note: 'ประตู 2'
		});
		expect(p).toMatchObject({ lat: 7, lng: 100, location_note: 'ประตู 2' });
	});
});

describe('CR-205 — migrate to the current schema_v (10 → 11 adds parking_points, 11 → 12)', () => {
	const doc = (schema_v: number, sub_storage: unknown[]) =>
		({
			_id: 'shelter:x',
			type: 'shelter',
			schema_v,
			code: 'SH001',
			name: 'X',
			site_kind: 'evacuation_center',
			operation_status: 'standby',
			capacity: 10,
			zones: [],
			food_distribution_points: [],
			common_areas: { sub_storage },
			created_at: '2024-01-01T00:00:00Z',
			updated_at: '2024-01-01T00:00:00Z'
		}) as unknown as ShelterMasterV2;

	it('is schema_v 13', () => {
		expect(SHELTER_MASTER_SCHEMA_V).toBe(13);
	});

	it('v8 → v9 fills the defaults (AC-1)', () => {
		const m = migrateShelterV2ToCurrent(
			doc(8, [{ id: 's1', name: 'คลังยา', types: ['medical_supplies'] }])
		);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.common_areas?.sub_storage?.[0]).toMatchObject(NO_DROP_OFF);
	});

	// A v8 doc used to be the current version and so went through `normalizeCurrent`;
	// every production shelter is still v8 until its next save, so v8 → v9 must repair
	// the same gaps a partially migrated doc can carry (#1004 review B1).
	it('v8 without sub_storage ids gets legacy ids', () => {
		const m = migrateShelterV2ToCurrent(
			doc(8, [
				{ name: 'คลังยา', types: ['medical_supplies'] },
				{ id: 's2', name: 'ห้องเก็บของกลาง', types: ['food_dry'] }
			])
		);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.common_areas?.sub_storage?.map((p) => p.id)).toEqual(['legacy-0', 's2']);
	});

	it('v8 with a single legacy `type` gets types[]', () => {
		const m = migrateShelterV2ToCurrent(doc(8, [{ id: 's1', name: 'คลังยา', type: 'food_dry' }]));
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.common_areas?.sub_storage?.[0]).toEqual({
			id: 's1',
			name: 'คลังยา',
			types: ['food_dry'],
			...NO_DROP_OFF
		});
	});

	it('v8 without site_kind or food_distribution_points gets the defaults', () => {
		const bare = doc(8, []) as unknown as Record<string, unknown>;
		delete bare.site_kind;
		delete bare.food_distribution_points;
		const m = migrateShelterV2ToCurrent(bare as unknown as ShelterMasterV2);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.site_kind).toBe('evacuation_center');
		expect(m.food_distribution_points).toEqual([]);
	});

	it('v7 with a single `type` ends at the current version with types[] and the defaults (AC-10)', () => {
		const m = migrateShelterV2ToCurrent(doc(7, [{ id: 's1', name: 'คลังยา', type: 'food_dry' }]));
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.common_areas?.sub_storage?.[0]).toEqual({
			id: 's1',
			name: 'คลังยา',
			types: ['food_dry'],
			...NO_DROP_OFF
		});
	});

	it('v6 without ids ends at the current version with legacy ids, types[] and the defaults', () => {
		const m = migrateShelterV2ToCurrent(doc(6, [{ name: 'คลังยา', type: 'food_dry' }]));
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.common_areas?.sub_storage?.[0]).toEqual({
			id: 'legacy-0',
			name: 'คลังยา',
			types: ['food_dry'],
			...NO_DROP_OFF
		});
	});

	it('does not overwrite a pin that is already there', () => {
		const m = migrateShelterV2ToCurrent(
			doc(8, [
				{
					id: 's1',
					name: 'โรงยิม',
					types: ['general'],
					accepts_donations: true,
					lat: 7,
					lng: 100,
					location_note: 'ประตู 2'
				}
			])
		);
		expect(m.common_areas?.sub_storage?.[0]).toMatchObject({
			accepts_donations: true,
			lat: 7,
			lng: 100,
			location_note: 'ประตู 2'
		});
	});

	it('fills a doc stamped 9 that lacks the keys, and is then identity-stable', () => {
		const stamped = doc(9, [{ id: 's1', name: 'โรงยิม', types: ['general'] }]);
		const m = migrateShelterV2ToCurrent(stamped);
		expect(m).not.toBe(stamped);
		expect(m.common_areas?.sub_storage?.[0]).toMatchObject(NO_DROP_OFF);
		expect(migrateShelterV2ToCurrent(m)).toBe(m);
	});
});

describe('CR-252 external shelter', () => {
	const external = {
		name: 'ศูนย์ภายนอก',
		site_kind: 'evacuation_center',
		is_external: true,
		operation_status: 'unknown',
		facilities: {},
		common_areas: {},
		utilities: {},
		risk: {},
		zones: []
	};

	it('operation_status gains unknown, labelled ไม่ทราบสถานะ', () => {
		expect(operationStatusSchema.options).toContain('unknown');
		expect(UNKNOWN_STATUS_LABEL).toBe('ไม่ทราบสถานะ');
	});

	it('is_external defaults to false and external_url to null (FR-1/2)', () => {
		const s = shelterSchema.parse(validShelterInput);
		expect(s.is_external).toBe(false);
		expect(s.external_url).toBeNull();
	});

	it('accepts an external shelter without capacity or url (FR-6)', () => {
		const s = shelterSchema.parse(external);
		expect(s.capacity).toBeUndefined();
		expect(s.external_url).toBeNull();
	});

	it('requires capacity for a regular shelter (FR-6)', () => {
		const rest: Partial<typeof validShelterInput> = { ...validShelterInput };
		delete rest.capacity;
		const r = shelterSchema.safeParse(rest);
		expect(r.success).toBe(false);
		expect(r.error?.issues[0].path).toEqual(['capacity']);
	});

	it("treats a cleared capacity input ('' / null) as absent for an external shelter", () => {
		for (const blank of ['', null]) {
			const r = shelterSchema.safeParse({ ...external, capacity: blank });
			expect(r.success).toBe(true);
			if (r.success) expect(r.data.capacity).toBeUndefined();
		}
	});

	it('still requires capacity for a regular shelter when the input is cleared', () => {
		expect(
			shelterSchema.safeParse({ ...validShelterInput, is_external: false, capacity: '' }).success
		).toBe(false);
	});

	it('keeps capacity > 0 when given for an external shelter', () => {
		expect(shelterSchema.safeParse({ ...external, capacity: 0 }).success).toBe(false);
		expect(shelterSchema.safeParse({ ...external, capacity: 5 }).success).toBe(true);
	});

	it.each(['standby', 'active', 'full_capacity', 'closed'])(
		'external shelter cannot be %s (FR-4)',
		(status) => {
			const r = shelterSchema.safeParse({ ...external, operation_status: status });
			expect(r.success).toBe(false);
			expect(r.error?.issues[0].path).toEqual(['operation_status']);
		}
	);

	it('external shelter may be unknown or cancelled (FR-4 takedown)', () => {
		expect(shelterSchema.safeParse({ ...external, operation_status: 'cancelled' }).success).toBe(
			true
		);
	});

	it('a regular shelter cannot be unknown (FR-5)', () => {
		const r = shelterSchema.safeParse({ ...validShelterInput, operation_status: 'unknown' });
		expect(r.success).toBe(false);
		expect(r.error?.issues[0].path).toEqual(['operation_status']);
	});

	it('createShelterSchema enforces the same invariants', () => {
		expect(
			createShelterSchema.safeParse({ ...validShelterInput, operation_status: 'unknown' }).success
		).toBe(false);
	});

	describe('external_url (FR-2)', () => {
		it.each(['https://example.org', 'HTTPS://example.org/a?b=1'])('accepts %s', (url) => {
			expect(externalUrlSchema.safeParse(url).success).toBe(true);
		});
		it.each([
			'http://example.org',
			'javascript:alert(1)',
			'ftp://example.org',
			'example.org',
			'https://'
		])('rejects %s', (url) => {
			expect(externalUrlSchema.safeParse(url).success).toBe(false);
		});
		it.each(['', '   ', '\t\n'])('turns blank %j into null', (url) => {
			expect(externalUrlSchema.parse(url)).toBeNull();
		});
		it('trims before validating', () => {
			expect(externalUrlSchema.parse('  https://example.org ')).toBe('https://example.org');
		});
		it('is wired into the shelter schema', () => {
			expect(shelterSchema.safeParse({ ...external, external_url: 'http://x.org' }).success).toBe(
				false
			);
			expect(shelterSchema.parse({ ...external, external_url: ' ' }).external_url).toBeNull();
		});
	});

	it('updateShelterSchema parses a partial body (invariants are the PATCH route job)', () => {
		expect(updateShelterSchema.safeParse({ is_external: true }).success).toBe(true);
		expect(updateShelterSchema.safeParse({ external_url: 'http://x.org' }).success).toBe(false);
	});

	it('externalInvariantIssues checks only the supplied fields', () => {
		expect(externalInvariantIssues({ operation_status: 'unknown' })).toEqual([]);
		expect(
			externalInvariantIssues({ is_external: false, operation_status: 'unknown' })
		).toHaveLength(1);
		expect(externalInvariantIssues({ is_external: true, operation_status: 'active' })).toHaveLength(
			1
		);
		expect(externalInvariantIssues({ is_external: false }, { requireCapacity: true })).toHaveLength(
			1
		);
	});

	it('isExternalShelter reads a missing flag as false', () => {
		expect(isExternalShelter({ is_external: true })).toBe(true);
		expect(isExternalShelter({})).toBe(false);
		expect(isExternalShelter(null)).toBe(false);
		expect(isExternalShelter({ is_external: 'true' })).toBe(false);
	});

	it('withoutExternalShelters hides external ones from operational lists (FR-18)', () => {
		const list = [
			{ code: 'A' },
			{ code: 'B', is_external: true },
			{ code: 'C', is_external: false }
		];
		expect(withoutExternalShelters(list).map((s) => s.code)).toEqual(['A', 'C']);
	});

	it('migrates a v9 doc to v10 reading is_external as false (FR-7)', () => {
		const v9 = {
			_id: 'shelter:1',
			type: 'shelter',
			schema_v: 9,
			code: 'SH001',
			name: 'x',
			site_kind: 'evacuation_center',
			capacity: 10,
			food_distribution_points: [],
			created_at: '2024-01-01T00:00:00Z',
			updated_at: '2024-01-01T00:00:00Z'
		} as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(v9);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(isExternalShelter(m)).toBe(false);
	});
});

describe('#1352 — parking_points (added in schema_v 11)', () => {
	const v9 = () =>
		({
			_id: 'shelter:x',
			type: 'shelter',
			schema_v: 9,
			code: 'SH001',
			name: 'X',
			site_kind: 'evacuation_center',
			operation_status: 'standby',
			capacity: 10,
			zones: [],
			food_distribution_points: [],
			common_areas: { sub_storage: [] },
			created_at: '2024-01-01T00:00:00Z',
			updated_at: '2024-01-01T00:00:00Z'
		}) as unknown as ShelterMasterV2;

	it('v9 → v12 adds an empty parking_points and stamps 12', () => {
		const m = migrateShelterV2ToCurrent(v9());
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.parking_points).toEqual([]);
	});

	it('v9 keeps parking_points it already has and fills vehicles = []', () => {
		const pin = { id: 'p1', name: 'ลานหน้าอาคาร' };
		const m = migrateShelterV2ToCurrent({ ...v9(), parking_points: [pin] } as never);
		expect(m.parking_points).toEqual([{ ...pin, vehicles: [] }]);
	});

	it.each([7, 8, 10])('v%i ends at 12 with parking_points = []', (v) => {
		const m = migrateShelterV2ToCurrent({ ...v9(), schema_v: v } as never);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.parking_points).toEqual([]);
	});

	it('v4 chains through to v12 with parking_points', () => {
		const m = migrateShelterV2ToCurrent({ ...v9(), schema_v: 4 } as never);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.parking_points).toEqual([]);
	});

	it('a doc stamped 11 without the key is filled and stamped 12, then identity-stable', () => {
		const stamped = { ...v9(), schema_v: 11 } as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(stamped);
		expect(m).not.toBe(stamped);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.parking_points).toEqual([]);
		expect(migrateShelterV2ToCurrent(m)).toBe(m);
	});

	it('a doc stamped 12 without the key is filled, then identity-stable', () => {
		const stamped = { ...v9(), schema_v: 12 } as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(stamped);
		expect(m).not.toBe(stamped);
		expect(m.parking_points).toEqual([]);
		expect(migrateShelterV2ToCurrent(m)).toBe(m);
	});

	it('parkingPointSchema needs a name and bounds the coordinates', () => {
		const bad = parkingPointSchema.safeParse({ id: 'p1', name: '  ' });
		expect(bad.success).toBe(false);
		expect(bad.error?.issues[0].message).toBe('กรุณาระบุชื่อที่จอดรถ');
		expect(parkingPointSchema.safeParse({ id: 'p1', name: 'a', lat: 91 }).success).toBe(false);
		expect(parkingPointSchema.safeParse({ id: 'p1', name: 'a', lng: 181 }).success).toBe(false);
		expect(
			parkingPointSchema.safeParse({ id: 'p1', name: 'a', lat: null, lng: null }).success
		).toBe(true);
	});
});

describe('schema_v 12 — name_short / operating_org / delivery_note', () => {
	const FIELDS = [
		['name_short', 64],
		['operating_org', 200],
		['delivery_note', 500]
	] as const;

	it.each(FIELDS)('%s is trimmed', (key) => {
		const s = shelterSchema.parse({ ...validShelterInput, [key]: '  รร.หาดใหญ่วิทยาลัย  ' });
		expect(s[key]).toBe('รร.หาดใหญ่วิทยาลัย');
	});

	it.each(FIELDS)('%s blank or whitespace-only becomes null', (key) => {
		expect(shelterSchema.parse({ ...validShelterInput, [key]: '' })[key]).toBeNull();
		expect(shelterSchema.parse({ ...validShelterInput, [key]: '   ' })[key]).toBeNull();
		expect(shelterSchema.parse({ ...validShelterInput, [key]: null })[key]).toBeNull();
	});

	it.each(FIELDS)('%s accepts %i characters and rejects one more', (key, max) => {
		expect(shelterSchema.safeParse({ ...validShelterInput, [key]: 'ก'.repeat(max) }).success).toBe(
			true
		);
		// The limit applies after trimming.
		expect(
			shelterSchema.safeParse({ ...validShelterInput, [key]: ` ${'ก'.repeat(max)} ` }).success
		).toBe(true);
		const tooLong = shelterSchema.safeParse({ ...validShelterInput, [key]: 'ก'.repeat(max + 1) });
		expect(tooLong.success).toBe(false);
		expect(tooLong.error?.issues[0].path).toEqual([key]);
	});

	it.each(FIELDS)('%s stays absent when omitted — no default that an import would send', (key) => {
		expect(key in createShelterSchema.parse(validShelterInput)).toBe(false);
		expect(key in updateShelterSchema.parse({ name: 'x' })).toBe(false);
	});

	it('the update schema keeps a sent null so the edit form can clear a value', () => {
		const u = updateShelterSchema.parse({
			name_short: null,
			operating_org: ' ',
			delivery_note: ''
		});
		expect(u).toMatchObject({ name_short: null, operating_org: null, delivery_note: null });
	});

	it('v11 → v12 only stamps: stored values are kept, missing ones stay absent', () => {
		const v11 = {
			_id: 'shelter:x',
			type: 'shelter',
			schema_v: 11,
			code: 'SH001',
			name: 'X',
			name_short: 'X ย่อ',
			site_kind: 'evacuation_center',
			capacity: 10,
			zones: [],
			food_distribution_points: [],
			parking_points: [],
			common_areas: { sub_storage: [] },
			created_at: '2024-01-01T00:00:00Z',
			updated_at: '2024-01-01T00:00:00Z'
		} as unknown as ShelterMasterV2;
		const m = migrateShelterV2ToCurrent(v11);
		expect(m.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect(m.name_short).toBe('X ย่อ');
		expect('operating_org' in m).toBe(false);
		expect('delivery_note' in m).toBe(false);
		expect(migrateShelterV2ToCurrent(m)).toBe(m);
	});
});

describe('CR-253 — parking point vehicles and effective vehicles', () => {
	const pt = (vehicles: { type: string; max_capacity?: number | null }[]) =>
		parkingPointSchema.parse({ id: 'p', name: 'a', vehicles });
	const policy = (availability: 'none' | 'available' | null, supported_vehicles: never[] = []) => ({
		availability,
		supported_vehicles,
		rules: [],
		rules_other: null
	});

	it('a point without vehicles reads as []', () => {
		expect(parkingPointSchema.parse({ id: 'p', name: 'a' }).vehicles).toEqual([]);
	});

	it('rejects a duplicate type in one point (FR-6) and a negative capacity (FR-5)', () => {
		const dup = parkingPointSchema.safeParse({
			id: 'p',
			name: 'a',
			vehicles: [{ type: 'car' }, { type: 'car', max_capacity: 3 }]
		});
		expect(dup.success).toBe(false);
		expect(dup.error?.issues[0].path).toEqual(['vehicles', 1, 'type']);
		expect(
			parkingPointSchema.safeParse({
				id: 'p',
				name: 'a',
				vehicles: [{ type: 'car', max_capacity: -1 }]
			}).success
		).toBe(false);
	});

	const legacy = [{ type: 'car', max_capacity: 200 }] as never[];

	it.each([
		[
			'points name vehicles → sum per type, null skipped',
			[
				pt([{ type: 'car', max_capacity: 30 }]),
				pt([
					{ type: 'car', max_capacity: 20 },
					{ type: 'boat', max_capacity: 10 },
					{ type: 'motorcycle', max_capacity: null }
				])
			],
			policy('available', legacy),
			[
				{ type: 'motorcycle', max_capacity: null },
				{ type: 'car', max_capacity: 50 },
				{ type: 'boat', max_capacity: 10 }
			]
		],
		[
			'all-null capacity stays null',
			[pt([{ type: 'car', max_capacity: null }]), pt([{ type: 'car' }])],
			policy('available'),
			[{ type: 'car', max_capacity: null }]
		],
		[
			'points without vehicles fall back to the legacy policy (FR-10)',
			[pt([])],
			policy('available', legacy),
			legacy
		],
		['no points → legacy policy', [], policy('available', legacy), legacy],
		[
			'availability none → nothing, even with points (FR-11)',
			[pt([{ type: 'car', max_capacity: 5 }])],
			policy('none', legacy),
			[]
		],
		[
			'availability unset still counts the points',
			[pt([{ type: 'boat', max_capacity: 2 }])],
			policy(null),
			[{ type: 'boat', max_capacity: 2 }]
		]
	])('%s', (_name, parking_points, parking_policy, expected) => {
		expect(effectiveParkingVehicles({ parking_points, parking_policy } as never)).toEqual(expected);
	});
});
