import { describe, expect, it } from 'vitest';
import { householdStatusSchema, stayStatusSchema } from '$lib/features/people/domain/people';
import { operationStatusSchema } from '$lib/features/shelters/domain/schema';
import { auditMasterType, auditValueText } from './value-labels';

describe('auditValueText', () => {
	it.each([
		['household', 'status', 'checked_in', 'เช็คอินแล้ว'],
		['household', 'head_evacuee_id', 'evacuee:seed-st:sh002:0005', 'รหัส 0005'],
		['medical', 'blood_group', 'unknown', 'ไม่ทราบ'],
		['evacuee', 'gender', 'male', 'ชาย'],
		['evacuee', 'religion', 'muslim', 'อิสลาม (Islam)'],
		['evacuee', 'registered_via', 'kiosk', 'ตู้ Kiosk'],
		['evacuee', 'privacy', { search_excluded: true }, 'ไม่แสดง'],
		[
			'evacuee',
			'emergency_contact',
			{ name: 'มานี', phone: '0812345678', relation: 'แม่' },
			'มานี (แม่) 0812345678'
		],
		['evacuee', 'person_id', { cardType: 'passport', number: 'AB123' }, 'หนังสือเดินทาง AB123'],
		['medical', 'track', 'normal', 'ดูแลตามปกติ (Normal)'],
		['shelter', 'operation_status', 'closed', 'ปิดศูนย์ (Closed)'],
		['shelter', 'area_type', 'indoor', 'อาคารปิด (Indoor)'],
		[
			'user',
			'roles',
			['SH001:kitchen_staff', 'shelter:SH001'],
			'เจ้าหน้าที่ครัว (SH001), ศูนย์ SH001'
		],
		['thirdparty_client', 'allowed_scopes', ['location-read'], 'อ่านข้อมูลศูนย์']
	])('%s.%s uses the wording of its module', (type, field, value, text) => {
		expect(auditValueText(type, field, value)).toBe(text);
	});

	it('reads a stay as its status and zone', () => {
		expect(auditValueText('evacuee', 'current_stay', { status: 'active', zone: 'Z1' })).toBe(
			'เข้าพักแล้ว · โซน Z1'
		);
		expect(auditValueText('evacuee', 'current_stay', null)).toBe('—');
	});

	it('shows a moment as a Thai date', () => {
		expect(auditValueText('api_key', 'expires_at', '2026-12-31T00:00:00.000Z')).toContain('2569');
	});

	it('knows every status a module can store', () => {
		const raw = [
			...householdStatusSchema.options.map((v) => ['household', 'status', v]),
			...operationStatusSchema.options.map((v) => ['shelter', 'operation_status', v])
		].filter(([type, field, v]) => auditValueText(type, field, v) === v);
		expect(raw).toEqual([]);
		for (const status of stayStatusSchema.options) {
			expect(auditValueText('evacuee', 'current_stay', { status })).not.toContain(status);
		}
	});

	it('falls back to the plain value', () => {
		expect(auditValueText('household', 'status', 'brand_new')).toBe('brand_new');
		expect(auditValueText('household', 'status', 'constructor')).toBe('constructor');
		expect(auditValueText('shelter', 'capacity', 150)).toBe('150');
		expect(auditValueText('constructor', 'name', 'x')).toBe('x');
	});

	it('applies the labels of the master list to its codes', () => {
		const label = (code: string) => ({ seafood: 'อาหารทะเล' })[code] ?? '';
		expect(auditValueText('medical', 'allergies', ['seafood', 'ฝุ่น'], label)).toBe(
			'อาหารทะเล, ฝุ่น'
		);
	});
});

describe('auditMasterType', () => {
	it('names the master list behind a field', () => {
		expect(auditMasterType('medical', 'allergies')).toBe('allergy');
		expect(auditMasterType('shelter', 'site_kind')).toBe('site_kind');
		expect(auditMasterType('shelter', 'name')).toBeNull();
	});
});
