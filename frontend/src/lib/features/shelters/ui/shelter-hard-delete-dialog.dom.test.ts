// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { toast } from 'svelte-sonner';
import { ServiceRequestError } from '$lib/api/service';
import Harness from './__fixtures__/shelter-hard-delete-dialog-harness.svelte';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const api = vi.hoisted(() => ({
	getShelterHardDeletePreview: vi.fn(),
	hardDeleteShelter: vi.fn()
}));
vi.mock('../data/shelters.api', async (importOriginal) => ({
	...(await importOriginal<typeof import('../data/shelters.api')>()),
	...api
}));

let client: QueryClient;
let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	for (let i = 0; i < 5; i++) {
		await new Promise((r) => setTimeout(r, 0));
		flushSync();
		await tick();
	}
}

const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel);
const confirmBtn = () => q<HTMLButtonElement>('[data-testid="confirm-hard-delete"]')!;

async function type(value: string) {
	const input = q<HTMLInputElement>('[data-testid="hard-delete-confirm-input"]')!;
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await settle();
}

async function render(props: Record<string, unknown> = {}) {
	instance = mount(Harness, { target: document.body, props: { client, ...props } });
	await settle();
}

beforeEach(() => {
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	api.getShelterHardDeletePreview
		.mockReset()
		.mockResolvedValue({ code: 'SH010', name: 'ศูนย์วัดใหม่', user_count: 4 });
	api.hardDeleteShelter.mockReset().mockResolvedValue({ ok: true, code: 'SH010', steps: [] });
	vi.mocked(toast.success).mockClear();
	vi.mocked(toast.error).mockClear();
});

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	client.clear();
	document.body.innerHTML = '';
});

describe('ShelterHardDeleteDialog (CR-277 FR-23)', () => {
	it('warns it cannot be undone, lists what goes with the user count, and warns about edge', async () => {
		await render();
		const text = document.body.textContent ?? '';
		expect(text).toContain('กู้คืนไม่ได้');
		expect(text).toContain('ข้อมูลผู้พักพิงและข้อมูลปฏิบัติการทั้งหมดของศูนย์');
		expect(text).toContain('kiosk banner');
		expect(text).toContain('เหลือไว้เฉพาะรหัสกับชื่อศูนย์');
		expect(text).toContain('edge server');
		expect(q('[data-testid="hard-delete-user-count"]')?.textContent).toContain('4');
		expect(api.getShelterHardDeletePreview).toHaveBeenCalledWith('SH010');
	});

	it('enables the button only once the code is typed (trimmed, any case)', async () => {
		await render();
		expect(confirmBtn().disabled).toBe(true);
		await type('SH01');
		expect(confirmBtn().disabled).toBe(true);
		await type(' sh010 ');
		expect(confirmBtn().disabled).toBe(false);
	});

	it('hard deletes with the typed code, toasts and closes', async () => {
		const ondeleted = vi.fn();
		await render({ ondeleted });
		await type('SH010');
		confirmBtn().click();
		await settle();

		expect(api.hardDeleteShelter).toHaveBeenCalledWith('SH010', 'SH010');
		expect(toast.success).toHaveBeenCalled();
		expect(ondeleted).toHaveBeenCalledTimes(1);
		expect(q('[data-testid="open"]')?.textContent).toBe('false');
	});

	it('keeps the dialog open with the error when a step fails, so it can be pressed again', async () => {
		api.hardDeleteShelter.mockRejectedValueOnce(
			new ServiceRequestError('ลบถาวรไม่สำเร็จ กรุณาลองอีกครั้ง', 500)
		);
		await render();
		await type('SH010');
		confirmBtn().click();
		await settle();

		expect(toast.error).toHaveBeenCalledWith('ลบถาวรไม่สำเร็จ กรุณาลองอีกครั้ง');
		expect(q('[data-testid="open"]')?.textContent).toBe('true');
		expect(confirmBtn().disabled).toBe(false);
	});
});
