// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { CallBannerCandidate } from '../domain/kiosk-banner-call-prefill';
import KioskBannerCallDialog from './kiosk-banner-call-dialog.svelte';

const mocks = vi.hoisted(() => ({
	groups: [] as { _id: string; name: string; device_ids: string[] }[],
	groupsError: false,
	devices: [] as { device_id: string; name: string }[]
}));

vi.mock('../application/kiosk-banner.queries', () => ({
	useKioskBannerGroups: () => ({
		get data() {
			return mocks.groupsError ? undefined : mocks.groups;
		},
		isPending: false,
		get isError() {
			return mocks.groupsError;
		}
	})
}));
vi.mock('$lib/features/kiosk-devices', () => ({
	useScannerDevices: () => ({
		get data() {
			return mocks.devices;
		},
		isPending: false
	})
}));

const GROUP_A = 'kiosk_banner_group:aaa';
const GROUP_B = 'kiosk_banner_group:bbb';
const INTRO = 'ประจำวันที่ 8 ธ.ค. 2569';
const HEADING = 'ขอเชิญผู้มีรายชื่อต่อไปนี้ติดต่อที่จุดแจกอาหาร';

const candidates: CallBannerCandidate[] = [
	{ id: 'evacuee:A', name: 'สมชาย ใ****' },
	{ id: 'evacuee:B', name: 'สมหญิง ร****' }
];

let instance: ReturnType<typeof mount> | null = null;
let onconfirm: Mock<(choice: unknown) => void>;

function render(
	list: CallBannerCandidate[] = candidates,
	extra: { skipPeopleStep?: boolean } = {}
) {
	instance = mount(KioskBannerCallDialog, {
		target: document.body,
		props: { open: true, shelterCode: 'SH001', candidates: list, onconfirm, ...extra }
	});
	flushSync();
}

const body = () => document.body.textContent ?? '';
const button = (label: string) =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
		(b) => b.textContent?.trim() === label
	) as HTMLButtonElement;
const radio = (label: string) =>
	[...document.body.querySelectorAll<HTMLElement>('[role="radio"]')].find((el) =>
		(el.closest('label')?.textContent ?? '').includes(label)
	) as HTMLElement;
const checkbox = (label: string) =>
	[...document.body.querySelectorAll<HTMLElement>('[role="checkbox"]')].find((el) =>
		(el.closest('label')?.textContent ?? '').includes(label)
	) as HTMLElement;

function click(el: HTMLElement) {
	el.click();
	flushSync();
}

function tickAll() {
	click(checkbox('เลือกทั้งหมด'));
}

function toTarget() {
	click(button('ถัดไป'));
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date('2026-12-08T03:00:00Z'));
	onconfirm = vi.fn();
	mocks.groupsError = false;
	mocks.groups = [
		{ _id: GROUP_A, name: 'โถงทางเข้า', device_ids: ['kiosk-1', 'kiosk-2'] },
		{ _id: GROUP_B, name: 'ห้องพยาบาล', device_ids: [] }
	];
	mocks.devices = [
		{ device_id: 'kiosk-1', name: 'ตู้หน้าประตู' },
		{ device_id: 'kiosk-2', name: 'ตู้โรงอาหาร' },
		{ device_id: 'kiosk-3', name: 'ตู้ที่ไม่อยู่ในกลุ่ม' }
	];
});

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.useRealTimers();
});

describe('KioskBannerCallDialog — step 1, people', () => {
	it('starts with nobody ticked, so the next step waits for a pick', () => {
		render();

		expect(body()).toContain('เลือกทั้งหมด (0/2 คน)');
		expect(button('ถัดไป').disabled).toBe(true);
	});

	it('ticks everyone with select all and shows the body length', () => {
		render();
		tickAll();

		expect(body()).toContain('เลือกทั้งหมด (2/2 คน)');
		expect(body()).toContain(
			`ข้อความ ${`${INTRO}\nสมชาย ใ**** • สมหญิง ร****`.length}/600 ตัวอักษร`
		);
		expect(button('ถัดไป').disabled).toBe(false);
	});

	it('unticks everyone on a second select all', () => {
		render();
		tickAll();
		tickAll();

		expect(body()).toContain('เลือกทั้งหมด (0/2 คน)');
		expect(button('ถัดไป').disabled).toBe(true);
	});

	it('blocks the next step and says why when the names do not fit one banner', () => {
		render(
			Array.from({ length: 45 }, (_, i) => ({
				id: `evacuee:${i}`,
				name: `ชื่อ${String(i).padStart(2, '0')} ใ****`
			}))
		);
		tickAll();

		expect(body()).toContain('รายชื่อยาวเกินแบนเนอร์');
		expect(button('ถัดไป').disabled).toBe(true);
	});

	it('says there is nobody to announce for an empty list', () => {
		render([]);

		expect(body()).toContain('ไม่มีผู้ที่ยังรับอาหารไม่ครบ');
		expect(button('ถัดไป').disabled).toBe(true);
	});
});

describe('KioskBannerCallDialog — skipPeopleStep', () => {
	it('opens on the group step with every candidate listed, and confirms with their names', () => {
		render([candidates[0]], { skipPeopleStep: true });

		expect(body()).not.toContain('เลือกรายชื่อที่จะประกาศ');
		expect(body()).toContain('จุดเรียกพบ');
		expect(button('ย้อนกลับ')).toBeUndefined();

		click(radio('โถงทางเข้า'));
		click(button('ไปสร้างแบนเนอร์'));

		expect(onconfirm).toHaveBeenCalledWith(
			expect.objectContaining({
				groupId: GROUP_A,
				prefill: expect.objectContaining({
					template: { heading: HEADING, body: `${INTRO}\nสมชาย ใ****` }
				})
			})
		);
	});
});

describe('KioskBannerCallDialog — skipPeopleStep edge cases', () => {
	it('names every candidate that the confirm will announce, not just the first', () => {
		render(candidates, { skipPeopleStep: true });

		expect(body()).toContain('สมชาย ใ****');
		expect(body()).toContain('สมหญิง ร****');
	});

	it('says why confirm is blocked when the names do not fit one banner', () => {
		const many = Array.from({ length: 60 }, (_, i) => ({
			id: `evacuee:${i}`,
			name: `ผู้พักพิงลำดับที่ ${i}`
		}));
		render(many, { skipPeopleStep: true });
		click(radio('โถงทางเข้า'));

		expect(body()).toContain('รายชื่อยาวเกินแบนเนอร์');
		expect(button('ไปสร้างแบนเนอร์').disabled).toBe(true);
	});

	it('says there is nobody to announce instead of leaving confirm silently disabled', () => {
		render([], { skipPeopleStep: true });
		click(radio('โถงทางเข้า'));

		expect(body()).toContain('ไม่มีรายชื่อที่จะประกาศ');
		expect(button('ไปสร้างแบนเนอร์').disabled).toBe(true);
	});
});

describe('KioskBannerCallDialog — design variant', () => {
	it('names the person being called in an avatar row and drops the built-in close button', () => {
		render([candidates[0]], { skipPeopleStep: true });

		expect(body()).toContain('ประกาศเรียก');
		expect(body()).toContain('สมชาย ใ****');
		expect(button('ยกเลิก')).toBeDefined();
		expect(button('ไปสร้างแบนเนอร์')).toBeDefined();
		const dialog = document.body.querySelector('[data-slot="dialog-content"]')!;
		expect(dialog.className).toContain('[&>[data-slot=dialog-close]]:hidden');
		// The selector above only hides something if the close button is a direct child carrying it.
		expect(dialog.querySelector(':scope > [data-slot="dialog-close"]')).not.toBeNull();
	});

	it('marks the picked group and screen type with the dark border of the design', () => {
		render([candidates[0]], { skipPeopleStep: true });
		click(radio('โถงทางเข้า'));

		expect(radio('โถงทางเข้า').closest('label')!.className).toContain('border-[#0A2647]');
		expect(radio('ห้องพยาบาล').closest('label')!.className).toContain('border-slate-200');
	});

	it('leaves the two-step dialog of the food overview page as it was', () => {
		render();
		tickAll();
		toTarget();

		expect(body()).not.toContain('ประกาศเรียก');
		expect(radio('โถงทางเข้า').closest('label')!.className).not.toContain('#0A2647');
		expect(button('ย้อนกลับ')).toBeDefined();
	});
});

describe('KioskBannerCallDialog — search', () => {
	function search(text: string) {
		const input = document.body.querySelector<HTMLInputElement>('input[type="search"]')!;
		input.value = text;
		input.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();
	}

	it('narrows the list to names that match', () => {
		render();
		search('สมหญิง');

		expect(body()).toContain('สมหญิง ร****');
		expect(body()).not.toContain('สมชาย ใ****');
	});

	it('select all ticks only the matches and keeps earlier ticks', () => {
		render();
		click(checkbox('สมชาย'));
		search('สมหญิง');
		click(checkbox('เลือกทั้งหมดที่ค้นพบ'));

		expect(body()).toContain('เลือกแล้ว 2 จาก 2 คน');
	});

	it('says nothing matched', () => {
		render();
		search('ไม่มีชื่อนี้');

		expect(body()).toContain('ไม่พบชื่อที่ค้นหา');
	});
});

describe('KioskBannerCallDialog — step 2, group and screen', () => {
	it('keeps confirm disabled until a group is picked', () => {
		render();
		tickAll();
		toTarget();

		expect(body()).toContain('โถงทางเข้า');
		expect(body()).toContain('ห้องพยาบาล');
		expect(button('ไปสร้างแบนเนอร์').disabled).toBe(true);

		click(radio('โถงทางเข้า'));

		expect(button('ไปสร้างแบนเนอร์').disabled).toBe(false);
	});

	it('names the devices of the picked group only', () => {
		render();
		tickAll();
		toTarget();

		click(radio('โถงทางเข้า'));

		expect(body()).toContain('ตู้หน้าประตู');
		expect(body()).toContain('ตู้โรงอาหาร');
		expect(body()).not.toContain('ตู้ที่ไม่อยู่ในกลุ่ม');
	});

	it('warns about a group without devices but still lets it be confirmed', () => {
		render();
		tickAll();
		toTarget();

		click(radio('ห้องพยาบาล'));

		expect(body()).toContain('กลุ่มนี้ยังไม่มีเครื่อง แบนเนอร์จะยังไม่ขึ้นจอ');
		expect(button('ไปสร้างแบนเนอร์').disabled).toBe(false);
	});

	it('points to creating a group first when the shelter has none', () => {
		mocks.groups = [];
		render();
		tickAll();
		toTarget();

		expect(body()).toContain('ยังไม่มีกลุ่มแบนเนอร์ กรุณาสร้างกลุ่มก่อน');
		expect(button('ไปสร้างแบนเนอร์').disabled).toBe(true);
	});

	it('says the groups could not be loaded instead of claiming there are none', () => {
		mocks.groupsError = true;
		render();
		tickAll();
		toTarget();

		expect(body()).toContain('โหลดกลุ่มแบนเนอร์ไม่สำเร็จ');
		expect(body()).not.toContain('ยังไม่มีกลุ่มแบนเนอร์');
		expect(button('ไปสร้างแบนเนอร์').disabled).toBe(true);
	});

	it('goes back to the people with the ticks kept', () => {
		render();
		click(checkbox('สมชาย'));
		toTarget();

		click(button('ย้อนกลับ'));

		expect(body()).toContain('เลือกทั้งหมด (1/2 คน)');
	});
});

describe('KioskBannerCallDialog — confirm', () => {
	it('confirms once with the group, the compact screen by default and the prefill of the ticked names', () => {
		render();
		click(checkbox('สมชาย'));
		toTarget();
		click(radio('โถงทางเข้า'));
		click(button('ไปสร้างแบนเนอร์'));

		expect(onconfirm).toHaveBeenCalledTimes(1);
		expect(onconfirm).toHaveBeenCalledWith({
			groupId: GROUP_A,
			screen: 'compact',
			prefill: {
				title: HEADING,
				template: {
					heading: HEADING,
					body: `${INTRO}\nสมชาย ใ****`
				},
				start_at: '2026-12-08T10:00',
				end_at: '2026-12-08T23:59'
			}
		});
	});

	it('invites people to the meeting point that was typed', () => {
		render();
		click(checkbox('สมชาย'));
		toTarget();
		const point = document.querySelector<HTMLInputElement>('#call-banner-point')!;
		point.value = '  โต๊ะลงทะเบียน  ';
		point.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();
		click(radio('โถงทางเข้า'));
		click(button('ไปสร้างแบนเนอร์'));

		const heading = 'ขอเชิญผู้มีรายชื่อต่อไปนี้ติดต่อที่โต๊ะลงทะเบียน';
		expect(onconfirm).toHaveBeenCalledWith(
			expect.objectContaining({
				prefill: expect.objectContaining({
					title: heading,
					template: { heading, body: `${INTRO}\nสมชาย ใ****` }
				})
			})
		);
	});

	it('blocks confirming while the meeting point is blank', () => {
		render();
		click(checkbox('สมชาย'));
		toTarget();
		click(radio('โถงทางเข้า'));
		const point = document.querySelector<HTMLInputElement>('#call-banner-point')!;
		point.value = '   ';
		point.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();

		expect(body()).toContain('กรุณาระบุจุดเรียกพบ');
		expect(button('ไปสร้างแบนเนอร์').disabled).toBe(true);
	});

	it('confirms with the screen type that was chosen', () => {
		render();
		tickAll();
		toTarget();
		click(radio('ห้องพยาบาล'));
		click(radio('ตู้ใหญ่'));
		click(button('ไปสร้างแบนเนอร์'));

		expect(onconfirm).toHaveBeenCalledWith(
			expect.objectContaining({ groupId: GROUP_B, screen: 'portrait' })
		);
	});
});
