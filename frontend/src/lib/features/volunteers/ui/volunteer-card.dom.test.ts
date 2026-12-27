// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { Volunteer } from '../domain/volunteer.schema';
import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
import VolunteerCard from './volunteer-card.svelte';

vi.mock('@tanstack/svelte-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const COORDINATOR = ['shelter:SH001', 'SH001:volunteer_coordinator'];
const auth = vi.hoisted(() => ({ roles: [] as string[] }));
const deactivate = vi.hoisted(() => vi.fn());
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'u', roles: auth.roles };
		}
	}
}));
vi.mock('$lib/stores/shelter.svelte', () => ({ shelterStore: { selectedShelterCode: 'SH001' } }));
vi.mock('../application/queries', () => ({
	useDeactivateVolunteer: () => ({ mutate: deactivate, isPending: false }),
	useReactivateVolunteer: () => ({ mutate: vi.fn(), isPending: false })
}));
// The dialogs and the access button have their own tests.
vi.mock('./volunteer-manage-dialog.svelte', () => ({ default: function Stub() {} }));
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
} as unknown as Volunteer;

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	await tick();
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}

async function render(
	accessStatus: VolunteerAccessStatus,
	volunteerOverride?: Partial<Volunteer>,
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

describe('VolunteerCard close-profile notices', () => {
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

	it('says the account is deleted too and waits for a reason (CR-221 2026-12-23)', async () => {
		await render({ kind: 'active', loginName: 'vol@example.com', roles: [grantRole] });
		await openCloseDialog();
		expect(byTestId('close-deletes-account')?.textContent).toContain('vol@example.com');
		const confirm = () =>
			[...document.body.querySelectorAll('button')].find((b) =>
				b.textContent?.includes('ยืนยันการปิดใช้งาน')
			)!;
		expect(confirm().disabled).toBe(true);
		const field = byTestId('account-delete-reason') as HTMLTextAreaElement;
		field.value = 'จบภารกิจแล้ว';
		field.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();
		expect(confirm().disabled).toBe(false);
		confirm().click();
		expect(deactivate.mock.calls[0][0]).toMatchObject({
			volunteer: { _id: 'volunteer:001' },
			reason: 'จบภารกิจแล้ว'
		});
	});

	it('asks for a reason when the profile has no account', async () => {
		await render({ kind: 'none' });
		await openCloseDialog();
		expect(byTestId('close-deletes-account')).toBeNull();
		expect(byTestId('account-delete-reason')).not.toBeNull();
		expect(document.body.textContent).toContain('เหตุผลที่ปิดใช้งาน');
	});

	it('tells a coordinator a suspended account stays suspended, and still asks for a reason', async () => {
		await render({ kind: 'deactivated', loginName: 'vol@example.com', roles: [managerRole] });
		await openCloseDialog();
		expect(byTestId('close-keeps-suspended')).not.toBeNull();
		expect(byTestId('account-delete-reason')).not.toBeNull();
	});
});

describe('VolunteerCard close button (CR-221 2026-12-23, replaces A1-6)', () => {
	const closeButton = () =>
		document.body.querySelector<HTMLButtonElement>('[aria-label="ปิดใช้งานอาสาสมัคร"]')!;

	it('is open to a coordinator when a manager gave a permanent role', async () => {
		await render({ kind: 'active', loginName: 'vol@example.com', roles: [grantRole, managerRole] });
		expect(closeButton().disabled).toBe(false);
	});

	it('is disabled for a coordinator, with the reason, when the account is a coordinator', async () => {
		await render({
			kind: 'active',
			loginName: 'vol@example.com',
			roles: [{ role: 'volunteer_coordinator', label: 'ผู้ประสานงาน', expiresAt: null }]
		});
		expect(closeButton().disabled).toBe(true);
		expect(document.body.textContent).toContain('ให้ผู้จัดการศูนย์จัดการ');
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
		expect(badge).toContain('เมื่อ 2/11/2569');
		expect(badge).not.toContain('vol@example.com');
		expect(byTestId('volunteer-account-ended')!.className).toContain('text-red-700');
	});
});

describe('VolunteerCard login name (#1612)', () => {
	it.each<[string, VolunteerAccessStatus]>([
		['active', { kind: 'active', loginName: 'vol@example.com', roles: [grantRole] }],
		['lapsed', { kind: 'lapsed', loginName: 'vol@example.com', lastEnded: null }],
		['deactivated', { kind: 'deactivated', loginName: 'vol@example.com', roles: [] }]
	])('shows it once, with the person, for a(n) %s account', async (_kind, status) => {
		await render(status);
		const personCell = document.body.querySelector('td')!;
		expect(personCell.contains(byTestId('volunteer-login-name'))).toBe(true);
		expect(document.body.textContent!.split('vol@example.com')).toHaveLength(2);
	});

	it('shows nothing without an account', async () => {
		await render({ kind: 'none' });
		expect(byTestId('volunteer-login-name')).toBeNull();
	});

	it.each([
		['the same digits', '0810000002'],
		['another way of writing the number', '+66 81-000-0002']
	])('does not repeat the phone when the login is %s', async (_case, loginName) => {
		await render({ kind: 'active', loginName, roles: [grantRole] }, { phone: '0810000002' });
		expect(byTestId('volunteer-login-name')).toBeNull();
		expect(document.body.textContent).toContain('0810000002');
	});

	it('still shows a phone login that differs from the profile phone', async () => {
		await render(
			{ kind: 'active', loginName: '0810000003', roles: [grantRole] },
			{ phone: '0810000002' }
		);
		expect(byTestId('volunteer-login-name')!.textContent).toContain('0810000003');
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
	} as unknown as Partial<Volunteer>;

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
