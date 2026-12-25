// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { ShiftAssignment } from '../domain/shift-assignment.schema';
import type { Volunteer } from '../domain/volunteer.schema';
import VolunteerProfileAssignDialog from './volunteer-profile-assign-dialog.svelte';
import VolunteerProfileCheckoutDialog from './volunteer-profile-checkout-dialog.svelte';
import VolunteerProfileEditDialog from './volunteer-profile-edit-dialog.svelte';
import VolunteerProfileSkillsDialog from './volunteer-profile-skills-dialog.svelte';

const spies = vi.hoisted(() => ({
	update: vi.fn(),
	checkOut: vi.fn(),
	assign: vi.fn(),
	pick: null as null | ((selection: unknown) => void)
}));

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('@tanstack/svelte-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The real people barrel drags in the whole evacuee UI; these forms only need its edit shell.
vi.mock('$lib/features/people', async () => ({
	EvacueeEditModalShell: (
		await import('$lib/features/people/ui/evacuee-profile/evacuee-edit-modal-shell.svelte')
	).default
}));
vi.mock('../application/queries', () => ({
	useUpdateVolunteer: () => ({ mutateAsync: spies.update, isPending: false }),
	useSkillOptions: () => ({
		isPending: false,
		isError: false,
		options: [
			{ code: 'cooking', label: 'ทำอาหาร', controlled: false },
			{ code: 'driving', label: 'ขับรถ', controlled: false },
			{ code: 'first_aid', label: 'ปฐมพยาบาล', controlled: true }
		]
	}),
	useCheckOut: () => ({ mutateAsync: spies.checkOut, isPending: false }),
	useAssignVolunteers: () => ({ mutateAsync: spies.assign, isPending: false })
}));
vi.mock('./job-shift-picker.svelte', () => ({
	default: function Stub(_anchor: unknown, props: { onchange: (selection: unknown) => void }) {
		spies.pick = props.onchange;
	}
}));

const volunteer = {
	_id: 'volunteer:001',
	shelter_code: 'SH001',
	volunteer_code: 'V-001',
	first_name: 'สมชาย',
	last_name: 'ใจดี',
	status: 'active',
	personnel_type: 'volunteer',
	phone: '0812345678',
	email: null,
	skills: ['cooking']
} as unknown as Volunteer;

const held = {
	_id: 'shift_assignment:1',
	job_id: 'job:1',
	date: '2026-12-20',
	status: 'checked_in',
	check_in_at: '2026-12-20T01:05:00.000Z',
	duty_window: { start_ts: '2026-12-20T01:00:00.000Z', end_ts: '2026-12-20T09:00:00.000Z' }
} as unknown as ShiftAssignment;

const selection = (startHour: string, endHour: string) => ({
	job: { _id: 'job:2', title: 'ครัวกลาง' },
	shift: {
		id: 's1',
		date: '2026-12-20',
		end_date: '2026-12-20',
		start_time: '10:00',
		end_time: '12:00'
	},
	dutyWindow: {
		start_ts: `2026-12-20T${startHour}:00:00.000Z`,
		end_ts: `2026-12-20T${endHour}:00:00.000Z`
	}
});

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	await tick();
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
}
/** The wide-screen footer and the phone top bar both hold the submit; either one will do. */
const button = (label: string) =>
	[...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!;
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
	el.value = value;
	el.dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
};

beforeEach(() => {
	spies.update.mockReset().mockResolvedValue(undefined);
	spies.checkOut.mockReset().mockResolvedValue(undefined);
	spies.assign.mockReset().mockResolvedValue(undefined);
	spies.pick = null;
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 20));
	document.body.innerHTML = '';
});

describe('VolunteerProfileEditDialog', () => {
	it('saves the edited fields, blanks back to null', async () => {
		const onClose = vi.fn();
		instance = mount(VolunteerProfileEditDialog, {
			target: document.body,
			props: { volunteer, onClose }
		});
		await settle();
		type(document.body.querySelector<HTMLInputElement>('#vp-nickname')!, 'ชาย');
		type(document.body.querySelector<HTMLInputElement>('#vp-phone')!, '');
		button('บันทึก').click();
		await settle();
		expect(spies.update).toHaveBeenCalledWith(
			expect.objectContaining({ nickname: 'ชาย', phone: null, email: null, skills: ['cooking'] })
		);
		expect(onClose).toHaveBeenCalled();
	});

	it('does not save a phone that is not a mobile number', async () => {
		instance = mount(VolunteerProfileEditDialog, {
			target: document.body,
			props: { volunteer, onClose: vi.fn() }
		});
		await settle();
		type(document.body.querySelector<HTMLInputElement>('#vp-phone')!, '021234567');
		button('บันทึก').click();
		await settle();
		expect(spies.update).not.toHaveBeenCalled();
	});
});

describe('VolunteerProfileSkillsDialog', () => {
	const checkbox = (label: string) =>
		[...document.body.querySelectorAll('li')]
			.find((li) => li.textContent?.includes(label))!
			.querySelector('button')!;

	it('saves ticks and unticks, keeping locked and unknown skills', async () => {
		instance = mount(VolunteerProfileSkillsDialog, {
			target: document.body,
			props: {
				volunteer: { ...volunteer, skills: ['ทำอาหาร', 'first_aid', 'ghost'] },
				onClose: vi.fn()
			}
		});
		await settle();
		expect(checkbox('ปฐมพยาบาล').disabled).toBe(true);

		checkbox('ทำอาหาร').click();
		checkbox('ขับรถ').click();
		await settle();
		button('บันทึก').click();
		await settle();

		expect(spies.update).toHaveBeenCalledWith(
			expect.objectContaining({ skills: ['first_aid', 'ghost', 'driving'] })
		);
	});
});

describe('VolunteerProfileCheckoutDialog', () => {
	it('needs a reason, then checks out as a manual override', async () => {
		instance = mount(VolunteerProfileCheckoutDialog, {
			target: document.body,
			props: { volunteer, assignment: held, jobTitle: 'ครัวกลาง', onClose: vi.fn() }
		});
		await settle();
		expect(button('เช็คเอาต์').disabled).toBe(true);
		type(document.body.querySelector('textarea')!, 'ลืมสแกน');
		button('เช็คเอาต์').click();
		await settle();
		expect(spies.checkOut).toHaveBeenCalledWith({
			id: 'shift_assignment:1',
			method: 'manual_override',
			reason: 'ลืมสแกน'
		});
	});
});

describe('VolunteerProfileAssignDialog', () => {
	async function open(kind: 'ready' | 'loading') {
		instance = mount(VolunteerProfileAssignDialog, {
			target: document.body,
			props: {
				volunteer,
				assignments: kind === 'ready' ? { kind, data: [held] } : { kind },
				jobTitles: new Map([['job:1', 'ขนย้าย']]),
				onClose: vi.fn()
			}
		});
		await settle();
	}

	it('refuses a shift that overlaps one the volunteer already holds', async () => {
		await open('ready');
		spies.pick!(selection('08', '10'));
		await settle();
		expect(document.body.textContent).toContain('เวลาชนกับกะอื่น (ขนย้าย');
		expect(button('มอบหมาย').disabled).toBe(true);
	});

	it('assigns a shift that is clear', async () => {
		await open('ready');
		spies.pick!(selection('10', '12'));
		await settle();
		button('มอบหมาย').click();
		await settle();
		expect(spies.assign).toHaveBeenCalledWith(
			expect.objectContaining({ job_id: 'job:2', volunteer_id: 'volunteer:001', shift_id: 's1' })
		);
	});

	it('waits for the volunteer’s shifts before it can tell', async () => {
		await open('loading');
		spies.pick!(selection('10', '12'));
		await settle();
		expect(button('มอบหมาย').disabled).toBe(true);
	});
});
