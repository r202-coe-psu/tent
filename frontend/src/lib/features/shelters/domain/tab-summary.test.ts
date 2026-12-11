import { describe, expect, it } from 'vitest';
import { DEFAULT_SHELTER_FEATURE_FLAGS } from './schema';
import { enabledFeatureCount, isTabIncomplete, tabSummary } from './tab-summary';

const zones = [
	{ code: 'Z1', name: 'โซนปกติ', capacity: 80, status: 'active' },
	{ code: 'Z2', name: 'ลาน', capacity: 30, status: 'closed' }
];

describe('tabSummary', () => {
	it('counts the zones on the general row, and leaves them out for an external shelter', () => {
		expect(tabSummary({ zones } as never, 'general')).toBe('ชื่อ · สถานะ · ที่ตั้ง · 2 โซน');
		expect(tabSummary({ is_external: true }, 'general')).toBe('ชื่อ · สถานะ · ที่ตั้ง');
	});

	it('counts the enabled features out of every known flag', () => {
		const total = Object.keys(DEFAULT_SHELTER_FEATURE_FLAGS).length;
		const data = { feature_flags: { allow_pets: true, public_visible: true, unknown_flag: true } };
		expect(enabledFeatureCount(data as never)).toEqual({ on: 2, total });
		expect(tabSummary(data as never, 'features')).toBe(`เปิดอยู่ 2 จาก ${total} ฟีเจอร์`);
	});

	it('counts each kind of service point', () => {
		const data = {
			food_distribution_points: [{}, {}],
			common_areas: { sub_storage: [{}, {}, {}] },
			parking_points: [{}]
		};
		expect(tabSummary(data as never, 'service-points')).toBe('อาหาร 2 · เก็บของ 3 · จอดรถ 1');
		expect(tabSummary({}, 'service-points')).toBe('อาหาร 0 · เก็บของ 0 · จอดรถ 0');
	});
});

describe('isTabIncomplete', () => {
	it('flags the general tab when a zone has no capacity or every zone is closed', () => {
		expect(isTabIncomplete({ zones } as never, 'general')).toBe(false);
		expect(isTabIncomplete({ zones: [] }, 'general')).toBe(true);
		expect(isTabIncomplete({ zones: [{ ...zones[0], capacity: 0 }] } as never, 'general')).toBe(
			true
		);
		expect(isTabIncomplete({ zones: [zones[1]] } as never, 'general')).toBe(true);
		expect(isTabIncomplete({ is_external: true, zones: [] }, 'general')).toBe(false);
	});

	it('flags the site tab when any of its sections is not fully filled', () => {
		expect(isTabIncomplete({}, 'site')).toBe(true);
	});

	it('flags the policy tab until every policy section is filled', () => {
		const complete = {
			admission_policy: {
				supported_vulnerable_groups: ['elderly_dependent'],
				pet_policy: { policy: 'no_pets' }
			},
			luggage_policy: { limitation: 'no_limit', rules: ['no_hazardous_items'], rules_other: 'x' },
			parking_policy: { availability: 'none', rules: ['no_liability'], rules_other: 'y' }
		};
		expect(isTabIncomplete(complete as never, 'policy')).toBe(false);
		expect(isTabIncomplete({}, 'policy')).toBe(true);
	});

	it('never flags the features or service-points tabs', () => {
		expect(isTabIncomplete({}, 'features')).toBe(false);
		expect(isTabIncomplete({}, 'service-points')).toBe(false);
	});
});
