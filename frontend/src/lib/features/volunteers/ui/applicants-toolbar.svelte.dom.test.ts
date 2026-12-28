// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ApplicantsToolbar from './applicants-toolbar.svelte';

let instance: ReturnType<typeof mount> | null = null;
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

const SHIFT_OPTIONS = [
	{ value: 'all', label: 'ทุกกะ / ทุกวัน' },
	{ value: 'today', label: 'วันนี้' },
	{ value: 's1', label: 'กะย่อย #1 · 1 ธ.ค. 08:00-16:00' }
];

function render({ shift = 'all', canClear = false } = {}) {
	const state = $state({ search: '', shift });
	const onclear = vi.fn();
	instance = mount(ApplicantsToolbar, {
		target: document.body,
		props: {
			get search() {
				return state.search;
			},
			set search(v: string) {
				state.search = v;
			},
			get shift() {
				return state.shift;
			},
			set shift(v: string) {
				state.shift = v;
			},
			shiftOptions: SHIFT_OPTIONS,
			canClear,
			onclear
		}
	});
	flushSync();
	return { state, onclear };
}

const clearButton = () =>
	[...document.querySelectorAll('button')].find((b) =>
		b.textContent?.includes('ล้างตัวกรอง')
	) as HTMLButtonElement;
const shiftLabel = () =>
	document.querySelector('[data-testid="applicants-shift-label"]')?.textContent?.trim();

describe('ApplicantsToolbar (#1520)', () => {
	it('is one search landmark with the search box, shift picker and clear button', () => {
		render();
		const bar = document.querySelector('[data-testid="applicants-toolbar"]')!;
		expect(bar.getAttribute('role')).toBe('search');
		expect(bar.querySelector('input[aria-label="ค้นหาผู้สมัคร"]')).not.toBeNull();
		const picker = bar.querySelector('[data-slot="select-trigger"]')!;
		const labelId = picker.getAttribute('aria-labelledby')!.split(' ')[0]!;
		expect(document.getElementById(labelId)?.textContent?.trim()).toBe('กะ / วันที่');
		expect(clearButton()).toBeDefined();
	});

	it('keeps the clear button on screen but disabled while nothing is set', () => {
		const { onclear } = render({ canClear: false });
		expect(clearButton().disabled).toBe(true);
		clearButton().click();
		expect(onclear).not.toHaveBeenCalled();
	});

	it('clears when something is set', () => {
		const { onclear } = render({ canClear: true });
		expect(clearButton().disabled).toBe(false);
		clearButton().click();
		expect(onclear).toHaveBeenCalledOnce();
	});

	it('shows the chosen shift, and the first option for an unknown one', () => {
		render({ shift: 's1' });
		expect(shiftLabel()).toBe('กะย่อย #1 · 1 ธ.ค. 08:00-16:00');
		unmount(instance!);
		instance = null;
		document.body.innerHTML = '';
		render({ shift: 'deleted-shift' });
		expect(shiftLabel()).toBe('ทุกกะ / ทุกวัน');
	});

	it('writes typed search text back', () => {
		const { state } = render();
		const input = document.querySelector('input[aria-label="ค้นหาผู้สมัคร"]') as HTMLInputElement;
		input.value = 'V-002';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();
		expect(state.search).toBe('V-002');
	});
});
