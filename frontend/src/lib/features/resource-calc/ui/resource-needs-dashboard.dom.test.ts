// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const state = vi.hoisted(() => ({ results: [] as unknown[] }));

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../application/use-daily-calc', () => ({
	useDailyCalc: () => ({
		data: {
			results: state.results,
			occupancy_snapshot: 100,
			formula_v: '2.0.0',
			sop_profile_version: 1
		},
		isPending: false,
		isError: false
	})
}));
vi.mock('../application/use-calc-range', () => ({ useCalcRange: () => ({ data: [] }) }));
vi.mock('./calc-status-badge.svelte', () => ({ default: () => {} }));

import ResourceNeedsDashboard from './resource-needs-dashboard.svelte';

const row = (ordinal: number, key: string, extra: object) => ({
	ordinal,
	key,
	kind: 'divide',
	input_valid: true,
	ratio: '80',
	need: '2',
	have: '2',
	gap: '0',
	status: 'ok',
	data_status: 'complete',
	as_of: '2026-12-28T00:00:00.000Z',
	...extra
});
const tap = row(0, 'people_per_tap', {});
const laundry = row(1, 'people_per_laundry', {
	have: null,
	gap: null,
	status: 'insufficient_data',
	data_status: 'stock_unsynced'
});

let component: ReturnType<typeof mount> | undefined;

async function settle() {
	flushSync();
	await tick();
}

async function render() {
	component = mount(ResourceNeedsDashboard, { target: document.body });
	await settle();
}

beforeEach(() => {
	state.results = [tap, laundry];
});

afterEach(() => {
	if (component) unmount(component);
	component = undefined;
	document.body.innerHTML = '';
});

const text = () => document.body.textContent ?? '';
const rows = () => [...document.querySelectorAll('tbody tr')].map((tr) => tr.textContent ?? '');
const button = (label: string) =>
	[...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!;
const searchBox = () => document.querySelector<HTMLInputElement>('#resource-needs-text')!;

async function type(value: string) {
	searchBox().value = value;
	searchBox().dispatchEvent(new Event('input', { bubbles: true }));
	await settle();
}

async function submit() {
	document
		.querySelector('form')!
		.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
	await settle();
}

describe('ResourceNeedsDashboard', () => {
	it('filters the table only after the search is submitted, and clears it', async () => {
		await render();
		expect(rows()).toHaveLength(2);

		await type('ก๊อกน้ำ');
		expect(rows()).toHaveLength(2);

		await submit();
		expect(rows()).toHaveLength(1);
		expect(rows()[0]).toContain('ก๊อกน้ำ');

		button('ล้างตัวกรอง').click();
		await settle();
		expect(rows()).toHaveLength(2);
		expect(searchBox().value).toBe('');
	});

	it('keeps the status field in step with the status cards', async () => {
		await render();
		const status = () => document.querySelector('#resource-needs-status')?.textContent?.trim();
		expect(status()).toBe('ทุกสถานะ');

		button('คงเหลือ < 3 วัน').click();
		await settle();
		expect(status()).toBe('ต้องเร่งจัดหา');
		expect(rows()).toHaveLength(0);

		button('คงเหลือ < 3 วัน').click();
		await settle();
		expect(status()).toBe('ทุกสถานะ');
		expect(rows()).toHaveLength(2);
	});

	it('says in plain words what is missing and hides the formula version', async () => {
		await render();
		expect(text()).toContain('รอข้อมูลอีก 1 รายการ');
		expect(rows().some((r) => r.includes('ยังไม่มีข้อมูล'))).toBe(true);
		expect(text()).not.toMatch(/sync|รอสต็อก|สูตร|SOP v/);
	});
});
