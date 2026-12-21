// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { JobApplication } from '../domain/job-application.schema';
import type { ShiftAssignment } from '../domain/shift-assignment.schema';
import type { Volunteer } from '../domain/volunteer.schema';
import { goto } from '$app/navigation';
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
	volunteer: null as unknown,
	assignments: null as unknown,
	applications: null as unknown
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn(), afterNavigate: vi.fn() }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/profile') } }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { user: { name: 'u', roles: ['shelter:SH001', 'SH001:volunteer_coordinator'] } }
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
	useSkillOptions: () => ({ isPending: false, options: [], controlledValues: [] }),
	useShelterVolunteerAccounts: () => settled([])
}));
// Dialogs and the topic content have their own behaviour; this test is about the page's states.
vi.mock('./volunteer-manage-dialog.svelte', () => ({ default: function Stub() {} }));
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

beforeEach(() => {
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
	it('keeps a row on a skeleton until its own data arrives (never a made-up zero)', async () => {
		state.assignments = pending<ShiftAssignment[]>();
		await render();
		expect(text()).toContain('กะงาน');
		expect(text()).not.toContain('ไม่มีกะที่จะถึง');
		expect(text()).not.toContain('ยังไม่มีประวัติเช็คอิน');
		// The other rows are not held back by it.
		expect(text()).toContain('ยังไม่เคยสมัครงาน');
	});

	it('summarises each topic from its own data once it is in', async () => {
		state.assignments = settled([upcoming]);
		state.applications = settled([{ status: 'pending_review' } as unknown as JobApplication]);
		await render();
		expect(text()).toContain('กะที่จะถึง 1 กะ');
		expect(text()).toContain('รอพิจารณา 1');
	});

	it('marks only the failed topic as failed', async () => {
		state.applications = failed<JobApplication[]>();
		await render();
		const failedRows = [...document.body.querySelectorAll('nav a')].filter((a) =>
			a.textContent?.includes('โหลดข้อมูลไม่สำเร็จ')
		);
		expect(failedRows).toHaveLength(1);
		expect(failedRows[0].textContent).toContain('การสมัครงาน');
	});
});

describe('VolunteerProfilePage folder tabs', () => {
	it('lists the six topics as tabs with the first one selected', async () => {
		await render();
		const tabs = [...document.body.querySelectorAll('[role="tab"]')];
		expect(tabs).toHaveLength(6);
		expect(tabs.filter((t) => t.getAttribute('aria-selected') === 'true')).toHaveLength(1);
		expect(tabs[0].getAttribute('aria-label')).toBe('ข้อมูลทั่วไป');
		expect(tabs[0].getAttribute('aria-selected')).toBe('true');
		expect(document.body.querySelector('[role="tabpanel"]')).not.toBeNull();
	});

	it('swaps the topic in place when a tab is picked, without adding a history entry', async () => {
		await render();
		const skills = document.body.querySelector<HTMLButtonElement>(
			'[role="tab"][aria-label="ทักษะและใบรับรอง"]'
		)!;
		skills.click();
		expect(goto).toHaveBeenCalledWith(
			expect.stringContaining('?section=skills'),
			expect.objectContaining({ replaceState: true })
		);
	});
});
