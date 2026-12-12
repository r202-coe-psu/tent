// @vitest-environment happy-dom
import './__fixtures__/happy-dom-form-method';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import QueryHost from './__fixtures__/query-host.svelte';
import EvacueeReferralsPanel from './evacuee-referrals-panel.svelte';

const mocks = vi.hoisted(() => ({
	roles: [] as string[],
	referrals: [] as Array<Record<string, unknown>>,
	createBatch: vi.fn()
}));

// SvelteKit's client router is not booted under vitest; superforms ends a valid SPA submit with it.
vi.mock('$app/forms', async (importActual) => ({
	...(await importActual<typeof import('$app/forms')>()),
	applyAction: vi.fn()
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { name: 'staff_a', roles: mocks.roles };
		}
	}
}));
vi.mock('../data/referral.remote', () => ({
	bulkTransitionReferrals: vi.fn(),
	createReferralBatch: mocks.createBatch,
	// Behaves like the BFF: only this evacuee's referrals come back for an `evacuee_id` filter.
	referralRepository: () => ({
		list: async (filter?: { evacuee_id?: string }) =>
			mocks.referrals.filter((r) => !filter?.evacuee_id || r.evacuee_id === filter.evacuee_id)
	})
}));

const MANAGER = ['shelter:SH001', 'SH001:shelter_manager'];
const MEDICAL = ['shelter:SH001', 'SH001:medical_staff'];
const KITCHEN = ['shelter:SH001', 'SH001:kitchen_staff'];

const referral = (over: Record<string, unknown>) => ({
	_id: 'referral:r1',
	type: 'referral',
	referral_type: 'resource',
	shelter_code: 'SH001',
	evacuee_id: 'evacuee:01A',
	reason: 'ขอผ้าอ้อม',
	urgency: 'normal',
	status: 'draft',
	created_at: '2026-12-01T03:00:00.000Z',
	timeline: {},
	to_org: { name: 'มูลนิธิร่วมกตัญญู' },
	...over
});

let instance: ReturnType<typeof mount> | null = null;

async function settle(times = 4) {
	for (let i = 0; i < times; i++) {
		await tick();
		await new Promise((r) => setTimeout(r, 0));
		flushSync();
	}
}

async function render(shelterCode: string | null = 'SH001') {
	instance = mount(QueryHost, {
		target: document.body,
		props: {
			component: EvacueeReferralsPanel,
			props: { evacueeId: 'evacuee:01A', evacueeName: 'มาลี ศรีสุข', shelterCode }
		}
	});
	await settle();
}

const rows = () => [...document.body.querySelectorAll('ol > li')].map((li) => li.textContent ?? '');
const findButton = (label: string) =>
	[...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ??
	null;

beforeEach(() => {
	mocks.roles = MANAGER;
	mocks.referrals = [];
	mocks.createBatch.mockReset();
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('EvacueeReferralsPanel list', () => {
	it("lists only this evacuee's referrals with kind, destination, status and an urgent badge", async () => {
		mocks.referrals = [
			referral({ _id: 'referral:urgent', urgency: 'urgent', status: 'sent' }),
			referral({
				_id: 'referral:capacity',
				referral_type: 'capacity',
				to_shelter_code: 'SH002',
				to_org: undefined,
				urgency: 'normal'
			}),
			referral({ _id: 'referral:other', evacuee_id: 'evacuee:01Z' })
		];

		await render();

		const text = rows();
		expect(text).toHaveLength(2);
		const urgent = text.find((t) => t.includes('ขอสนับสนุนทรัพยากร'))!;
		expect(urgent).toContain('มูลนิธิร่วมกตัญญู');
		expect(urgent).toContain('ส่งตัวแล้ว');
		expect(urgent).toContain('ด่วนมาก');
		const capacity = text.find((t) => t.includes('ย้ายศูนย์พักพิง'))!;
		expect(capacity).toContain('SH002');
		expect(capacity).not.toContain('ด่วนมาก');
		expect(document.body.textContent).toContain('การส่งต่อ');
		expect(document.body.textContent).toContain(
			'ส่งต่อเข้าพักศูนย์อื่น ส่งต่อทรัพยากร และส่งต่อทางการแพทย์ของคนนี้'
		);
	});
});

async function openDrawer() {
	findButton('สร้างการส่งต่อ')!.click();
	await settle(3);
	return document.body.querySelector('[role="dialog"]')!;
}

const typeButtons = (drawer: Element) =>
	[...drawer.querySelectorAll<HTMLButtonElement>('button[data-referral-type]')].map(
		(b) => b.dataset.referralType
	);

describe('EvacueeReferralsPanel create drawer', () => {
	it('offers the create button only to roles that may create some referral type', async () => {
		mocks.roles = KITCHEN;
		await render();
		expect(findButton('สร้างการส่งต่อ')).toBeNull();
	});

	it('lets a manager pick any of the three types', async () => {
		await render();

		const drawer = await openDrawer();

		expect(typeButtons(drawer)).toEqual(['capacity', 'resource', 'medical-emergency']);
	});

	it('limits medical staff to the medical type and shows the OneData M5 note', async () => {
		mocks.roles = MEDICAL;
		await render();

		const drawer = await openDrawer();

		expect(typeButtons(drawer)).toEqual(['medical-emergency']);
		(drawer.querySelector('button[data-referral-type="medical-emergency"]') as HTMLElement).click();
		await settle(3);
		expect(drawer.textContent).toContain(
			'ส่งผู้ป่วยไปโรงพยาบาล ให้ใช้ OneData ระบบส่งต่อผู้ป่วย (M5)'
		);
	});

	it('creates the referral for this evacuee without asking to pick one', async () => {
		mocks.createBatch.mockResolvedValue({ created: [], failed: [] });
		await render();
		const drawer = await openDrawer();
		(drawer.querySelector('button[data-referral-type="resource"]') as HTMLElement).click();
		await settle(3);

		const fill = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
			el.value = value;
			el.dispatchEvent(new Event('input', { bubbles: true }));
		};
		fill(drawer.querySelector('input[name="to_org.name"]')!, 'มูลนิธิร่วมกตัญญู');
		fill(drawer.querySelector('textarea[name="reason"]')!, 'ขอผ้าอ้อมผู้ใหญ่');
		await settle(2);
		[...drawer.querySelectorAll('button')]
			.find((b) => b.textContent?.trim() === 'บันทึกร่าง')!
			.click();
		await settle(6);

		expect(mocks.createBatch).toHaveBeenCalledTimes(1);
		const [template, evacueeIds, options] = mocks.createBatch.mock.calls[0]!;
		expect(evacueeIds).toEqual(['evacuee:01A']);
		expect(template).toMatchObject({ referral_type: 'resource', reason: 'ขอผ้าอ้อมผู้ใหญ่' });
		expect(options).toMatchObject({ intent: 'draft' });
		expect(document.body.querySelector('[role="dialog"]')).toBeNull();
	});
});
