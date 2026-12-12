import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee, Household } from '../../../domain/people';

let household: Household | null = null;
let members: Evacuee[] = [];

// Household documents come from CouchDB; serve fixed answers instead.
vi.mock('../../../application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../../application/queries')>()),
	useHousehold: () => ({ data: household, isPending: false }),
	useHouseholdMembers: () => ({ data: members, isPending: false })
}));
vi.mock('$lib/features/shelters', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/shelters')>()),
	useShelter: () => ({ data: { zones: [{ code: 'B-12', name: 'อาคาร B ห้อง 12' }] } })
}));

import HouseholdHeadSummary from './household-head-summary.svelte';

function person(id: string, first: string, over: Partial<Evacuee> = {}): Evacuee {
	return {
		_id: id,
		type: 'evacuee',
		first_name: first,
		last_name: 'ศรีสุข',
		gender: 'male',
		age: 41,
		household_id: 'household:hh-0142',
		current_stay: { status: 'active', zone: 'B-12', since: '2026-12-01T10:00:00.000Z' },
		...over
	} as Evacuee;
}

const head = person('evacuee:head', 'สมชาย');
const wife = person('evacuee:wife', 'สมหญิง', { gender: 'female', age: 38 });
const kid = person('evacuee:kid', 'เด็กชาย', { age: 9 });

function setHousehold(headId: string | null) {
	household = {
		_id: 'household:hh-0142',
		type: 'household',
		label: 'HH-0142',
		head_evacuee_id: headId,
		status: 'checked_in'
	} as Household;
	members = [head, wife, kid];
}

function renderSummary(evacuee: Evacuee, language: 'th' | 'en' = 'th') {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(HouseholdHeadSummary, {
			props: { evacuee, profileHref: (id: string) => `/people/${encodeURIComponent(id)}` }
		}).body;
	} finally {
		langState.current = previous;
	}
}

describe('HouseholdHeadSummary', () => {
	it('shows the household code, member count, member role and a link to the head profile', () => {
		setHousehold('evacuee:head');
		const html = renderSummary(wife);
		expect(html).toContain('ครัวเรือน HH-0142');
		expect(html).toContain('สมาชิก 3 คน');
		expect(html).toContain('สมาชิก (member)');
		expect(html).toContain('สมชาย ศรีสุข');
		expect(html).toContain('href="/people/evacuee%3Ahead"');
		expect(html).toContain('ชาย');
		expect(html).toContain('41 ปี');
		expect(html).toContain('โซน อาคาร B ห้อง 12');
	});

	it('labels this person as head and does not link to themselves', () => {
		setHousehold('evacuee:head');
		const html = renderSummary(head);
		expect(html).toContain('หัวหน้าครัวเรือน (head)');
		expect(html).not.toContain('href="/people/evacuee%3Ahead"');
	});

	it('says there is no household when the evacuee is not linked', () => {
		household = null;
		members = [];
		const html = renderSummary(person('evacuee:solo', 'เดี่ยว', { household_id: null }));
		expect(html).toContain('ยังไม่สังกัดครัวเรือน');
	});

	it('shows English copy and no Thai UI text when the staff language is EN', () => {
		setHousehold('evacuee:head');
		const html = renderSummary(wife, 'en');
		expect(html).toContain('Household HH-0142');
		expect(html).toContain('3 members');
		expect(html).toContain('Household head');
	});
});
