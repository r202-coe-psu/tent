// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { Volunteer } from '../domain/volunteer.schema';
import type { VolunteerAccount } from '../domain/volunteer-access-status';
import VolunteerAccountPicker from './volunteer-account-picker.svelte';

const mocks = vi.hoisted(() => ({
	roles: [] as string[],
	volunteers: [] as unknown[],
	accounts: [] as unknown[],
	asked: [] as (string | undefined)[]
}));

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'u', roles: mocks.roles };
		}
	}
}));
vi.mock('$lib/features/shelters', () => ({
	useShelters: () => ({
		data: [
			{ code: 'SH001', name: 'ศูนย์หนึ่ง', province: 'สงขลา' },
			{ code: 'SH002', name: 'ศูนย์สอง', province: 'ยะลา' }
		],
		isLoading: false
	})
}));
vi.mock('../application/queries', () => ({
	useVolunteers: (_f: unknown, code: () => string | undefined, enabled: () => boolean) => ({
		get data() {
			if (!enabled()) return undefined;
			mocks.asked.push(code());
			return (mocks.volunteers as Volunteer[]).filter((v) => v.shelter_code === code());
		},
		isLoading: false,
		error: null
	}),
	useShelterVolunteerAccounts: () => ({
		get data() {
			return mocks.accounts;
		},
		isPending: false,
		error: null
	})
}));
// The dialogs have their own tests.
vi.mock('./volunteer-access-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-qualification-dialog.svelte', () => ({ default: function Stub() {} }));

const person = (id: string, first_name: string, over: Partial<Volunteer> = {}) =>
	({
		_id: `volunteer:${id}`,
		shelter_code: 'SH001',
		status: 'active',
		first_name,
		last_name: 'ใจดี',
		volunteer_code: `V-${id}`,
		phone: '0811111111',
		organization: 'มูลนิธิ',
		identity_verified: true,
		identity_verification: { status: 'verified' },
		...over
	}) as unknown as Volunteer;
const pending = {
	identity_verified: false,
	identity_verification: { status: 'pending' }
} as Partial<Volunteer>;
const account = (over: Partial<VolunteerAccount> = {}) =>
	({
		volunteer_id: 'volunteer:001',
		name: 'v1@example.com',
		active: true,
		grants: [],
		permanent_roles: ['kitchen_staff'],
		...over
	}) as VolunteerAccount;

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	for (let i = 0; i < 4; i++) await tick();
	flushSync();
}
async function render(props: Record<string, unknown> = { lockedShelterCode: 'SH001' }) {
	instance = mount(VolunteerAccountPicker, {
		target: document.body,
		props: { usersBase: '/back-office/users', ...props } as never
	});
	await settle();
}
const box = (id: string) => document.getElementById(id) as HTMLButtonElement;
const options = () => [
	...document.body.querySelectorAll<HTMLElement>('[data-slot="command-item"]')
];
async function pick(id: string, text: string) {
	box(id).click();
	await settle();
	const option = options().find((o) => o.textContent?.includes(text));
	if (!option) throw new Error(`no option ${text}`);
	option.click();
	await settle();
}
const card = () => document.querySelector('[data-testid="picked-volunteer"]');

beforeEach(() => {
	mocks.roles = ['shelter:SH001', 'SH001:shelter_manager'];
	mocks.volunteers = [
		person('002', 'ข', pending),
		person('001', 'ก'),
		person('009', 'รวม', { merged_into: 'volunteer:001' }),
		person('003', 'ค', { shelter_code: 'SH002' })
	];
	mocks.accounts = [];
	mocks.asked = [];
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('VolunteerAccountPicker (CR-221 2026-12-23)', () => {
	it('lists the shelter’s volunteers, verified first, each with an identity badge', async () => {
		await render();
		box('volunteer-picker-person').click();
		await settle();
		const rows = options().map((o) => o.textContent ?? '');
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatch(/ก ใจดี[\s\S]*ยืนยันตัวตนแล้ว/);
		expect(rows[1]).toMatch(/ข ใจดี[\s\S]*ยังไม่ยืนยันตัวตน/);
	});

	it('shows the profile’s details and offers access to a verified volunteer', async () => {
		await render();
		await pick('volunteer-picker-person', 'ก ใจดี');
		expect(card()?.textContent).toContain('0811111111');
		expect(card()?.textContent).toContain('มูลนิธิ');
		expect(card()?.querySelector('button')?.textContent).toContain('เลือกตำแหน่งและออกสิทธิ์');
	});

	it('sends an unverified volunteer to the identity check instead', async () => {
		await render();
		await pick('volunteer-picker-person', 'ข ใจดี');
		expect(card()?.textContent).toContain('ยืนยันตัวตนก่อนออกสิทธิ์');
		expect(card()?.textContent).not.toContain('เลือกตำแหน่งและออกสิทธิ์');
	});

	it('offers nothing to press for a closed profile', async () => {
		mocks.volunteers = [person('001', 'ก', { status: 'inactive' } as Partial<Volunteer>)];
		await render();
		await pick('volunteer-picker-person', 'ก ใจดี');
		expect(card()?.querySelector('button, a')).toBeNull();
		expect(card()?.textContent).toContain('ปิดใช้งานอยู่');
	});

	it('links an existing account to its page', async () => {
		mocks.accounts = [account()];
		await render();
		await pick('volunteer-picker-person', 'ก ใจดี');
		expect(card()?.querySelector('a')?.getAttribute('href')).toBe(
			'/back-office/users/v1%40example.com'
		);
		expect(card()?.querySelector('button')).toBeNull();
	});

	it('gives a manager no link to an account whose role here ended', async () => {
		mocks.accounts = [account({ permanent_roles: [] })];
		await render();
		await pick('volunteer-picker-person', 'ก ใจดี');
		expect(card()?.querySelector('button, a')).toBeNull();
	});

	it('lets a system admin pick the shelter first and drops the person when it changes', async () => {
		mocks.roles = ['system_admin'];
		await render({ usersBase: '/system-management/users' });
		expect(box('volunteer-picker-person').disabled).toBe(true);
		await pick('volunteer-picker-shelter', 'ศูนย์หนึ่ง');
		await pick('volunteer-picker-person', 'ก ใจดี');
		expect(card()).not.toBeNull();
		await pick('volunteer-picker-shelter', 'ศูนย์สอง');
		expect(card()).toBeNull();
		await pick('volunteer-picker-person', 'ค ใจดี');
		expect(mocks.asked.at(-1)).toBe('SH002');
	});
});
