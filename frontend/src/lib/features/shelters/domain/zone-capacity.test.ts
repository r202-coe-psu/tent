import { describe, it, expect } from 'vitest';
import {
	canDeleteZone,
	hasDefaultZone,
	makeDefaultZone,
	sumClosedZoneCapacity,
	sumOpenZoneCapacity,
	withDefaultZone,
	zoneRuleIssues
} from './zone-capacity';

describe('sumOpenZoneCapacity', () => {
	it('counts only open zones', () => {
		const zones = [
			{ capacity: 80, status: 'active' as const },
			{ capacity: 40, status: 'active' as const },
			{ capacity: 30, status: 'closed' as const }
		];
		expect(sumOpenZoneCapacity(zones)).toBe(120);
		expect(sumClosedZoneCapacity(zones)).toBe(30);
	});

	it('is 0 for no zones and when every zone is closed', () => {
		expect(sumOpenZoneCapacity([])).toBe(0);
		expect(sumOpenZoneCapacity(undefined)).toBe(0);
		expect(sumOpenZoneCapacity([{ capacity: 80, status: 'closed' as const }])).toBe(0);
	});

	it('treats a zone without a status as open and an invalid capacity as 0', () => {
		expect(sumOpenZoneCapacity([{ capacity: 10 }, { capacity: Number.NaN }])).toBe(10);
	});
});

describe('default zone', () => {
	it('builds an open, empty-capacity general zone flagged is_default', () => {
		const zone = makeDefaultZone();
		expect(zone).toMatchObject({
			code: 'Z1',
			name: 'โซนปกติ',
			type: 'general',
			status: 'active',
			capacity: 0,
			is_default: true
		});
	});

	it('picks a code that is not taken', () => {
		expect(makeDefaultZone([{ code: 'Z1' }, { code: 'Z2' }]).code).toBe('Z3');
	});

	it('adds the default zone only when there are no zones', () => {
		expect(withDefaultZone([])).toHaveLength(1);
		expect(withDefaultZone(undefined)[0]?.is_default).toBe(true);
		const existing = [{ ...makeDefaultZone(), is_default: false, code: 'A' }];
		expect(withDefaultZone(existing)).toEqual(existing);
	});

	it('detects the flag and blocks deleting that zone only', () => {
		expect(hasDefaultZone([makeDefaultZone()])).toBe(true);
		expect(hasDefaultZone([{ capacity: 1 }])).toBe(false);
		expect(canDeleteZone({ is_default: true })).toBe(false);
		expect(canDeleteZone({ is_default: false })).toBe(true);
		expect(canDeleteZone({})).toBe(true);
	});
});

describe('zoneRuleIssues', () => {
	it('requires a zone for an internal shelter', () => {
		expect(zoneRuleIssues({ is_external: false, zones: [] })).toHaveLength(1);
		expect(zoneRuleIssues({ zones: null })).toHaveLength(1);
	});

	it('skips external shelters and bodies that did not send zones', () => {
		expect(zoneRuleIssues({ is_external: true, zones: [] })).toEqual([]);
		expect(zoneRuleIssues({ is_external: false })).toEqual([]);
		expect(zoneRuleIssues({ zones: [{}] })).toEqual([]);
	});
});
