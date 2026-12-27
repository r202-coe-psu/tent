// @vitest-environment happy-dom
/** The picker on real queries: what it shows when the data arrives, not what a mock hands over. */
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type Snippet } from 'svelte';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
import VolunteerAccountPicker from './volunteer-account-picker.svelte';

const { fetchAccounts } = vi.hoisted(() => ({ fetchAccounts: vi.fn() }));

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/features/shelters', () => ({ useShelters: () => ({ data: [], isLoading: false }) }));
vi.mock('../application/volunteer-access', async (original) => ({
	...(await original<object>()),
	fetchShelterVolunteerAccounts: fetchAccounts
}));
vi.mock('../data/volunteer.remote', () => {
	const repository = () => ({
		list: async () => [
			{
				_id: 'volunteer:001',
				shelter_code: 'SH001',
				status: 'active',
				first_name: 'ก',
				last_name: 'ใจดี',
				volunteer_code: 'V-001',
				phone: '0811111111',
				identity_verified: true,
				identity_verification: { status: 'verified' }
			}
		]
	});
	return { volunteerRepository: repository, volunteerRepositoryFor: repository };
});
vi.mock('./volunteer-access-dialog.svelte', () => ({ default: function Stub() {} }));
vi.mock('./volunteer-qualification-dialog.svelte', () => ({ default: function Stub() {} }));

let instance: ReturnType<typeof mount> | null = null;
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

it('shows the account that arrived after the volunteers, before anyone was picked', async () => {
	let arrive: (accounts: unknown[]) => void = () => {};
	fetchAccounts.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
	instance = mount(QueryClientProvider, {
		target: document.body,
		props: {
			client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
			children: ((anchor: Comment) =>
				(VolunteerAccountPicker as unknown as (a: Comment, p: object) => void)(anchor, {
					lockedShelterCode: 'SH001',
					usersBase: '/back-office/users'
				})) as unknown as Snippet
		}
	});
	const box = () => document.getElementById('volunteer-picker-person') as HTMLButtonElement;
	const wait = async (ms = 30) => {
		await new Promise((r) => setTimeout(r, ms));
		flushSync();
	};
	await wait();
	expect(box().disabled).toBe(true);
	arrive([
		{
			volunteer_id: 'volunteer:001',
			name: 'v1@example.com',
			active: true,
			grants: [],
			permanent_roles: ['kitchen_staff']
		}
	]);
	await wait();
	expect(box().disabled).toBe(false);
	box().click();
	await wait();
	document.body.querySelector<HTMLElement>('[data-slot="command-item"]')!.click();
	await wait();
	const card = document.querySelector('[data-testid="picked-volunteer"]');
	expect(card?.textContent).toContain('v1@example.com');
	expect(card?.textContent).toContain('จัดการบัญชีผู้ใช้');
});
