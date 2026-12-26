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
		householdMembers,
		shelterStatus = 'open',
		shelterLoadFailed
	}: {
		searchExcluded?: boolean;
		consent?: EvacueeConsent;
		householdMembers?: Evacuee[];
		/** `null` stands for "not loaded": `undefined` would pick the default. */
		shelterStatus?: string | null;
		shelterLoadFailed?: boolean;
	} = {}
) {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(EvacueeProfilePrivacyCard, {
			props: {
				evacuee: { ...evacuee, privacy: { search_excluded: searchExcluded }, consent },
				householdMembers,
				profileHref: (id: string) => `/profile/${id}`,
				readonly: false,
				shelterStatus: shelterStatus ?? undefined,
				shelterLoadFailed,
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

	it('shows a refusal of the main consent as "no"', () => {
		const main = choice(
			renderCard('th', { consent: { ...consent, mode: 'basic', health: false } }),
			'main'
		);
		expect(main).toContain('ไม่ยินยอม');
		expect(main).toContain('text-red-800');
	});

	it('shows the current search setting', () => {
		expect(renderCard('th', { consent, searchExcluded: true })).toContain('ญาติค้นหาคนนี้ไม่พบ');
	});

	it('says "not recorded", not "refused", when there is no consent record', () => {
		const html = renderCard('th');
		expect(html).toContain('ยังไม่มีบันทึกความยินยอมของคนนี้');
		for (const key of ['main', 'health']) {
			expect(choice(html, key)).toContain('ยังไม่มีบันทึก');
			expect(choice(html, key)).not.toContain('ไม่ยินยอม');
		}
	});

	it.each([
		['with a record', consent],
		['without a record', undefined]
	])('keeps the search answer in step with its switch %s', (_, recorded) => {
		const shown = choice(renderCard('th', { consent: recorded }), 'search');
		expect(shown).toContain('แสดงอยู่');
		expect(shown).toContain('aria-checked="true"');

		const hidden = choice(renderCard('th', { consent: recorded, searchExcluded: true }), 'search');
		expect(hidden).toContain('ซ่อนอยู่');
		// A setting, not an answer the person gave.
		expect(shown + hidden).not.toMatch(/ยินยอม|text-emerald-800|text-red-800/);
		expect(hidden).toContain('aria-checked="false"');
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
		const named = renderCard('th', { consent: byMother, householdMembers: [mom] });
		expect(named).toMatch(/href="\/profile\/evacuee:mom"[^>]*>แม่ ศรีสุข</);
		expect(named).toContain('(สมาชิกครัวเรือน)');
		// The giver may have left the household since.
		expect(renderCard('th', { consent: byMother })).toContain('สมาชิกครัวเรือน');
	});

	it('links to the people this person consented for, even without a record of their own', () => {
		const child: Evacuee = {
			...evacuee,
			_id: 'evacuee:child',
			first_name: 'ลูก',
			last_name: 'ศรีสุข',
			consent: { ...consent, given_by: 'household_member', giver_evacuee_id: evacuee._id }
		};
		const other = { ...evacuee, _id: 'evacuee:other', first_name: 'คนอื่น' };
		const html = renderCard('th', { householdMembers: [evacuee, child, other] });
		expect(html).toContain('ให้ความยินยอมแทน');
		expect(html).toMatch(/href="\/profile\/evacuee:child"[^>]*>ลูก ศรีสุข</);
		expect(html).not.toContain('คนอื่น');
		expect(renderCard('th', { consent })).not.toContain('ให้ความยินยอมแทน');
	});

	it('separates the names when this person consented for several people', () => {
		const child = (id: string, first_name: string): Evacuee => ({
			...evacuee,
			_id: id,
			first_name,
			last_name: 'ศรีสุข',
			consent: { ...consent, given_by: 'household_member', giver_evacuee_id: evacuee._id }
		});
		const html = renderCard('th', {
			householdMembers: [child('evacuee:c1', 'หนึ่ง'), child('evacuee:c2', 'สอง')]
		});
		const text = html.replace(/<!--.*?-->|<[^>]+>/g, '');
		expect(text).toMatch(/หนึ่ง ศรีสุข\s*, สอง ศรีสุข/);
	});

	it('names the staff member who recorded a verbal consent', () => {
		const html = renderCard('th', {
			consent: { ...consent, recorded_verbally_by: 'staff-somchai' }
		});
		expect(html).toContain(CONSENT_COPY.summary.verbal);
		expect(html).toContain('staff-somchai');
		expect(renderCard('th', { consent })).not.toContain(CONSENT_COPY.summary.verbal);
	});

	it('says a backfilled record was not chosen by the person', () => {
		const html = renderCard('th', {
			consent: { ...consent, given_by: 'backfill', channel: 'backfill', notice_version: 'backfill' }
		});
		expect(html).toContain('ไม่ใช่สิ่งที่เจ้าตัวกดเลือกเอง');
		expect(choice(html, 'main')).toContain('ยินยอม (ระบบเติม)');
		expect(choice(html, 'main')).not.toContain('text-emerald-800');
		expect(choice(html, 'health')).toContain('ไม่ยินยอม (ระบบเติม)');
		expect(choice(html, 'health')).not.toContain('text-red-800');
	});

	const switchTag = (body: string) =>
		body.match(/<button[^>]*aria-label="แสดงในระบบค้นหาญาติ"[^>]*>/)![0];
	const isDisabled = (body: string) => /\sdisabled(=""|\s|>)/.test(switchTag(body));

	it('blocks showing a hidden person again in a closed shelter (#1092)', () => {
		const body = renderCard('th', { searchExcluded: true, shelterStatus: 'closed' });
		expect(isDisabled(body)).toBe(true);
		expect(body).toContain('ศูนย์ปิดแล้ว จึงเปิดแสดงในระบบค้นหาญาติไม่ได้');
	});

	it('says why showing is blocked when the shelter could not be loaded', () => {
		const reason = 'โหลดข้อมูลศูนย์ไม่สำเร็จ';
		const failed = { shelterStatus: null, shelterLoadFailed: true };

		const hidden = renderCard('th', { ...failed, searchExcluded: true });
		expect(isDisabled(hidden)).toBe(true);
		expect(hidden).toContain(reason);

		// Still loading: blocked, but nothing has gone wrong yet.
		const loading = renderCard('th', { shelterStatus: null, searchExcluded: true });
		expect(isDisabled(loading)).toBe(true);
		expect(loading).not.toContain(reason);

		// Hiding needs no shelter data; a failed refetch keeps the status already loaded.
		expect(renderCard('th', failed)).not.toContain(reason);
		expect(
			renderCard('th', { searchExcluded: true, shelterStatus: 'open', shelterLoadFailed: true })
		).not.toContain(reason);
	});

	it('still allows hiding in a closed shelter, and showing in an open one', () => {
		expect(isDisabled(renderCard('th', { shelterStatus: 'closed' }))).toBe(false);
		expect(isDisabled(renderCard('th', { searchExcluded: true }))).toBe(false);
	});
});
