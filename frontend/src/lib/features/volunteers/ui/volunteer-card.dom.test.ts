// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { VolunteerListItem } from '../domain/volunteer-people';
import { toast } from 'svelte-sonner';
import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
import VolunteerCard from './volunteer-card.svelte';

vi.mock('@tanstack/svelte-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const COORDINATOR = ['shelter:SH001', 'SH001:volunteer_coordinator'];
const auth = vi.hoisted(() => ({ roles: [] as string[] }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'u', roles: auth.roles };
		}
	}
}));
vi.mock('$lib/stores/shelter.svelte', () => ({ shelterStore: { selectedShelterCode: 'SH001' } }));
const full = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../application/queries', () => ({
	fetchVolunteer: full.fetch,
	useVolunteer: (_id: () => string, enabled: () => boolean) => ({
		get data() {
			return enabled() ? { _id: 'volunteer:001', national_id: '1234567890123' } : undefined;
		}
	}),
	useDeactivateVolunteer: () => ({ mutate: vi.fn(), isPending: false }),
	useReactivateVolunteer: () => ({ mutate: vi.fn(), isPending: false })
}));
// The dialogs and the access button have their own tests.
const manageDialog = vi.hoisted(() => vi.fn());
vi.mock('./volunteer-manage-dialog.svelte', () => ({ default: manageDialog }));
vi.mock('./volunteer-qualification-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-access-actions.svelte', () => ({ default: function Stub() {} }));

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
	phone: null,
	skills: [],
	identity_verified: true,
	identity_verification: { status: 'verified' }
} as unknown as VolunteerListItem;

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	await tick();
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}

async function render(
	accessStatus: VolunteerAccessStatus,
	volunteerOverride?: Partial<VolunteerListItem>,
	extra: Record<string, unknown> = {}
) {
	// The row is a <tr>: give it a table to live in.
	const table = document.createElement('table');
	const body = document.createElement('tbody');
	table.append(body);
	document.body.append(table);
	instance = mount(VolunteerCard, {
		target: body,
		props: {
			volunteer: { ...volunteer, ...volunteerOverride },
			shelterName: 'ศูนย์ 1',
			shelterType: null,
			todayAssignment: null,
			accessStatus,
			...extra
		}
	});
	await settle();
}

async function openCloseDialog() {
	document.body.querySelector<HTMLButtonElement>('[aria-label="ปิดใช้งานอาสาสมัคร"]')!.click();
	await settle();
}

const byTestId = (id: string) => document.body.querySelector(`[data-testid="${id}"]`);

const grantRole = {
	role: 'kitchen_staff',
	label: 'เจ้าหน้าที่ครัว',
	expiresAt: '2026-11-04T16:59:59.999Z'
};
const managerRole = { role: 'warehouse_staff', label: 'เจ้าหน้าที่คลัง', expiresAt: null };

beforeEach(() => {
	vi.clearAllMocks();
	auth.roles = COORDINATOR;
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
});

describe('VolunteerCard close-profile notices (CR-221 FR-20)', () => {
	it('warns that upcoming shifts and pending applications are cancelled on close (#1520)', async () => {
		await render({ kind: 'none' });
		await openCloseDialog();
		expect(byTestId('close-withdraws-upcoming')?.textContent).toContain(
			'กะที่ยังไม่เริ่มและใบสมัครที่รอพิจารณาของคนนี้จะถูกยกเลิกทันที'
		);
		expect(byTestId('close-withdraws-upcoming')?.textContent?.replace(/\s+/g, ' ')).toContain(
			'ถ้ากำลังเช็คอินอยู่ ระบบจะเช็คเอาต์ให้ทันที'
		);
	});

	it('says a coordinator grant is revoked on close, and nothing about a manager role', async () => {
		await render({ kind: 'active', loginName: 'vol@example.com', roles: [grantRole] });
		await openCloseDialog();
		expect(byTestId('close-revokes-grants')?.textContent).toContain(
			'ถ้าไม่เปิดใช้งานคืนภายใน 5 นาที สิทธิ์ใช้งานระบบที่ผู้ประสานงานออกให้จะถูกถอนอัตโนมัติ'
		);
		expect(byTestId('close-keeps-manager-role')).toBeNull();
	});

	it('warns a shelter manager that a manager-given role stays and only the manager can take it back', async () => {
		auth.roles = ['shelter:SH001', 'SH001:shelter_manager'];
		await render({ kind: 'active', loginName: 'vol@example.com', roles: [managerRole] });
		await openCloseDialog();
		expect(byTestId('close-keeps-manager-role')?.textContent).toContain('ต้องให้ผู้จัดการศูนย์ถอน');
		expect(byTestId('close-revokes-grants')).toBeNull();
	});

	it('shows no access notice for a profile without an account', async () => {
		await render({ kind: 'none' });
		await openCloseDialog();
		expect(byTestId('close-revokes-grants')).toBeNull();
		expect(byTestId('close-keeps-manager-role')).toBeNull();
	});
});

describe('VolunteerCard close button for a manager-given role (CR-221 A1-6)', () => {
	const closeButton = () =>
		document.body.querySelector<HTMLButtonElement>('[aria-label="ปิดใช้งานอาสาสมัคร"]')!;
	const REASON = 'อาสาสมัครมีสิทธิ์ถาวรจากผู้จัดการศูนย์ ให้ผู้จัดการศูนย์ปิดหรือถอนสิทธิ์ก่อน';

	it('is disabled for a coordinator, with the reason', async () => {
		await render({ kind: 'active', loginName: 'vol@example.com', roles: [grantRole, managerRole] });
		expect(closeButton().disabled).toBe(true);
		expect(document.body.textContent).toContain(REASON);
	});

	it('stays open to a coordinator when the account holds coordinator grants only', async () => {
		await render({ kind: 'active', loginName: 'vol@example.com', roles: [grantRole] });
		expect(closeButton().disabled).toBe(false);
		expect(document.body.textContent).not.toContain(REASON);
	});

	it('stays open to a shelter manager', async () => {
		auth.roles = ['shelter:SH001', 'SH001:shelter_manager'];
		await render({ kind: 'active', loginName: 'vol@example.com', roles: [managerRole] });
		expect(closeButton().disabled).toBe(false);
	});
});

describe('VolunteerCard account badge when the role here ended', () => {
	it('shows the role it was, how it ended and when', async () => {
		await render({
			kind: 'lapsed',
			loginName: 'vol@example.com',
			lastEnded: {
				role: 'warehouse_staff',
				reason: 'revoked',
				at: '2026-11-02T07:06:06.813Z',
				by: 'worker',
				cause: 'profile_inactive'
			}
		});
		const badge = byTestId('volunteer-account-status')!.textContent!;
		// Compact in the people tab (#1520): one badge, then role · how · date on one line.
		expect(badge).not.toContain('สิทธิ์สิ้นสุดแล้ว');
		expect(badge).toContain('เจ้าหน้าที่คลัง');
		expect(badge).not.toContain('เคยเป็น');
		expect(badge).toContain('ถูกถอนเพราะปิดโปรไฟล์');
		expect(badge).not.toContain('vol@example.com');
		expect(byTestId('volunteer-account-ended')!.className).toContain('text-red-700');
	});
});

describe('VolunteerCard occupation display (CR-245)', () => {
	it('renders occupation when present', async () => {
		await render({ kind: 'none' }, { occupation: 'พยาบาลวิชาชีพ' });
		expect(document.body.textContent).toContain('พยาบาลวิชาชีพ');
	});

	it('omits occupation when null or undefined', async () => {
		await render({ kind: 'none' }, { occupation: null });
		expect(document.body.textContent).not.toContain('พยาบาลวิชาชีพ');
	});
});

describe('VolunteerCard wording (#1571)', () => {
	const unverified = {
		identity_verified: false,
		identity_verification: { status: 'pending' }
	} as unknown as Partial<VolunteerListItem>;

	it('says a verified volunteer can take more shifts (#1520)', async () => {
		await render({ kind: 'none' }, undefined, { nextShift: null });
		expect(byTestId('volunteer-shift-readiness')!.textContent).toContain('รับกะเพิ่มได้');
		expect(document.body.textContent).toContain('ยังไม่มีกะที่จะถึง');
		expect(document.body.textContent).not.toContain('รอสแตนด์บาย');
	});

	it('says why an unverified volunteer cannot take a shift yet (#1520)', async () => {
		await render({ kind: 'none' }, unverified);
		const cell = byTestId('volunteer-shift-readiness')!.textContent!;
		expect(cell).toContain('ยังรับกะไม่ได้');
		expect(cell).not.toContain('ต้องให้เจ้าหน้าที่ตรวจบัตรประชาชนก่อน');
		expect(cell).not.toContain('รับกะเพิ่มได้');
	});

	it('shows a checked-in volunteer on duty with the next shift under it (#1520)', async () => {
		await render(
			{ kind: 'none' },
			{ checked_in: true },
			{
				nextShift: {
					duty_window: {
						start_ts: '2026-12-02T01:00:00.000Z',
						end_ts: '2026-12-02T09:00:00.000Z'
					}
				},
				moreShifts: 2
			}
		);
		const cell = byTestId('volunteer-shift-readiness')!.textContent!;
		expect(cell).toContain('กำลังปฏิบัติหน้าที่');
		expect(byTestId('volunteer-next-shift')!.textContent).toContain('กะถัดไป');
		expect(byTestId('volunteer-next-shift')!.textContent).toContain('08:00');
		expect(cell).toContain('อีก 2 กะ');
	});

	it('shows the shelter type label it is given, not a code', async () => {
		instance = null;
		const table = document.createElement('table');
		const body = document.createElement('tbody');
		table.append(body);
		document.body.append(table);
		instance = mount(VolunteerCard, {
			target: body,
			props: {
				volunteer,
				shelterName: 'มหาวิทยาลัยสงขลานครินทร์',
				shelterType: 'สถาบันการศึกษา',
				todayAssignment: null,
				accessStatus: { kind: 'none' }
			}
		});
		await settle();
		expect(document.body.textContent).toContain('มหาวิทยาลัยสงขลานครินทร์ (สถาบันการศึกษา)');
	});

	it('labels the close button with text', async () => {
		await render({ kind: 'none' });
		const close = document.body.querySelector('[aria-label="ปิดใช้งานอาสาสมัคร"]');
		expect(close?.textContent).toContain('ปิดใช้งาน');
	});
});

describe('VolunteerCard full document (CR-281 part E)', () => {
	const openManage = async () => {
		[...document.body.querySelectorAll('button')]
			.find((button) => button.textContent?.includes('จัดการข้อมูล'))!
			.click();
		await settle();
	};

	it('reads the full document only when a dialog opens, and hands that one over', async () => {
		full.fetch.mockResolvedValue({ _id: 'volunteer:001' });
		await render({ kind: 'none' });
		expect(full.fetch).not.toHaveBeenCalled();
		expect(manageDialog).not.toHaveBeenCalled();

		await openManage();

		expect(full.fetch.mock.calls[0][1]).toBe('volunteer:001');
		const props = manageDialog.mock.calls[0][1];
		expect(props.volunteer.national_id).toBe('1234567890123');
		expect(props.open).toBe(true);
	});

	it.each([
		['the read fails', () => full.fetch.mockRejectedValue(new Error('เน็ตหลุด')), 'เน็ตหลุด'],
		['the profile is gone', () => full.fetch.mockResolvedValue(null), 'ไม่พบข้อมูล']
	])('stays closed and says why when %s', async (_name, arrange, message) => {
		arrange();
		await render({ kind: 'none' });
		await openManage();
		expect(manageDialog).not.toHaveBeenCalled();
		expect(vi.mocked(toast.error).mock.calls[0][0]).toContain(message);
	});
});
