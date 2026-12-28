import { describe, expect, it } from 'vitest';
import { householdStatusSchema, stayStatusSchema } from '$lib/features/people/domain/people';
import { operationStatusSchema } from '$lib/features/shelters/domain/schema';
import { auditMasterType, auditNullText, auditValueText } from './value-labels';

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

describe('evacuee values', () => {
	it.each([
		['registered_via', 'api', 'ระบบภายนอก (API)'],
		['age', 34, '34 ปี'],
		['country', 'THAILAND', 'ไทย']
	])('%s %j reads %s', (field, value, text) => {
		expect(auditValueText('evacuee', field, value)).toBe(text);
	});

	it('names the stay zone and its start through the lookup', () => {
		const text = auditValueText(
			'evacuee',
			'current_stay',
			{ status: 'checked_in', zone: 'z1', since: '2026-12-12T09:38:00.000Z' },
			(code) => (code === 'z1' ? 'อาคารยิมเนเซียม 1' : code)
		);
		expect(text).toContain('โซน อาคารยิมเนเซียม 1');
		expect(text).toContain('ตั้งแต่ ');
		expect(text).not.toContain('2026-12-12T');
	});

	it('summarises consent without raw codes or ids', () => {
		const text = auditValueText('evacuee', 'consent', {
			mode: 'full',
			health: true,
			given_by: 'guardian',
			giver_evacuee_id: 'evacuee:x:sh001:0001',
			given_at: '2026-12-01T03:00:00.000Z',
			channel: 'staff',
			recorded_verbally_by: null
		});
		expect(text).toContain('ยินยอมเต็มรูปแบบ รวมข้อมูลสุขภาพ');
		expect(text).toContain('ผู้ปกครองให้แทน');
		expect(text).not.toMatch(/evacuee:|guardian|\{/);
	});

	it('summarises a card read without the citizen id', () => {
		const text = auditValueText('evacuee', 'card_snapshot', {
			citizen_id: '1234567890123',
			first_name_th: 'มานี',
			last_name_th: 'ใจดี',
			scanned_at: '2026-12-01T03:00:00.000Z',
			device_id: 'kiosk-1'
		});
		expect(text).toContain('มานี ใจดี');
		expect(text).not.toMatch(/1234567890123|kiosk-1/);
	});

	it('reads an empty gender as not specified', () => {
		expect(auditNullText('evacuee', 'gender')).toBe('ไม่ระบุ');
		expect(auditNullText('evacuee', 'phone')).toBeNull();
	});
});
