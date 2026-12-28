import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee } from '../../domain/people';
import EvacueeProfilePersonalCard from './evacuee-profile-personal-card.svelte';

const evacuee: Evacuee = {
	_id: 'evacuee:test-123',
	_rev: '1-abc',
	type: 'evacuee',
	schema_v: 9,
	first_name: 'Anna',
	last_name: 'Schmidt',
	nickname: 'Annie',
	gender: 'female',
	age: 40,
	birth_year: 2527,
	religion: 'christian',
	phone: '0812345678',
	person_id: { cardType: 'passport', number: 'C01X00T47' },
	country: 'GERMANY',
	vulnerable_groups: [],
	special_needs: [],
	current_stay: { status: 'arriving', zone: null, since: '2026-09-02T10:00:00.000Z' },
	privacy: { search_excluded: false },
	registered_via: 'staff',
	household_id: null,
	shelter_code: 'SH001',
	created_at: '2026-09-02T10:00:00.000Z',
	created_by: 'staff-1',
	updated_at: '2026-09-02T10:00:00.000Z'
};

function renderCard(language: 'th' | 'en', person: Evacuee = evacuee) {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(EvacueeProfilePersonalCard, {
			props: { evacuee: person, readonly: false, onOpenEdit: () => {} }
		}).body;
	} finally {
		langState.current = previous;
	}
}

describe('EvacueeProfilePersonalCard', () => {
	it('shows English labels and no Thai text when the staff language is EN', () => {
		const body = renderCard('en');
		expect(body).toContain('Personal information');
		expect(body).toContain('Full name');
		expect(body).toContain('Passport');
		expect(body).toContain('Female');
		expect(body).toContain('Germany');
		expect(body).toContain('Christian');
		expect(body).toContain('C.E. 1984');
		expect(body).not.toMatch(/[฀-๿]/);
	});

	it('keeps the Thai labels when the staff language is TH', () => {
		const body = renderCard('th');
		expect(body).toContain('ข้อมูลส่วนบุคคล');
		expect(body).toContain('ชื่อ - นามสกุล');
		expect(body).toContain('หนังสือเดินทาง');
		expect(body).toContain('หญิง');
		expect(body).toContain('เยอรมนี');
		expect(body).toContain('40 ปี');
		expect(body).toContain('พ.ศ. 2527');
		expect(body).toContain('แก้ไขข้อมูลส่วนบุคคล');
	});

	it('shows the design rows with the card address and the full birth date when the card was scanned', () => {
		const scanned = {
			...evacuee,
			person_id: { cardType: 'national_id', number: '1909900000003' },
			card_snapshot: {
				citizen_id: '1909900000003',
				birth_date: '1992-03-14',
				address_no: '45/2',
				village_no: 'ม.3',
				subdistrict: 'คอหงส์',
				district: 'หาดใหญ่',
				province: 'สงขลา',
				postal_code: '90110',
				scanned_at: '2026-09-02T10:00:00.000Z',
				device_id: 'kiosk-1'
			}
		} as Evacuee;
		const body = renderCard('th', scanned);
		expect(body).toContain('ที่อยู่ตามบัตร');
		expect(body).toContain('45/2 ม.3 ต.คอหงส์ อ.หาดใหญ่ จ.สงขลา 90110');
		expect(body).toContain('วันเกิด');
		expect(body).toContain('14 มี.ค. 2535 (40 ปี)');
		expect(body).toContain('เลขบัตรประชาชน');
		expect(body).toContain('เบอร์โทร');
	});

	it('falls back to the birth year when nothing was scanned and still lists the card address row', () => {
		const body = renderCard('th');
		expect(body).toContain('ที่อยู่ตามบัตร');
		expect(body).toContain('พ.ศ. 2527 (40 ปี)');
		expect(body).not.toContain('มี.ค.');
	});

	it('shows the free-text religion next to "other"', () => {
		const body = renderCard('th', { ...evacuee, religion: 'other', religion_other: ' ซิกข์ ' });
		expect(body).toContain('อื่นๆ (ซิกข์)');
	});

	it('shows plain "other" when no religion text was entered', () => {
		const body = renderCard('th', { ...evacuee, religion: 'other', religion_other: '  ' });
		expect(body).toContain('อื่นๆ');
		expect(body).not.toContain('อื่นๆ (');
	});
});
