// @vitest-environment happy-dom
import '$lib/testing/happy-dom-form-method';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import QueryHost from '$lib/testing/query-host.svelte';
import EvacueeReferralsPanel from './evacuee-referrals-panel.svelte';

const mocks = vi.hoisted(() => ({
	roles: [] as string[],
	referrals: [] as Array<Record<string, unknown>>,
	createBatch: vi.fn(),
	listCalls: 0
}));

// SvelteKit's client router is not booted under vitest; superforms ends a valid SPA submit with it.
vi.mock('$app/forms', async (importActual) => ({
	...(await importActual<typeof import('$app/forms')>()),
	applyAction: vi.fn()
}));
vi.mock('$lib/features/shelters', () => ({
	useSearchShelters: () => ({
		data: [{ code: 'SH002', name: 'ศูนย์สอง', operation_status: 'active', capacity: 50 }],
		isPending: false,
		isError: false,
		error: null,
		refetch: vi.fn()
	}),
	// CR-277 D-4: code → registry name (tombstones included).
	useShelterNamesByCode: () => ({ data: { SH002: 'ศูนย์สอง (ลบถาวรแล้ว)' } }),
	shelterCodeLabel: (code: string | null | undefined, names: Record<string, string> | undefined) =>
		!code ? '' : names?.[code] ? `${names[code]} (${code})` : code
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
		list: async (filter?: { evacuee_id?: string }) => {
			mocks.listCalls++;
			return mocks.referrals.filter(
				(r) => !filter?.evacuee_id || r.evacuee_id === filter.evacuee_id
			);
		}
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
	it('draws a connector only from left-column items that have a next item on the row', async () => {
		mocks.referrals = ['a', 'b', 'c', 'd'].map((id) => referral({ _id: `referral:${id}` }));
		await render();

		const connectors = [...document.body.querySelectorAll('ol > li')].map(
			(li) => li.querySelector(':scope > span[aria-hidden="true"].absolute') !== null
		);
		expect(connectors).toEqual([true, false, true, false]);
	});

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
		const urgent = text.find((t) => t.includes('ส่งต่อทรัพยากร'))!;
		expect(urgent).toContain('1 ธ.ค. 69 · 10:00');
		expect(urgent).toContain('ไป มูลนิธิร่วมกตัญญู');
		expect(urgent).toContain('ส่งแล้ว รอตอบรับ');
		expect(urgent).toContain('ด่วน');
		const capacity = text.find((t) => t.includes('ส่งต่อเข้าพักศูนย์อื่น'))!;
		// CR-277 D-4: the destination is named even after a hard delete (tombstone name).
		expect(capacity).toContain('ไป ศูนย์สอง (ลบถาวรแล้ว) (SH002)');
		expect(capacity).toContain('ฉบับร่าง');
		expect(capacity).not.toContain('ด่วน');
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

describe('EvacueeReferralsPanel create drawer', () => {
	const radios = (drawer: Element) =>
		[...drawer.querySelectorAll<HTMLElement>('[role="radio"]')].map((b) => [
			b.dataset.referralType,
			b.getAttribute('aria-checked'),
			b.textContent?.replace(/\s+/g, ' ').trim()
		]);

	const fill = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
		el.value = value;
		el.dispatchEvent(new Event('input', { bubbles: true }));
	};

	async function fillResourceForm(drawer: Element) {
		(drawer.querySelector('[data-referral-type="resource"]') as HTMLElement).click();
		await settle(3);
		fill(drawer.querySelector('input[name="to_org.name"]')!, 'มูลนิธิร่วมกตัญญู');
		fill(drawer.querySelector('textarea[name="reason"]')!, 'ขอผ้าอ้อมผู้ใหญ่');
		await settle(2);
	}

	it('fails closed when there is no shelter to scope the role to, except for a system admin', async () => {
		mocks.listCalls = 0;
		await render(null);
		expect(findButton('สร้างการส่งต่อ')).toBeNull();
		expect(mocks.listCalls).toBe(0);
		await unmount(instance!);
		instance = null;
		document.body.innerHTML = '';

		mocks.roles = ['system_admin'];
		await render(null);
		expect(findButton('สร้างการส่งต่อ')).not.toBeNull();
	});

	it('uses a roving tabindex on the type radios (one tab stop, arrows move)', async () => {
		await render();
		const drawer = await openDrawer();

		const tabindexes = [...drawer.querySelectorAll<HTMLElement>('[role="radio"]')].map((r) =>
			r.getAttribute('tabindex')
		);
		expect(tabindexes.filter((t) => t === '0')).toHaveLength(1);
		expect(tabindexes.filter((t) => t === '-1')).toHaveLength(2);
	});

	it('does not let Enter in a field submit with the mobile "send" button (first submit is draft)', async () => {
		await render();
		const drawer = await openDrawer();

		const submits = [
			...document.body.querySelectorAll<HTMLButtonElement>(
				'button[type="submit"][form="evacuee-referral-form"]'
			)
		];
		expect(submits.length).toBeGreaterThan(0);
		expect(submits[0]!.value).toBe('draft');
		expect(drawer).toBeTruthy();
	});

	it('disables the save buttons while a save is in flight', async () => {
		mocks.createBatch.mockReturnValue(new Promise(() => {}));
		await render();
		const drawer = await openDrawer();
		await fillResourceForm(drawer);

		findButton('บันทึกร่าง')!.click();
		await settle(6);

		const submits = document.body.querySelectorAll<HTMLButtonElement>(
			'button[type="submit"][form="evacuee-referral-form"]'
		);
		expect(submits.length).toBeGreaterThan(0);
		for (const b of submits) expect(b.disabled).toBe(true);
	});

	it('hides the panel and asks for nothing from roles that may not use referrals', async () => {
		mocks.roles = KITCHEN;
		mocks.listCalls = 0;
		await render();
		expect(findButton('สร้างการส่งต่อ')).toBeNull();
		expect(document.body.textContent).not.toContain('การส่งต่อ');
		expect(mocks.listCalls).toBe(0);
	});

	it('shows the three types with their sub-labels, capacity picked first, for a manager', async () => {
		await render();

		const drawer = await openDrawer();

		expect(radios(drawer)).toEqual([
			['capacity', 'true', 'ย้ายศูนย์พักพิง ส่งต่อเข้าพักศูนย์อื่น'],
			['resource', 'false', 'ขอสนับสนุนทรัพยากร ส่งต่อไปหน่วยงาน'],
			['medical-emergency', 'false', 'ส่งต่อทางการแพทย์ ฉุกเฉิน / โรงพยาบาล']
		]);
		expect(drawer.textContent).toContain('ส่งต่อผู้พักพิง');
		expect(drawer.textContent).toContain('มาลี ศรีสุข');
		expect(drawer.textContent).toContain('เลือกประเภทก่อน ช่องจะเปลี่ยนตามประเภท');
	});

	it('labels the fields of the picked type like the design', async () => {
		await render();
		const drawer = await openDrawer();

		expect(drawer.textContent).toContain('ศูนย์ปลายทาง');
		expect(drawer.textContent).toContain('แสดงเฉพาะศูนย์ที่ยังรับได้');
		expect(drawer.textContent).toContain('ระดับความเร่งด่วน');
		expect(drawer.textContent).toContain('เหตุผลการส่งต่อ / ความจำเป็น');
		expect(drawer.textContent).toContain('บันทึกข้อความเพิ่มเติม / หมายเหตุ');
		(drawer.querySelector('[data-referral-type="resource"]') as HTMLElement).click();
		await settle(3);
		expect(drawer.textContent).toContain('ชื่อหน่วยงานปลายทาง');
		expect(drawer.textContent).toContain('ข้อมูลการติดต่อ / เบอร์โทรศัพท์');
	});

	it('shows no validation error until the user submits', async () => {
		await render();

		const drawer = await openDrawer();

		expect(drawer.querySelectorAll('[aria-invalid="true"], [data-fs-error]')).toHaveLength(0);
		expect(drawer.textContent).not.toMatch(/Shelter code|กรุณา|ไม่สามารถ|required/);
	});

	it('keeps untouched fields clean after picking the destination shelter', async () => {
		await render();
		const drawer = await openDrawer();

		drawer
			.querySelector<HTMLInputElement>('input[role="combobox"]')!
			.dispatchEvent(new FocusEvent('focus'));
		await settle(3);
		(drawer.querySelector('[role="option"]') as HTMLElement).click();
		await settle(6);

		expect(drawer.querySelectorAll('[aria-invalid="true"], [data-fs-error]')).toHaveLength(0);
		expect(drawer.textContent).not.toMatch(/Reason is required|กรุณา/);
	});

	it('limits medical staff to the medical type and shows the OneData M5 note', async () => {
		mocks.roles = MEDICAL;
		await render();

		const drawer = await openDrawer();

		expect(radios(drawer).map(([type]) => type)).toEqual(['medical-emergency']);
		expect(drawer.textContent).toContain(
			'ส่งผู้ป่วยไปโรงพยาบาล ให้ใช้ OneData ระบบส่งต่อผู้ป่วย (M5)'
		);
		expect(drawer.querySelector('input[name="to_org.name"]')).not.toBeNull();
	});

	it('keeps the FR-48 policy text and the OneData M5 action inside the medical note box', async () => {
		mocks.roles = MEDICAL;
		await render();

		const drawer = await openDrawer();

		const note = drawer.querySelector('[data-testid="medical-note"]')!;
		expect(note.textContent).toContain(
			'ส่งผู้ป่วยไปโรงพยาบาล ให้ใช้ OneData ระบบส่งต่อผู้ป่วย (M5)'
		);
		expect(note.textContent).toContain('นโยบายความเป็นส่วนตัวของข้อมูลทางการแพทย์ (NFR-5 / FR-48)');
		const link = [...note.querySelectorAll('a')].find((a) =>
			a.textContent?.includes('ไปที่ OneData (M5)')
		);
		expect(link?.getAttribute('href')).toContain('/back-office/onedata/m5/new');
	});

	it('creates the referral for this evacuee, as a draft, from the footer button', async () => {
		mocks.createBatch.mockResolvedValue({ created: [], failed: [] });
		await render();
		const drawer = await openDrawer();
		await fillResourceForm(drawer);

		findButton('บันทึกร่าง')!.click();
		await settle(6);

		expect(mocks.createBatch).toHaveBeenCalledTimes(1);
		const [template, evacueeIds, options] = mocks.createBatch.mock.calls[0]!;
		expect(evacueeIds).toEqual(['evacuee:01A']);
		expect(template).toMatchObject({ referral_type: 'resource', reason: 'ขอผ้าอ้อมผู้ใหญ่' });
		expect(options).toMatchObject({ intent: 'draft' });
		expect(document.body.querySelector('[role="dialog"]')).toBeNull();
	});

	it('asks for confirmation before sending when using "สร้างและส่ง"', async () => {
		await render();
		const drawer = await openDrawer();
		await fillResourceForm(drawer);

		findButton('สร้างและส่ง')!.click();
		await settle(6);

		expect(mocks.createBatch).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain('ยืนยันการสร้างและส่งข้อมูล');
	});
});
