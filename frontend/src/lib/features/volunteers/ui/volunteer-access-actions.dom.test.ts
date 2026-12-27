// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { Volunteer } from '../domain/volunteer.schema';
import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
import VolunteerAccessActions from './volunteer-access-actions.svelte';

const mocks = vi.hoisted(() => ({
	roles: [] as string[],
	dialog: {} as { ondelete?: () => void }
}));

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'u', roles: mocks.roles };
		}
	}
}));
// The dialogs have their own tests; here only whether the button is offered matters.
vi.mock('./volunteer-access-dialog.svelte', () => ({
	default: function Stub(_anchor: unknown, props: { ondelete?: () => void }) {
		mocks.dialog = props;
	}
}));
vi.mock('./volunteer-account-delete-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-qualification-dialog.svelte', () => ({ default: function Stub() {} }));

const COORDINATOR = ['shelter:SH001', 'SH001:volunteer_coordinator'];
const MANAGER = ['shelter:SH001', 'SH001:shelter_manager'];
const SYSTEM_ADMIN = ['system_admin'];

const volunteer = {
	_id: 'volunteer:001',
	shelter_code: 'SH001',
	status: 'active',
	identity_verified: true,
	identity_verification: { status: 'verified' }
} as unknown as Volunteer;

const unverified = {
	identity_verified: false,
	identity_verification: { status: 'pending' }
} as Partial<Volunteer>;

let instance: ReturnType<typeof mount> | null = null;

async function render(
	roles: string[],
	status: VolunteerAccessStatus,
	profile: Partial<Volunteer> = {},
	extra: Record<string, unknown> = {}
) {
	mocks.roles = roles;
	instance = mount(VolunteerAccessActions, {
		target: document.body,
		props: { volunteer: { ...volunteer, ...profile }, status, shelterLine: 'SH001', ...extra }
	});
	await tick();
	flushSync();
}

const labels = () =>
	[...document.body.querySelectorAll('button, a')].map((el) => el.textContent?.trim());

const active: VolunteerAccessStatus = { kind: 'active', loginName: 'vol@example.com', roles: [] };
const suspended: VolunteerAccessStatus = {
	kind: 'deactivated',
	loginName: 'vol@example.com',
	roles: []
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.dialog = {};
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('VolunteerAccessActions (CR-221 FR-9)', () => {
	it('offers a coordinator the edit button for an active account', async () => {
		await render(COORDINATOR, active);
		expect(labels()).toContain('แก้ไขสิทธิ์ใช้งาน');
	});

	it.each([
		['verified', {}],
		['not verified', unverified]
	])(
		'shows a coordinator no button, only the note, for a suspended account (%s)',
		async (_l, p) => {
			await render(COORDINATOR, suspended, p);
			expect(labels()).toEqual([]);
			expect(document.body.textContent).toContain('บัญชีถูกระงับโดยผู้ดูแลระบบ');
		}
	);

	it('gives a shelter manager no users-page link for a closed account, only a note (CR A3-9)', async () => {
		await render(MANAGER, suspended);
		expect(labels()).toEqual([]);
		expect(document.body.textContent).toContain('ผู้ดูแลระบบเป็นผู้จัดการบัญชีนี้');
		expect(document.body.textContent).not.toContain('บัญชีถูกระงับโดยผู้ดูแลระบบ');
	});

	it.each([
		['no account', { kind: 'none' } as VolunteerAccessStatus],
		['an active account', active],
		[
			'a lapsed account',
			{ kind: 'lapsed', loginName: 'vol@example.com', lastEnded: null } as VolunteerAccessStatus
		]
	])(
		'gives a coordinator no grant or edit button for a closed profile (%s)',
		async (_l, status) => {
			await render(COORDINATOR, status, { status: 'inactive' } as Partial<Volunteer>);
			expect(labels()).toEqual([]);
		}
	);

	const manageHref = () =>
		[...document.body.querySelectorAll('a')]
			.find((a) => a.textContent?.trim() === 'จัดการบัญชีผู้ใช้')
			?.getAttribute('href');

	it('sends SA to the unlocked users page for a lapsed account (#1679)', async () => {
		await render(SYSTEM_ADMIN, { kind: 'lapsed', loginName: 'vol@example.com', lastEnded: null });
		expect(manageHref()).toBe('/system-management/users/vol%40example.com');
	});

	it('sends SA to the unlocked users page for a closed account (CR A3-9)', async () => {
		await render(SYSTEM_ADMIN, suspended);
		expect(manageHref()).toBe('/system-management/users/vol%40example.com');
	});

	it('keeps the shelter-locked volunteers account page for an active account', async () => {
		await render(MANAGER, active);
		expect(manageHref()).toBe('/back-office/volunteers/accounts/vol%40example.com');
	});

	it('still gives a verified, open profile with no account the grant button', async () => {
		await render(COORDINATOR, { kind: 'none' });
		expect(labels()).toContain('ออกสิทธิ์ใช้งานระบบ');
	});

	it('asks an unverified profile with no account to be verified first', async () => {
		await render(COORDINATOR, { kind: 'none' }, unverified);
		expect(labels()).toContain('ยืนยันตัวตนก่อนออกสิทธิ์');
	});
});

describe('VolunteerAccessActions delete button (CR-221 2026-12-23)', () => {
	const allowDelete = { allowDelete: true };

	it.each([
		['SA', ['system_admin']],
		['SM', MANAGER],
		['VC', COORDINATOR]
	])('offers it to %s, also on a closed profile', async (_who, roles) => {
		await render(roles, active, { status: 'inactive' } as Partial<Volunteer>, allowDelete);
		expect(labels()).toContain('ลบสิทธิ์');
	});

	it('moves into the access dialog for a coordinator who can open it', async () => {
		await render(COORDINATOR, active, {}, allowDelete);
		expect(labels()).not.toContain('ลบสิทธิ์');
		expect(mocks.dialog.ondelete).toBeTypeOf('function');
	});

	it('stays on the card for a manager, who edits access on the users page', async () => {
		await render(MANAGER, active, {}, allowDelete);
		expect(labels()).toContain('ลบสิทธิ์');
		expect(mocks.dialog.ondelete).toBeUndefined();
	});

	it('stays on the card when the button opens the identity check instead', async () => {
		const lapsed: VolunteerAccessStatus = {
			kind: 'lapsed',
			loginName: 'vol@example.com',
			lastEnded: null
		};
		await render(COORDINATOR, lapsed, unverified, allowDelete);
		expect(labels()).toContain('ลบสิทธิ์');
		expect(mocks.dialog.ondelete).toBeUndefined();
	});

	it('is left out where the host does not ask for it, and without an account', async () => {
		await render(MANAGER, active);
		expect(labels()).not.toContain('ลบสิทธิ์');
		await unmount(instance!);
		await render(MANAGER, { kind: 'none' }, {}, allowDelete);
		expect(labels()).not.toContain('ลบสิทธิ์');
	});

	it('is not offered to a coordinator for a suspended account, nor to other staff', async () => {
		await render(COORDINATOR, suspended, {}, allowDelete);
		expect(labels()).not.toContain('ลบสิทธิ์');
		await unmount(instance!);
		await render(['shelter:SH001', 'SH001:kitchen_staff'], active, {}, allowDelete);
		expect(labels()).not.toContain('ลบสิทธิ์');
	});
});
