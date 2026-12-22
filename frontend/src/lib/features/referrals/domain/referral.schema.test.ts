import { describe, it, expect } from 'vitest';
import {
	capacityInputSchema,
	medicalInputSchema,
	resourceInputSchema,
	referralSchema,
	referralReadSchema,
	isReferral,
	referralFilterSchema,
	referralListQuerySchema
} from './referral.schema';

// Base v1 medical-emergency doc (same shape as the existing fixtures in referral.test.ts)
const v1Medical = {
	_id: 'referral:01F8MECHEXAMPLEDOCID12345',
	type: 'referral',
	schema_v: 1,
	shelter_code: 'SH001',
	created_at: '2026-07-11T05:00:00.000Z',
	updated_at: '2026-07-11T05:00:00.000Z',
	created_by: 'Staff A',
	evacuee_id: 'evacuee:01F8MECHEVACUEEID1234567',
	referral_type: 'medical-emergency',
	to_org: { name: 'General Hospital', kind: 'hospital', contact: '0812345678' },
	reason: 'Requires urgent medical care',
	urgency: 'urgent',
	status: 'closed',
	timeline: {}
};

const v2Medical = {
	...v1Medical,
	schema_v: 2,
	close_reason: 'ผู้พักพิงกลับบ้านแล้ว'
};

describe('Referral schema_v 1|2 reader (CR-167 FR-C1, FR-C4)', () => {
	it('accepts a v1 document unchanged and does not add close_reason', () => {
		const parsed = referralSchema.parse(v1Medical);
		expect(parsed.schema_v).toBe(1);
		expect(parsed).not.toHaveProperty('close_reason');
		expect(isReferral(v1Medical)).toBe(true);
	});

	it('accepts a v2 document carrying close_reason', () => {
		expect(() => referralSchema.parse(v2Medical)).not.toThrow();
		expect(isReferral(v2Medical)).toBe(true);
	});

	it('keeps close_reason in the parsed output (not stripped)', () => {
		const parsed = referralReadSchema.parse(v2Medical);
		expect(parsed.schema_v).toBe(2);
		expect(parsed.close_reason).toBe('ผู้พักพิงกลับบ้านแล้ว');
	});

	it('accepts close_reason on every referral_type', () => {
		const capacity = {
			...v2Medical,
			referral_type: 'capacity',
			to_shelter_code: 'SH002',
			to_org: undefined
		};
		const resource = {
			...v2Medical,
			referral_type: 'resource',
			to_org: { name: 'Supplier Co.' }
		};
		const legacy = { ...v2Medical, referral_type: undefined, to_org: undefined };

		expect(isReferral(capacity)).toBe(true);
		expect(isReferral(resource)).toBe(true);
		expect(isReferral(legacy)).toBe(true);
	});

	it('accepts close_reason of exactly 2000 characters', () => {
		const doc = { ...v2Medical, close_reason: 'ก'.repeat(2000) };
		expect(isReferral(doc)).toBe(true);
		expect(() => referralSchema.parse(doc)).not.toThrow();
	});

	it('rejects close_reason longer than 2000 characters', () => {
		const doc = { ...v2Medical, close_reason: 'a'.repeat(2001) };
		expect(isReferral(doc)).toBe(false);

		const result = referralSchema.safeParse(doc);
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.some((i) => i.path[0] === 'close_reason')).toBe(true);
		}
	});

	it('rejects an over-length close_reason even on a v1 document', () => {
		// schema_v is kept at 1 so the failure is caused by length alone
		const doc = { ...v1Medical, close_reason: 'a'.repeat(2001) };
		const result = referralSchema.safeParse(doc);
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.some((i) => i.path[0] === 'close_reason')).toBe(true);
		}
	});

	it('accepts schema_v 3 (M5) and rejects values outside 1–3', () => {
		expect(isReferral({ ...v1Medical, schema_v: 3 })).toBe(true);
		expect(isReferral({ ...v1Medical, schema_v: 4 })).toBe(false);
		expect(isReferral({ ...v1Medical, schema_v: 0 })).toBe(false);
	});
});

describe('evacuee_summary last_name', () => {
	const base = {
		_id: 'referral:01',
		type: 'referral',
		schema_v: 1,
		referral_type: 'medical-emergency',
		shelter_code: 'SH001',
		evacuee_id: 'evacuee:01',
		reason: 'ต้องการการรักษา',
		urgency: 'normal',
		status: 'draft',
		timeline: {},
		to_org: { name: 'โรงพยาบาลทดสอบ', kind: 'hospital' },
		created_at: '2026-10-14T08:00:00.000Z',
		updated_at: '2026-10-14T08:00:00.000Z',
		created_by: 'staff1'
	};

	it('accepts an empty last_name (mononym), matching what registration accepts', () => {
		const doc = { ...base, evacuee_summary: { first_name: 'ทดสอบ', last_name: '' } };
		expect(isReferral(doc)).toBe(true);
	});

	it('still requires a first_name', () => {
		const doc = { ...base, evacuee_summary: { first_name: '', last_name: 'ใจดี' } };
		expect(isReferral(doc)).toBe(false);
	});
});

describe('list filter schemas accept the tracking channel (CR-274 FR-4a, AC-3a)', () => {
	it.each(['m5', 'tracking'])('referralFilterSchema accepts dispatch_mode %s', (mode) => {
		expect(referralFilterSchema.parse({ dispatch_mode: mode }).dispatch_mode).toBe(mode);
	});

	it('referralListQuerySchema accepts dispatch_mode and referral_type and rejects others', () => {
		expect(
			referralListQuerySchema.parse({ dispatch_mode: 'tracking', referral_type: 'resource' })
		).toMatchObject({ dispatch_mode: 'tracking', referral_type: 'resource' });
		expect(referralListQuerySchema.safeParse({ dispatch_mode: 'phone' }).success).toBe(false);
		expect(referralListQuerySchema.safeParse({ referral_type: 'bogus' }).success).toBe(false);
	});
});

describe('referral input schemas — Thai validation messages (#1646)', () => {
	const base = { evacuee_id: 'evacuee:01A', reason: '', urgency: 'normal' as const, notes: '' };
	const messages = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
		result.error?.issues.map((i) => i.message) ?? [];

	it('reports one Thai message for an empty destination shelter, with no same-shelter text', () => {
		const result = capacityInputSchema.safeParse({
			...base,
			referral_type: 'capacity',
			to_shelter_code: ''
		});

		expect(messages(result)).toEqual(['กรุณากรอกเหตุผลการส่งต่อ', 'กรุณาเลือกศูนย์ปลายทาง']);
	});

	it('reports a Thai format message for a malformed shelter code', () => {
		const result = capacityInputSchema.safeParse({
			...base,
			reason: 'เต็ม',
			referral_type: 'capacity',
			to_shelter_code: 'XX1'
		});

		expect(messages(result)).toEqual(['รหัสศูนย์ไม่ถูกต้อง']);
	});

	it('accepts widened shelter codes and rejects lowercase ones, like the shared shelter code', () => {
		const parse = (code: string) =>
			capacityInputSchema.safeParse({
				...base,
				reason: 'เต็ม',
				referral_type: 'capacity',
				to_shelter_code: code
			});

		expect(parse('SH1000').success).toBe(true);
		expect(messages(parse('sh001'))).toEqual(['รหัสศูนย์ไม่ถูกต้อง']);
	});

	it('names the missing organisation per type, in Thai', () => {
		const resource = resourceInputSchema.safeParse({
			...base,
			reason: 'x',
			referral_type: 'resource',
			to_org: { name: '' }
		});
		const medical = medicalInputSchema.safeParse({
			...base,
			reason: 'x',
			referral_type: 'medical-emergency',
			to_org: { name: '' }
		});

		expect(messages(resource)).toEqual(['กรุณากรอกชื่อหน่วยงานปลายทาง']);
		expect(messages(medical)).toEqual(['กรุณากรอกชื่อสถานพยาบาลปลายทาง']);
	});

	it('treats whitespace-only reason and organisation names as empty', () => {
		const resource = resourceInputSchema.safeParse({
			...base,
			reason: '   ',
			referral_type: 'resource',
			to_org: { name: '  ' }
		});
		const medical = medicalInputSchema.safeParse({
			...base,
			reason: 'x',
			referral_type: 'medical-emergency',
			to_org: { name: '  ' }
		});

		expect(messages(resource)).toEqual([
			'กรุณากรอกเหตุผลการส่งต่อ',
			'กรุณากรอกชื่อหน่วยงานปลายทาง'
		]);
		expect(messages(medical)).toEqual(['กรุณากรอกชื่อสถานพยาบาลปลายทาง']);
	});

	it('uses Thai for the length limits', () => {
		const result = resourceInputSchema.safeParse({
			...base,
			reason: 'ก'.repeat(2001),
			notes: 'ก'.repeat(2001),
			referral_type: 'resource',
			to_org: { name: 'หน่วยงาน' }
		});

		expect(messages(result)).toEqual([
			'เหตุผลต้องไม่เกิน 2000 ตัวอักษร',
			'หมายเหตุต้องไม่เกิน 2000 ตัวอักษร'
		]);
	});
});
