// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { toast } from 'svelte-sonner';
import type { Volunteer } from '../domain/volunteer.schema';
import VolunteerAccountDeleteDialog from './volunteer-account-delete-dialog.svelte';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/svelte-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../application/queries', () => ({
	useDeleteVolunteerAccount: () => ({ mutate, isPending: false })
}));

const volunteer = { _id: 'volunteer:001', shelter_code: 'SH001' } as Volunteer;
let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}

const confirm = () =>
	[...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'ลบสิทธิ์')!;

async function typeReason(value: string) {
	const field = document.body.querySelector<HTMLTextAreaElement>(
		'[data-testid="account-delete-reason"]'
	)!;
	field.value = value;
	field.dispatchEvent(new Event('input', { bubbles: true }));
	await settle();
}

beforeEach(async () => {
	vi.clearAllMocks();
	instance = mount(VolunteerAccountDeleteDialog, {
		target: document.body,
		props: { open: true, volunteer, loginName: 'vol@example.com' }
	});
	await settle();
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
});

describe('VolunteerAccountDeleteDialog', () => {
	it('names the account and waits for a reason of 5 characters', async () => {
		expect(document.body.textContent).toContain('vol@example.com');
		expect(confirm().disabled).toBe(true);
		await typeReason('สั้น');
		expect(confirm().disabled).toBe(true);
		await typeReason('จบภารกิจแล้ว');
		expect(confirm().disabled).toBe(false);
	});

	it('sends the reason and says when the account lives on in another shelter', async () => {
		await typeReason('จบภารกิจแล้ว');
		confirm().click();
		expect(mutate.mock.calls[0][0]).toEqual({ volunteer, reason: 'จบภารกิจแล้ว' });
		mutate.mock.calls[0][1].onSuccess('removed_here');
		expect(vi.mocked(toast.success).mock.calls[0][0]).toContain('ศูนย์อื่น');
	});

	it('shows why the server refused', async () => {
		await typeReason('จบภารกิจแล้ว');
		confirm().click();
		mutate.mock.calls[0][1].onError(new Error('ลบบัญชีของตัวเองไม่ได้'));
		expect(toast.error).toHaveBeenCalledWith('ลบบัญชีของตัวเองไม่ได้');
	});
});
