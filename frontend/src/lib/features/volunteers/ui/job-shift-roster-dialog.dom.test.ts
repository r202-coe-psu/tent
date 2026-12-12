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

async function render(roster: ShiftRosterEntry[]) {
	instance = mount(JobShiftRosterDialog, {
		target: document.body,
		props: { open: true, shift, roster, jobTitle: 'งานครัว', onunassign: vi.fn() }
	});
	await settle();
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
