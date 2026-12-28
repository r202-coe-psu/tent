import { describe, expect, it } from 'vitest';
import {
	editsSubStorage,
	shelterFormSchema,
	withoutFormMeta,
	type ShelterForm
} from './shelter-form';
import type { SubStorageItem } from './schema';

const point = { id: 'a', name: 'คลัง', types: ['general'] } as unknown as SubStorageItem;

function formData(over: Partial<ShelterForm> = {}): ShelterForm {
	return {
		name: 'ศูนย์ทดสอบ',
		capacity: 10,
		common_areas: { helipad: true, sub_storage: [{ ...point }] },
		_rev: '7-abc',
		_loaded_sub_storage: [{ ...point }],
		...over
	} as ShelterForm;
}

describe('shelterFormSchema (CR-230 A1)', () => {
	it('keeps the load bookkeeping through parsing, without validating the snapshot', () => {
		const shape = shelterFormSchema.shape;
		expect(shape._rev.safeParse('7-abc').success).toBe(true);
		expect(shape._loaded_sub_storage.safeParse([{ anything: 1 }]).success).toBe(true);
		expect(shape._loaded_sub_storage.safeParse(undefined).success).toBe(true);
	});
});

describe('shelterFormSchema external invariants (CR-252)', () => {
	const base = {
		name: 'x',
		site_kind: 'evacuation_center',
		facilities: {},
		common_areas: {},
		utilities: {},
		risk: {},
		zones: []
	};

	it('accepts an external form without capacity, locked at unknown', () => {
		const r = shelterFormSchema.safeParse({
			...base,
			is_external: true,
			operation_status: 'unknown'
		});
		expect(r.success).toBe(true);
	});

	it('rejects an external form with a normal status', () => {
		expect(
			shelterFormSchema.safeParse({ ...base, is_external: true, operation_status: 'active' })
				.success
		).toBe(false);
	});

	const zone = { code: 'Z1', name: 'โซนปกติ', capacity: 10, is_default: true };

	it('rejects a regular form at unknown, and accepts one without a typed capacity', () => {
		expect(shelterFormSchema.safeParse({ ...base, zones: [zone] }).success).toBe(true);
		expect(
			shelterFormSchema.safeParse({ ...base, zones: [zone], operation_status: 'unknown' }).success
		).toBe(false);
	});

	it('requires at least one zone for a regular form', () => {
		const r = shelterFormSchema.safeParse({ ...base, capacity: 10 });
		expect(r.success).toBe(false);
		expect(r.error?.issues[0].path).toEqual(['zones']);
	});

	it('requires a zone capacity above 0', () => {
		const r = shelterFormSchema.safeParse({ ...base, zones: [{ ...zone, capacity: 0 }] });
		expect(r.success).toBe(false);
	});
});

describe('withoutFormMeta', () => {
	it('strips _rev and _loaded_sub_storage and keeps every stored field', () => {
		const fields = withoutFormMeta(formData());
		expect(fields).not.toHaveProperty('_rev');
		expect(fields).not.toHaveProperty('_loaded_sub_storage');
		expect(fields.common_areas.sub_storage).toEqual([point]);
	});
});

describe('editsSubStorage', () => {
	it('is false when the points equal what the form loaded', () => {
		expect(editsSubStorage(formData())).toBe(false);
	});

	it('is true when a point was added, removed or changed', () => {
		const added = formData({
			common_areas: { sub_storage: [point, { ...point, id: 'b' }] } as ShelterForm['common_areas']
		});
		expect(editsSubStorage(added)).toBe(true);
		const removed = formData({
			common_areas: { sub_storage: [] } as unknown as ShelterForm['common_areas']
		});
		expect(editsSubStorage(removed)).toBe(true);
	});
});
