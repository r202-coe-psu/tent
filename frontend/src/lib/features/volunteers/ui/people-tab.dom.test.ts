// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';

const data = vi.hoisted(() => ({
	readPeopleCounts: vi.fn(),
	readPeoplePageIds: vi.fn(),
	readPeopleGroupIds: vi.fn(),
	findPeopleIds: vi.fn(),
	readPeopleRows: vi.fn(),
	PEOPLE_READ_CAP: 20_000
}));
vi.mock('../data/volunteer-people.remote', () => data);
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { user: { name: 'sm', roles: ['shelter:SH001', 'SH001:shelter_manager'] } }
}));
vi.mock('$lib/stores/shelter.svelte', () => ({ shelterStore: { selectedShelterCode: 'SH001' } }));
vi.mock('$lib/features/shelters', () => ({ useShelter: () => ({ data: { name: 'ศูนย์ 1' } }) }));
vi.mock('$lib/features/master-data', () => ({
	useMasterData: () => ({ data: { items: [] } }),
	formatMasterLabel: () => ''
}));
vi.mock('../application/queries', () => ({
	volunteerKeys: { volunteersAll: () => ['v', 'SH001'] },
	todayDateString: () => '2026-12-25',
	useShelterVolunteerAccounts: () => ({ data: [], error: null }),
	useTodayAttendance: () => ({ data: [], error: null }),
	useShiftAssignmentsWhere: () => ({ data: [] }),
	useSkillOptions: () => ({ options: [], controlledValues: [] })
}));
// The row and the walk-in form have their own tests.
const card = vi.hoisted(() => vi.fn());
vi.mock('./volunteer-card.svelte', () => ({ default: card }));
vi.mock('./walk-in-registration-dialog.svelte', () => ({ default: function Stub() {} }));

import Harness from './__fixtures__/query-provider-harness.svelte';
import PeopleTab from './people-tab.svelte';

let instance: ReturnType<typeof mount> | null = null;
let client: QueryClient;
const wait = async (ms = 30) => {
	await new Promise((resolve) => setTimeout(resolve, ms));
	flushSync();
};
async function render() {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	instance = mount(Harness, {
		target: document.body,
		props: { client, component: PeopleTab as never }
	});
	flushSync();
	await wait();
	await wait();
}
const text = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
const button = (label: string) =>
	[...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!;
async function click(label: string) {
	button(label).click();
	flushSync();
	await wait();
}
async function type(value: string) {
	const input = document.querySelector<HTMLInputElement>('input[type="search"]')!;
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
}

beforeEach(() => {
	vi.clearAllMocks();
	data.readPeopleCounts.mockResolvedValue({
		all: 34,
		pending: 12,
		ready: 22,
		'pending:identity': 9,
		'pending:skill': 4
	});
	data.readPeoplePageIds.mockImplementation(async (group: string, page: number) => [
		`volunteer:${group}-${page}`
	]);
	data.readPeopleGroupIds.mockResolvedValue({ ids: ['volunteer:a'], truncated: false });
	data.findPeopleIds.mockResolvedValue({ ids: [], truncated: false });
	data.readPeopleRows.mockImplementation(async (ids: string[]) => ids.map((_id) => ({ _id })));
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	client.clear();
	document.body.innerHTML = '';
});

describe('PeopleTab (CR-281 part E)', () => {
	it('shows the counts of the view and one page of people', async () => {
		await render();
		expect(text()).toContain('ทั้งหมด 34 คน');
		expect(text()).toContain('แสดงคนที่ 1 - 10 จากทั้งหมด 34 คน');
		expect(data.readPeopleCounts).toHaveBeenCalledTimes(1);
		expect(data.readPeoplePageIds.mock.calls).toEqual([['all', 1, 10]]);
	});

	it('goes to another page, and back to page 1 on another tab or chip', async () => {
		await render();
		document.querySelector<HTMLButtonElement>('[aria-label="ไปหน้าถัดไป"]')!.click();
		flushSync();
		await wait();
		expect(data.readPeoplePageIds).toHaveBeenLastCalledWith('all', 2, 10);

		await click('รอตรวจอาสา');
		expect(data.readPeoplePageIds).toHaveBeenLastCalledWith('pending', 1, 10);
		await click('รอตรวจใบรับรองทักษะ');
		expect(data.readPeoplePageIds).toHaveBeenLastCalledWith('pending:skill', 1, 10);
		// Never page 2 of the new tab on the way.
		expect(data.readPeoplePageIds).toHaveBeenCalledTimes(4);
	});

	it('searches once the typing pauses', async () => {
		await render();
		await type('ส');
		await wait(50);
		await type('สม');
		await wait(50);
		expect(data.findPeopleIds).not.toHaveBeenCalled();
		await wait(350);
		expect(data.findPeopleIds).toHaveBeenCalledTimes(1);
		await wait();
		expect(text()).toContain('ไม่มีรายชื่อที่ตรงกับตัวกรองที่เลือก');
	});

	it('shows a failure as a failure, never as 0 or an empty list', async () => {
		data.readPeopleCounts.mockRejectedValue(new Error('view ไม่พร้อม'));
		await render();
		expect(document.querySelector('[role="alert"]')?.textContent).toContain('view ไม่พร้อม');
		expect(text()).toContain('ทั้งหมด — คน');
		expect(text()).not.toMatch(/ 0 คน|ยังไม่มีอาสาสมัคร|ไม่มีรายชื่อ/);
		expect(toast.error).toHaveBeenCalledTimes(1);

		data.readPeopleCounts.mockResolvedValue({ all: 0, pending: 0, ready: 0 });
		await click('ลองอีกครั้ง');
		expect(text()).toContain('ยังไม่มีอาสาสมัครในศูนย์นี้');
	});

	it('loads as a skeleton with the number read, and labels a capped result', async () => {
		let finish!: (value: unknown) => void;
		data.findPeopleIds.mockImplementation((_selector, onRead) => {
			onRead(3000);
			return new Promise((resolve) => (finish = resolve));
		});
		await render();
		await type('ก');
		await wait(350);
		expect(document.querySelector('[data-testid="people-loading"]')).not.toBeNull();
		expect(text()).toContain('อ่านแล้ว 3,000 รายการ…');

		finish({ ids: ['volunteer:a'], truncated: true });
		await wait();
		await wait();
		expect(document.querySelector('[data-testid="people-truncated"]')?.textContent).toContain(
			'20,000 คน'
		);
		expect(card).toHaveBeenCalled();
	});
});
