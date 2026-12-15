// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { WHOLE_QTY_MESSAGE } from '$lib/features/catalog';
import { THAI_MOBILE_PHONE_MESSAGE } from '$lib/db/model';
import ScanStation from './scan-station.svelte';

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
const empty = { data: [] as unknown[], isLoading: false };

vi.mock('$lib/features/supply', () => ({ useSupplyItems: () => empty }));
// The shelter doc the station reads its drop-off points from (CR-206 FR-MP-18).
const shelterDoc = vi.hoisted(() => ({ current: undefined as unknown, ready: true }));
vi.mock('$lib/features/shelters', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/shelters')>()),
	useShelters: () => empty,
	useShelter: () => ({
		get data() {
			return shelterDoc.current;
		},
		get isSuccess() {
			return shelterDoc.ready;
		},
		isLoading: false
	})
}));
vi.mock('$lib/features/catalog', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/features/catalog')>();
	const { resolveUnitDimension } = actual;
	return {
		...actual,
		useItemMasters: () => empty,
		useUnitsOfMeasure: () => empty,
		useUnitDimensionResolver: () => ({
			resolve: (unit: string) => resolveUnitDimension(unit)
		})
	};
});
const storagePointList = vi.hoisted(() => ({ current: [] as { id: string; name: string }[] }));
vi.mock('$lib/features/operations', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/operations')>()),
	ItemCombobox: (await import('./__fixtures__/item-combobox.fixture.svelte')).default,
	useStoragePoints: () => ({
		get points() {
			return storagePointList.current;
		},
		isLoading: false
	})
}));
vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('svelte-sonner', () => ({ toast: toastMock }));

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	for (let i = 0; i < 3; i++) {
		flushSync();
		await tick();
		// Superforms validates and applies its result across timers, not just microtasks.
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

async function render() {
	instance = mount(ScanStation, { target: document.body, props: { initialView: 'walkin' } });
	await settle();
}

async function type(id: string, value: string) {
	const input = document.getElementById(id) as HTMLInputElement;
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await settle();
	return input;
}

const save = () =>
	[...document.querySelectorAll<HTMLButtonElement>('[data-testid="walkin-footer"] button')].find(
		(b) => b.textContent?.includes('บันทึก')
	)!;

afterEach(async () => {
	vi.unstubAllGlobals();
	toastMock.error.mockReset();
	toastMock.success.mockReset();
	shelterDoc.current = undefined;
	shelterDoc.ready = true;
	storagePointList.current = [];
	localStorage.clear();
	if (instance) unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
});

describe('scan-station walk-in', () => {
	it('stacks the footer buttons full-width on mobile', async () => {
		await render();
		const footer = document.querySelector('[data-testid="walkin-footer"]')!;
		expect(footer.className).toContain('flex-col-reverse');
		expect(footer.className).toContain('sm:flex-row');
		expect(footer.className).toContain('sm:justify-end');
		for (const button of footer.querySelectorAll('button')) {
			expect(button.className).toContain('w-full');
			expect(button.className).toContain('sm:w-auto');
		}
	});

	it('starts the received quantity of a walk-in line at 0', async () => {
		await render();
		const qty = document.querySelector<HTMLInputElement>('[id^="walkin-qty-"]')!;
		expect(qty.value).toBe('0');
	});

	it('clears letters typed into an empty phone field instead of leaving them on screen', async () => {
		await render();

		const phone = await type('donor-phone-input', 'ฟกหดน่หกด่');
		expect(phone.value).toBe('');

		await type('donor-phone-input', '08');
		const after = await type('donor-phone-input', '08abc');
		expect(after.value).toBe('08');
	});

	it('filters phone typing, shows the inline error and never calls fetch when invalid', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		await render();
		const phone = await type('donor-phone-input', '089-abc');
		expect(phone.value).toBe('089');
		expect(phone.getAttribute('inputmode')).toBe('numeric');
		expect(phone.placeholder).toBe('เช่น 0891234567');

		await type('donor-name-input', 'สมชาย');
		// Not shown while typing — only once the field is left or a save is tried.
		expect(document.querySelector('[data-testid="walkin-phone-error"]')).toBeNull();
		save().click();
		await settle();

		const message = THAI_MOBILE_PHONE_MESSAGE;
		expect(document.querySelector('[data-testid="walkin-phone-error"]')?.textContent?.trim()).toBe(
			message
		);
		expect(fetchMock).not.toHaveBeenCalled();
		// A blocked save says why and takes the user to the field, which may be off-screen.
		expect(toastMock.error).toHaveBeenCalledWith(message);
		expect(document.activeElement?.id).toBe('donor-phone-input');
		expect(phone.getAttribute('aria-describedby')).toBe('donor-phone-error');
		toastMock.error.mockReset();
		await type('donor-phone-input', '0891234567');
		expect(document.querySelector('[data-testid="walkin-phone-error"]')).toBeNull();
		save().click();
		await settle();
		expect(toastMock.error).toHaveBeenCalledWith(expect.stringContaining('รายการสิ่งของ'));
	});
});

describe('scan-station walk-in form validation', () => {
	const pickRice = async () => {
		document
			.querySelector<HTMLButtonElement>('[data-testid$="-pick-kg"][data-testid^="walkin-item-"]')!
			.click();
		await settle();
	};
	const qtyError = () => document.querySelector('[data-testid="walkin-qty-error"]');

	it('does not submit when Enter is pressed in a text field', async () => {
		await render();
		const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
		document.getElementById('donor-name-input')!.dispatchEvent(enter);
		await settle();

		expect(enter.defaultPrevented).toBe(true);
		expect(document.getElementById('donor-name-error')?.textContent?.trim() ?? '').toBe('');
	});

	it('names the missing donor, focuses the field and sends nothing', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		await render();
		expect(document.getElementById('donor-name-error')?.textContent?.trim() ?? '').toBe('');

		save().click();
		await settle();

		const name = document.getElementById('donor-name-input')!;
		expect(document.getElementById('donor-name-error')?.textContent?.trim()).toBe(
			'กรุณาระบุชื่อผู้บริจาค'
		);
		expect(name.getAttribute('aria-invalid')).toBe('true');
		expect(name.getAttribute('aria-describedby')).toBe('donor-name-error');
		expect(toastMock.error).toHaveBeenCalledWith('กรุณาระบุชื่อผู้บริจาค');
		expect(document.activeElement).toBe(name);
		expect(fetchMock).not.toHaveBeenCalled();

		await type('donor-name-input', 'สมชาย');
		expect(document.getElementById('donor-name-error')?.textContent?.trim() ?? '').toBe('');
	});

	it('asks for a count on a picked item left at 0, then clears when it is given', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		await render();
		await type('donor-name-input', 'สมชาย');
		await pickRice();
		expect(qtyError()).toBeNull();

		save().click();
		await settle();

		expect(qtyError()?.textContent?.trim()).toBe('กรุณาระบุจำนวนที่รับจริง (มากกว่า 0)');
		expect(toastMock.error).toHaveBeenCalledWith('กรุณาระบุจำนวนที่รับจริง: ข้าวสาร');
		expect(fetchMock).not.toHaveBeenCalled();

		await type(document.querySelector<HTMLInputElement>('[id^="walkin-qty-"]')!.id, '2');
		expect(qtyError()).toBeNull();
	});

	it('saves a counted walk-in, posts the donor and lines, and leaves the form empty', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ success: true, lots: [], booking_ref: 'WK-1' })
		});
		vi.stubGlobal('fetch', fetchMock);
		const onSaved = vi.fn();
		instance = mount(ScanStation, {
			target: document.body,
			props: { initialView: 'walkin', onSaved }
		});
		await settle();
		await type('donor-name-input', '  สมชาย  ');
		await type('donor-phone-input', '0891234567');
		await pickRice();
		await type(document.querySelector<HTMLInputElement>('[id^="walkin-qty-"]')!.id, '2');

		save().click();
		await settle();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('/api/back-office/donations');
		expect(JSON.parse(init.body)).toMatchObject({
			donor: { name: 'สมชาย', phone: '0891234567' },
			items: [{ item_id: 'item:rice', qty: '2', unit: 'kg' }]
		});
		expect(toastMock.success).toHaveBeenCalled();
		expect(onSaved).toHaveBeenCalledTimes(1);
		// Back on the scan view, and a fresh walk-in starts empty.
		expect(document.querySelector('[data-testid="walkin-footer"]')).toBeNull();
		[...document.querySelectorAll('button')]
			.find((b) => b.textContent?.includes('รับบริจาคหน้าเคาน์เตอร์'))!
			.click();
		await settle();
		expect((document.getElementById('donor-name-input') as HTMLInputElement).value).toBe('');
		expect((document.getElementById('donor-phone-input') as HTMLInputElement).value).toBe('');
		expect(document.querySelectorAll('[id^="walkin-qty-"]')).toHaveLength(1);
		expect(document.querySelector<HTMLInputElement>('[id^="walkin-qty-"]')!.value).toBe('0');
	});
});

// ── CR-206: receiving one booking point by point ────────────────────────────────────────

const GYM = { id: 'pt-gym', name: 'โรงยิม' };
const MED = { id: 'pt-med', name: 'ห้องพยาบาล' };
const STORE3 = { id: 'pt-store3', name: 'ห้องเก็บของ 3' };

/** A drop-off point as the shelter doc carries it: ticked, with a pin (CR-205). */
const dropOffPoint = (point: { id: string; name: string }) => ({
	...point,
	types: ['general'],
	accepts_donations: true,
	lat: 7.0,
	lng: 100.5
});

/** AC-1: water to the gym, medicine to the infirmary. */
function splitBooking(extra: Record<string, unknown> = {}) {
	return {
		rev: '3-abc',
		booking_ref: 'DN-206',
		shelter_code: 'SH001',
		status: 'verifying',
		donor: { name: 'สมชาย', phone: null },
		items: [
			{ item_id: 'item:water', qty: '24', unit: 'bottle', drop_off_point_id: GYM.id },
			{ item_id: 'item:paracetamol', qty: '10', unit: 'pack', drop_off_point_id: MED.id }
		],
		...extra
	};
}

type FetchCall = [string, RequestInit | undefined];

function stubApi(
	donation: unknown,
	post: unknown = { success: true, donation: { status: 'verifying' } }
) {
	const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
		const body = init?.method === 'POST' ? post : { success: true, donation };
		return new Response(JSON.stringify(body), { status: 200 });
	});
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

async function openBooking(channel?: 'm6') {
	instance = mount(ScanStation, {
		target: document.body,
		props: { initialQuery: 'DN-206', channel }
	});
	for (let i = 0; i < 5; i++) {
		await settle();
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

const line = (idx: number) =>
	document.querySelector<HTMLElement>(`[data-testid="scan-line-${idx}"]`)!;
const buttonIn = (root: ParentNode, text: string) =>
	[...root.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		b.textContent?.includes(text)
	)!;
const submit = () =>
	document.querySelector<HTMLButtonElement>('[data-testid="scan-receive-submit"]')!;
const postBody = (fetchMock: ReturnType<typeof stubApi>) => {
	const call = (fetchMock.mock.calls as FetchCall[]).find(([, init]) => init?.method === 'POST');
	return call ? { url: call[0], body: JSON.parse(String(call[1]?.body)) } : null;
};

describe('scan-station point by point (CR-206)', () => {
	it('shows the bookings lines but keeps save off until a point is picked (FR-MP-18a)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		stubApi(splitBooking());
		await openBooking();

		expect(document.querySelector('[data-testid="receiving-point"]')).not.toBeNull();
		expect(line(0).dataset.lineState).toBe('needs_point');
		expect(line(1).dataset.lineState).toBe('needs_point');
		expect(submit().disabled).toBe(true);
		expect(submit().textContent).toContain('เลือกจุดที่ประจำก่อน');
	});

	it('locks every row and hides 0 / 0 until a point is chosen (#1059)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		stubApi(splitBooking());
		await openBooking();

		expect(document.querySelector('[data-testid="choose-point-warning"]')).not.toBeNull();
		expect(document.querySelector('[data-testid="other-point-warning"]')).toBeNull();
		expect(document.body.textContent).toContain('เลือกจุดที่ประจำก่อนจึงจะตรวจรับได้');
		expect(document.body.textContent).not.toContain('0 / 0');
		// The receive checklist too (it once read "(0/0)" here).
		expect(document.body.textContent).not.toContain('(0/0)');
		expect(document.body.textContent).toContain('(หลังเลือกจุดที่ประจำ)');
		expect(
			document.querySelector('[data-testid="scan-line-0-needs-point"]')?.textContent
		).toContain('เลือกจุดที่ประจำก่อนจึงจะตรวจรับรายการนี้ได้');
		expect(buttonIn(line(0), 'ผ่านการตรวจสอบแล้ว')).toBeUndefined();
	});

	it('locks a whole booking too until a point is chosen (Q4)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		stubApi(splitBooking({ items: [{ item_id: 'item:water', qty: '24', unit: 'bottle' }] }));
		await openBooking();

		expect(line(0).dataset.lineState).toBe('needs_point');
		expect(buttonIn(line(0), 'ผ่านการตรวจสอบแล้ว')).toBeUndefined();
		expect(submit().disabled).toBe(true);
	});

	it('warns that a line is another points, and counts it (#1059)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		localStorage.setItem('stock-donations:receiving-point:SH001', GYM.id);
		stubApi(splitBooking());
		await openBooking();

		const warning = document.querySelector('[data-testid="other-point-warning"]')!;
		expect(warning.textContent).toContain('1 รายการเป็นของจุดอื่น');
		expect(warning.querySelector('[data-testid="unlock-other-points"]')).not.toBeNull();
		expect(document.querySelector('[data-testid="choose-point-warning"]')).toBeNull();
		const row = document.querySelector('[data-testid="scan-line-1-other-point"]')!;
		expect(row.className).toContain('border-amber-200');
		expect(row.textContent).toContain('ของจุดอื่น');
		expect(line(1).className).toContain('border-amber-200');
		expect(document.body.textContent).toContain('ตรวจแล้ว 0 / 1 รายการ · อีก 1 รายการอยู่จุดอื่น');
	});

	it('says so when the chosen point has no line of its own (#1059)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		localStorage.setItem('stock-donations:receiving-point:SH001', MED.id);
		stubApi(
			splitBooking({
				items: [
					{ item_id: 'item:water', qty: '24', unit: 'bottle', drop_off_point_id: GYM.id },
					{ item_id: 'item:rice', qty: '5', unit: 'bag', drop_off_point_id: GYM.id }
				]
			})
		);
		await openBooking();

		expect(document.body.textContent).toContain('ตรวจแล้ว 0 / 0 รายการ · อีก 2 รายการอยู่จุดอื่น');
		expect(submit().disabled).toBe(true);
		expect(submit().textContent).toContain('ไม่มีรายการของจุดนี้ให้รับ');

		document.querySelector<HTMLButtonElement>('[data-testid="unlock-other-points"]')!.click();
		await settle();
		expect(document.querySelector('[data-testid="other-point-warning"]')).toBeNull();
		expect(document.body.textContent).toContain('รับรายการของจุดอื่นได้แล้ว');
		expect(document.body.textContent).toContain('ตรวจแล้ว 0 / 2 รายการ');
		expect(document.body.textContent).not.toContain('อีก 2 รายการอยู่จุดอื่น');
		expect(document.querySelector('[data-testid="scan-line-0-borrowed"]')).not.toBeNull();
	});

	it('keeps the other-point count and an idle button when a mix has an unticked line here (#1059)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		localStorage.setItem('stock-donations:receiving-point:SH001', GYM.id);
		stubApi(splitBooking());
		await openBooking();

		expect(document.body.textContent).toContain('ตรวจแล้ว 0 / 1 รายการ · อีก 1 รายการอยู่จุดอื่น');
		expect(submit().disabled).toBe(true);
		expect(submit().textContent).not.toContain('ไม่มีรายการของจุดนี้ให้รับ');
	});

	it('blames the other shelter, not the missing point, for a booking of another shelter', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		stubApi(splitBooking({ shelter_code: 'SH002' }));
		await openBooking();

		expect(submit().disabled).toBe(true);
		expect(submit().textContent).toContain('ใบนี้เป็นของศูนย์อื่น');
		expect(submit().textContent).not.toContain('เลือกจุดที่ประจำก่อน');
		expect(document.body.textContent).not.toContain('เลือกจุดที่ประจำก่อนจึงจะตรวจรับได้');
		expect(document.querySelector('[data-testid="choose-point-warning"]')).toBeNull();
		expect(
			document.querySelector('[data-testid="scan-line-0-needs-point"]')?.textContent
		).toContain('ใบนี้เป็นของศูนย์อื่น');

		// The checklist blames the shelter too: no "pick a point" step, no point-first wording.
		const checklist = [...document.querySelectorAll('h4')].find(
			(h) => h.textContent === 'ก่อนรับเข้าคลัง'
		)!.parentElement!.textContent!;
		expect(checklist).toContain('ใบนี้เป็นของศูนย์อื่น — สลับศูนย์ก่อนตรวจรับ');
		expect(checklist).not.toContain('เลือกจุดที่ประจำ');
	});

	it('words the whole-booking checklist as "pick a point" while locked, with no count (#1059)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		stubApi(splitBooking({ items: [{ item_id: 'item:water', qty: '24', unit: 'bottle' }] }));
		await openBooking();

		expect(document.body.textContent).toContain(
			'เลือกจุดที่ประจำก่อน จึงจะติ๊ก "ผ่านการตรวจสอบแล้ว" ได้'
		);
		expect(document.body.textContent).not.toContain('ครบ (0/1)');
	});

	it('locks other points again when the recorder picks another point', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		localStorage.setItem('stock-donations:receiving-point:SH001', GYM.id);
		stubApi(splitBooking());
		await openBooking();

		const unlock = () =>
			document.querySelector<HTMLButtonElement>('[data-testid="unlock-other-points"]')!;
		unlock().click();
		await settle();
		expect(unlock().getAttribute('aria-pressed')).toBe('true');
		expect(line(1).dataset.lineState).toBe('receivable');

		const trigger = document.querySelector<HTMLElement>('[data-testid="receiving-point-trigger"]')!;
		trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
		await settle();
		const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
			o.textContent?.includes(MED.name)
		)!;
		option.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }));
		option.click();
		await settle();
		await new Promise((resolve) => setTimeout(resolve, 0));
		await settle();

		expect(localStorage.getItem('stock-donations:receiving-point:SH001')).toBe(MED.id);
		expect(unlock().getAttribute('aria-pressed')).toBe('false');
		expect(line(0).dataset.lineState).toBe('other_point');
		expect(line(1).dataset.lineState).toBe('receivable');
	});

	it('records only the gyms line and sends point_id + line_nos (AC-5)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		localStorage.setItem('stock-donations:receiving-point:SH001', GYM.id);
		const fetchMock = stubApi(splitBooking());
		await openBooking();

		expect(line(0).dataset.lineState).toBe('receivable');
		expect(line(1).dataset.lineState).toBe('other_point');
		expect(
			document.querySelector('[data-testid="scan-line-1-other-point"]')?.textContent
		).toContain('ส่งที่ ห้องพยาบาล');
		expect(document.querySelector('[data-testid="scan-line-1-point"]')?.textContent).toContain(
			'ห้องพยาบาล'
		);
		expect(buttonIn(line(1), 'ผ่านการตรวจสอบแล้ว')).toBeUndefined();

		buttonIn(line(0), 'ผ่านการตรวจสอบแล้ว').click();
		await settle();
		expect(submit().disabled).toBe(false);
		submit().click();
		await settle();
		await new Promise((resolve) => setTimeout(resolve, 0));

		const sent = postBody(fetchMock)!;
		expect(sent.url).toBe('/api/back-office/donations/DN-206');
		expect(sent.body).toMatchObject({
			status: 'received',
			expected_rev: '3-abc',
			point_id: GYM.id,
			line_nos: [0]
		});
		expect(sent.body.items).toHaveLength(2);
		// FR-MP-20: shelved at the line's own point unless staff change it.
		expect(sent.body.items[0].lot).toMatchObject({ storage_point_id: GYM.id });
		expect(sent.body.items[1]).toEqual({ item_id: 'item:paracetamol', qty: '10', unit: 'pack' });
	});

	it('unlocks another points line and shelves it at the chosen point (AC-10)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		localStorage.setItem('stock-donations:receiving-point:SH001', GYM.id);
		const fetchMock = stubApi(splitBooking());
		await openBooking();

		document.querySelector<HTMLButtonElement>('[data-testid="unlock-other-points"]')!.click();
		await settle();
		expect(line(1).dataset.lineState).toBe('receivable');
		buttonIn(line(1), 'ผ่านการตรวจสอบแล้ว').click();
		await settle();
		submit().click();
		await settle();
		await new Promise((resolve) => setTimeout(resolve, 0));

		const sent = postBody(fetchMock)!;
		expect(sent.body).toMatchObject({ point_id: GYM.id, line_nos: [1] });
		expect(sent.body.items[1].lot).toMatchObject({ storage_point_id: GYM.id });
	});

	it('shows a recorded line as received at its point, and offers ปิดใบ (FR-MP-19, FR-MP-26)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		stubApi(
			splitBooking({
				point_receipts: [
					{
						point_id: GYM.id,
						line_nos: [0],
						received_at: '2026-10-28T09:12:00+07:00',
						received_by: 'a'
					}
				]
			})
		);
		await openBooking();

		expect(line(0).dataset.lineState).toBe('recorded');
		expect(document.querySelector('[data-testid="scan-line-0-recorded"]')?.textContent).toContain(
			'รับแล้วที่ โรงยิม'
		);
		expect(document.querySelector('[data-testid="close-donation-button"]')).not.toBeNull();
		// A started booking is closed, not rejected (FR-MP-17a).
		expect(buttonIn(document.body, 'ปฏิเสธคำขอ')).toBeUndefined();
	});

	it('closes the booking through the close route after confirming (FR-MP-26, FR-MP-27)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		storagePointList.current = [GYM, MED];
		const fetchMock = stubApi(
			splitBooking({
				point_receipts: [
					{
						point_id: GYM.id,
						line_nos: [0],
						received_at: '2026-10-28T09:12:00+07:00',
						received_by: 'a'
					}
				]
			}),
			{ success: true, donation: { status: 'received' } }
		);
		await openBooking();

		document.querySelector<HTMLButtonElement>('[data-testid="close-donation-button"]')!.click();
		await settle();
		const dialog = document.querySelector('[data-testid="close-donation-dialog"]')!;
		expect(dialog.textContent).toContain('paracetamol');
		document.querySelector<HTMLButtonElement>('[data-testid="close-donation-confirm"]')!.click();
		await settle();
		await new Promise((resolve) => setTimeout(resolve, 0));

		const sent = postBody(fetchMock)!;
		expect(sent.url).toBe('/api/back-office/donations/DN-206/close');
		expect(sent.body).toEqual({ expected_rev: '3-abc' });
		expect(toastMock.success).toHaveBeenCalledWith(expect.stringContaining('ปิดใบ DN-206 แล้ว'));
	});

	describe('the page a booking belongs to (CR-274 FR-8, D-2)', () => {
		it('turns an m6 booking away on the donation page, pointing to the central warehouse page', async () => {
			stubApi({ booking_ref: 'DN-206', status: 'verifying', channel: 'm6', items: [] });
			await openBooking();
			expect(toastMock.error).toHaveBeenCalledWith(expect.stringContaining('สิ่งของจากคลังกลาง'));
			expect(document.querySelector('[data-testid="close-m6-empty-button"]')).toBeNull();
		});

		it('turns any other booking away on the central warehouse page', async () => {
			stubApi({ booking_ref: 'DN-206', status: 'verifying', channel: 'walk_in', items: [] });
			await openBooking('m6');
			expect(toastMock.error).toHaveBeenCalledWith(expect.stringContaining('"บริจาค"'));
		});

		it('has no walk-in button on the central warehouse page', async () => {
			vi.stubGlobal('fetch', vi.fn());
			instance = mount(ScanStation, { target: document.body, props: { channel: 'm6' } });
			await settle();
			expect(buttonIn(document.body, 'รับบริจาคหน้าเคาน์เตอร์')).toBeUndefined();
		});

		it('speaks of the M6 request code, not a donor booking, on the central warehouse page', async () => {
			vi.stubGlobal('fetch', vi.fn());
			instance = mount(ScanStation, {
				target: document.body,
				props: { channel: 'm6', onClose: () => {} }
			});
			await settle();
			const body = document.body.textContent ?? '';
			expect(body).toContain('กลับไปรายการสิ่งของจากคลังกลาง');
			expect(body).toContain('เลขคำขอเบิก');
			expect(body).not.toContain('ผู้บริจาค');
			expect(document.querySelector<HTMLInputElement>('#scan-booking-ref')?.placeholder).toBe(
				'หรือกรอกเลขคำขอเบิก'
			);
		});
	});

	describe('an m6 (central warehouse) booking — D19 / D20', () => {
		const m6Booking = (extra: Record<string, unknown> = {}) => ({
			rev: '3-abc',
			booking_ref: 'DN-206',
			shelter_code: 'SH001',
			status: 'verifying',
			channel: 'm6',
			m6: {
				request_code: 'WD-0007',
				source_warehouse_code: 'WH-A',
				source_warehouse_name: 'คลังกลาง A',
				confirmed_at: null,
				confirm_error: null
			},
			donor: { name: 'คลังกลาง M6 · คลังกลาง A', phone: null },
			items: [{ item_id: 'item:water', qty: '24', unit: 'bottle' }],
			...extra
		});

		it('offers no reject, but a close "ไม่ได้รับของ" while nothing is recorded', async () => {
			stubApi(m6Booking());
			await openBooking('m6');

			expect(document.body.textContent).toContain('คลังกลาง M6 · คลังกลาง A');
			expect(buttonIn(document.body, 'ปฏิเสธคำขอ')).toBeUndefined();
			expect(document.querySelector('[data-testid="close-m6-empty-button"]')).not.toBeNull();
		});

		it('closes through the close route only after the confirm dialog', async () => {
			const fetchMock = stubApi(m6Booking(), { success: true, donation: { status: 'received' } });
			await openBooking('m6');

			document.querySelector<HTMLButtonElement>('[data-testid="close-m6-empty-button"]')!.click();
			await settle();
			const dialog = document.querySelector('[data-testid="close-m6-empty-dialog"]')!;
			expect(dialog.textContent).toContain('ยืนยันว่าไม่ได้รับของจากคลังกลาง M6');
			expect(dialog.textContent).toContain('ระบบจะแจ้ง M6 ว่าไม่ได้รับของ');
			// Opening the dialog sends nothing.
			expect(postBody(fetchMock)).toBeNull();

			document.querySelector<HTMLButtonElement>('[data-testid="close-m6-empty-confirm"]')!.click();
			await settle();
			await new Promise((resolve) => setTimeout(resolve, 0));

			const sent = postBody(fetchMock)!;
			expect(sent.url).toBe('/api/back-office/donations/DN-206/close');
			expect(sent.body).toEqual({ expected_rev: '3-abc' });
			expect(toastMock.success).toHaveBeenCalledWith(
				expect.stringContaining('แจ้ง M6 ว่าไม่ได้รับของ')
			);
		});

		it('a donor booking with no receipt gets no ไม่ได้รับของ close', async () => {
			stubApi(splitBooking());
			await openBooking('m6');
			expect(document.querySelector('[data-testid="close-m6-empty-button"]')).toBeNull();
		});
	});

	it('offers no ปิดใบ before any point recorded (FR-MP-28)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] } };
		stubApi(splitBooking());
		await openBooking();
		expect(document.querySelector('[data-testid="close-donation-button"]')).toBeNull();
		expect(buttonIn(document.body, 'ปฏิเสธคำขอ')).toBeDefined();
	});

	it('receives the rest with point_id null once no point is left (FR-MP-18b, AC-23)', async () => {
		shelterDoc.current = { common_areas: { sub_storage: [{ ...STORE3, types: ['general'] }] } };
		storagePointList.current = [STORE3];
		stubApi(
			splitBooking({
				point_receipts: [
					{
						point_id: GYM.id,
						line_nos: [0],
						received_at: '2026-10-28T09:12:00+07:00',
						received_by: 'a'
					}
				]
			})
		);
		await openBooking();

		expect(document.querySelector('[data-testid="receiving-point"]')).toBeNull();
		expect(
			document.querySelector('[data-testid="no-drop-off-point-banner"]')?.textContent
		).toContain('ศูนย์ไม่มีจุดรับบริจาคแล้ว รับรายการที่เหลือเข้าสถานที่จัดเก็บที่เลือก');
		expect(line(1).dataset.lineState).toBe('receivable');

		buttonIn(line(1), 'ผ่านการตรวจสอบแล้ว').click();
		await settle();
		// The storage location is staff's pick here (FR-MP-20 has no point to start from).
		expect(submit().disabled).toBe(true);
	});

	it('reads no "no point left" while the shelter doc is still loading', async () => {
		shelterDoc.ready = false;
		stubApi(
			splitBooking({
				point_receipts: [
					{
						point_id: GYM.id,
						line_nos: [0],
						received_at: '2026-10-28T09:12:00+07:00',
						received_by: 'a'
					}
				]
			})
		);
		await openBooking();

		expect(document.querySelector('[data-testid="no-drop-off-point-banner"]')).toBeNull();
		expect(submit().disabled).toBe(true);
	});

	it('sends point_id null with the remaining lines (FR-MP-18b)', async () => {
		// A shelter with no storage point at all receives into the main store.
		const fetchMock = stubApi(
			splitBooking({
				point_receipts: [
					{
						point_id: GYM.id,
						line_nos: [0],
						received_at: '2026-10-28T09:12:00+07:00',
						received_by: 'a'
					}
				]
			})
		);
		await openBooking();

		buttonIn(line(1), 'ผ่านการตรวจสอบแล้ว').click();
		await settle();
		submit().click();
		await settle();
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(postBody(fetchMock)!.body).toMatchObject({ point_id: null, line_nos: [1] });
	});

	it('keeps the whole-booking flow without point fields (FR-MP-24)', async () => {
		const fetchMock = stubApi(
			splitBooking({
				items: [{ item_id: 'item:water', qty: '24', unit: 'bottle' }]
			})
		);
		await openBooking();

		expect(document.querySelector('[data-testid="receiving-point"]')).toBeNull();
		buttonIn(line(0), 'ผ่านการตรวจสอบแล้ว').click();
		await settle();
		submit().click();
		await settle();
		await new Promise((resolve) => setTimeout(resolve, 0));

		const sent = postBody(fetchMock)!;
		expect(sent.body).not.toHaveProperty('point_id');
		expect(sent.body).not.toHaveProperty('line_nos');
	});

	it.each([
		{ lots: [{ item_id: 'item:water', lot_no: 'L1' }], says: 'ลงคลังแล้ว' },
		{ lots: [], says: 'ไม่มีของเข้าคลัง' }
	])(
		'tells staff whether goods went in when the booking closed under them (AC-22): $says',
		async ({ lots, says }) => {
			shelterDoc.current = {
				common_areas: { sub_storage: [dropOffPoint(GYM), dropOffPoint(MED)] }
			};
			storagePointList.current = [GYM, MED];
			localStorage.setItem('stock-donations:receiving-point:SH001', MED.id);
			stubApi(splitBooking(), {
				success: false,
				error_code: 'DONATION_CLOSED',
				error: 'closed',
				lots
			});
			await openBooking();

			buttonIn(line(1), 'ผ่านการตรวจสอบแล้ว').click();
			await settle();
			submit().click();
			await settle();
			await new Promise((resolve) => setTimeout(resolve, 0));

			expect(toastMock.error).toHaveBeenCalledWith(
				expect.stringContaining('ถูกปิดไปก่อนบันทึกเสร็จ'),
				expect.objectContaining({ description: expect.stringContaining(says) })
			);
		}
	);
});

describe('scan-station vehicle plate (CR-209 FR-3b, AC-8)', () => {
	const booking = (logistics: Record<string, unknown>) => ({
		success: true,
		donation: {
			booking_ref: 'DN-000010',
			shelter_code: 'SH001',
			status: 'verifying',
			donor: { name: 'ผู้บริจาค', phone: '0812345678', email: null },
			items: [{ item_id: 'item:rice', qty: '5', unit: 'kg' }],
			logistics
		}
	});

	async function open(logistics: Record<string, unknown>) {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue({ ok: true, json: async () => booking(logistics) })
		);
		instance = mount(ScanStation, { target: document.body, props: { initialQuery: 'DN-000010' } });
		await settle();
		await new Promise((resolve) => setTimeout(resolve, 0));
		await settle();
	}

	it('shows the plate next to the vehicle on a v10 booking that has one', async () => {
		await open({ delivery_method: 'self_dropoff', vehicle: 'car', vehicle_plate: 'กข 1234' });
		expect(document.body.textContent).toContain('ทะเบียน กข 1234');
	});

	it('shows no plate line on a booking without one (doc from before v10)', async () => {
		await open({ delivery_method: 'self_dropoff', vehicle: 'car' });
		expect(document.body.textContent).toContain('วิธีส่ง / ยานพาหนะ');
		expect(document.body.textContent).not.toContain('ทะเบียน ');
	});
});

describe('scan-station whole quantity for count units (#805)', () => {
	const qtyBox = (idx: number) => document.getElementById(`item-qty-${idx}`) as HTMLInputElement;
	const qtyError = (idx: number) =>
		document.querySelector(`[data-testid="scan-line-${idx}-qty-error"]`);
	const walkinQty = () => document.querySelector<HTMLInputElement>('[id^="walkin-qty-"]')!;
	const walkinError = () => document.querySelector('[data-testid="walkin-qty-error"]');
	const pick = async (which: 'bottle' | 'kg') => {
		document
			.querySelector<HTMLButtonElement>(
				`[data-testid$="-pick-${which}"][data-testid^="walkin-item-"]`
			)!
			.click();
		await settle();
	};

	describe('receive against a booking', () => {
		const open = async (unit: string) => {
			const fetchMock = stubApi(
				splitBooking({ items: [{ item_id: 'item:water', qty: '24', unit }] })
			);
			await openBooking();
			buttonIn(line(0), 'ผ่านการตรวจสอบแล้ว').click();
			await settle();
			return fetchMock;
		};

		it('shows the error live and disables submit for 1.5 bottles', async () => {
			const fetchMock = await open('bottle');
			expect(qtyBox(0).getAttribute('inputmode')).toBe('numeric');
			expect(qtyBox(0).getAttribute('step')).toBe('1');
			expect(submit().disabled).toBe(false);

			await type('item-qty-0', '1.5');

			expect(qtyError(0)?.textContent?.trim()).toBe(WHOLE_QTY_MESSAGE);
			expect(qtyBox(0).getAttribute('aria-invalid')).toBe('true');
			expect(qtyBox(0).getAttribute('aria-describedby')).toBe(qtyError(0)!.id);
			expect(submit().disabled).toBe(true);
			submit().click();
			await settle();
			expect(postBody(fetchMock)).toBeNull();

			await type('item-qty-0', '2');
			expect(qtyError(0)).toBeNull();
			expect(qtyBox(0).getAttribute('aria-invalid')).toBeNull();
			expect(submit().disabled).toBe(false);
			submit().click();
			await settle();
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(postBody(fetchMock)!.body.items[0]).toMatchObject({ qty: '2', unit: 'bottle' });
		});

		it('accepts 1.5 kg and keeps decimal input', async () => {
			const fetchMock = await open('kg');
			expect(qtyBox(0).getAttribute('inputmode')).toBe('decimal');
			expect(qtyBox(0).getAttribute('step')).toBe('any');

			await type('item-qty-0', '1.5');

			expect(qtyError(0)).toBeNull();
			expect(submit().disabled).toBe(false);
			submit().click();
			await settle();
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(postBody(fetchMock)!.body.items[0]).toMatchObject({ qty: '1.5', unit: 'kg' });
		});
	});

	describe('walk-in', () => {
		const fillDonor = async () => {
			await type('donor-name-input', 'สมชาย');
			await type('donor-phone-input', '0891234567');
		};

		it('shows the error and disables save for 1.5 bottles, then accepts 2', async () => {
			const fetchMock = vi.fn();
			vi.stubGlobal('fetch', fetchMock);
			await render();
			await fillDonor();
			await pick('bottle');
			expect(walkinQty().getAttribute('inputmode')).toBe('numeric');
			expect(walkinQty().getAttribute('step')).toBe('1');

			await type(walkinQty().id, '1.5');

			expect(walkinError()?.textContent?.trim()).toBe(WHOLE_QTY_MESSAGE);
			expect(walkinQty().getAttribute('aria-invalid')).toBe('true');
			expect(walkinQty().getAttribute('aria-describedby')).toBe(walkinError()!.id);
			expect(save().disabled).toBe(true);
			save().click();
			await settle();
			expect(fetchMock).not.toHaveBeenCalled();

			await type(walkinQty().id, '2');
			expect(walkinError()).toBeNull();
			expect(save().disabled).toBe(false);
		});

		it('accepts 1.5 kg', async () => {
			vi.stubGlobal('fetch', vi.fn());
			await render();
			await pick('kg');
			expect(walkinQty().getAttribute('inputmode')).toBe('decimal');
			expect(walkinQty().getAttribute('step')).toBe('any');

			await type(walkinQty().id, '1.5');

			expect(walkinError()).toBeNull();
			expect(save().disabled).toBe(false);
		});
	});
});
