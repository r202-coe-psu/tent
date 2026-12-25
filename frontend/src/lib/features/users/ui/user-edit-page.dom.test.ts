// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { goto } from '$app/navigation';
import type { EditUserInput } from '../domain/schema';
import UserEditPage from './user-edit-page.svelte';

const mocks = vi.hoisted(() => ({
	roles: [] as string[],
	users: [] as unknown[],
	update: vi.fn(),
	form: null as null | { onsubmit: (input: unknown) => Promise<void>; oncancel: () => void }
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/x') } }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'u', roles: mocks.roles };
		}
	}
}));
vi.mock('$lib/db/shelter', () => ({ resolveManagedShelterCode: () => 'SH001' }));
vi.mock('$lib/features/audit-log', () => ({ EntityHistory: function Stub() {} }));
vi.mock('../application/queries', () => ({
	useUsers: () => ({ isLoading: false, isError: false, data: mocks.users }),
	useUpdateUser: () => ({ isPending: false, mutateAsync: mocks.update })
}));
// The form has its own tests; here only what the page does with its result matters.
vi.mock('./user-form.svelte', () => ({
	default: function Stub(_anchor: unknown, props: never) {
		mocks.form = props;
	}
}));

let instance: ReturnType<typeof mount> | null = null;

async function render(props: { lockedShelterCode?: string; onDone?: () => void }) {
	instance = mount(UserEditPage, { target: document.body, props: { name: 'vol', ...props } });
	await tick();
	flushSync();
}

const kitchenInSh001 = {
	display_name: 'สมชาย ใจดี',
	capabilities: ['kitchen_staff'],
	assignments: [{ shelter_code: 'SH001', capabilities: ['kitchen_staff'] }],
	shelter_id: 'SH001'
} as unknown as EditUserInput;

beforeEach(() => {
	vi.clearAllMocks();
	mocks.form = null;
	mocks.roles = ['system_admin'];
	mocks.users = [
		{
			name: 'vol',
			roles: [
				'shelter:SH001',
				'SH001:registration_staff',
				'shelter:SH004',
				'SH004:distribution_staff'
			]
		}
	];
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('UserEditPage', () => {
	it('keeps the roles of other shelters when a system admin saves one shelter', async () => {
		await render({ lockedShelterCode: 'SH001' });
		await mocks.form!.onsubmit(kitchenInSh001);
		const { roles } = mocks.update.mock.calls[0][0];
		expect([...roles].sort()).toEqual(
			['shelter:SH001', 'SH001:kitchen_staff', 'shelter:SH004', 'SH004:distribution_staff'].sort()
		);
	});

	it('replaces the whole set when the form shows every shelter', async () => {
		await render({});
		await mocks.form!.onsubmit(kitchenInSh001);
		expect(mocks.update.mock.calls[0][0].roles).toEqual(['shelter:SH001', 'SH001:kitchen_staff']);
	});

	it('returns to its host after a save or a cancel, showing only the form', async () => {
		const onDone = vi.fn();
		await render({ lockedShelterCode: 'SH001', onDone });
		expect(document.body.querySelector('h1')).toBeNull();
		mocks.form!.oncancel();
		await mocks.form!.onsubmit(kitchenInSh001);
		expect(onDone).toHaveBeenCalledTimes(2);
		expect(goto).not.toHaveBeenCalled();
	});

	it('stays on the form when the save fails', async () => {
		const onDone = vi.fn();
		mocks.update.mockRejectedValueOnce(new Error('409'));
		await render({ lockedShelterCode: 'SH001', onDone });
		await expect(mocks.form!.onsubmit(kitchenInSh001)).rejects.toThrow('409');
		expect(onDone).not.toHaveBeenCalled();
	});
});
