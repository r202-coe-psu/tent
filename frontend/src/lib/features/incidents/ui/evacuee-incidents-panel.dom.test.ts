// @vitest-environment happy-dom
import './__fixtures__/happy-dom-form-method';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import QueryHost from './__fixtures__/query-host.svelte';
import EvacueeIncidentsPanel from './evacuee-incidents-panel.svelte';
import type { ShelterIncident } from '../domain/incident';

const mocks = vi.hoisted(() => ({
	roles: [] as string[],
	incidents: [] as unknown[]
}));

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'staff_a', roles: mocks.roles };
		}
	}
}));
vi.mock('../data/incident.remote', () => ({
	incidentRepository: () => ({ list: async () => mocks.incidents })
}));
vi.mock('$lib/features/people', () => ({
	useEvacuee: (id: () => string) => ({
		isLoading: false,
		data: id() === 'evacuee:01A' ? { first_name: 'มาลี', last_name: 'ศรีสุข' } : undefined
	}),
	useSearchEvacuees: () => ({ data: [], isFetching: false })
}));

const STAFF = ['shelter:SH001', 'SH001:security_officer'];
const KITCHEN = ['shelter:SH001', 'SH001:kitchen_staff'];

const incident = (over: Partial<ShelterIncident>): ShelterIncident =>
	({
		_id: 'shelter_incident:x',
		type: 'shelter_incident',
		incident_no: 'INC-20261201-001',
		title: 'เหตุทดสอบ',
		location_detail: 'โซน A',
		category: 'theft_property_damage',
		severity: 'medium',
		occurred_at: '2026-12-01T03:00:00.000Z',
		assigned_to: 'staff_a',
		current_status: 'reported',
		complainant: { type: 'evacuee', evacuee_id: 'evacuee:01Z', name_or_detail: null },
		respondent: {
			status: 'unknown',
			evacuee_id: null,
			name_or_detail: null,
			unknown_description: null
		},
		...over
	}) as ShelterIncident;

let instance: ReturnType<typeof mount> | null = null;

async function render() {
	instance = mount(QueryHost, {
		target: document.body,
		props: {
			component: EvacueeIncidentsPanel,
			props: { evacueeId: 'evacuee:01A', evacueeName: 'มาลี ศรีสุข' }
		}
	});
	for (let i = 0; i < 4; i++) {
		await tick();
		await new Promise((r) => setTimeout(r, 0));
		flushSync();
	}
}

const tableRows = () =>
	[...document.body.querySelectorAll('table tbody tr')].map((tr) => tr.textContent ?? '');

const findButton = (label: string) =>
	[...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ??
	null;

beforeEach(() => {
	mocks.roles = STAFF;
	mocks.incidents = [];
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('EvacueeIncidentsPanel', () => {
	it('lists only incidents involving this evacuee with their role, newest first, and a count', async () => {
		mocks.incidents = [
			incident({
				_id: 'shelter_incident:old',
				occurred_at: '2026-11-20T03:00:00.000Z',
				complainant: { type: 'evacuee', evacuee_id: 'evacuee:01A', name_or_detail: null }
			}),
			incident({ _id: 'shelter_incident:other' }),
			incident({
				_id: 'shelter_incident:new',
				occurred_at: '2026-12-05T03:00:00.000Z',
				respondent: {
					status: 'known_evacuee',
					evacuee_id: 'evacuee:01A',
					name_or_detail: null,
					unknown_description: null
				}
			})
		];

		await render();

		const rows = tableRows();
		expect(rows).toHaveLength(2);
		expect(rows[0]).toContain('คู่กรณี');
		expect(rows[1]).toContain('ผู้แจ้ง / ผู้เสียหาย');
		expect(document.body.textContent).toContain('2 รายการ');
		const links = [...document.body.querySelectorAll('table tbody a')].map((a) =>
			a.getAttribute('href')
		);
		expect(links[0]).toContain('/back-office/incidents/shelter_incident%3Anew');
	});

	it('shows the staff-only note and the report button to incident staff', async () => {
		await render();

		expect(document.body.textContent).toContain(
			'แท็บนี้แสดงเฉพาะเจ้าหน้าที่รักษาความปลอดภัยและผู้จัดการศูนย์'
		);
		expect(findButton('แจ้งเหตุใหม่')).not.toBeNull();
	});

	it('hides the report button from staff who may not create incidents', async () => {
		mocks.roles = KITCHEN;

		await render();

		expect(findButton('แจ้งเหตุใหม่')).toBeNull();
	});

	it('opens a drawer whose create form already has this evacuee as the complainant', async () => {
		await render();
		expect(document.body.textContent).not.toContain('ผู้แจ้งเป็นผู้พักพิงคนนี้ · แก้ได้');

		findButton('แจ้งเหตุใหม่')!.click();
		for (let i = 0; i < 3; i++) {
			await tick();
			flushSync();
		}

		const drawer = document.body.querySelector('[role="dialog"]')!;
		expect(drawer.textContent).toContain('ผู้แจ้งเป็นผู้พักพิงคนนี้ · แก้ได้');
		expect(drawer.textContent).toContain('มาลี ศรีสุข');
	});

	it('closes the drawer when the user cancels', async () => {
		await render();
		findButton('แจ้งเหตุใหม่')!.click();
		for (let i = 0; i < 3; i++) {
			await tick();
			flushSync();
		}

		findButton('ยกเลิก')!.click();
		for (let i = 0; i < 3; i++) {
			await tick();
			flushSync();
		}

		expect(document.body.querySelector('[role="dialog"]')).toBeNull();
	});
});
