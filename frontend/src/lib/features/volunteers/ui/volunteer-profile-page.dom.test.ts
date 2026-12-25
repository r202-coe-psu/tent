// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import type { ShiftAssignment } from '../domain/shift-assignment.schema';
import type { Volunteer } from '../domain/volunteer.schema';
import { afterNavigate, goto } from '$app/navigation';
import VolunteerProfilePage from './volunteer-profile-page.svelte';

type Q<T> = {
	isPending: boolean;
	isError: boolean;
	error: unknown;
	data: T | undefined;
	refetch: () => void;
};
const settled = <T>(data: T): Q<T> => ({
	isPending: false,
	isError: false,
	error: null,
	data,
	refetch: vi.fn()
});
const pending = <T>(): Q<T> => ({
	isPending: true,
	isError: false,
	error: null,
	data: undefined,
	refetch: vi.fn()
});
const failed = <T>(): Q<T> => ({
	isPending: false,
	isError: true,
	error: new Error('เครือข่ายล่ม'),
	data: undefined,
	refetch: vi.fn()
});

const state = vi.hoisted(() => ({
	roles: [] as string[],
	accounts: [] as unknown[] | undefined,
	volunteer: null as unknown,
	assignments: null as unknown,
	applications: null as unknown
}));
const route = vi.hoisted(() => ({ url: new URL('http://localhost/profile') }));

vi.mock('$app/navigation', () => ({ goto: vi.fn(), afterNavigate: vi.fn() }));
vi.mock('$app/state', () => ({ page: route }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'u', roles: state.roles };
		}
	}
}));
vi.mock('$lib/stores/shelter.svelte', () => ({ shelterStore: { selectedShelterCode: 'SH001' } }));
vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
// The real people barrel drags in the whole evacuee UI; the page only needs its style tokens.
vi.mock(
	'$lib/features/people',
	async () => import('$lib/features/people/ui/evacuee-profile/tabs/evacuee-profile-tab-style')
);
vi.mock('$lib/features/shelters', () => ({
	useShelter: () => settled({ name: 'ศูนย์ทดสอบ', shelter_type: null })
}));
vi.mock('../application/queries', () => ({
	todayDateString: () => '2026-12-18',
	useVolunteer: () => state.volunteer,
	useShiftAssignments: () => state.assignments,
	useJobApplications: () => state.applications,
	useJobs: () => settled([]),
	useSkillOptions: () => ({
		isPending: false,
		isError: false,
		error: null,
		refetch: () => {},
		options: [],
		controlledValues: []
	}),
	useShelterVolunteerAccounts: () => settled(state.accounts)
}));
// Dialogs and the topic content have their own behaviour; this test is about the page's states.
vi.mock('./volunteer-profile-assign-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-checkout-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-edit-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-skills-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-qualification-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-actions-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-section-content.svelte', () => ({ default: function Stub() {} }));

const volunteer = {
	_id: 'volunteer:001',
	shelter_code: 'SH001',
	volunteer_code: 'V-001',
	first_name: 'สมชาย',
	last_name: 'ใจดี',
	status: 'active',
	source: 'staff_entry',
	personnel_type: 'volunteer',
	checked_in: false,
	phone: '0812345678',
	skills: [],
	identity_verified: true,
	identity_verification: { status: 'verified' }
} as unknown as Volunteer;

const upcoming = {
	_id: 'shift_assignment:1',
	job_id: 'job:1',
	date: '2026-12-20',
	status: 'assigned',
	check_in_at: null
} as unknown as ShiftAssignment;

let instance: ReturnType<typeof mount> | null = null;

async function render() {
	instance = mount(VolunteerProfilePage, {
		target: document.body,
		props: { volunteerId: 'volunteer:001' }
	});
	await tick();
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}

const text = () => document.body.textContent ?? '';

const COORDINATOR = ['shelter:SH001', 'SH001:volunteer_coordinator'];
const MANAGER = ['shelter:SH001', 'SH001:shelter_manager'];

beforeEach(() => {
	vi.mocked(goto).mockClear();
	route.url = new URL('http://localhost/profile');
	state.roles = COORDINATOR;
	state.accounts = [];
	state.volunteer = settled(volunteer);
	state.assignments = settled([]);
	state.applications = settled([]);
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 20));
	document.body.innerHTML = '';
});

describe('VolunteerProfilePage loading states', () => {
	it('shows a skeleton, not "not found", while the profile loads', async () => {
		state.volunteer = pending<Volunteer | null>();
		await render();
		expect(document.body.querySelector('[role="status"]')).not.toBeNull();
		expect(text()).not.toContain('ไม่พบอาสาสมัคร');
		expect(document.body.querySelector('nav')).toBeNull();
	});

	it('says not found only once the profile query settled with nothing', async () => {
		state.volunteer = settled<Volunteer | null>(null);
		await render();
		expect(text()).toContain('ไม่พบอาสาสมัครคนนี้ในศูนย์ที่เลือก');
	});

	it('shows an error with retry when the profile fails to load', async () => {
		const query = failed<Volunteer | null>();
		state.volunteer = query;
		await render();
		expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('เครือข่ายล่ม');
		expect(text()).not.toContain('ไม่พบอาสาสมัคร');
		[...document.body.querySelectorAll('button')]
			.find((b) => b.textContent?.includes('ลองอีกครั้ง'))!
			.click();
		expect(query.refetch).toHaveBeenCalled();
	});
});

describe('VolunteerProfilePage topic rows', () => {
	it('keeps a badge out until its own data arrives (never a made-up zero)', async () => {
		state.assignments = pending<ShiftAssignment[]>();
		await render();
		expect(text()).toContain('ประวัติเข้างาน');
		expect(text()).not.toContain('กำลังจะถึง 0');
		// The other rows are not held back by it.
		expect(text()).toContain('ไม่มีบัญชี');
	});

	it('badges a topic from its own data once it is in', async () => {
		state.assignments = settled([upcoming]);
		await render();
		expect(text()).toContain('กำลังจะถึง 1');
	});

	it('marks only the failed topic as failed', async () => {
		state.assignments = failed<ShiftAssignment[]>();
		await render();
		const failedRows = [...document.body.querySelectorAll('nav a')].filter((a) =>
			a.textContent?.includes('โหลดข้อมูลไม่สำเร็จ')
		);
		expect(failedRows).toHaveLength(1);
		expect(failedRows[0].textContent).toContain('ประวัติเข้างาน');
	});
});

describe('VolunteerProfilePage folder tabs', () => {
	const tabLabels = () =>
		[...document.body.querySelectorAll('[role="tab"]')].map((t) => t.getAttribute('aria-label'));

	it('lists the topics as tabs with the first one selected', async () => {
		await render();
		expect(tabLabels()).toEqual([
			'ข้อมูลทั่วไป',
			'ประวัติเข้างาน',
			'บัญชีหลังบ้าน',
			'การรับอาหาร',
			'ประวัติการใช้งาน'
		]);
		const selected = document.body.querySelectorAll('[role="tab"][aria-selected="true"]');
		expect(selected).toHaveLength(1);
		expect(selected[0].getAttribute('aria-label')).toBe('ข้อมูลทั่วไป');
		expect(document.body.querySelector('[role="tabpanel"]')).not.toBeNull();
	});

	it.each([
		['a shelter manager', MANAGER],
		['the coordinator of the shelter', undefined]
	])('shows %s the change log tab before the volunteer has an account', async (_who, roles) => {
		if (roles) state.roles = roles;
		state.accounts = [];
		await render();
		expect(tabLabels()).toContain('ประวัติการใช้งาน');
	});

	it('pins the tab row while the page scrolls', async () => {
		await render();
		const bar = document.body.querySelector('[data-testid="volunteer-profile-tab-bar"]')!;
		expect(bar.classList.contains('sticky')).toBe(true);
		expect(bar.querySelector('[role="tablist"]')).not.toBeNull();
	});

	it('swaps the topic in place when a tab is picked, without adding a history entry', async () => {
		await render();
		document.body
			.querySelector<HTMLButtonElement>('[role="tab"][aria-label="ประวัติเข้างาน"]')!
			.click();
		expect(goto).toHaveBeenCalledWith(
			expect.stringContaining('?section=work'),
			expect.objectContaining({ replaceState: true })
		);

		// The URL has not changed yet (its guards still run): the topic is already open.
		flushSync();
		expect(document.body.querySelector('#volunteer-profile-panel-work')).not.toBeNull();
	});
});

describe('VolunteerProfilePage header', () => {
	const header = () => document.body.querySelector('header')?.textContent ?? '';
	const buttonNamed = (label: string) =>
		[...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

	it('keeps the header on screen while a topic is open', async () => {
		route.url = new URL('http://localhost/profile?section=work');
		await render();
		expect(document.body.querySelector('h1')?.textContent?.trim()).toBe('สมชาย ใจดี');
		expect(document.body.querySelector('h1')?.closest('.max-\\[640px\\]\\:hidden')).toBeNull();
		for (const fact of ['V-001', '0812345678', 'ศูนย์ทดสอบ', 'ยืนยันตัวตนแล้ว']) {
			expect(header()).toContain(fact);
		}
	});

	it('offers the review first while something waits for a reviewer', async () => {
		state.volunteer = settled({
			...volunteer,
			identity_verified: false,
			identity_verification: null
		});
		await render();
		expect(header()).toContain('รอยืนยันตัวตน');
		expect(buttonNamed('ตรวจสอบและอนุมัติ')).toBeDefined();
		expect(buttonNamed('แก้ไขข้อมูล')).toBeUndefined();
	});

	it('leads back to the list even before the profile has loaded', async () => {
		state.volunteer = pending<Volunteer | null>();
		await render();
		const back = document.body.querySelector('[data-back-link]');
		expect(back?.textContent?.trim()).toBe('กลับไปรายชื่ออาสาสมัคร');
		expect(back?.getAttribute('href')).toContain('/back-office/volunteers?tab=people');
	});
});

describe('VolunteerProfilePage back to the menu', () => {
	const back = () =>
		[...document.body.querySelectorAll('button')].find((b) =>
			b.textContent?.includes('กลับไปเมนู')
		)!;

	it('replaces the entry when the topic was opened by its link', async () => {
		route.url = new URL('http://localhost/profile?section=work');
		await render();
		back().click();
		expect(goto).toHaveBeenCalledWith(
			expect.not.stringContaining('section='),
			expect.objectContaining({ replaceState: true })
		);
	});

	const openWorkFromMenu = () => {
		document.body.querySelector<HTMLAnchorElement>('nav a[href*="section=work"]')!.click();
		flushSync();
	};

	it('opens a menu row at once and steps back in history to close it', async () => {
		const stepBack = vi.spyOn(history, 'back').mockImplementation(() => {});
		await render();
		openWorkFromMenu();
		expect(document.body.querySelector('nav')).toBeNull();
		expect(goto).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining('?section=work'),
			expect.not.objectContaining({ replaceState: true })
		);

		route.url = new URL('http://localhost/profile?section=work');
		back().click();
		expect(stepBack).toHaveBeenCalledOnce();
		expect(goto).toHaveBeenCalledOnce();
		stepBack.mockRestore();
	});

	it('stays on the profile when a topic is closed before the URL changed', async () => {
		const stepBack = vi.spyOn(history, 'back').mockImplementation(() => {});
		await render();
		openWorkFromMenu();
		back().click();
		flushSync();
		expect(stepBack).not.toHaveBeenCalled();
		expect(goto).toHaveBeenLastCalledWith(
			expect.not.stringContaining('section='),
			expect.objectContaining({ replaceState: true })
		);
		expect(document.body.querySelector('nav')).not.toBeNull();
		stepBack.mockRestore();
	});

	it('leaves a modified click on a menu row to the browser', async () => {
		await render();
		const row = document.body.querySelector<HTMLAnchorElement>('nav a[href*="section=work"]')!;
		const click = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
		row.dispatchEvent(click);
		flushSync();
		expect(click.defaultPrevented).toBe(false);
		expect(goto).not.toHaveBeenCalled();
		expect(document.body.querySelector('nav')).not.toBeNull();
	});
});

describe('VolunteerProfilePage tab counts', () => {
	const count = () => document.body.querySelector('[data-tab-count]')?.textContent?.trim();

	it('counts the shifts once they are in', async () => {
		state.assignments = settled([upcoming]);
		await render();
		expect(count()).toBe('1');
	});

	it.each([
		['loading', () => pending<ShiftAssignment[]>()],
		['failed', () => failed<ShiftAssignment[]>()]
	])('shows no count while the shifts are %s', async (_, query) => {
		state.assignments = query();
		await render();
		expect(count()).toBeUndefined();
	});
});

describe('VolunteerProfilePage account form', () => {
	const MANAGE = 'http://localhost/profile?section=account&manage=1';
	const account = {
		volunteer_id: 'volunteer:001',
		name: 'vol@example.com',
		active: true,
		grants: [],
		permanent_roles: ['kitchen_staff']
	};
	type EditorArgs = { loginName: string; shelterCode: string | undefined; onDone: () => void };
	let editor: EditorArgs | null = null;

	async function renderManaging() {
		editor = null;
		vi.mocked(afterNavigate).mockClear();
		instance = mount(VolunteerProfilePage, {
			target: document.body,
			props: {
				volunteerId: 'volunteer:001',
				accountEditor: createRawSnippet<[EditorArgs]>((args) => ({
					render: () => '<p data-testid="account-form"></p>',
					setup: () => {
						editor = args();
					}
				}))
			}
		});
		await tick();
		flushSync();
	}
	/** The page and its back link both listen. */
	const arrive = (from: string | null) => {
		for (const [listener] of vi.mocked(afterNavigate).mock.calls) {
			listener({
				from: from ? { url: new URL(from) } : null,
				to: { url: new URL(MANAGE) }
			} as never);
		}
	};
	const button = (label: string) =>
		[...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes(label));

	beforeEach(() => {
		state.roles = MANAGER;
		state.accounts = [account];
		route.url = new URL(MANAGE);
	});

	it('opens in the account topic, on the profile, with one way back', async () => {
		await renderManaging();
		expect(document.body.querySelector('[data-testid="account-form"]')).not.toBeNull();
		expect(editor).toMatchObject({ loginName: 'vol@example.com', shelterCode: 'SH001' });
		expect(document.body.querySelector('h1')?.textContent).toContain('สมชาย ใจดี');
		expect(button('กลับไปบัญชีหลังบ้าน')).toBeDefined();
		expect(button('กลับไปเมนู')).toBeUndefined();
	});

	it('keeps the form from a coordinator who types the address', async () => {
		state.roles = COORDINATOR;
		await renderManaging();
		expect(document.body.querySelector('[data-testid="account-form"]')).toBeNull();
	});

	it('gives a system admin every shelter when the account has no role here', async () => {
		state.roles = ['system_admin'];
		state.accounts = [{ ...account, permanent_roles: [] }];
		await renderManaging();
		expect(editor).toMatchObject({ loginName: 'vol@example.com', shelterCode: undefined });
	});

	it('steps back to the account topic it was opened from', async () => {
		const stepBack = vi.spyOn(history, 'back').mockImplementation(() => {});
		await renderManaging();
		arrive('http://localhost/profile?section=account');
		editor!.onDone();
		expect(stepBack).toHaveBeenCalledOnce();
		expect(goto).not.toHaveBeenCalled();
		stepBack.mockRestore();
	});

	it.each([
		['the actions menu over the phone menu', 'http://localhost/profile'],
		['its own link', null],
		['another page', 'http://localhost/other?section=account']
	])('shows the account topic after closing when opened from %s', async (_l, from) => {
		const stepBack = vi.spyOn(history, 'back').mockImplementation(() => {});
		await renderManaging();
		arrive(from);
		editor!.onDone();
		expect(stepBack).not.toHaveBeenCalled();
		expect(goto).toHaveBeenCalledExactlyOnceWith(
			expect.stringMatching(/\?section=account$/),
			expect.objectContaining({ replaceState: true })
		);
		stepBack.mockRestore();
	});
});
