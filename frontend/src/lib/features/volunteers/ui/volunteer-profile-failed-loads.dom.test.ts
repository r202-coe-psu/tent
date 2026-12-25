// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import VolunteerProfilePage from './volunteer-profile-page.svelte';

/** A failed load must say so on the screen, never read as "none" (#1743). */
const state = vi.hoisted(() => ({
	accountsFailed: false,
	accountsPending: false,
	skillsFailed: false,
	userName: undefined as string | undefined,
	history: vi.fn()
}));

const settled = <T>(data: T) => ({
	isPending: false,
	isError: false,
	error: null,
	data,
	refetch: vi.fn()
});
const page = vi.hoisted(() => ({ url: new URL('http://localhost/profile') }));

vi.mock('$app/navigation', () => ({ goto: vi.fn(), afterNavigate: vi.fn() }));
vi.mock('$app/state', () => ({ page }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { user: { name: 'u', roles: ['shelter:SH001', 'SH001:shelter_manager'] } }
}));
vi.mock('$lib/stores/shelter.svelte', () => ({ shelterStore: { selectedShelterCode: 'SH001' } }));
vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
vi.mock('$lib/features/people', async () => ({
	...(await import('$lib/features/people/ui/evacuee-profile/tabs/evacuee-profile-tab-style')),
	maskNationalId: (id: string) => id
}));
vi.mock('$lib/features/audit-log', () => ({ EntityHistory: state.history }));
vi.mock('$lib/features/shelters', () => ({ useShelter: () => settled({ name: 'ศูนย์ทดสอบ' }) }));
vi.mock('../application/queries', () => ({
	todayDateString: () => '2026-12-18',
	useVolunteer: () =>
		settled({
			_id: 'volunteer:001',
			shelter_code: 'SH001',
			volunteer_code: 'V-001',
			first_name: 'สมชาย',
			last_name: 'ใจดี',
			status: 'active',
			source: 'staff_entry',
			personnel_type: 'volunteer',
			phone: '0812345678',
			skills: ['cooking'],
			identity_verified: false,
			user_name: state.userName
		}),
	useShiftAssignments: () => settled([]),
	useJobApplications: () => settled([]),
	useJobs: () => settled([]),
	useSkillOptions: () => ({
		isPending: false,
		isError: state.skillsFailed,
		error: state.skillsFailed ? new Error('catalog down') : null,
		refetch: () => {},
		options: [],
		controlledValues: []
	}),
	useShelterVolunteerAccounts: () =>
		state.accountsFailed
			? {
					isPending: false,
					isError: true,
					error: new Error('accounts down'),
					data: undefined,
					refetch: vi.fn()
				}
			: state.accountsPending
				? { isPending: true, isError: false, error: null, data: undefined, refetch: vi.fn() }
				: settled([])
}));
vi.mock('./volunteer-access-actions.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-assign-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-checkout-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-edit-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-skills-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-qualification-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-profile-actions-dialog.svelte', () => ({ default: function Stub() {} }));

let instance: ReturnType<typeof mount> | null = null;

async function open(section: string) {
	page.url = new URL(`http://localhost/profile?section=${section}`);
	instance = mount(VolunteerProfilePage, {
		target: document.body,
		props: { volunteerId: 'volunteer:001' }
	});
	await tick();
	flushSync();
}

const text = () => document.body.textContent ?? '';

beforeEach(() => {
	state.accountsFailed = false;
	state.skillsFailed = false;
	state.accountsPending = false;
	state.userName = undefined;
	state.history.mockClear();
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('VolunteerProfilePage failed loads', () => {
	it('says the skill catalog failed, not that the skills are unknown', async () => {
		state.skillsFailed = true;
		await open('general');
		expect(text()).toContain('โหลดข้อมูลไม่สำเร็จ');
		expect(text()).toContain('catalog down');
		expect(text()).not.toContain('ไม่พบในทะเบียนทักษะ');
	});

	it('says the accounts failed, not that there is no account or role', async () => {
		state.accountsFailed = true;
		await open('account');
		expect(text()).toContain('โหลดข้อมูลบัญชีไม่สำเร็จ');
		expect(text()).toContain('accounts down');
		expect(text()).not.toContain('ไม่มีสิทธิ์ตำแหน่งในศูนย์นี้');
	});

	it('says there is no account yet in the change log, not an empty history', async () => {
		await open('log');
		expect(text()).toContain('ยังไม่มีบัญชีผู้ใช้');
	});

	it('says the accounts failed in the change log, not that there is no account', async () => {
		state.accountsFailed = true;
		await open('log');
		expect(text()).toContain('โหลดข้อมูลไม่สำเร็จ');
		expect(text()).toContain('accounts down');
		expect(text()).not.toContain('ยังไม่มีบัญชีผู้ใช้');
	});

	it('reads no history for a login name that is not the volunteer’s own account', async () => {
		state.userName = 'staff09';
		await open('log');
		expect(text()).toContain('ยังไม่มีบัญชีผู้ใช้');
		expect(state.history).not.toHaveBeenCalled();
	});

	it('waits for the accounts before reading a history or saying there is none', async () => {
		state.userName = 'staff09';
		state.accountsPending = true;
		await open('log');
		expect(text()).not.toContain('ยังไม่มีบัญชีผู้ใช้');
		expect(state.history).not.toHaveBeenCalled();
	});
});
