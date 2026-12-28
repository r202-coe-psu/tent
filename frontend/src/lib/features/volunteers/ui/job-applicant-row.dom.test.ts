// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { JobApplication } from '../domain/job-application.schema';
import JobApplicantRow from './job-applicant-row.svelte';

vi.mock('@tanstack/svelte-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'u', roles: [] };
		}
	}
}));
vi.mock('./volunteer-access-dialog.svelte', () => ({ default: function Stub() {} }));
// Account actions read their own queries; this test is about seats only.
vi.mock('./volunteer-access-actions.svelte', () => ({ default: function Stub() {} }));
vi.mock('./shift-attendance-action.svelte', () => ({ default: function Stub() {} }));
vi.mock('../application/queries', () => ({
	useSkillOptions: () => ({ options: [] }),
	useCheckIn: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useCheckOut: () => ({ mutateAsync: vi.fn(), isPending: false }),
	lookupVolunteerByScanCode: vi.fn()
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let instance: ReturnType<typeof mount> | null = null;

const application = (id: string, shiftId: string): JobApplication =>
	({
		_id: id,
		type: 'job_application',
		schema_v: 4,
		shelter_code: 'SH001',
		created_at: '2026-11-30T00:00:00.000Z',
		updated_at: '2026-11-30T00:00:00.000Z',
		created_by: 'seed',
		job_id: 'job:1',
		shift_id: shiftId,
		volunteer_id: 'volunteer:1',
		applicant: {
			first_name: 'สมชาย',
			last_name: 'ใจดี',
			phone: '0811111111',
			phone_hash: 'h',
			email: null,
			skills: [],
			national_id: null
		},
		selected_shift: {
			shift_id: shiftId,
			date: '2026-12-01',
			start_time: '08:00',
			end_time: '16:00'
		},
		status: 'pending_review',
		tracking_token_hash: 'x'
	}) as unknown as JobApplication;

async function render(applications: JobApplication[], full: ReadonlySet<string>) {
	const onreview = vi.fn();
	instance = mount(JobApplicantRow, {
		target: document.body,
		props: {
			applications,
			shiftLabelOf: () => 'กะย่อย #1',
			assignments: [],
			today: '2026-11-30',
			onreview,
			seatsOf: (a: JobApplication) =>
				full.has(a.shift_id!) ? { held: 5, quota: 5 } : { held: 2, quota: 5 }
		}
	});
	flushSync();
	await tick();
	return onreview;
}

const buttonByText = (text: string) =>
	[...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('JobApplicantRow full shifts (#1520)', () => {
	it('says a pending shift is full and will not approve it', async () => {
		await render([application('a1', 's1')], new Set(['s1']));
		expect(document.querySelector('[data-testid="applicant-shift-full"]')?.textContent).toContain(
			'กะเต็มแล้ว (5/5)'
		);
		const approve = buttonByText('กะเต็มแล้ว อนุมัติไม่ได้') as HTMLButtonElement;
		expect(approve.disabled).toBe(true);
	});

	it('shows the free seats of a shift that is not full', async () => {
		await render([application('a1', 's1')], new Set());
		expect(document.body.textContent).toContain('ว่าง 3 ที่ (2/5)');
		expect((buttonByText('อนุมัติเข้าร่วมปฏิบัติงาน') as HTMLButtonElement).disabled).toBe(false);
	});

	it('approves only the shifts that still have a seat when several are pending', async () => {
		const onreview = await render(
			[application('a1', 's1'), application('a2', 's2')],
			new Set(['s1'])
		);
		const all = buttonByText('อนุมัติกะที่ยังว่าง') as HTMLButtonElement;
		expect(all.textContent).toContain('1 จาก 2 กะ');
		all.click();
		expect(onreview).toHaveBeenCalledWith([expect.objectContaining({ _id: 'a2' })], 'confirmed');
	});
});
