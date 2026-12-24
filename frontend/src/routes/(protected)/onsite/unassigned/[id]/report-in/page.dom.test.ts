// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { toast } from 'svelte-sonner';

const RESERVED = 'household:reserved';
const TARGET = { _id: 'household:target', label: 'ครอบครัว ปลายทาง', pets: [] as unknown[] };

const mocks = vi.hoisted(() => ({
	form: null as null | { onsubmit: (input: unknown, meta?: unknown) => Promise<void> },
	open: null as unknown,
	claim: vi.fn(),
	submit: vi.fn()
}));

vi.mock('svelte-sonner', () => ({
	toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() }
}));
vi.mock('$app/navigation', () => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock('$lib/features/people', async (importActual) => ({
	...(await importActual<typeof import('$lib/features/people')>()),
	UnifiedRegistrationForm: (_anchor: unknown, props: typeof mocks.form) => {
		mocks.form = props;
	},
	FamilyBatchPrint: () => {},
	peopleRepository: () => ({ getOpenHousehold: async () => mocks.open }),
	useOpenHousehold: () => ({ data: mocks.open }),
	useSubmitFamilyReportIn: () => ({ mutateAsync: mocks.submit, isPending: false })
}));
vi.mock('$lib/features/unassigned-registration', async (importActual) => ({
	...(await importActual<typeof import('$lib/features/unassigned-registration')>()),
	unassignedHouseholdToUnifiedInput: () => ({}),
	unassignedMemberToUnifiedMember: () => ({}),
	useClaimUnassignedRegistration: () => ({ mutateAsync: mocks.claim, isPending: false }),
	useUnassignedRegistrationReview: () => ({
		data: {
			reserved_household_id: RESERVED,
			open_members: [{ reserved_evacuee_id: 'evacuee:late' }],
			open_pets: []
		}
	})
}));

const Page = (await import('./+page.svelte')).default;

let instance: ReturnType<typeof mount> | null = null;

async function render() {
	instance = mount(Page, {
		target: document.body,
		props: {
			data: {
				registrationId: 'reg-1',
				memberIds: ['evacuee:late'],
				petIds: [],
				shelterCode: 'SH001'
			}
		} as never
	});
	await tick();
	flushSync();
}

const typed = { household: { pets: [{ species: 'cat', count: 1 }] }, members: [] };

beforeEach(() => {
	mocks.claim.mockResolvedValue({ household_id: RESERVED, claimed_pets: [] });
	mocks.submit.mockImplementation(async () => ({ household: mocks.open, members: [] }));
});

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

describe('/onsite/unassigned/[id]/report-in for a family merged into another (CR-112 A1-8)', () => {
	it('warns above the form, leaves the typed pets out, and warns again after saving', async () => {
		mocks.open = { ...TARGET, pets: [{ species: 'dog', count: 1 }] };
		await render();
		expect(document.body.textContent).toContain('ครอบครัวนี้ถูกรวมเข้ากับ ครอบครัว ปลายทาง');

		await mocks.form!.onsubmit(typed);

		const { household } = mocks.submit.mock.calls[0][0];
		expect(household.pets).toEqual([expect.objectContaining({ species: 'dog', count: 1 })]);
		expect(vi.mocked(toast.warning).mock.calls[0][0]).toContain('ครอบครัว ปลายทาง');
	});

	it('keeps the typed pets and stays quiet when the family was not merged', async () => {
		mocks.open = { ...TARGET, _id: RESERVED };
		await render();
		expect(document.body.textContent).not.toContain('ถูกรวมเข้ากับ');

		await mocks.form!.onsubmit(typed);

		const { household } = mocks.submit.mock.calls[0][0];
		expect(household.pets).toEqual([expect.objectContaining({ species: 'cat', count: 1 })]);
		expect(toast.warning).not.toHaveBeenCalled();
	});
});
