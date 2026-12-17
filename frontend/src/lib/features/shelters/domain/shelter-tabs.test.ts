import { describe, it, expect } from 'vitest';
import {
	SHELTER_TAB_FIELDS,
	SHELTER_TAB_IDS,
	applySavedTab,
	dirtyTabs,
	isTabDirty,
	parseShelterTab,
	resetTab,
	shelterTabFields,
	tabPatchInput,
	tabSlice,
	tabsSavedTogether
} from './shelter-tabs';

type Form = Parameters<typeof tabSlice>[0];
const asForm = (value: unknown) => value as Form;

const doc = {
	name: 'ศูนย์ A',
	is_external: false,
	zones: [
		{ code: 'Z1', name: 'โซนปกติ', capacity: 80, status: 'active', is_default: true },
		{ code: 'Z2', name: 'ลาน', capacity: 30, status: 'closed' }
	],
	capacity: 80,
	area_m2: 100,
	feature_flags: { allow_pets: true },
	food_distribution_points: [{ id: 'f1', name: 'ครัว' }],
	parking_points: [],
	common_areas: { central_kitchen: true, sub_storage: [{ id: 's1', name: 'คลัง' }] },
	admission_policy: { supported_vulnerable_groups: [] }
};

function copy<T>(v: T): T {
	return structuredClone(v);
}

describe('tab fields', () => {
	it('no top-level key is claimed by two tabs (common_areas is split by its child)', () => {
		const seen = new Map<string, string>();
		for (const tab of SHELTER_TAB_IDS) {
			for (const field of SHELTER_TAB_FIELDS[tab]) {
				expect(seen.has(field), `${field} in ${tab} and ${seen.get(field)}`).toBe(false);
				seen.set(field, tab);
			}
		}
	});

	it('parses a tab id and falls back to general', () => {
		expect(parseShelterTab('policy')).toBe('policy');
		expect(parseShelterTab('nope')).toBe('general');
		expect(parseShelterTab(null)).toBe('general');
	});
});

describe('tabSlice', () => {
	it('keeps only the tab fields, and splits common_areas between site and service points', () => {
		expect(Object.keys(tabSlice(asForm(doc), 'features'))).toEqual(['feature_flags']);
		expect(tabSlice(asForm(doc), 'site').common_areas).toEqual({ central_kitchen: true });
		expect(tabSlice(asForm(doc), 'service-points').common_areas).toEqual({
			sub_storage: doc.common_areas.sub_storage
		});
	});
});

describe('dirty tabs', () => {
	it('is clean for an unchanged copy', () => {
		expect(dirtyTabs(asForm(copy(doc)), asForm(doc))).toEqual([]);
	});

	it('flags only the tab whose fields changed', () => {
		const edited = copy(doc);
		edited.zones[0].capacity = 90;
		expect(dirtyTabs(asForm(edited), asForm(doc))).toEqual(['general']);
		const policy = copy(doc);
		policy.admission_policy.supported_vulnerable_groups = ['elderly'] as never;
		expect(dirtyTabs(asForm(policy), asForm(doc))).toEqual(['policy']);
	});

	it('keeps site and service points apart for common_areas', () => {
		const kitchen = copy(doc);
		kitchen.common_areas.central_kitchen = false;
		expect(dirtyTabs(asForm(kitchen), asForm(doc))).toEqual(['site']);
		const points = copy(doc);
		points.common_areas.sub_storage = [];
		expect(dirtyTabs(asForm(points), asForm(doc))).toEqual(['service-points']);
	});

	it('treats a null, an undefined and a missing key alike (the form fills schema defaults)', () => {
		const filled = copy(doc);
		filled.zones = filled.zones.map((z) => ({ ...z, closed_at: null, reason: undefined }));
		expect(isTabDirty(asForm(filled), asForm(doc), 'general')).toBe(false);
	});

	it('treats an empty list like a missing one (sections fill empty defaults on mount)', () => {
		const filled = copy(doc);
		(filled.admission_policy as Record<string, unknown>).pet_policy = { categories: [] };
		const base = copy(doc);
		(base.admission_policy as Record<string, unknown>).pet_policy = {};
		expect(isTabDirty(asForm(filled), asForm(base), 'policy')).toBe(false);
		(filled.admission_policy as Record<string, unknown>).pet_policy = { categories: ['x'] };
		expect(isTabDirty(asForm(filled), asForm(base), 'policy')).toBe(true);
	});

	it('ignores key order but not a changed value', () => {
		const reordered = { ...copy(doc), feature_flags: { allow_pets: true } };
		expect(isTabDirty(asForm(reordered), asForm(doc), 'features')).toBe(false);
		const changed = { ...copy(doc), feature_flags: { allow_pets: false } };
		expect(isTabDirty(asForm(changed), asForm(doc), 'features')).toBe(true);
	});

	it('is not dirty without a baseline', () => {
		expect(isTabDirty(asForm(doc), null, 'general')).toBe(false);
	});
});

describe('resetTab / applySavedTab', () => {
	it('resets one tab and leaves the others edited', () => {
		const edited = copy(doc);
		edited.name = 'เปลี่ยนชื่อ';
		edited.feature_flags = { allow_pets: false };
		const reset = resetTab(asForm(edited), asForm(doc), 'general');
		expect(reset.name).toBe('ศูนย์ A');
		expect(reset.feature_flags).toEqual({ allow_pets: false });
	});

	it('resetting site does not touch the service-point list in common_areas', () => {
		const edited = copy(doc);
		edited.common_areas = { central_kitchen: false, sub_storage: [] };
		const reset = resetTab(asForm(edited), asForm(doc), 'site');
		expect(reset.common_areas).toEqual({ central_kitchen: true, sub_storage: [] });
	});

	it('moves the baseline forward for the saved tab only', () => {
		const edited = copy(doc);
		edited.name = 'ใหม่';
		edited.area_m2 = 5;
		const next = applySavedTab(asForm(doc), asForm(edited), 'general');
		expect(next.name).toBe('ใหม่');
		expect(next.area_m2).toBe(100);
	});
});

describe('tabPatchInput', () => {
	it('derives capacity from the open zones on the general tab', () => {
		expect(tabPatchInput(asForm(doc), 'general').capacity).toBe(80);
	});

	it('sends the address with the general tab for an external shelter only', () => {
		const address = { province: 'สงขลา', district: 'หาดใหญ่', subdistrict: 'คอหงส์' };
		const ext = { ...doc, ...address, is_external: true, zones: [] };
		expect(tabPatchInput(asForm(ext), 'general')).toMatchObject(address);
		expect(tabPatchInput(asForm({ ...doc, ...address }), 'general')).not.toHaveProperty('province');
		const edited = { ...ext, province: 'ปัตตานี' };
		expect(dirtyTabs(asForm(edited), asForm(ext))).toEqual(['general']);
		expect(shelterTabFields(true).general).toContain('province');
		expect(shelterTabFields(true).site).toEqual([]);
		expect(shelterTabFields(false)).toBe(SHELTER_TAB_FIELDS);
	});

	it('leaves capacity out for an external shelter', () => {
		const ext = { ...doc, is_external: true, zones: [], capacity: undefined };
		expect(tabPatchInput(asForm(ext), 'general').capacity).toBeUndefined();
	});

	it('sends feature_flags with the three policies on the features tab, nothing else', () => {
		expect(Object.keys(tabPatchInput(asForm(doc), 'features')).sort()).toEqual(
			['admission_policy', 'feature_flags', 'luggage_policy', 'parking_policy'].sort()
		);
	});

	it('omits common_areas on service points when the points did not change', () => {
		const patch = tabPatchInput(asForm(doc), 'service-points', {
			loadedSubStorage: doc.common_areas.sub_storage as never,
			baseline: asForm(doc)
		});
		expect(patch).not.toHaveProperty('common_areas');
		expect(patch.food_distribution_points).toBeDefined();
	});

	it('sends the saved common_areas with the new points when they changed', () => {
		const edited = copy(doc);
		edited.common_areas.sub_storage = [];
		const patch = tabPatchInput(asForm(edited), 'service-points', {
			loadedSubStorage: doc.common_areas.sub_storage as never,
			baseline: asForm(doc)
		});
		expect(patch.common_areas).toEqual({ central_kitchen: true, sub_storage: [] });
	});

	it('never sends sub_storage from the site tab', () => {
		expect(tabPatchInput(asForm(doc), 'site').common_areas).toEqual({ central_kitchen: true });
	});
});

describe('feature flags and policies are saved together', () => {
	const withPolicies = {
		...doc,
		feature_flags: { allow_vehicles: true },
		parking_policy: { availability: 'available', supported_vehicles: [], rules: [] },
		luggage_policy: { limitation: 'no_limit', rules: [] }
	};
	const toggledOff = {
		...copy(withPolicies),
		feature_flags: { allow_vehicles: false },
		parking_policy: { availability: 'none', supported_vehicles: [], rules: [] }
	};

	it('links the features tab with the policy tab, and no other tab', () => {
		expect(tabsSavedTogether('features')).toEqual(['features', 'policy']);
		expect(tabsSavedTogether('policy')).toEqual(['features', 'policy']);
		expect(tabsSavedTogether('general')).toEqual(['general']);
		expect(tabsSavedTogether('site')).toEqual(['site']);
	});

	it('marks both tabs dirty when a feature toggle clears its policy', () => {
		expect(dirtyTabs(asForm(toggledOff), asForm(withPolicies))).toEqual(['features', 'policy']);
	});

	it.each(['features', 'policy'] as const)(
		'saving %s sends the flags and all three policies',
		(tab) => {
			const input = tabPatchInput(asForm(toggledOff), tab) as Record<string, unknown>;
			expect(Object.keys(input).sort()).toEqual(
				['admission_policy', 'feature_flags', 'luggage_policy', 'parking_policy'].sort()
			);
			expect(input.feature_flags).toEqual({ allow_vehicles: false });
			expect(input.parking_policy).toMatchObject({ availability: 'none' });
		}
	);

	it.each(['features', 'policy'] as const)('a saved %s clears the dirty mark on both', (tab) => {
		const baseline = applySavedTab(asForm(copy(withPolicies)), asForm(toggledOff), tab);
		expect(dirtyTabs(asForm(toggledOff), asForm(baseline))).toEqual([]);
	});

	it.each(['features', 'policy'] as const)('cancelling %s restores flags and policies', (tab) => {
		const restored = resetTab(asForm(copy(toggledOff)), asForm(withPolicies), tab);
		expect(restored.feature_flags).toEqual({ allow_vehicles: true });
		expect(restored.parking_policy).toMatchObject({ availability: 'available' });
		expect(dirtyTabs(asForm(restored), asForm(withPolicies))).toEqual([]);
	});

	it('leaves the other tabs untouched when saving features', () => {
		const edited = { ...copy(toggledOff), name: 'แก้ชื่อ' };
		const input = tabPatchInput(asForm(edited), 'features') as Record<string, unknown>;
		expect('name' in input).toBe(false);
		const baseline = applySavedTab(asForm(copy(withPolicies)), asForm(edited), 'features');
		expect(dirtyTabs(asForm(edited), asForm(baseline))).toEqual(['general']);
	});
});
