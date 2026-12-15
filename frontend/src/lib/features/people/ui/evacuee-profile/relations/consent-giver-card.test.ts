import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee } from '../../../domain/people';

let members: Evacuee[] = [];

// Household members come from CouchDB; serve fixed answers instead.
vi.mock('../../../application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../../application/queries')>()),
	useHouseholdMembers: () => ({ data: members, isPending: false })
}));

import ConsentGiverCard from './consent-giver-card.svelte';

type Giver =
	| { given_by: 'self' | 'backfill'; giver_evacuee_id: null }
	| { given_by: 'guardian' | 'household_member'; giver_evacuee_id: string };

function person(id: string, first: string, giver: Giver): Evacuee {
	return {
		_id: id,
		type: 'evacuee',
		first_name: first,
		last_name: 'ศรีสุข',
		household_id: 'household:hh',
		consent: { mode: 'basic', health: false, channel: 'staff', ...giver }
	} as unknown as Evacuee;
}

const mom = person('evacuee:mom', 'แม่', { given_by: 'self', giver_evacuee_id: null });
const kid = person('evacuee:kid', 'ลูก', { given_by: 'guardian', giver_evacuee_id: 'evacuee:mom' });
const aunt = person('evacuee:aunt', 'ป้า', {
	given_by: 'household_member',
	giver_evacuee_id: 'evacuee:mom'
});

function renderCard(evacuee: Evacuee, language: 'th' | 'en' = 'th') {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(ConsentGiverCard, {
			props: { evacuee, profileHref: (id: string) => `/people/${encodeURIComponent(id)}` }
		}).body;
	} finally {
		langState.current = previous;
	}
}

describe('ConsentGiverCard', () => {
	it('says self-consent and lists the members this person consented for, with their role', () => {
		members = [mom, kid, aunt];
		const html = renderCard(mom);
		expect(html).toContain('ผู้ให้ความยินยอม');
		expect(html).toContain('ค้นจากสมาชิกในครัวเรือนเดียวกัน');
		expect(html).toContain('ใครให้ความยินยอมแทนคนนี้');
		expect(html).toContain('ให้ความยินยอมด้วยตนเอง');
		expect(html).toContain('คนนี้ให้ความยินยอมแทน · 2 คน');
		expect(html).toContain('href="/people/evacuee%3Akid"');
		expect(html).toContain('ผู้ปกครอง');
		expect(html).toContain('href="/people/evacuee%3Aaunt"');
		expect(html).toContain('สมาชิกครัวเรือน');
	});

	it('links to the guardian who gave consent for this person', () => {
		members = [mom, kid];
		const html = renderCard(kid);
		expect(html).toContain('ผู้ปกครอง');
		expect(html).toContain('แม่ ศรีสุข');
		expect(html).toContain('href="/people/evacuee%3Amom"');
		expect(html).not.toContain('ให้ความยินยอมด้วยตนเอง');
		expect(html).toContain('คนนี้ให้ความยินยอมแทน · 0 คน');
	});

	it('shows English copy when the staff language is EN', () => {
		members = [mom, kid, aunt];
		const html = renderCard(mom, 'en');
		expect(html).toContain('Consent giver');
		expect(html).toContain('Gave consent in person');
		expect(html).toContain('Gave consent for · 2 people');
	});

	it('omits the role chip when a consented-for member has no known role', () => {
		const legacy = {
			...person('evacuee:old', 'เก่า', { given_by: 'backfill', giver_evacuee_id: null }),
			consent: {
				mode: 'basic',
				health: false,
				channel: 'staff',
				given_by: 'backfill',
				giver_evacuee_id: 'evacuee:mom'
			}
		} as unknown as Evacuee;
		members = [mom, legacy];
		const html = renderCard(mom);
		expect(html).toContain('href="/people/evacuee%3Aold"');
		expect(html).not.toContain('border-slate-300 bg-slate-100');
	});
});
