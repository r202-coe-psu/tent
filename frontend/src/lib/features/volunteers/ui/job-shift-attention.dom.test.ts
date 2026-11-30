// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import JobShiftAttention from './job-shift-attention.svelte';
import type { Job } from '../domain/job.schema';

let instance: ReturnType<typeof mount> | null = null;

const shift = (n: number, quota: number) => ({
	id: `s${n}`,
	date: `2026-12-${String((n % 28) + 1).padStart(2, '0')}`,
	end_date: `2026-12-${String((n % 28) + 1).padStart(2, '0')}`,
	start_time: '08:00',
	end_time: '12:00',
	quota
});

/** `shiftCount` shifts of 5 seats each; the projection fills them front to back from `confirmed`. */
const job = (shiftCount: number, confirmed: number) =>
	({
		_id: 'job:1',
		quota: shiftCount * 5,
		slots_confirmed: confirmed,
		slots_dispatched: 0,
		shifts: Array.from({ length: shiftCount }, (_, i) => shift(i, 5))
	}) as unknown as Job;

async function render(j: Job) {
	instance = mount(JobShiftAttention, { target: document.body, props: { job: j } });
	flushSync();
	await tick();
}

afterEach(() => {
	vi.useRealTimers();
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('JobShiftAttention (#1521)', () => {
	it('shows the one shift of a single-shift job, and no whole-job total', async () => {
		await render(job(1, 0));
		expect(document.querySelectorAll('[data-testid="shift-attention-row"]')).toHaveLength(1);
		expect(document.body.textContent).toContain('0/5 (ขาด 5)');
		expect(document.querySelector('[data-testid="shift-bucket-pill"]')).toBeNull();
	});

	it.each([4, 35, 180])('lists every one of %i shifts in the scroll box', async (n) => {
		await render(job(n, 0));
		expect(document.querySelectorAll('[data-testid="shift-attention-row"]')).toHaveLength(n);
		expect(document.body.textContent).not.toContain(`0/${n * 5}`);
	});

	it('puts today first, then what is to come, then the past, each under its heading (#1520)', async () => {
		// Shifts on 1–5 Dec, 5, 5, 2, 0, 0 confirmed; today is 3 Dec in Bangkok.
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-03T05:00:00.000Z'));
		await render(job(5, 12));
		const rows = Array.from(document.querySelectorAll('[data-testid="shift-attention-row"]'));
		expect(rows.map((r) => r.getAttribute('data-shift-id'))).toEqual([
			's2',
			's3',
			's4',
			's1',
			's0'
		]);
		expect(rows.map((r) => r.getAttribute('data-timing'))).toEqual([
			'today',
			'upcoming',
			'upcoming',
			'past',
			'past'
		]);
		const text = rows.map((e) => (e.textContent ?? '').replace(/\s+/g, ' '));
		expect(text[0]).toContain('2/5 (ขาด 3)');
		expect(
			Array.from(document.querySelectorAll('[data-testid="shift-attention-group"]')).map((e) =>
				e.textContent?.trim()
			)
		).toEqual(['วันนี้', 'กะที่จะถึง', 'ผ่านมาแล้ว']);
	});
});
