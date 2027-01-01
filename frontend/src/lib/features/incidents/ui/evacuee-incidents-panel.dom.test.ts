// @vitest-environment happy-dom
import '$lib/testing/happy-dom-form-method';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import QueryHost from '$lib/testing/query-host.svelte';
import EvacueeIncidentsPanel from './evacuee-incidents-panel.svelte';
import type { ShelterIncident } from '../domain/incident';

const mocks = vi.hoisted(() => ({
	roles: [] as string[],
	incidents: [] as unknown[],
	list: vi.fn(),
	create: vi.fn(),
	subscribe: vi.fn(),
	stop: vi.fn()
}));

vi.mock('$lib/db/subscribe-data-changes', () => ({
	subscribeDataChanges: (...args: unknown[]) => mocks.subscribe(...args)
}));

// SvelteKit's client router is not booted under vitest; superforms ends an invalid SPA submit with it.
vi.mock('$app/forms', async (importActual) => ({
	...(await importActual<typeof import('$app/forms')>()),
	applyAction: vi.fn()
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'staff_a', roles: mocks.roles };
		}
	}
}));
vi.mock('$lib/features/deploy-modules', () => ({ routeOfGroup: async () => 'legacy' }));
vi.mock('../data/incident.adapter', () => ({
	incidentRepository: () => ({ list: mocks.list, create: mocks.create })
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

async function settle(times = 3) {
	for (let i = 0; i < times; i++) {
		await tick();
		await new Promise((r) => setTimeout(r, 0));
		flushSync();
	}
}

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

// Design table is ARIA (div role=table); the first row is the column header.
const tableRows = () =>
	[...document.body.querySelectorAll('[role="table"] [role="row"]')]
		.slice(1)
		.map((tr) => tr.textContent ?? '');

const findButton = (label: string) =>
	[...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ??
	null;

beforeEach(() => {
	mocks.roles = STAFF;
	mocks.incidents = [];
	mocks.list.mockReset().mockImplementation(async () => mocks.incidents);
	mocks.create.mockReset();
	mocks.stop.mockReset();
	mocks.subscribe.mockReset().mockReturnValue({ stop: mocks.stop });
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
		expect(rows[0]).toContain('5 ธ.ค. 69 · 10:00');
		expect(rows[0]).toContain('ปานกลาง');
		expect(rows[0]).not.toContain('ความรุนแรง:');
		expect(rows[0]).toContain('รับแจ้งเหตุ');
		expect(rows[1]).toContain('ผู้แจ้ง / ผู้เสียหาย');
		expect(rows[1]).toContain('20 พ.ย. 69 · 10:00');
		expect(document.body.textContent).toContain('2 รายการ');
		const links = [...document.body.querySelectorAll('[role="table"] a')].map((a) =>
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

		findButton('แจ้งเหตุใหม่')!.click();
		for (let i = 0; i < 3; i++) {
			await tick();
			flushSync();
		}

		const drawer = document.body.querySelector('[role="dialog"]')!;
		// the complainant fields are locked, so the subtitle must not promise editing
		expect(drawer.textContent).not.toContain('แก้ได้');
		expect(drawer.textContent).toContain('มาลี ศรีสุข');
		expect(drawer.textContent).toContain('ผู้แจ้งเป็นผู้พักพิงคนนี้');
		// fixed: shown as read-only values, not editable pickers
		expect(
			[...drawer.querySelectorAll<HTMLInputElement>('input[readonly]')].map((i) => i.value)
		).toEqual(['ผู้เข้าพัก', 'มาลี ศรีสุข']);
	});

	it('groups the drawer fields as the design does and keeps save / cancel in the footer', async () => {
		await render();
		findButton('แจ้งเหตุใหม่')!.click();
		await settle();

		const drawer = document.body.querySelector('[role="dialog"]')!;
		const groupTitles = [...drawer.querySelectorAll('h3')].map((h) => h.textContent?.trim());
		expect(groupTitles).toEqual(['เหตุการณ์', 'ผู้แจ้ง / ผู้เสียหาย', 'คู่กรณี']);
		const buttons = [...drawer.querySelectorAll('button')].map((b) => b.textContent?.trim());
		expect(buttons).toContain('บันทึกเหตุการณ์');
		// The mobile top-bar save renders only on a phone, so Enter on desktop submits the footer one.
		expect(buttons).not.toContain('บันทึก');
	});

	it('creates the incident for this evacuee from the drawer footer button', async () => {
		mocks.create.mockResolvedValue({ incident_no: 'INC-20261212-001' });
		await render();
		findButton('แจ้งเหตุใหม่')!.click();
		await settle();
		const drawer = document.body.querySelector('[role="dialog"]')!;

		const fill = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
			el.value = value;
			el.dispatchEvent(new Event('input', { bubbles: true }));
		};
		fill(drawer.querySelector('input[name="title"]')!, 'ทะเลาะกันหน้าโรงอาหาร');
		fill(drawer.querySelector('input[name="location_detail"]')!, 'โรงอาหาร');
		fill(drawer.querySelector('textarea[name="description"]')!, 'มีเสียงดังโต้เถียงกัน');
		await settle(2);
		findButton('บันทึกเหตุการณ์')!.click();
		await settle(8);

		expect(mocks.create).toHaveBeenCalledTimes(1);
		const [data] = mocks.create.mock.calls[0]!;
		expect(data).toMatchObject({
			title: 'ทะเลาะกันหน้าโรงอาหาร',
			complainant: { type: 'evacuee', evacuee_id: 'evacuee:01A' }
		});
		expect(document.body.querySelector('[role="dialog"]')).toBeNull();
	});

	it('disables the save button and shows a saving label while the create is in flight', async () => {
		let finish: (v: unknown) => void = () => {};
		mocks.create.mockReturnValue(new Promise((r) => (finish = r)));
		await render();
		findButton('แจ้งเหตุใหม่')!.click();
		await settle();
		const drawer = document.body.querySelector('[role="dialog"]')!;
		const fill = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
			el.value = value;
			el.dispatchEvent(new Event('input', { bubbles: true }));
		};
		fill(drawer.querySelector('input[name="title"]')!, 'ทะเลาะกัน');
		fill(drawer.querySelector('input[name="location_detail"]')!, 'โรงอาหาร');
		fill(drawer.querySelector('textarea[name="description"]')!, 'มีเสียงดัง');
		await settle(2);

		findButton('บันทึกเหตุการณ์')!.click();
		await settle(6);

		const pending = findButton('กำลังบันทึก…') as HTMLButtonElement | null;
		expect(pending).not.toBeNull();
		expect(pending!.disabled).toBe(true);
		pending!.click();
		await settle(4);
		expect(mocks.create).toHaveBeenCalledTimes(1);

		finish({ incident_no: 'INC-20261212-002' });
		await settle(8);
		expect(document.body.querySelector('[role="dialog"]')).toBeNull();
	});

	it('subscribes to the live incident feed while mounted and stops on unmount', async () => {
		await render();
		expect(mocks.subscribe).toHaveBeenCalledTimes(1);

		await unmount(instance!);
		instance = null;

		expect(mocks.stop).toHaveBeenCalledTimes(1);
	});

	it('renders nothing and reads no incidents for staff without incident access', async () => {
		mocks.roles = KITCHEN;

		await render();

		expect(document.body.querySelector('section')).toBeNull();
		expect(mocks.list).not.toHaveBeenCalled();
		expect(mocks.subscribe).not.toHaveBeenCalled();
	});

	it('fails closed for a non-admin with no shelter in scope', async () => {
		mocks.roles = [];

		await render();

		expect(document.body.querySelector('section')).toBeNull();
		expect(mocks.list).not.toHaveBeenCalled();
	});

	it('lets a system admin through without a shelter scope', async () => {
		mocks.roles = ['system_admin'];

		await render();

		expect(document.body.querySelector('section')).not.toBeNull();
		expect(mocks.list).toHaveBeenCalled();
	});
});
