import { describe, expect, it } from 'vitest';
import {
	AUDIT_MODULE_LABELS,
	auditModuleLabel,
	auditChangeValue,
	auditEntityLabel,
	auditEventLabel,
	auditFieldLabel
} from './labels';

describe('audit labels', () => {
	it('labels known events, role grants and falls back to the raw code', () => {
		expect(auditEventLabel('shelter.updated')).toBe('แก้ไขข้อมูลศูนย์');
		expect(auditEventLabel('role_grant.issued')).toBe('ให้สิทธิ์ชั่วคราว');
		expect(auditEventLabel('role_grant.unknown_verb')).toBe('สิทธิ์ชั่วคราว (unknown_verb)');
		expect(auditEventLabel('shelter_closed')).toBe('ปรับสถานะของผู้พักพิงเนื่องจากปิดศูนย์');
		expect(auditEventLabel('cross_shelter_verification.search')).toBe('ค้นหาอาสาสมัครข้ามศูนย์');
		expect(auditEventLabel('audit.other')).toBe('รายการอื่น ๆ');
		expect(auditEventLabel('something.new')).toBe('something.new');
		expect(auditEventLabel('evacuee.updated')).toBe('แก้ไขข้อมูลผู้พักพิง');
		expect(auditEventLabel('item_master.deleted')).toBe('ลบสินค้า');
		expect(auditEventLabel('user.staff_card_rotated')).toBe('หมุนบัตร QR เจ้าหน้าที่');
	});

	it('labels every department in Thai, and nothing for an entry without one', () => {
		expect(AUDIT_MODULE_LABELS).toEqual({
			registration: 'ทะเบียน',
			donation: 'รับบริจาค',
			volunteer: 'อาสาสมัคร',
			kitchen: 'ครัว',
			facility: 'สถานที่',
			security: 'รักษาความปลอดภัย',
			admin: 'บริหาร',
			pr: 'ประชาสัมพันธ์',
			system: 'ระบบ'
		});
		expect(auditModuleLabel('kitchen')).toBe('ครัว');
		expect(auditModuleLabel(undefined)).toBe('');
	});

	it('labels entity types', () => {
		expect(auditEntityLabel('shelter')).toBe('ศูนย์พักพิง');
		expect(auditEntityLabel('evacuee')).toBe('ผู้พักพิง');
		expect(auditEntityLabel('donation')).toBe('การบริจาค');
		expect(auditEntityLabel('volunteer')).toBe('อาสาสมัคร');
		expect(auditEntityLabel('stock_transfer')).toBe('stock_transfer');
	});

	it('labels a field by its record type', () => {
		expect(auditFieldLabel('evacuee', 'photo')).toBe('รูปถ่าย');
		expect(auditFieldLabel('medical', 'allergies')).toBe('ประวัติการแพ้');
		expect(auditFieldLabel('shelter', 'name')).toBe('ชื่อศูนย์พักพิง');
		expect(auditFieldLabel('user', 'name')).toBe('ชื่อผู้ใช้');
	});

	it('falls back to the raw field name', () => {
		expect(auditFieldLabel('evacuee', 'brand_new_field')).toBe('brand_new_field');
		expect(auditFieldLabel('stock_transfer', 'qty')).toBe('qty');
		expect(auditFieldLabel('evacuee', 'constructor')).toBe('constructor');
		expect(auditFieldLabel('constructor', 'name')).toBe('name');
	});

	it('formats change values', () => {
		expect(auditChangeValue(null)).toBe('—');
		expect(auditChangeValue(['a', 'b'])).toBe('a, b');
		expect(auditChangeValue(true)).toBe('ใช่');
		expect(auditChangeValue(150)).toBe('150');
	});

	it('shows nested values as JSON instead of [object Object]', () => {
		expect(auditChangeValue({ status: 'arrived', zone: 'B' })).toBe(
			'{"status":"arrived","zone":"B"}'
		);
		expect(auditChangeValue([{ item_id: 'rice', qty: 2 }])).toBe('[{"item_id":"rice","qty":2}]');
		expect(auditChangeValue([])).toBe('—');
	});
});
