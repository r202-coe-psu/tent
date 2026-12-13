import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee, Medical, Screening } from '../../domain/people';
import EvacueeProfileHealthCard from './evacuee-profile-health-card.svelte';

// The master-data query hits CouchDB; serve a small fixed list per type instead.
vi.mock('$lib/features/master-data', async (importOriginal) => {
	const items = {
		chronic_disease: [{ code: 'diabetes', label_th: 'เบาหวาน', label_en: 'Diabetes' }],
		allergy: [{ code: 'penicillin', label_th: 'เพนิซิลลิน', label_en: 'Penicillin' }],
		vulnerable_group: [{ code: 'wheelchair', label_th: 'ใช้รถเข็น', label_en: 'Wheelchair user' }]
	} as Record<string, unknown[]>;
	return {
		...(await importOriginal<typeof import('$lib/features/master-data')>()),
		useMasterData: (type: () => string) => ({
			data: { items: items[type()] ?? [] },
			isPending: false
		})
	};
});

const evacuee: Evacuee = {
	_id: 'evacuee:test-123',
	_rev: '1-abc',
	type: 'evacuee',
	schema_v: 9,
	first_name: 'Anna',
	last_name: 'Schmidt',
	gender: 'female',
	age: 40,
	vulnerable_groups: ['wheelchair'],
	special_needs: ['Hearing aid'],
	current_stay: { status: 'arriving', zone: null, since: '2026-09-02T10:00:00.000Z' },
	privacy: { search_excluded: false },
	registered_via: 'staff',
	household_id: null,
	shelter_code: 'SH001',
	created_at: '2026-09-02T10:00:00.000Z',
	created_by: 'staff-1',
	updated_at: '2026-09-02T10:00:00.000Z'
} as Evacuee;

const medical: Medical = {
	_id: 'medical:test-123',
	_rev: '1-abc',
	type: 'medical',
	schema_v: 9,
	evacuee_id: 'evacuee:test-123',
	blood_group: 'O',
	conditions: ['diabetes'],
	medications: ['Metformin'],
	allergies: ['penicillin'],
	track: 'fast_track',
	notes: 'Weekly check',
	created_at: '2026-09-02T10:00:00.000Z',
	created_by: 'staff-1',
	updated_at: '2026-09-02T10:00:00.000Z'
} as Medical;

const screening: Screening = {
	_id: 'screening:test-123',
	_rev: '1-abc',
	type: 'screening',
	schema_v: 9,
	evacuee_id: 'evacuee:test-123',
	symptoms: ['dengue', 'measles'],
	track: 'fast_track',
	notes: 'Mild fever',
	screened_at: '2026-09-02T10:00:00.000Z',
	created_at: '2026-09-02T10:00:00.000Z',
	created_by: 'staff-1',
	updated_at: '2026-09-02T10:00:00.000Z'
} as Screening;

function renderCard(
	language: 'th' | 'en',
	data: { evacuee: Evacuee; medical: Medical | null; screening: Screening | null } = {
		evacuee,
		medical,
		screening
	}
) {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(EvacueeProfileHealthCard, {
			props: { ...data, readonly: false, onOpenEdit: () => {} }
		}).body;
	} finally {
		langState.current = previous;
	}
}

describe('EvacueeProfileHealthCard', () => {
	it('splits health data and vulnerability into the two design cards in Thai', () => {
		const body = renderCard('th');
		expect(body).toContain('ข้อมูลสุขภาพ');
		expect(body).toContain('ความเปราะบางและความต้องการพิเศษ');
		for (const label of [
			'โรคประจำตัว',
			'หมู่เลือด',
			'ยาที่ใช้ประจำ',
			'การแพ้อาหารและยา',
			'กลุ่มเปราะบาง',
			'ความต้องการพิเศษ'
		]) {
			expect(body, label).toContain(label);
		}
		expect(body).toContain('เบาหวาน');
		expect(body).toContain('Metformin');
		expect(body).toContain('เพนิซิลลิน');
		expect(body).toContain('ใช้รถเข็น');
		expect(body).toContain('Hearing aid');
		expect(body).toContain('แก้ไขข้อมูลสุขภาพ');
	});

	it('shows the blood group as a plain value', () => {
		expect(renderCard('th')).toMatch(/หมู่เลือด<\/span>\s*<span[^>]*>O<\/span>/);
	});

	it('keeps the fast-track, EWAR and care-note details when the data has them', () => {
		const body = renderCard('th');
		expect(body).toContain('Fast track');
		expect(body).toContain('ไข้เลือดออก');
		expect(body).toContain('โรคหัด (ไข้ร่วมกับผื่น)');
		expect(body).toContain('Mild fever');
		expect(body).toContain('Weekly check');
	});

	it('shows English labels and no Thai text when the staff language is EN', () => {
		const body = renderCard('en');
		expect(body).toContain('Health information');
		expect(body).toContain('Vulnerability and special needs');
		expect(body).toContain('Edit health information');
		expect(body).toContain('Blood group');
		expect(body).toContain('Diabetes');
		expect(body).toContain('Penicillin');
		expect(body).toContain('Wheelchair user');
		expect(body).toContain('Dengue fever');
		expect(body).not.toMatch(/[฀-๿]/);
	});

	it('shows empty states without the optional care details', () => {
		const body = renderCard('th', {
			evacuee: { ...evacuee, vulnerable_groups: [], special_needs: [] },
			medical: null,
			screening: null
		});
		expect(body).toContain('ทั่วไป (ไม่มีกลุ่มเปราะบาง)');
		expect(body).toContain('ไม่มีความต้องการพิเศษ');
		expect(body).not.toContain('Fast track');
		expect(body).not.toContain('อาการเฝ้าระวัง');
	});

	it('lists each allergy, vulnerable group and special need once when the data repeats it', () => {
		const body = renderCard('th', {
			evacuee: {
				...evacuee,
				vulnerable_groups: ['wheelchair', 'wheelchair'],
				special_needs: ['Hearing aid', 'Hearing aid']
			},
			// Legacy data may hold both the master code and its Thai label.
			medical: { ...medical, allergies: ['penicillin', 'เพนิซิลลิน', 'penicillin'] },
			screening
		});
		const count = (text: string) => body.split(text).length - 1;
		expect(count('เพนิซิลลิน')).toBe(1);
		expect(count('ใช้รถเข็น')).toBe(1);
		expect(count('Hearing aid')).toBe(1);
	});

	it('offers an edit button on both cards, the vulnerability one opening the same health form', () => {
		const body = renderCard('th');
		expect(body.split('aria-label="แก้ไขข้อมูลสุขภาพ"').length - 1).toBe(2);
	});

	it('hides the edit button when read-only', () => {
		const previous = langState.current;
		langState.current = 'th';
		try {
			const body = render(EvacueeProfileHealthCard, {
				props: { evacuee, medical, screening, readonly: true, onOpenEdit: () => {} }
			}).body;
			expect(body).not.toContain('แก้ไขข้อมูลสุขภาพ');
		} finally {
			langState.current = previous;
		}
	});
});
