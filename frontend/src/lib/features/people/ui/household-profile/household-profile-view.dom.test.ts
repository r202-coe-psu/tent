// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { toast } from 'svelte-sonner';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { ConflictError } from '$lib/utils/errors';
import { shelterStore } from '$lib/stores/shelter.svelte';
import type { Evacuee, Household, StayStatus } from '../../domain/people';
import HouseholdProfileView from './household-profile-view.svelte';

const mocks = vi.hoisted(() => ({
	auth: {
		user: null as { name: string; roles: string[] } | null,
		ensureInitialized: async () => {}
	},
	data: {
		households: [] as unknown[],
		evacuees: [] as unknown[],
		audit: [] as unknown[],
		screenings: [] as unknown[]
	},
	failed: { evacuees: false, households: false, screenings: false },
	patchHousehold: vi.fn(),
	patchEvacuee: vi.fn(),
	saveImage: vi.fn(),
	changeZone: vi.fn(),
	merge: vi.fn(),
	cancel: vi.fn(),
	query: <T>(data: T) => ({
		data,
		isPending: false,
		isLoading: false,
		isError: false,
		error: null,
		refetch: async () => {}
	}),
	failedQuery: () => ({
		data: undefined,
		isPending: false,
		isLoading: false,
		isError: true,
		error: new Error('offline'),
		refetch: async () => {}
	})
}));

vi.mock('$lib/stores/auth.svelte', () => ({ authStore: mocks.auth }));
vi.mock('svelte-sonner', () => ({
	toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }
}));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	invalidateAll: vi.fn()
}));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/features/images', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/images')>()),
	imageRepository: () => ({
		getThumbnailUrl: async (id: string) => `data:image/png;base64,${id}`,
		getFullImageUrl: async (id: string) => `data:image/png;base64,${id}`
	}),
	useSaveImage: () => ({ mutateAsync: mocks.saveImage, isPending: false })
}));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/'), params: {}, route: { id: null } }
}));
vi.mock('../../application/queries', async (importOriginal) => {
	const mutation = (mutateAsync: unknown) => () => ({ mutateAsync, isPending: false });
	return {
		...(await importOriginal<typeof import('../../application/queries')>()),
		useEvacuees: () =>
			mocks.failed.evacuees ? mocks.failedQuery() : mocks.query(mocks.data.evacuees),
		useScreenings: () =>
			mocks.failed.screenings ? mocks.failedQuery() : mocks.query(mocks.data.screenings),
		useHouseholds: () =>
			mocks.failed.households ? mocks.failedQuery() : mocks.query(mocks.data.households),
		useHousehold: (id: () => string) =>
			mocks.query((mocks.data.households as { _id: string }[]).find((h) => h._id === id()) ?? null),
		usePatchHousehold: mutation(mocks.patchHousehold),
		usePatchEvacuee: mutation(mocks.patchEvacuee),
		useChangeHouseholdZone: mutation(mocks.changeZone),
		useMergeHouseholds: mutation(mocks.merge),
		useCancelPreRegistration: mutation(mocks.cancel)
	};
});
vi.mock('$lib/features/shelters', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/shelters')>()),
	useShelter: () =>
		mocks.query({
			name: 'ศูนย์ ตัวอย่าง',
			zones: [
				{ code: 'A2', name: '', type: 'general', capacity: 40, status: 'active' },
				{ code: 'B1', name: '', type: 'vulnerable', capacity: 20, status: 'active' },
				{ code: 'C9', name: '', type: 'general', capacity: 5, status: 'closed' }
			]
		})
}));
vi.mock('$lib/features/audit-log/application/queries', () => ({
	useAuditLog: () => ({
		data: { pages: [{ items: mocks.data.audit, total: 0, capped: false }] },
		isLoading: false,
		isError: false,
		hasNextPage: false,
		isFetchingNextPage: false,
		fetchNextPage: vi.fn()
	})
}));

const TABS = ['สมาชิก', 'ที่อยู่', 'ทรัพย์สิน', 'ยานพาหนะ', 'สัตว์เลี้ยง', 'ประวัติ'];
const HOUSEHOLD_ULID = '01TESTHOUSEHOLD';
const HOUSEHOLD_ID = `household:${HOUSEHOLD_ULID}`;
const MANAGER = ['shelter:SH002', 'SH002:shelter_manager'];
const REGISTRAR = ['shelter:SH002', 'SH002:registration_staff'];

function household(over: Partial<Household> = {}): Household {
	return {
		_id: HOUSEHOLD_ID,
		_rev: '1-a',
		type: 'household',
		schema_v: 6,
		shelter_code: 'SH002',
		created_at: '2026-12-18T06:05:00.000Z',
		created_by: 'registrar-a',
		updated_at: '2026-12-22T02:30:00.000Z',
		label: 'ครอบครัว ตัวอย่างดี',
		head_evacuee_id: 'evacuee:m1',
		status: 'checked_in',
		checkout_destination: null,
		municipality_zone: 'เขต 1',
		community: 'ชุมชนตัวอย่าง',
		pets: [{ species: 'cat', count: 2, has_cage: false }],
		vehicles: [{ type: 'car', license_plate: 'กก 0000' }],
		assets: { description: 'แฟ้มเอกสาร', image_url: null },
		notes: 'ขอพักใกล้ห้องน้ำ',
		address_no: '000/0',
		village_no: '0',
		subdistrict: 'ตำบลตัวอย่าง',
		district: 'อำเภอตัวอย่าง',
		province: 'จังหวัดตัวอย่าง',
		postal_code: '00000',
		...over
	} as Household;
}

function person(id: string, first: string, status: StayStatus, over: Partial<Evacuee> = {}) {
	return {
		_id: `evacuee:${id}`,
		_rev: '1-a',
		type: 'evacuee',
		shelter_code: 'SH002',
		first_name: first,
		last_name: 'ตัวอย่างดี',
		gender: 'male',
		age: 52,
		phone: '080-000-0000',
		person_id: { cardType: 'national_id', number: '0001234567000' },
		vulnerable_groups: ['elderly_dependent'],
		special_needs: ['ใช้ออกซิเจน'],
		current_stay: {
			status,
			zone: status === 'pre_registered' ? null : 'A2',
			since: '2026-12-18T06:05:00.000Z'
		},
		household_id: HOUSEHOLD_ID,
		created_at: '2026-12-18T06:05:00.000Z',
		updated_at: '2026-12-18T06:05:00.000Z',
		...over
	} as Evacuee;
}

const FAMILY = () => [
	person('m1', 'สมมุติ', 'active'),
	person('m2', 'มานี', 'room_confirmed'),
	person('m3', 'ปิติ', 'temporary_leave')
];

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	for (let i = 0; i < 3; i++) {
		flushSync();
		await tick();
		await Promise.resolve();
	}
	flushSync();
}

async function render({
	roles = REGISTRAR,
	families = [household()],
	people = FAMILY(),
	query = ''
}: { roles?: string[]; families?: Household[]; people?: Evacuee[]; query?: string } = {}) {
	mocks.auth.user = { name: 'staff-1', roles };
	mocks.data.households = families;
	mocks.data.evacuees = people;
	page.url = new URL(`http://localhost/${query}`) as unknown as typeof page.url;
	instance = mount(HouseholdProfileView, {
		target: document.body,
		props: { householdId: HOUSEHOLD_ID }
	});
	await settle();
}

const all = <T extends HTMLElement>(sel: string, root: ParentNode = document.body) => [
	...root.querySelectorAll<T>(sel)
];
const name = (el: HTMLElement) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const button = (label: string, root: ParentNode = dialog() ?? document.body) =>
	all<HTMLButtonElement>('button', root).find((b) => name(b).includes(label));
async function click(label: string, root?: ParentNode) {
	const target = button(label, root);
	expect(target, `button "${label}"`).toBeDefined();
	target!.click();
	await settle();
}
const panel = () => document.body.querySelector<HTMLElement>('[role="tabpanel"]')!;
const header = () => document.body.querySelector('header')!.textContent!.replace(/\s+/g, ' ');
const selected = () =>
	document.body.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('aria-label');
const openTab = async (label: string) => {
	all('[role="tab"]')
		.find((t) => t.getAttribute('aria-label') === label)!
		.click();
	await settle();
};

beforeEach(() => {
	shelterStore.selectedShelterCode = 'SH002';
	mocks.data.audit = [];
	mocks.data.screenings = [];
	mocks.failed = { evacuees: false, households: false, screenings: false };
	for (const fn of [mocks.patchHousehold, mocks.patchEvacuee, mocks.merge, mocks.cancel]) {
		fn.mockResolvedValue({ mergedMembers: [] });
	}
});

afterEach(async () => {
	if (instance) void unmount(instance);
	instance = null;
	// bits-ui releases its body scroll lock on a short timer
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

describe('household profile tabs', () => {
	it('opens on the members tab and shows six tabs', async () => {
		await render();
		expect(all('[role="tab"]').map(name)).toEqual(TABS);
		expect(selected()).toBe('สมาชิก');
	});

	it('opens the tab named by ?tab= and mirrors a click into the URL', async () => {
		await render({ query: '?tab=address' });
		expect(selected()).toBe('ที่อยู่');
		expect(panel().textContent).toContain('ตำบลตัวอย่าง');

		await openTab('ยานพาหนะ');
		expect(panel().textContent).toContain('กก 0000');
		expect(goto).toHaveBeenLastCalledWith('/?tab=vehicles', {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	});

	it('summarises the family in the header without a household id anywhere on the page', async () => {
		await render({ families: [household({ linked_shelter_code: 'SH009' })] });
		for (const part of [
			'ครอบครัว ตัวอย่างดี',
			'อยู่ในศูนย์',
			'3 คน',
			'สมมุติ ตัวอย่างดี',
			'080-000-0000',
			'A2',
			'ขอพักใกล้ห้องน้ำ',
			'SH009'
		]) {
			expect(header()).toContain(part);
		}
		for (const tab of TABS) {
			await openTab(tab);
			expect(document.body.textContent).not.toContain(HOUSEHOLD_ULID);
		}
	});

	it('lists members with status and zone, masks the card number and shows no health data', async () => {
		await render();
		const text = panel().textContent!;
		expect(text).toContain('ออกชั่วคราว');
		expect(text).toContain('โซน A2');
		expect(text).toContain('000***000');
		expect(text).not.toContain('0001234567000');
		expect(text).not.toContain('ออกซิเจน');
		expect(text).not.toContain('หัวหน้า');
		expect(all<HTMLAnchorElement>('a', panel()).map((a) => a.getAttribute('href'))).toContain(
			`/back-office/evacuee-management/edit/evacuee/evacuee:m2?from=/back-office/households/edit/${HOUSEHOLD_ID}`
		);
	});
});

describe('when data cannot be loaded', () => {
	it('says so instead of showing a family without members', async () => {
		mocks.failed.evacuees = true;
		await render();
		expect(document.body.querySelector('[role="alert"]')?.textContent).toContain('ไม่สำเร็จ');
		expect(document.body.textContent).not.toContain('ยังไม่มีสมาชิก');
	});

	it('does not claim that no family matches when the family list failed', async () => {
		await render();
		mocks.failed.households = true;
		unmount(instance!);
		await render();
		await click('จัดการ', document.querySelector('header')!);
		await click('รวมครอบครัว');
		expect(dialog()!.querySelector('[role="alert"]')?.textContent).toContain('ไม่สำเร็จ');
		expect(dialog()!.textContent).not.toContain('ไม่พบครอบครัวที่ตรงกับคำค้น');
	});
});

describe('family that has left the shelter', () => {
	const left = (over: Partial<Household> = {}) => ({
		families: [household({ status: 'checked_out', ...over })],
		people: [person('m1', 'สมมุติ', 'checked_out'), person('m2', 'มานี', 'checked_out')]
	});

	it('does not offer to add people, which is always refused', async () => {
		await render(left());
		await click('จัดการสมาชิก', panel());
		expect(dialog()!.querySelector('input')).toBeNull();
		expect(dialog()!.textContent).toContain('ออกจากศูนย์แล้ว จึงเพิ่มสมาชิกไม่ได้');
	});

	it('offers edits only when a checkout destination was recorded', async () => {
		await render(left());
		expect(button('เปลี่ยน', panel())).toBeUndefined();
		expect(panel().textContent).toContain('ยังไม่ได้ระบุปลายทาง');
		await openTab('ที่อยู่');
		expect(button('แก้ไขที่อยู่', panel())).toBeUndefined();
		expect(panel().textContent).toContain('ปลายทาง');
		unmount(instance!);
		document.body.innerHTML = '';

		await render(left({ checkout_destination: { type: 'returned_home' } }));
		expect(button('เปลี่ยน', panel())).toBeDefined();
		await openTab('ที่อยู่');
		expect(button('แก้ไขที่อยู่', panel())).toBeDefined();
	});
});

describe('closed household', () => {
	const EDIT = /แก้ไข|จัดการ|เปลี่ยน|เพิ่ม|นำสมาชิกออก|เลือก/;

	it.each([
		['merged', [] as Evacuee[]],
		['cancelled', [person('m1', 'สมมุติ', 'cancelled')]]
	] as const)('is view-only when %s', async (status, people) => {
		await render({ families: [household({ status })], people: [...people] });
		expect(document.body.textContent).toContain('เปิดดูได้อย่างเดียว');
		for (const tab of TABS) {
			await openTab(tab);
			expect(
				all('button')
					.map(name)
					.filter((n) => EDIT.test(n))
			).toEqual([]);
		}
	});

	it('links a merged household to the family it joined', async () => {
		await render({
			families: [
				household({ status: 'merged', merged_to_household_id: 'household:target' }),
				household({ _id: 'household:target', label: 'ครอบครัว ใจกล้า' })
			],
			people: []
		});
		const link = all<HTMLAnchorElement>('a').find((a) => name(a) === 'เปิดครอบครัวปลายทาง');
		expect(link?.getAttribute('href')).toBe('/back-office/households/edit/household:target');
		expect(document.body.textContent).toContain('ครอบครัว ใจกล้า');
	});
});

describe('history tab', () => {
	it('shows everyone who made the record, and the change list only to shelter managers', async () => {
		await render({ query: '?tab=history' });
		expect(panel().textContent).toContain('registrar-a');
		expect(document.querySelector('[data-testid="entity-history"]')).toBeNull();
	});

	it('says that edits to the family are not listed yet', async () => {
		mocks.data.audit = [];
		await render({ roles: MANAGER, query: '?tab=history' });
		expect(panel().textContent).not.toContain('ยังไม่มีประวัติการแก้ไข');
		expect(panel().textContent).toContain('ยังไม่บันทึกการแก้ไขข้อมูลครอบครัว');
	});

	it('names people and hides the household id in the change list', async () => {
		mocks.data.audit = [
			{
				_id: 'audit:1',
				occurred_at: '2026-12-20T07:12:00.000Z',
				actor: { name: 'mgr', kind: 'user', display_name: 'ผู้จัดการศูนย์ ข' },
				action: 'update',
				event: 'household.updated',
				entity: { type: 'household', id: HOUSEHOLD_ID, label: 'ครอบครัว ตัวอย่างดี' },
				shelter_code: 'SH002',
				reason: null,
				source: 'couch',
				changes: [{ field: 'head_evacuee_id', from: 'evacuee:m2', to: 'evacuee:m1' }]
			}
		];
		await render({ roles: MANAGER, query: '?tab=history' });
		await click('ดูรายละเอียด', panel());
		const text = dialog()!.textContent!;
		expect(text).toContain('ผู้ติดต่อหลัก');
		expect(text).toContain('มานี ตัวอย่างดี');
		expect(document.body.textContent).not.toContain(HOUSEHOLD_ULID);
	});
});

describe('editing', () => {
	it('changes the main contact, and the current one cannot be picked again', async () => {
		await render();
		await click('เปลี่ยน', panel());
		expect(dialog()!.textContent).toContain('คนปัจจุบัน');
		expect(all('button', dialog()!).filter((b) => name(b).startsWith('เลือก'))).toHaveLength(2);
		await click('เลือก มานี');
		expect(mocks.patchHousehold).toHaveBeenCalledWith({
			id: HOUSEHOLD_ID,
			patch: { head_evacuee_id: 'evacuee:m2' }
		});
		expect(dialog()).toBeNull();
		expect(toast.success).toHaveBeenCalled();
	});

	it('asks before removing a member and "back" returns to the member window', async () => {
		await render();
		await click('จัดการสมาชิก', panel());
		await click('นำ มานี');
		expect(dialog()!.textContent).toContain('นำออกจากครอบครัว?');
		await click('กลับ');
		expect(dialog()!.textContent).toContain('จัดการสมาชิก');
		expect(mocks.patchEvacuee).not.toHaveBeenCalled();

		await click('นำ มานี');
		await click('นำออก');
		expect(mocks.patchEvacuee).toHaveBeenCalledWith({
			id: 'evacuee:m2',
			patch: { household_id: null }
		});
		expect(dialog()!.textContent).toContain('จัดการสมาชิก');
		// The window stays open, so the outcome is reported inside it, not in a toast over it.
		expect(toast.success).not.toHaveBeenCalled();
		expect(dialog()!.querySelector('[role="status"]')?.textContent).toContain('มานี');
	});

	it('warns that removing the last member closes the family, then leaves the member window', async () => {
		await render({
			families: [household({ head_evacuee_id: null })],
			people: [person('m1', 'สมมุติ', 'active')]
		});
		await click('จัดการสมาชิก', panel());
		await click('นำ สมมุติ');
		expect(dialog()!.textContent).toContain('ครอบครัวนี้จะถูกปิด');
		await click('นำออก');
		expect(mocks.patchEvacuee).toHaveBeenCalled();
		expect(dialog()).toBeNull();
		expect(toast.success).toHaveBeenCalled();
	});

	it('warns too when everyone who would remain is cancelled', async () => {
		await render({
			people: [person('m1', 'สมมุติ', 'cancelled'), person('m2', 'มานี', 'active')]
		});
		await click('จัดการสมาชิก', panel());
		await click('นำ มานี');
		expect(dialog()!.textContent).toContain('ครอบครัวนี้จะถูกปิด');
		await click('นำออก');
		expect(dialog()).toBeNull();
	});

	it('does not warn about closing while others remain', async () => {
		await render();
		await click('นำสมาชิกออกจากครอบครัว มานี', panel());
		expect(dialog()!.textContent).not.toContain('ครอบครัวนี้จะถูกปิด');
	});

	it('moves focus to the tab after a removal, since the row that opened the window goes', async () => {
		await render();
		const opener = button('นำสมาชิกออกจากครอบครัว มานี', panel())!;
		opener.focus();
		opener.click();
		await settle();
		await click('นำออก');
		await settle();
		expect(document.activeElement).toBe(panel());
	});

	it('moves focus to the family name when the tab is hidden behind the phone menu', async () => {
		await render();
		const opener = button('นำสมาชิกออกจากครอบครัว มานี', panel())!;
		opener.focus();
		opener.click();
		await settle();
		panel().focus = () => {}; // what a browser does for a `display: none` element
		await click('นำออก');
		await settle();
		expect(document.activeElement).toBe(document.querySelector('h1'));
	});

	it.each([
		['room_confirmed', true],
		['active', true],
		['pre_registered', false]
	] as const)('a staying family can take in someone who is %s: %s', async (status, allowed) => {
		await render({
			people: [...FAMILY(), person('x', 'ผู้มาใหม่', status, { household_id: null })]
		});
		await click('จัดการสมาชิก', panel());
		const input = dialog()!.querySelector('input')!;
		input.value = 'ผู้มาใหม่';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();
		expect(dialog()!.textContent).toContain('ผู้มาใหม่');
		expect(button('เพิ่ม ผู้มาใหม่') !== undefined).toBe(allowed);
	});

	it('keeps the popup open with the reason when a save fails', async () => {
		mocks.patchHousehold.mockRejectedValue(new Error('เครือข่ายขัดข้อง'));
		await render();
		await click('เปลี่ยน', panel());
		await click('เลือก มานี');
		expect(dialog()!.querySelector('[role="alert"]')?.textContent).toContain('เครือข่ายขัดข้อง');
	});

	it('explains a save conflict in Thai', async () => {
		mocks.patchHousehold.mockRejectedValue(new ConflictError());
		await render();
		await click('เปลี่ยน', panel());
		await click('เลือก มานี');
		const alert = dialog()!.querySelector('[role="alert"]')!.textContent!;
		expect(alert).toContain('ข้อมูลถูกแก้ไขจากที่อื่นแล้ว');
		expect(alert).not.toContain('conflict');
	});

	it('says when adding someone closes the family they are alone in', async () => {
		const other = (id: string) => household({ _id: `household:${id}`, label: `ครอบครัว ${id}` });
		const at = (id: string, head: string) => ({ ...other(id), head_evacuee_id: head });
		const link = (id: string) => ({ household_id: `household:${id}` });
		await render({
			families: [
				household(),
				at('เดี่ยว', 'evacuee:x1'),
				at('คู่', 'evacuee:x3'),
				at('ยกเลิก', 'evacuee:x5')
			],
			people: [
				...FAMILY(),
				person('x1', 'ค้นหาเดี่ยว', 'active', link('เดี่ยว')),
				person('x2', 'ค้นหาคู่', 'active', link('คู่')),
				person('x3', 'หัวหน้าคู่', 'active', link('คู่')),
				person('x4', 'ค้นหาเหลือ', 'active', link('ยกเลิก')),
				person('x5', 'คนยกเลิก', 'cancelled', link('ยกเลิก'))
			]
		});
		await click('จัดการสมาชิก', panel());
		const input = dialog()!.querySelector('input')!;
		input.value = 'ค้นหา';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();
		const row = (label: string) => button(label)!.closest('li')!.textContent!;
		expect(row('เพิ่ม ค้นหาเดี่ยว')).toContain('ครอบครัว เดี่ยว จะถูกปิด');
		expect(row('เพิ่ม ค้นหาเหลือ')).toContain('ครอบครัว ยกเลิก จะถูกปิด');
		expect(row('เพิ่ม ค้นหาคู่')).toContain('อยู่ในครอบครัว คู่');
		expect(row('เพิ่ม ค้นหาคู่')).not.toContain('จะถูกปิด');
	});

	it('offers no address or belongings edit until the family has a member', async () => {
		await render({
			families: [household({ status: 'pre_registered', head_evacuee_id: null })],
			people: []
		});
		expect(button('เพิ่มสมาชิก', panel())).toBeDefined();
		await openTab('ที่อยู่');
		expect(button('แก้ไขที่อยู่', panel())).toBeUndefined();
		for (const tab of ['ทรัพย์สิน', 'ยานพาหนะ', 'สัตว์เลี้ยง']) {
			await openTab(tab);
			expect(button(`แก้ไข${tab}`, panel())).toBeUndefined();
			expect(button(`เพิ่ม${tab}`, panel())).toBeUndefined();
			expect(panel().textContent).toContain('เพิ่มสมาชิกอย่างน้อย 1 คนก่อน');
		}
	});
});

describe('belongings, vehicles and pets', () => {
	const photos = (root: HTMLElement = panel()) =>
		all<HTMLImageElement>('img', root).map((img) => img.getAttribute('src'));
	const field = (label: string, nth = 0) => {
		const id = all('label', dialog()!)
			.filter((l) => l.textContent!.trim().startsWith(label))
			.at(nth)!
			.getAttribute('for')!;
		return document.getElementById(id) as HTMLInputElement;
	};
	async function type(input: HTMLInputElement, value: string) {
		input.value = value;
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();
	}
	const expectSaved = (patch: Partial<Household>) =>
		expect(mocks.patchHousehold).toHaveBeenCalledExactlyOnceWith({ id: HOUSEHOLD_ID, patch });
	async function pick() {
		const input = dialog()!.querySelector<HTMLInputElement>('input[type="file"]')!;
		Object.defineProperty(input, 'files', {
			configurable: true,
			value: [new File(['x'], 'pet.png', { type: 'image/png' })]
		});
		input.dispatchEvent(new Event('change', { bubbles: true }));
		await settle();
	}
	const alertText = () => dialog()!.querySelector('[role="alert"]')?.textContent ?? '';
	const GROUP = { species: 'cat' as const, count: 2, notes: 'ชื่อ:ส้ม|ลายส้ม', image_url: 'cats' };
	const RABBIT = {
		species: 'other' as const,
		count: 1,
		notes: 'กระต่าย | ชื่อ: ปุยฝ้าย | ขนขาว',
		has_cage: true,
		image_url: 'rabbit'
	};

	it('shows each on its own tab only', async () => {
		await render({ query: '?tab=assets' });
		expect(panel().textContent).toContain('แฟ้มเอกสาร');
		expect(panel().textContent).not.toMatch(/กก 0000|แมว/);
		await openTab('ยานพาหนะ');
		expect(panel().textContent).toContain('รถยนต์');
		expect(panel().textContent).not.toMatch(/แฟ้มเอกสาร|แมว/);
		await openTab('สัตว์เลี้ยง');
		expect(panel().textContent).toContain('แมว 2 ตัว');
		expect(panel().textContent).not.toMatch(/แฟ้มเอกสาร|กก 0000/);
	});

	it('shows a card per animal with its photo and unpacked details', async () => {
		await render({
			query: '?tab=pets',
			families: [household({ pets: [RABBIT, { species: 'dog', count: 1, has_cage: false }] })]
		});
		const [rabbit, dog, ...rest] = all('section', panel());
		expect(rest).toEqual([]);
		for (const part of ['ปุยฝ้าย', 'กระต่าย', 'ขนขาว', 'มีกรง / สายจูง']) {
			expect(rabbit!.textContent).toContain(part);
		}
		for (const part of ['ไม่มีรูป', 'ไม่ได้บันทึกชื่อ', 'ไม่มีกรง / สายจูง', 'ไม่ระบุ']) {
			expect(dog!.textContent).toContain(part);
		}
		expect(photos()).toEqual(['data:image/png;base64,rabbit']);
	});

	it('shows a group once, saying its photo and name are not of each animal', async () => {
		await render({ query: '?tab=pets', families: [household({ pets: [GROUP] })] });
		expect(all('section', panel())).toHaveLength(1);
		expect(photos()).toHaveLength(1);
		for (const part of [
			'แมว 2 ตัว',
			'ชื่อที่บันทึกไว้: ส้ม',
			'กรง / สายจูง: ไม่ระบุ',
			'บันทึกรวมเป็นรายการเดียว 2 ตัว'
		]) {
			expect(panel().textContent!.replace(/\s+/g, ' ')).toContain(part);
		}
	});

	it('shows the photo of the belongings even without a description', async () => {
		await render({
			query: '?tab=assets',
			families: [household({ assets: { description: '', image_url: 'bags' } })]
		});
		expect(photos()).toEqual(['data:image/png;base64,bags']);
	});

	it.each(['ทรัพย์สิน', 'ยานพาหนะ', 'สัตว์เลี้ยง'])(
		'%s without anything offers only to add, in its own window',
		async (tab) => {
			await render({ families: [household({ pets: [], vehicles: [], assets: null })] });
			await openTab(tab);
			expect(panel().textContent).toContain(`ยังไม่มี${tab}`);
			expect(button(`แก้ไข${tab}`, panel())).toBeUndefined();
			await click(`เพิ่ม${tab}`, panel());
			expect(dialog()!.querySelector('h2')!.textContent).toBe(`แก้ไข${tab}`);
		}
	);

	it('saves vehicles alone, starting from a first row when there are none', async () => {
		await render({ query: '?tab=vehicles', families: [household({ vehicles: [] })] });
		await click('เพิ่มยานพาหนะ', panel());
		await type(dialog()!.querySelector('input[aria-label="เลขทะเบียน"]')!, ' ขข 0000 ');
		await click('บันทึก');
		expectSaved({ vehicles: [{ type: 'car', license_plate: 'ขข 0000' }] });
		expect(dialog()).toBeNull();
		expect(toast.success).toHaveBeenCalledWith('บันทึกยานพาหนะแล้ว');
	});

	it.each([
		['สมุดบัญชี', 'สมุดบัญชี'],
		['  ', '']
	])('saves belongings "%s" alone and keeps their photo', async (typed, description) => {
		await render({
			query: '?tab=assets',
			families: [household({ assets: { description: 'แฟ้ม', image_url: 'bags' } })]
		});
		await click('แก้ไขทรัพย์สิน', panel());
		expect(photos(dialog()!)).toEqual(['data:image/png;base64,bags']);
		await type(field('ของมีค่าและสัมภาระ'), typed);
		await click('บันทึก');
		expectSaved({ assets: { description, image_url: 'bags' } });
	});

	it('writes pets back unchanged when nothing was edited', async () => {
		const pets = [GROUP, RABBIT, { species: 'dog' as const, count: 1 }];
		await render({ query: '?tab=pets', families: [household({ pets })] });
		await click('แก้ไขสัตว์เลี้ยง', panel());
		expect(all('section', dialog()!)).toHaveLength(3);
		await click('บันทึก');
		const [{ patch }] = mocks.patchHousehold.mock.calls[0]!;
		expect(patch).toStrictEqual({ pets });
	});

	it('edits, removes and adds pets in separate fields', async () => {
		await render({ query: '?tab=pets', families: [household({ pets: [RABBIT, GROUP] })] });
		await click('แก้ไขสัตว์เลี้ยง', panel());
		await click('ลบสัตว์เลี้ยงตัวที่ 2–3');
		expect(field('ชนิดสัตว์ *').value).toBe('กระต่าย');
		await type(field('ชื่อสัตว์เลี้ยง'), 'ปุย');
		await type(field('รายละเอียด'), 'ขนเทา');
		field('มีกรง สายจูง ตะกร้า').click();
		await settle();
		await click('แมว', dialog()!);
		await type(field('ชื่อสัตว์เลี้ยง', 1), 'มะลิ');
		await click('บันทึก');
		expectSaved({
			pets: [
				{ ...RABBIT, notes: 'กระต่าย | ชื่อ: ปุย | ขนเทา', has_cage: false },
				{ species: 'cat', count: 1, notes: 'ชื่อ: มะลิ', has_cage: false, image_url: null }
			]
		});
	});

	it('does not save another animal without its species, nor a group without a count', async () => {
		await render({ query: '?tab=pets', families: [household({ pets: [GROUP] })] });
		await click('แก้ไขสัตว์เลี้ยง', panel());
		await type(field('จำนวน (ตัว)'), '');
		await click('สัตว์อื่นๆ', dialog()!);
		await click('บันทึก');
		expect(mocks.patchHousehold).not.toHaveBeenCalled();
		expect(dialog()!.textContent).toContain('กรุณาระบุชนิดสัตว์สำหรับสัตว์เลี้ยงอื่นๆ');
		expect(dialog()!.textContent).toContain('กรุณาระบุจำนวนตั้งแต่ 1 ตัว');

		await type(field('จำนวน (ตัว)'), '1');
		await type(field('ชนิดสัตว์ *'), 'นก');
		await click('บันทึก');
		expectSaved({
			pets: [
				{ ...GROUP, count: 1 },
				{ species: 'other', count: 1, notes: 'นก', has_cage: false, image_url: null }
			]
		});
	});

	it('uploads, replaces and removes a photo, and says when an upload fails', async () => {
		await render({ query: '?tab=pets', families: [household({ pets: [RABBIT] })] });
		await click('แก้ไขสัตว์เลี้ยง', panel());
		mocks.saveImage.mockRejectedValueOnce(new Error('offline'));
		await pick();
		expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('อัปโหลดรูปไม่สำเร็จ');
		expect(photos(dialog()!)).toEqual(['data:image/png;base64,rabbit']);
		await click('ลบรูป');
		expect(photos(dialog()!)).toEqual([]);
		mocks.saveImage.mockResolvedValueOnce({ _id: 'newphoto' });
		await pick();
		expect(photos(dialog()!)).toEqual(['data:image/png;base64,newphoto']);
		await click('บันทึก');
		expectSaved({ pets: [{ ...RABBIT, image_url: 'newphoto' }] });
	});

	it('shows why a save failed instead of an earlier upload failure', async () => {
		await render({ query: '?tab=pets', families: [household({ pets: [RABBIT] })] });
		await click('แก้ไขสัตว์เลี้ยง', panel());
		mocks.saveImage.mockRejectedValue(new Error('offline'));
		await pick();
		expect(alertText()).toContain('อัปโหลดรูปไม่สำเร็จ');
		mocks.patchHousehold.mockRejectedValueOnce(new Error('เครือข่ายขัดข้อง'));
		await click('บันทึก');
		expect(alertText()).toContain('เครือข่ายขัดข้อง');
		expect(alertText()).not.toContain('อัปโหลดรูปไม่สำเร็จ');
		// The other way round too: the latest failure is the one shown.
		await pick();
		expect(alertText()).toContain('อัปโหลดรูปไม่สำเร็จ');
	});

	it('drops the upload failure along with the animal it was about', async () => {
		await render({ query: '?tab=pets', families: [household({ pets: [RABBIT] })] });
		await click('แก้ไขสัตว์เลี้ยง', panel());
		mocks.saveImage.mockRejectedValueOnce(new Error('offline'));
		await pick();
		await click('ลบสัตว์เลี้ยง');
		expect(alertText()).toBe('');
	});

	it('does not add an animal while a photo is uploading', async () => {
		await render({ query: '?tab=pets', families: [household({ pets: [RABBIT] })] });
		await click('แก้ไขสัตว์เลี้ยง', panel());
		let finish!: (image: { _id: string }) => void;
		mocks.saveImage.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
		const add = () =>
			all<HTMLButtonElement>('button', dialog()!).find((b) => b.textContent!.trim() === 'สุนัข')!;
		await pick();
		expect(add().disabled).toBe(true);
		finish({ _id: 'newphoto' });
		await settle();
		expect(add().disabled).toBe(false);
	});

	it('keeps the window and its edits when the save fails', async () => {
		mocks.patchHousehold.mockRejectedValue(new Error('เครือข่ายขัดข้อง'));
		await render({ query: '?tab=assets' });
		await click('แก้ไขทรัพย์สิน', panel());
		await type(field('ของมีค่าและสัมภาระ'), 'สมุดบัญชี');
		await click('บันทึก');
		expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('เครือข่ายขัดข้อง');
		expect(field('ของมีค่าและสัมภาระ').value).toBe('สมุดบัญชี');
	});
});

describe('moving zone', () => {
	const openZone = async () => {
		await click('จัดการ', document.querySelector('header')!);
		await click('ย้ายโซน');
	};

	it('says who moves and who is skipped before saving, then reports it', async () => {
		mocks.changeZone.mockResolvedValue({
			moved: FAMILY().slice(0, 2),
			skipped: [{ evacuee: FAMILY()[2], reason: 'temporary_leave' }],
			failed: []
		});
		await render();
		await openZone();
		const text = dialog()!.textContent!;
		expect(text).toContain('จะย้าย 2 คน');
		expect(text).toContain('ข้าม 1 คน');
		expect(text).toContain('ออกชั่วคราว');
		expect(text).not.toContain('C9');
		expect(button('เลือกโซนก่อน')!.disabled).toBe(true);

		await click('โซน B1');
		await click('ย้าย 2 คนไปโซน B1');
		expect(mocks.changeZone).toHaveBeenCalledWith({
			householdId: HOUSEHOLD_ID,
			zone: 'B1',
			ctx: { shelterCode: 'SH002', createdBy: 'staff-1' }
		});
		expect(dialog()).toBeNull();
		expect(toast.success).toHaveBeenCalledWith('ย้าย 2 คนไปโซน B1 แล้ว', {
			description: 'ข้าม 1 คน: ปิติ ตัวอย่างดี (ออกชั่วคราว)'
		});
	});

	it('names who could not be moved and stays open for another try', async () => {
		const [one, two] = FAMILY();
		mocks.changeZone.mockResolvedValue({
			moved: [one],
			skipped: [],
			failed: [{ evacuee: two, error: new Error('ไม่มีสิทธิ์แก้ไข') }]
		});
		await render();
		await openZone();
		await click('โซน B1');
		await click('ย้าย 2 คนไปโซน B1');
		const alert = dialog()!.querySelector('[role="alert"]')!.textContent!;
		expect(alert).toContain('ย้ายแล้ว 1 คน');
		expect(alert).toContain('มานี ตัวอย่างดี');
		expect(alert).toContain('ไม่มีสิทธิ์แก้ไข');
		expect(toast.success).not.toHaveBeenCalled();
	});

	it.each([
		[['elderly_dependent'], 'โซน B1'],
		[[], 'โซน A2']
	])('recommends a zone type for those who move (%j)', async (groups, zone) => {
		await render({
			people: [person('m1', 'สมมุติ', 'active', { vulnerable_groups: groups, special_needs: [] })]
		});
		await openZone();
		const recommended = all('button[aria-pressed]', dialog()!).filter((b) =>
			b.textContent!.includes('แนะนำ')
		);
		expect(recommended.map((b) => b.textContent)).toEqual([expect.stringContaining(zone)]);
	});

	const screening = (
		triage_level: string | null,
		screened_at: string,
		symptoms: string[] = []
	) => ({
		evacuee_id: 'evacuee:m1',
		created_at: screened_at,
		screened_at,
		triage_level,
		symptoms
	});

	it.each([
		['a red triage', [screening('red', '2026-12-02T00:00:00.000Z')]],
		['a watched symptom', [screening('green', '2026-12-02T00:00:00.000Z', ['fever'])]]
	])('recommends no zone for the whole family after %s', async (_name, screenings) => {
		mocks.data.screenings = screenings;
		await render();
		await openZone();
		expect(dialog()!.textContent).not.toContain('แนะนำ');
		expect(dialog()!.querySelector('[role="status"]')!.textContent).toContain('สมมุติ');
		expect(dialog()!.querySelector('[role="status"]')!.textContent).toContain('จัดโซน');
	});

	it('goes by the latest screening', async () => {
		mocks.data.screenings = [
			screening('green', '2026-12-03T00:00:00.000Z'),
			screening('red', '2026-12-02T00:00:00.000Z')
		];
		await render();
		await openZone();
		expect(dialog()!.textContent).toContain('แนะนำ');
	});

	it('recommends nothing while screenings are unknown', async () => {
		mocks.failed.screenings = true;
		await render();
		await openZone();
		expect(dialog()!.textContent).not.toContain('แนะนำ');
		expect(dialog()!.querySelector('[role="status"]')!.textContent).toContain('ผลคัดกรอง');
	});

	it('does not call it a success when nobody was left to move', async () => {
		mocks.changeZone.mockResolvedValue({ moved: [], skipped: [], failed: [] });
		await render();
		await openZone();
		await click('โซน B1');
		await click('ย้าย 2 คนไปโซน B1');
		expect(toast.success).not.toHaveBeenCalled();
		expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('ไม่มีใคร'));
	});

	it('is disabled with a reason while nobody is staying', async () => {
		await render({
			families: [household({ status: 'pre_registered' })],
			people: [person('m1', 'สมมุติ', 'pre_registered')]
		});
		await click('จัดการ', document.querySelector('header')!);
		expect(button('ย้ายโซน')!.disabled).toBe(true);
		expect(dialog()!.textContent).toContain('ใช้ได้เมื่อมีสมาชิกเข้าพักแล้ว');
	});
});

describe('merging and cancelling', () => {
	const twin = () => household({ _id: 'household:twin', label: 'ครอบครัว ใจกล้า' });
	const other = () =>
		household({
			_id: 'household:other',
			label: 'ครอบครัว ร่มเย็น',
			address_no: '99',
			village_no: '9'
		});

	it('warns about a likely duplicate on every tab and merges only after confirming', async () => {
		await render({
			families: [household(), other(), twin()],
			people: [
				...FAMILY(),
				person('t1', 'กล้า', 'active', { household_id: 'household:twin' }),
				person('t2', 'แก้ว', 'active', { household_id: 'household:twin' })
			]
		});
		await openTab('ประวัติ');
		expect(document.body.textContent).toContain('พบครอบครัวที่ที่อยู่อาจซ้ำ');
		await click('ตรวจและรวมครอบครัว');
		expect(dialog()!.textContent!.match(/ที่อยู่อาจซ้ำ/g)).toHaveLength(1);
		await click('รวม ครอบครัว ใจกล้า');
		expect(mocks.merge).not.toHaveBeenCalled();
		expect(dialog()!.textContent).toContain('สมาชิก 2 คน');

		mocks.merge.mockResolvedValue({ mergedMembers: [{}, {}] });
		await click('รวมครอบครัว');
		expect(mocks.merge).toHaveBeenCalledWith(
			expect.objectContaining({
				sourceHouseholdId: 'household:twin',
				targetHouseholdId: HOUSEHOLD_ID
			})
		);
		expect(dialog()).toBeNull();
	});

	it.each([
		['a description', { description: 'แฟ้มเอกสาร', image_url: null }, true],
		['only a photo', { description: '', image_url: 'bags' }, true],
		['nothing', null, false]
	])('says belongings stay behind when the source has %s', async (_, assets, warned) => {
		await render({ families: [household(), { ...twin(), assets }] });
		await click('ตรวจและรวมครอบครัว');
		await click('รวม ครอบครัว ใจกล้า');
		expect(dialog()!.textContent!.includes('รายการของมีค่าไม่ถูกย้ายมาด้วย')).toBe(warned);
	});

	it('cancels a pre-registration in an in-app window, only for those allowed to', async () => {
		const pre = {
			families: [household({ status: 'pre_registered' })],
			people: [person('m1', 'สมมุติ', 'pre_registered')]
		};
		await render({ ...pre, roles: MANAGER });
		await click('จัดการ', document.querySelector('header')!);
		await click('ยกเลิกการลงทะเบียนล่วงหน้า');
		expect(mocks.cancel).not.toHaveBeenCalled();
		await click('ยกเลิกการลงทะเบียน');
		expect(mocks.cancel).toHaveBeenCalledWith(
			expect.objectContaining({ householdId: HOUSEHOLD_ID })
		);
	});

	it('shows a reserved family as จอง and cancels it like a pre-registration (CR-283)', async () => {
		await render({
			roles: MANAGER,
			families: [household({ status: 'reserved' })],
			people: [person('m1', 'สมมุติ', 'reserved'), person('m2', 'มานี', 'pre_registered')]
		});
		expect(document.querySelector('header')!.textContent).toContain('จอง');
		await click('จัดการ', document.querySelector('header')!);
		expect(button('ยกเลิกการลงทะเบียนล่วงหน้า')!.textContent).toContain('2 คน');
		await click('ยกเลิกการลงทะเบียนล่วงหน้า');
		await click('ยกเลิกการลงทะเบียน');
		expect(mocks.cancel).toHaveBeenCalledWith(
			expect.objectContaining({ householdId: HOUSEHOLD_ID })
		);
	});

	it('counts only the people a cancellation really cancels', async () => {
		await render({
			roles: MANAGER,
			families: [household({ status: 'pre_registered' })],
			people: [person('m1', 'สมมุติ', 'pre_registered'), person('m2', 'มานี', 'checked_out')]
		});
		await click('จัดการ', document.querySelector('header')!);
		expect(button('ยกเลิกการลงทะเบียนล่วงหน้า')!.textContent).toContain('1 คน');
		await click('ยกเลิกการลงทะเบียนล่วงหน้า');
		expect(dialog()!.textContent).toContain('1 คน');
		expect(dialog()!.textContent).not.toContain('2 คน');
		// Someone has already left, so the family is not closed by this.
		expect(dialog()!.textContent).not.toContain('เปิดดูได้อย่างเดียว');
	});

	it('offers no edits on a family whose members were all cancelled, since saving closes it', async () => {
		await render({
			families: [household({ status: 'pre_registered' })],
			people: [person('m1', 'สมมุติ', 'cancelled')]
		});
		await openTab('ที่อยู่');
		expect(button('แก้ไขที่อยู่', panel())).toBeUndefined();
		expect(panel().textContent).toContain('สมาชิกทุกคนถูกยกเลิกแล้ว');
	});

	it('still offers to close a family whose members were all cancelled already', async () => {
		await render({
			roles: MANAGER,
			families: [household({ status: 'pre_registered' })],
			people: [person('m1', 'สมมุติ', 'cancelled')]
		});
		await click('จัดการ', document.querySelector('header')!);
		expect(button('ยกเลิกการลงทะเบียนล่วงหน้า')!.textContent).toContain('สมาชิกทุกคนถูกยกเลิกแล้ว');
		await click('ยกเลิกการลงทะเบียนล่วงหน้า');
		expect(dialog()!.textContent).toContain('เปิดดูได้อย่างเดียว');
	});

	it('does not offer a cancellation that would cancel nobody', async () => {
		await render({
			roles: MANAGER,
			families: [household({ status: 'pre_registered' })],
			people: [person('m1', 'สมมุติ', 'kiosk_registered')]
		});
		await click('จัดการ', document.querySelector('header')!);
		expect(button('ยกเลิกการลงทะเบียนล่วงหน้า')).toBeUndefined();
	});

	it.each([
		['แหวนทอง', true],
		['', false]
	])('says valuables stay behind only when there are some (%s)', async (description, expected) => {
		await render({
			families: [household(), { ...twin(), assets: { description, image_url: null } }]
		});
		await click('ตรวจและรวมครอบครัว');
		await click('รวม ครอบครัว ใจกล้า');
		expect(dialog()!.textContent!.includes('ของมีค่า')).toBe(expected);
	});

	it('says a zone once, and does not call "not assigned yet" a zone', async () => {
		await render({
			families: [household({ status: 'pre_registered' })],
			people: [person('m1', 'สมมุติ', 'pre_registered')]
		});
		await click('จัดการ', document.querySelector('header')!);
		expect(dialog()!.textContent).toContain('ยังไม่จัดโซน');
		expect(dialog()!.textContent).not.toContain('โซน ยังไม่จัดโซน');
	});

	it('finds a family to merge by its notes', async () => {
		await render({ families: [household(), other(), { ...twin(), notes: 'รถเข็นสีแดง' }] });
		await click('จัดการ', document.querySelector('header')!);
		await click('รวมครอบครัว');
		const input = dialog()!.querySelector('input')!;
		input.value = 'รถเข็น';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();
		expect(dialog()!.textContent).toContain('ครอบครัว ใจกล้า');
		expect(dialog()!.textContent).not.toContain('ครอบครัว ร่มเย็น');
	});

	it('hides cancelling for a family that is already staying', async () => {
		await render({ roles: MANAGER });
		await click('จัดการ', document.querySelector('header')!);
		expect(button('ยกเลิกการลงทะเบียน')).toBeUndefined();
	});
});
