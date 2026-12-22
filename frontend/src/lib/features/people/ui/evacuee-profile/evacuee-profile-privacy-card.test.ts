import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import {
	CONSENT_COPY,
	CONSENT_NOTICE_VERSION,
	type EvacueeConsent
} from '$lib/features/consent/server';
import type { Evacuee } from '../../domain/people';
import EvacueeProfilePrivacyCard from './evacuee-profile-privacy-card.svelte';

// The mutation talks to CouchDB through TanStack Query; serve an idle one instead.
vi.mock('../../application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../application/queries')>()),
	useSetSearchVisibility: () => ({ mutate: () => {}, isPending: false })
}));

const evacuee: Evacuee = {
	_id: 'evacuee:test-123',
	_rev: '1-abc',
	type: 'evacuee',
	schema_v: 9,
	first_name: 'Anna',
	last_name: 'Schmidt',
	gender: 'female',
	age: 40,
	phone: null,
	country: 'GERMANY',
	vulnerable_groups: [],
	special_needs: [],
	current_stay: { status: 'active', zone: 'A', since: '2026-09-02T10:00:00.000Z' },
	privacy: { search_excluded: false },
	registered_via: 'staff',
	household_id: null,
	shelter_code: 'SH001',
	created_at: '2026-09-02T10:00:00.000Z',
	created_by: 'staff-1',
	updated_at: '2026-09-02T10:00:00.000Z'
};

const consent: EvacueeConsent = {
	mode: 'full',
	health: false,
	ref: 'CS-0A1B2C3D',
	given_at: '2026-11-20T03:00:00.000Z',
	given_by: 'self',
	giver_evacuee_id: null,
	recorded_verbally_by: null,
	channel: 'kiosk',
	notice_version: CONSENT_NOTICE_VERSION
};

function renderCard(
	language: 'th' | 'en',
	{
		searchExcluded = false,
		consent,
		householdMembers
	}: { searchExcluded?: boolean; consent?: EvacueeConsent; householdMembers?: Evacuee[] } = {}
) {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(EvacueeProfilePrivacyCard, {
			props: {
				evacuee: { ...evacuee, privacy: { search_excluded: searchExcluded }, consent },
				householdMembers,
				readonly: false,
				getAuthorContext: () => ({ shelterCode: 'SH001', createdBy: 'staff-1' })
			}
		}).body;
	} finally {
		langState.current = previous;
	}
}

/** Text of one choice row. */
const choice = (html: string, key: string) =>
	new RegExp(`data-choice="${key}"[\\s\\S]*?</li>`).exec(html)?.[0] ?? '';

describe('EvacueeProfilePrivacyCard', () => {
	it('shows English labels and no Thai text when the staff language is EN', () => {
		const recorded = renderCard('en', { consent });
		expect(recorded).toContain('Data consent (PDPA)');
		expect(recorded).toContain('Kiosk');
		expect(recorded).not.toMatch(/[\u0E00-\u0E7F]/);

		const missing = renderCard('en', { searchExcluded: true });
		expect(missing).toContain('No consent record for this person');
		expect(missing).not.toMatch(/[\u0E00-\u0E7F]/);
	});

	it('lists what the person chose, in the wording they saw, with when and where but no reference number', () => {
		const html = renderCard('th', { consent });
		expect(choice(html, 'main')).toContain(CONSENT_COPY.main.short);
		expect(choice(html, 'main')).toMatch(/(>|-->)\s*ยินยอม\s*</);
		expect(choice(html, 'health')).toContain(CONSENT_COPY.health.short);
		expect(choice(html, 'health')).toMatch(/(>|-->)\s*ไม่ยินยอม\s*</);
		expect(html).toContain('ญาติค้นหาชื่อและศูนย์ที่พักได้');
		expect(html).toContain('20/11/2569 10:00');
		expect(html).toContain('ตู้ Kiosk');
		expect(html).not.toContain('CS-0A1B2C3D');
	});

	it('shows the current search setting', () => {
		expect(renderCard('th', { consent, searchExcluded: true })).toContain('ญาติค้นหาคนนี้ไม่พบ');
	});

	it('shows every item as not consented, and says why, when there is no consent record', () => {
		const html = renderCard('th');
		expect(html).toContain('ยังไม่มีบันทึกความยินยอมของคนนี้');
		expect(choice(html, 'main')).toContain('ไม่ยินยอม');
		expect(choice(html, 'health')).toContain('ไม่ยินยอม');
	});

	it('does not quote the current wording for a consent given under another notice', () => {
		const html = renderCard('th', { consent: { ...consent, notice_version: '2026-01-01' } });
		expect(html).toContain('ให้ความยินยอมไว้กับประกาศคนละฉบับ');
		expect(html).not.toContain(CONSENT_COPY.main.full);
		expect(choice(html, 'main')).toContain(CONSENT_COPY.summary.general);
	});

	it('names who gave the consent', () => {
		expect(renderCard('th', { consent })).toContain('เจ้าตัว');

		const byMother: EvacueeConsent = {
			...consent,
			given_by: 'household_member',
			giver_evacuee_id: 'evacuee:mom'
		};
		const mom = { ...evacuee, _id: 'evacuee:mom', first_name: 'แม่', last_name: 'ศรีสุข' };
		expect(renderCard('th', { consent: byMother, householdMembers: [mom] })).toContain(
			'แม่ ศรีสุข (สมาชิกครัวเรือน)'
		);
		// The giver may have left the household since.
		expect(renderCard('th', { consent: byMother })).toContain('สมาชิกครัวเรือน');
	});

	it('says a backfilled record was not chosen by the person', () => {
		const html = renderCard('th', {
			consent: { ...consent, given_by: 'backfill', channel: 'backfill', notice_version: 'backfill' }
		});
		expect(html).toContain('ไม่ใช่สิ่งที่เจ้าตัวกดเลือกเอง');
	});
});
