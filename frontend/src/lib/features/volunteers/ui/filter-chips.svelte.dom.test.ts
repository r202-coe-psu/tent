// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import FilterChips from './filter-chips.svelte';

let instance: ReturnType<typeof mount> | null = null;
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

const OPTIONS = [
	{ value: 'all', label: 'ทั้งหมด' },
	{ value: 'working', label: 'กำลังปฏิบัติงาน' },
	{ value: 'completed', label: 'เสร็จสิ้น' }
];

function render(initial: string) {
	const state = $state({ value: initial });
	instance = mount(FilterChips, {
		target: document.body,
		props: {
			get value() {
				return state.value;
			},
			set value(v: string) {
				state.value = v;
			},
			options: OPTIONS,
			label: 'กรองตามสถานะการเข้างาน',
			testid: 'chips'
		}
	});
	flushSync();
	return state;
}

const chip = (label: string) =>
	[...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
const pressed = () =>
	[...document.querySelectorAll('button[aria-pressed="true"]')].map((b) => b.textContent?.trim());

describe('FilterChips (#1520)', () => {
	it('is a named group with one chip per option', () => {
		render('all');
		const group = document.querySelector('[data-testid="chips"]')!;
		expect(group.getAttribute('role')).toBe('group');
		expect(group.getAttribute('aria-label')).toBe('กรองตามสถานะการเข้างาน');
		expect(group.querySelectorAll('button')).toHaveLength(3);
	});

	it('presses only the chosen chip', () => {
		render('working');
		expect(pressed()).toEqual(['กำลังปฏิบัติงาน']);
	});

	it('moves the choice and writes it back when another chip is pressed', () => {
		const state = render('all');
		chip('เสร็จสิ้น').click();
		flushSync();
		expect(state.value).toBe('completed');
		expect(pressed()).toEqual(['เสร็จสิ้น']);
	});
});
