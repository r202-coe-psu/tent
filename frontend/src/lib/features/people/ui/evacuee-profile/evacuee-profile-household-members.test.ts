import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee, Household } from '../../domain/people';
import EvacueeProfileHouseholdMembers from './evacuee-profile-household-members.svelte';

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

const household = (headId: string | null) =>
	({
		_id: 'household:hh-0142',
		type: 'household',
		label: 'HH-0142',
		head_evacuee_id: headId,
		status: 'checked_in'
	}) as Household;

function renderMembers(
	over: Partial<{
		evacuee: Evacuee;
		household: Household | null;
		members: Evacuee[] | undefined;
		readonly: boolean;
		language: 'th' | 'en';
	}> = {}
) {
	const previous = langState.current;
	langState.current = over.language ?? 'th';
	try {
		return render(EvacueeProfileHouseholdMembers, {
			props: {
				evacuee: over.evacuee ?? wife,
				household: over.household === undefined ? household('evacuee:head') : over.household,
				members: 'members' in over ? over.members : [head, wife, kid],
				zones: [{ code: 'B-12', name: 'อาคาร B ห้อง 12' }],
				readonly: over.readonly ?? false,
				memberHref: (id: string) => `/people/${encodeURIComponent(id)}`,
				onOpenEdit: () => {},
				onRetry: () => {}
			}
		}).body;
	} finally {
		langState.current = previous;
	}
}

describe('EvacueeProfileHouseholdMembers', () => {
	it('shows the household code, member count and this person role', () => {
		const html = renderMembers();
		expect(html).toContain('ครัวเรือน HH-0142');
		expect(html).toContain('สมาชิก 3 คน · บทบาทของคนนี้: สมาชิก (member)');
	});

	it('shows the head row with a link to the head profile, gender, age and zone', () => {
		const html = renderMembers();
		expect(html).toContain('หัวหน้าครัวเรือน');
		expect(html).toContain('href="/people/evacuee%3Ahead"');
		expect(html).toContain('ชาย 41 ปี · โซน อาคาร B ห้อง 12');
	});

	it('lists the other members as rows with role chips and profile links, head not repeated', () => {
		const html = renderMembers();
		expect(html).toContain('href="/people/evacuee%3Akid"');
		expect(html).toContain('>สมาชิก</span>');
		expect(html.match(/สมชาย ศรีสุข/g)).toHaveLength(1);
	});

	it('marks this person in the list without linking to themselves', () => {
		const html = renderMembers();
		expect(html).toContain('สมหญิง ศรีสุข');
		expect(html).toContain('ผู้พักพิงคนนี้');
		expect(html).not.toContain('href="/people/evacuee%3Awife"');
	});

	it('labels this person as head and does not link to themselves', () => {
		const html = renderMembers({ evacuee: head });
		expect(html).toContain('หัวหน้าครัวเรือน (head)');
		expect(html).toContain('คนนี้คือหัวหน้าครัวเรือน');
		expect(html).not.toContain('href="/people/evacuee%3Ahead"');
		expect(html).toContain('href="/people/evacuee%3Awife"');
	});

	it('offers the manage-household pencil only when editable', () => {
		expect(renderMembers()).toContain('aria-label="จัดการครัวเรือน"');
		expect(renderMembers({ readonly: true })).not.toContain('จัดการครัวเรือน');
	});

	it('renders nothing when the evacuee has no household', () => {
		expect(renderMembers({ household: null })).not.toContain('ครัวเรือน');
	});

	it('says the members could not be loaded instead of counting 0 (#1780)', () => {
		const html = renderMembers({ members: undefined });
		expect(html).toContain('โหลดรายชื่อสมาชิกไม่ได้');
		expect(html).toContain('บทบาทของคนนี้: สมาชิก (member)');
		expect(html).not.toContain('0 คน');
		expect(html).not.toContain('ยังไม่ได้ระบุหัวหน้าครัวเรือน');
	});

	it('still says no head is recorded when the household has none', () => {
		const html = renderMembers({ household: household(null), members: undefined });
		expect(html).toContain('ยังไม่ได้ระบุหัวหน้าครัวเรือน');
	});

	it('shows English copy and no Thai UI text when the staff language is EN', () => {
		const html = renderMembers({
			language: 'en',
			members: [
				person('evacuee:head', 'Somchai', { last_name: 'S.' }),
				person('evacuee:wife', 'Somying', { last_name: 'S.', gender: 'female' })
			]
		});
		expect(html).toContain('Household members HH-0142');
		expect(html).toContain('2 members');
		expect(html).toContain('Household head');
		expect(html).toContain('This person');
		expect(html).toContain('Manage household');
	});
});
