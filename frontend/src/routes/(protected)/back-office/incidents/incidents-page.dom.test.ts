// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import QueryHost from '$lib/testing/query-host.svelte';

const mocks = vi.hoisted(() => ({
	page: { url: new URL('http://localhost/back-office/incidents') },
	goto: vi.fn(),
	list: vi.fn()
}));
vi.mock('$app/state', () => ({ page: mocks.page }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$lib/db/shelter', () => ({
	getShelterCode: () => 'SH001',
	getShelterDb: () => 'shelter_sh001'
}));
vi.mock('$lib/features/incidents/data/incident.remote', () => ({
	incidentRepository: () => ({ list: mocks.list })
}));
vi.mock('$lib/features/users', () => ({ listShelterStaff: async () => [] }));
vi.mock('$lib/features/people', () => ({
	useEvacuee: () => ({ data: undefined }),
	useSearchEvacuees: () => ({ data: [] })
}));

import Page from './+page.svelte';

const incident = (current_status: string) => ({
	_id: `shelter_incident:${current_status}`,
	type: 'shelter_incident',
	incident_no: 'INC-20261228-001',
	title: `เคส ${current_status}`,
	location_detail: 'โซน A',
	category: 'dispute',
	severity: 'medium',
	occurred_at: '2026-12-28T03:00:00.000Z',
	assigned_to: 'staff_a',
	current_status
});

let instance: ReturnType<typeof mount> | null = null;

async function open(search: string) {
	mocks.page.url = new URL(`http://localhost/back-office/incidents${search}`);
	instance = mount(QueryHost, { target: document.body, props: { component: Page } });
	for (let i = 0; i < 4; i++) {
		await tick();
		await new Promise((r) => setTimeout(r, 0));
	}
	flushSync();
}
/** Status of every case the table lists. */
const listed = () =>
	[...document.querySelectorAll('tbody tr a.block')].map((a) =>
		a.textContent?.trim().replace('เคส ', '')
	);
const card = (label: string) =>
	[...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((b) =>
		b.textContent?.includes(label)
	)!;

beforeEach(() => {
	mocks.goto.mockReset();
	mocks.list.mockResolvedValue(
		['reported', 'action_in_progress', 'resolved', 'closed', 'cancelled'].map(incident)
	);
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('/back-office/incidents status filter in the URL', () => {
	it.each([
		['?status=reported', ['reported']],
		['?status=action_in_progress', ['action_in_progress']],
		['?status=resolved', ['resolved']],
		['?status=open', ['reported', 'action_in_progress', 'resolved']],
		['?status=all', ['reported', 'action_in_progress', 'resolved', 'closed', 'cancelled']],
		['', ['reported', 'action_in_progress', 'resolved']],
		['?status=bogus', ['reported', 'action_in_progress', 'resolved']]
	])('"%s" opens the list already filtered', async (search, statuses) => {
		await open(search);
		expect(listed()).toEqual(statuses);
	});

	it('puts the status a card picks in the URL, keeping the other params', async () => {
		await open('?ref=x');
		card('จัดการเรียบร้อย').click();
		expect(mocks.goto).toHaveBeenCalledExactlyOnceWith(
			'/back-office/incidents?ref=x&status=resolved',
			{ replaceState: true, keepFocus: true, noScroll: true }
		);
	});

	it('goes back to the open cases when the picked card is pressed again', async () => {
		await open('?status=resolved');
		expect(card('จัดการเรียบร้อย').getAttribute('aria-pressed')).toBe('true');
		card('จัดการเรียบร้อย').click();
		expect(mocks.goto.mock.calls[0][0]).toBe('/back-office/incidents?status=open');
	});
});
