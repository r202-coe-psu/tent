// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import VolunteerFilterBar from './volunteer-filter-bar.svelte';

vi.mock('../application/queries', () => ({
	useSkillOptions: () => ({ options: [{ code: 'medical', label: 'การแพทย์' }] })
}));

let instance: ReturnType<typeof mount> | null = null;
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

type Values = {
	search: string;
	skill: string;
	shiftStatus: string;
	source: string;
	personnelType: string;
	account: string;
};
const EMPTY: Values = {
	search: '',
	skill: '',
	shiftStatus: '',
	source: '',
	personnelType: '',
	account: ''
};

function render(initial: Partial<Values> = {}) {
	const state = $state<Values>({ ...EMPTY, ...initial });
	const props: Record<string, unknown> = {};
	for (const key of Object.keys(EMPTY) as (keyof Values)[]) {
		Object.defineProperty(props, key, {
			get: () => state[key],
			set: (v: string) => (state[key] = v),
			enumerable: true
		});
	}
	instance = mount(VolunteerFilterBar, { target: document.body, props });
	flushSync();
	return state;
}

const clearButton = () =>
	[...document.querySelectorAll('button')].find((b) =>
		b.textContent?.includes('ล้างตัวกรอง')
	) as HTMLButtonElement;

describe('VolunteerFilterBar (#1520)', () => {
	it('is one search landmark: search box, clear button and five pickers, no shelter picker', () => {
		render();
		const bar = document.querySelector('[data-testid="people-toolbar"]')!;
		expect(bar.getAttribute('role')).toBe('search');
		expect(bar.querySelector('input[aria-label="ค้นหาอาสา"]')).not.toBeNull();
		// Each picker is named by the visible label above it (#1063).
		const pickers = [...bar.querySelectorAll('[data-slot="select-trigger"]')].map((t) => {
			const labelId = t.getAttribute('aria-labelledby')!.split(' ')[0];
			return document.getElementById(labelId)?.textContent?.trim();
		});
		expect(pickers).toEqual(['ทักษะ', 'สถานะกะ', 'แหล่งที่มา', 'บุคลากร', 'บัญชีใช้งานระบบ']);
		expect(bar.textContent).not.toContain('ทุกศูนย์พักพิง');
	});

	it('keeps the clear button on screen but disabled while nothing is set', () => {
		render();
		expect(clearButton().disabled).toBe(true);
	});

	it.each([
		['search', 'สมชาย'],
		['search', '   '],
		['skill', 'medical'],
		['shiftStatus', 'checked_in'],
		['source', 'walk_in'],
		['personnelType', 'staff'],
		['account', 'no_account']
	] as const)('enables clearing when %s is %j', (key, value) => {
		render({ [key]: value });
		// Spaces alone are not a search.
		expect(clearButton().disabled).toBe(value.trim() === '');
	});

	it('clears every filter at once', () => {
		const state = render({
			search: 'V-002',
			skill: 'medical',
			shiftStatus: 'checked_in',
			source: 'walk_in',
			personnelType: 'staff',
			account: 'has_account'
		});
		clearButton().click();
		flushSync();
		expect({ ...state }).toEqual(EMPTY);
		expect(clearButton().disabled).toBe(true);
	});

	it('shows each picked value in its picker', () => {
		render({ skill: 'medical', source: 'walk_in', account: 'no_account' });
		const text = document.querySelector('[data-testid="people-toolbar"]')!.textContent ?? '';
		expect(text).toContain('การแพทย์');
		expect(text).toContain('ลงทะเบียนหน้างาน');
		expect(text).toContain('ยังไม่มีบัญชี');
	});
});
