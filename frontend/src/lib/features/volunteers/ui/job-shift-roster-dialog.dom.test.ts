// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { ShiftRosterEntry } from '../domain/shift-roster';
import JobShiftRosterDialog from './job-shift-roster-dialog.svelte';

let instance: Record<string, unknown> | undefined;

afterEach(() => {
	if (instance) {
		unmount(instance);
		instance = undefined;
	}
	document.body.innerHTML = '';
});

async function settle() {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}

const shift = {
	id: 's1',
	date: '2026-11-15',
	end_date: '2026-11-15',
	start_time: '08:00',
	end_time: '16:00',
	quota: 5
} as never;

function entry(over: Partial<ShiftRosterEntry>): ShiftRosterEntry {
	return {
		assignmentId: 'a1',
		volunteerId: 'volunteer:001',
		volunteerName: 'สมชาย ใจดี',
		volunteerCode: 'V-001',
		status: 'assigned',
		dispatchStatus: null,
		phone: null,
		station: '',
		checkInAt: null,
		checkOutAt: null,
		profileClosed: false,
		...over
	};
}

async function render(roster: ShiftRosterEntry[], oncheckout = vi.fn()) {
	instance = mount(JobShiftRosterDialog, {
		target: document.body,
		props: { open: true, shift, roster, jobTitle: 'งานครัว', onunassign: vi.fn(), oncheckout }
	});
	await settle();
	return oncheckout;
}

const badges = () => document.body.querySelectorAll('[data-testid="roster-profile-closed"]');

describe('JobShiftRosterDialog closed-profile badge (#1520)', () => {
	it('marks a closed profile that still holds the shift', async () => {
		await render([entry({ profileClosed: true })]);
		expect(badges()).toHaveLength(1);
		expect(badges()[0].textContent).toContain('ปิดใช้งานแล้ว · ยังจองที่นั่งอยู่');
	});

	it('shows no badge for an open profile', async () => {
		await render([entry({ profileClosed: false })]);
		expect(document.body.textContent).toContain('สมชาย ใจดี');
		expect(badges()).toHaveLength(0);
	});

	it('badges only the closed row when both are listed', async () => {
		await render([
			entry({ assignmentId: 'a1', profileClosed: true }),
			entry({
				assignmentId: 'a2',
				volunteerId: 'volunteer:002',
				volunteerName: 'สมหญิง',
				profileClosed: false
			})
		]);
		expect(badges()).toHaveLength(1);
	});
});

const checkOutButtons = () =>
	[...document.body.querySelectorAll('button')].filter((b) =>
		b.getAttribute('aria-label')?.startsWith('เช็คเอาต์')
	);

describe('JobShiftRosterDialog closed profile still checked in (CR-272 FR-7)', () => {
	it('says the profile is still checked in, not that it holds a seat', async () => {
		await render([entry({ status: 'checked_in', profileClosed: true })]);
		expect(badges()).toHaveLength(1);
		expect(badges()[0].textContent).toContain('ปิดใช้งานแล้ว · ยังเช็คอินอยู่');
		expect(badges()[0].textContent).not.toContain('ยังจองที่นั่งอยู่');
	});

	it('offers check-out for that row and hands the row to the caller', async () => {
		const oncheckout = await render([
			entry({ assignmentId: 'a9', status: 'checked_in', profileClosed: true })
		]);
		expect(checkOutButtons()).toHaveLength(1);
		checkOutButtons()[0].click();
		await settle();
		expect(oncheckout).toHaveBeenCalledWith(expect.objectContaining({ assignmentId: 'a9' }));
	});

	it('offers no check-out for a closed profile that only holds a seat', async () => {
		await render([entry({ status: 'assigned', profileClosed: true })]);
		expect(checkOutButtons()).toHaveLength(0);
	});

	it('offers no check-out for an open profile that is checked in', async () => {
		await render([entry({ status: 'checked_in', profileClosed: false })]);
		expect(checkOutButtons()).toHaveLength(0);
	});
});
