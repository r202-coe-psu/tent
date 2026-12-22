import { describe, expect, it } from 'vitest';
import { accessNoticeText, holdsNoShelterRole, roleNameEn } from './access-notice';

const label = (role: string) => (role === 'kitchen_staff' ? 'ฝ่ายครัว' : role);
const date = () => '20 พ.ย. 69';

describe('holdsNoShelterRole (#1077)', () => {
	it('is true only without any shelter role and without system admin', () => {
		expect(holdsNoShelterRole([])).toBe(true);
		expect(holdsNoShelterRole(['shelter:SH001', 'SH001:kitchen_staff'])).toBe(false);
		expect(holdsNoShelterRole(['system_admin'])).toBe(false);
	});
});

describe('accessNoticeText (#1077)', () => {
	it('tells an account that never had a role whom to ask', () => {
		expect(accessNoticeText({ kind: 'none' }, label, date).title).toBe(
			'บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งานในศูนย์ใด'
		);
	});

	it('says when and where an expired grant ended', () => {
		const text = accessNoticeText(
			{
				kind: 'ended',
				shelter_code: 'SH001',
				shelter_name: 'ศูนย์หนึ่ง',
				role: 'kitchen_staff',
				reason: 'expired',
				ended_at: '2026-11-20T00:00:00.000Z'
			},
			label,
			date
		);
		expect(text.title).toBe('สิทธิ์ใช้งานระบบของคุณหมดอายุแล้ว');
		expect(text.body).toContain('ฝ่ายครัว');
		expect(text.body).toContain('ศูนย์หนึ่ง');
		expect(text.body).toContain('20 พ.ย. 69');
		expect(text.body).toContain('ติดต่อผู้ประสานงานอาสาสมัคร');
	});

	it('names the role without the shelter code the sentence already gives', () => {
		const text = accessNoticeText(
			{
				kind: 'ended',
				shelter_code: 'SH001',
				shelter_name: 'ศูนย์หนึ่ง',
				role: 'SH001:kitchen_staff',
				reason: 'expired',
				ended_at: '2026-11-20T00:00:00.000Z'
			},
			label,
			date
		);
		expect(text.body).toBe(
			'สิทธิ์ตำแหน่งฝ่ายครัว ที่ศูนย์หนึ่ง สิ้นสุดเมื่อ 20 พ.ย. 69 — ติดต่อผู้ประสานงานอาสาสมัครของศูนย์เพื่อขอสิทธิ์ใหม่'
		);
		expect(text.body).not.toContain('SH001');
		expect(text.body).not.toMatch(/\s{2}/);
	});

	it('names a revoked grant as revoked', () => {
		const text = accessNoticeText(
			{
				kind: 'ended',
				shelter_code: 'SH001',
				shelter_name: 'ศูนย์หนึ่ง',
				role: '',
				reason: 'revoked',
				ended_at: '2026-11-20T00:00:00.000Z'
			},
			label,
			date
		);
		expect(text.title).toBe('สิทธิ์ใช้งานระบบของคุณถูกเพิกถอนแล้ว');
		expect(text.body).toContain('สิทธิ์ที่ศูนย์หนึ่ง');
	});
});

describe('accessNoticeText in English (#1077)', () => {
	it('names the role, shelter and date in English', () => {
		const text = accessNoticeText(
			{
				kind: 'ended',
				shelter_code: 'SH001',
				shelter_name: 'Shelter One',
				role: 'SH001:kitchen_staff',
				reason: 'expired',
				ended_at: '2026-11-20T00:00:00.000Z'
			},
			roleNameEn,
			date,
			'en'
		);
		expect(text.title).toBe('Your system access has expired');
		expect(text.body).toBe(
			"Your Kitchen staff access at Shelter One ended on 20 พ.ย. 69 — contact the shelter's volunteer coordinator to ask for access again"
		);
	});

	it('leaves the role out when the audit kept none, without doubled spaces', () => {
		const text = accessNoticeText(
			{
				kind: 'ended',
				shelter_code: 'SH001',
				shelter_name: 'Shelter One',
				role: '',
				reason: 'revoked',
				ended_at: '2026-11-20T00:00:00.000Z'
			},
			roleNameEn,
			date,
			'en'
		);
		expect(text.body).toContain('Your access at Shelter One');
		expect(text.body).not.toMatch(/\s{2}/);
	});

	it('has English for an account that never had a role', () => {
		expect(accessNoticeText({ kind: 'none' }, roleNameEn, date, 'en').title).toBe(
			'This account has no access to any shelter yet'
		);
	});
});
