import { describe, expect, it } from 'vitest';
import {
	createShelterSchema,
	migrateShelterV2ToCurrent,
	SHELTER_MASTER_SCHEMA_V,
	sumOpenZoneCapacity
} from '$lib/features/shelters/server';
import { buildSeedShelterDoc, REGISTRY_SHELTERS } from './registry-shelters';
import type { MasterLookup } from './types';

const TS = '2026-12-11T00:00:00.000Z';

const masterItems = new Proxy(
	{},
	{ get: (_items, key) => ({ code: String(key), label_th: String(key) }) }
);
const master = new Proxy({}, { get: () => masterItems }) as MasterLookup;

type Doc = Record<string, unknown> & {
	zones: { capacity: number; status: 'active' | 'closed'; type: string }[];
};

const build = (index: number, existing?: Record<string, unknown>) =>
	buildSeedShelterDoc(REGISTRY_SHELTERS[index], master, existing, TS) as Doc;

describe('buildSeedShelterDoc', () => {
	it.each(REGISTRY_SHELTERS.map((s, i) => [s.code, i] as const))(
		'writes %s at the current schema_v with a valid current shape',
		(_code, index) => {
			const doc = build(index);
			expect(doc.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
			expect(doc.operation_status).toBe('active');
			expect('status' in doc).toBe(false);
			expect(createShelterSchema.safeParse(doc).success).toBe(true);
		}
	);

	it.each(REGISTRY_SHELTERS.map((s, i) => [s.code, i] as const))(
		'sets %s capacity to the sum of its open zones',
		(_code, index) => {
			const doc = build(index);
			expect(doc.zones.length).toBeGreaterThan(0);
			expect(doc.capacity).toBe(sumOpenZoneCapacity(doc.zones));
			expect(doc.capacity).toBeGreaterThan(0);
		}
	);

	it('keeps every seeded detail through the read-time migration', () => {
		const doc = build(0);
		const read = migrateShelterV2ToCurrent(doc as never) as unknown as Doc;
		expect(read.shelter_type).toBe('sports_centre');
		expect(read.area_type).toBe('indoor');
		expect(read.risk).toMatchObject({ elevation_m: 18 });
		expect(read.utilities).toMatchObject({ power_source: 'city_grid' });
		expect(read.common_areas).toMatchObject({ central_kitchen: true, parking_capacity: 50 });
		expect(read.zones.map((z) => z.type)).toEqual(['general', 'general', 'vulnerable', 'pet']);
	});

	it('upgrades an existing schema_v 1 doc and keeps what staff set outside the seed', () => {
		const existing = {
			_id: 'shelter:01EXISTING',
			_rev: '3-abc',
			type: 'shelter',
			schema_v: 1,
			code: 'SH001',
			status: 'open',
			feature_flags: { allow_pets: true }
		};
		const doc = build(0, existing);
		expect(doc._id).toBe('shelter:01EXISTING');
		expect(doc._rev).toBe('3-abc');
		expect(doc.schema_v).toBe(SHELTER_MASTER_SCHEMA_V);
		expect('status' in doc).toBe(false);
		expect(doc.operation_status).toBe('active');
		expect(doc.feature_flags).toEqual({ allow_pets: true });
	});

	it('keeps the operation status an existing doc already has', () => {
		const doc = build(1, { _id: 'shelter:01X', operation_status: 'full_capacity' });
		expect(doc.operation_status).toBe('full_capacity');
	});
});
