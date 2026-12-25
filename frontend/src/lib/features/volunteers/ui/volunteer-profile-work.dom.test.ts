// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { JobApplication } from '../domain/job-application.schema';
import type { ShiftAssignment } from '../domain/shift-assignment.schema';
import VolunteerProfileWork from './volunteer-profile-work.svelte';

// The real people barrel drags in the whole evacuee UI; this tab only needs its style tokens.
vi.mock(
	'$lib/features/people',
	() => import('$lib/features/people/ui/evacuee-profile/tabs/evacuee-profile-tab-style')
);

function shift(day: number, overrides: Partial<ShiftAssignment> = {}): ShiftAssignment {
	const date = `2026-12-${String(day).padStart(2, '0')}`;
	return {
		_id: `shift_assignment:${day}`,
		job_id: 'job:1',
		date,
		shift: 'morning',
		status: 'completed',
		station: null,
		duty_window: { start_ts: `${date}T01:00:00.000Z`, end_ts: `${date}T09:00:00.000Z` },
		check_in_at: null,
		check_out_at: null,
		...overrides
	} as ShiftAssignment;
}

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	await tick();
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}

async function render(data: ShiftAssignment[], applications: JobApplication[] = []) {
	instance = mount(VolunteerProfileWork, {
		target: document.body,
		props: {
			assignments: { kind: 'ready', data },
			applications: { kind: 'ready', data: applications },
			jobTitles: new Map([['job:1', 'ครัวกลาง']]),
			today: '2026-12-18'
		}
	});
	await settle();
}

const rows = () => [...document.body.querySelectorAll('[data-shift-row]')];
const applicationRows = () => [
	...document.body.querySelectorAll('[aria-label="งานที่สมัคร"] > li')
];
async function click(selector: (b: HTMLButtonElement) => boolean) {
	[...document.body.querySelectorAll('button')].find(selector)!.click();
	await settle();
}
/** bits-ui's Select opens and picks on pointer events, not on a bare click. */
async function press(el: HTMLElement) {
	const mouse = { bubbles: true, button: 0, pointerType: 'mouse' };
	el.dispatchEvent(new PointerEvent('pointerdown', mouse));
	el.dispatchEvent(new PointerEvent('pointerup', mouse));
	el.click();
	await settle();
}
async function choose(trigger: string, option: string) {
	await press(document.body.querySelector<HTMLElement>(trigger)!);
	await press(
		[...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
			(o) => o.textContent?.trim() === option
		)!
	);
}
const nextPage = () => click((b) => b.getAttribute('aria-label') === 'ไปหน้าถัดไป');
const twelve = Array.from({ length: 12 }, (_, i) => shift(i + 1));

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('VolunteerProfileWork', () => {
	it('shows ten shifts a page', async () => {
		await render(twelve);
		expect(rows()).toHaveLength(10);
		expect(document.body.textContent).toContain('แสดง 1–10 จาก 12 กะ');

		await nextPage();
		expect(rows()).toHaveLength(2);
		expect(document.body.textContent).toContain('แสดง 11–12 จาก 12 กะ');
	});

	it('goes back to the first page when a filter changes', async () => {
		await render(twelve);
		await nextPage();

		await choose('#vp-view', 'ที่ผ่านมาแล้ว');
		expect(rows()).toHaveLength(10);
		expect(document.body.textContent).toContain('แสดง 1–10 จาก 12 กะ');
	});

	it('words a missed shift as the design does, on the row and on its figure', async () => {
		await render([shift(12, { status: 'no_show' })]);
		const figures = [...document.body.querySelectorAll('dt')].map((dt) => dt.textContent?.trim());

		expect(rows()[0].textContent).toContain('ไม่มาตามเวลา');
		expect(figures).toContain('ไม่มาตามเวลา');
		expect(document.body.textContent).not.toContain('ไม่มาตามนัด');
		expect(document.body.textContent).not.toContain('ไม่มาปฏิบัติงานตามนัด');
	});

	it('shows check-in and check-out in their columns, and the rest under the job name', async () => {
		await render([
			shift(12, {
				station: 'จุด A',
				check_in_method: 'qr',
				check_in_at: '2026-12-12T01:05:00.000Z',
				check_out_at: '2026-12-12T09:05:00.000Z'
			}),
			shift(11, { status: 'no_show' })
		]);
		const cells = (row: Element) =>
			[...row.querySelectorAll('[role="cell"]')].map((c) =>
				c.textContent?.replace(/\s+/g, ' ').trim()
			);

		const [worked, missed] = rows().map(cells);
		expect(worked[0]).toContain('กะเช้า · จุด A · สแกน QR · 8.0 ชม.');
		expect(worked[2]).toContain('08:05');
		expect(worked[3]).toContain('16:05');
		expect(missed[2]).toContain('—');
		expect(missed[3]).toContain('—');
	});

	it('pages the applications on their own, ten at a time', async () => {
		const applications = twelve.map(
			(_, i) =>
				({
					_id: `job_application:${i}`,
					job_id: 'job:1',
					status: 'confirmed',
					created_at: `2026-11-${String(i + 1).padStart(2, '0')}T01:00:00.000Z`,
					selected_shift: { date: '2026-12-01', start_time: '08:00', end_time: '16:00' }
				}) as unknown as JobApplication
		);
		await render(twelve, applications);
		expect(applicationRows()).toHaveLength(10);
		expect(document.body.textContent).toContain('แสดง 1–10 จาก 12 ใบสมัคร');

		// The first pager on the screen is the applications'.
		await nextPage();
		expect(applicationRows()).toHaveLength(2);
		expect(rows()).toHaveLength(10);
	});
});
