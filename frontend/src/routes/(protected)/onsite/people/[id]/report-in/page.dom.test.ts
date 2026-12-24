// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { toast } from 'svelte-sonner';

const mocks = vi.hoisted(() => ({
	form: null as null | { onsubmit: (input: unknown, meta?: unknown) => Promise<void> },
	household: null as unknown,
	open: null as unknown,
	submit: vi.fn()
}));

vi.mock('svelte-sonner', () => ({
	toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() }
}));
vi.mock('$app/navigation', () => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock('$lib/db/shelter', async (importActual) => ({
	...(await importActual<typeof import('$lib/db/shelter')>()),
	getShelterCode: () => 'SH001'
}));
vi.mock('$lib/features/people', async (importActual) => {
	const evacuee = {
		_id: 'evacuee:late',
		first_name: 'มาทีหลัง',
		last_name: 'ตัวอย่างดี',
		household_id: 'household:source',
		current_stay: { status: 'pre_registered' }
	};
	return {
		...(await importActual<typeof import('$lib/features/people')>()),
		UnifiedRegistrationForm: (_anchor: unknown, props: typeof mocks.form) => {
			mocks.form = props;
		},
		FamilyBatchPrint: () => {},
		householdToUnifiedInput: () => ({}),
		evacueeToUnifiedMember: () => ({}),
		useEvacuee: () => ({ data: evacuee }),
		useEvacuees: () => ({ data: [evacuee] }),
		useHousehold: () => ({ data: mocks.household }),
		useOpenHousehold: (_id: unknown, enabled: () => boolean) => ({
			get data() {
				return enabled() ? mocks.open : undefined;
			}
		}),
		useSubmitFamilyReportIn: () => ({ mutateAsync: mocks.submit, isPending: false })
	};
});

const Page = (await import('./+page.svelte')).default;

const source = (status: string) => ({
	_id: 'household:source',
	label: 'ครอบครัว ต้นทาง',
	status,
	head_evacuee_id: null
});
const target = { ...source('checked_in'), _id: 'household:target', label: 'ครอบครัว ปลายทาง' };

let instance: ReturnType<typeof mount> | null = null;

async function render() {
	instance = mount(Page, {
		target: document.body,
		props: { data: { evacueeId: 'evacuee:late' } } as never
	});
	await tick();
	flushSync();
}

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

describe('/onsite/people/[id]/report-in for a family merged into another (CR-112 A1-8)', () => {
	it('warns above the form and again after saving', async () => {
		mocks.household = source('merged');
		mocks.open = target;
		mocks.submit.mockResolvedValue({ household: target, members: [] });
		await render();
		expect(document.body.textContent).toContain('ครอบครัวนี้ถูกรวมเข้ากับ ครอบครัว ปลายทาง');

		await mocks.form!.onsubmit({ household: {}, members: [] });
		expect(vi.mocked(toast.warning).mock.calls[0][0]).toContain('ครอบครัว ปลายทาง');
	});

	it('stays quiet when the family was not merged', async () => {
		mocks.household = source('pre_registered');
		mocks.submit.mockResolvedValue({ household: mocks.household, members: [] });
		await render();
		expect(document.body.textContent).not.toContain('ถูกรวมเข้ากับ');

		await mocks.form!.onsubmit({ household: {}, members: [] });
		expect(toast.warning).not.toHaveBeenCalled();
	});
});
