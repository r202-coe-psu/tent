// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { CallBannerPrefill } from '../domain/kiosk-banner-call-prefill';
import KioskBannerCallDialog from './kiosk-banner-call-dialog.svelte';

const mocks = vi.hoisted(() => ({
	groups: [] as { _id: string; name: string; device_ids: string[] }[],
	devices: [] as { device_id: string; name: string }[]
}));

vi.mock('../application/kiosk-banner.queries', () => ({
	useKioskBannerGroups: () => ({
		get data() {
			return mocks.groups;
		},
		isPending: false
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

const prefill: CallBannerPrefill = {
	title: 'เรียกพบเจ้าหน้าที่',
	template: { heading: 'เรียกพบเจ้าหน้าที่', body: 'สมชาย ใจดี • สมหญิง รักสงบ' },
	start_at: '2026-12-08T10:00',
	end_at: '2026-12-08T23:59'
};

let instance: ReturnType<typeof mount> | null = null;
let onconfirm: Mock<(choice: unknown) => void>;

function render(props: { prefill?: CallBannerPrefill | null } = {}) {
	instance = mount(KioskBannerCallDialog, {
		target: document.body,
		props: {
			open: true,
			shelterCode: 'SH001',
			prefill: 'prefill' in props ? props.prefill! : prefill,
			onconfirm
		}
	});
	flushSync();
}

const body = () => document.body.textContent ?? '';
const radio = (label: string) =>
	[...document.body.querySelectorAll<HTMLElement>('[role="radio"]')].find((el) =>
		(el.closest('label')?.textContent ?? el.getAttribute('aria-label') ?? '').includes(label)
	) as HTMLElement;
const confirmButton = () =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		b.textContent?.includes('ไปสร้างแบนเนอร์')
	) as HTMLButtonElement;

function click(el: HTMLElement) {
	el.click();
	flushSync();
}

beforeEach(() => {
	onconfirm = vi.fn();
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
});

describe('KioskBannerCallDialog', () => {
	it('keeps confirm disabled until a group is picked', () => {
		render();

		expect(body()).toContain('โถงทางเข้า');
		expect(body()).toContain('ห้องพยาบาล');
		expect(confirmButton().disabled).toBe(true);

		click(radio('โถงทางเข้า'));

		expect(confirmButton().disabled).toBe(false);
	});

	it('names the devices of the picked group only', () => {
		render();

		click(radio('โถงทางเข้า'));

		expect(body()).toContain('ตู้หน้าประตู');
		expect(body()).toContain('ตู้โรงอาหาร');
		expect(body()).not.toContain('ตู้ที่ไม่อยู่ในกลุ่ม');
	});

	it('warns about a group without devices but still lets it be confirmed', () => {
		render();

		click(radio('ห้องพยาบาล'));

		expect(body()).toContain('กลุ่มนี้ยังไม่มีเครื่อง แบนเนอร์จะยังไม่ขึ้นจอ');
		expect(confirmButton().disabled).toBe(false);
	});

	it('confirms once with the picked group, the compact screen by default and the prefill', () => {
		render();

		click(radio('โถงทางเข้า'));
		click(confirmButton());

		expect(onconfirm).toHaveBeenCalledTimes(1);
		expect(onconfirm).toHaveBeenCalledWith({ groupId: GROUP_A, screen: 'compact', prefill });
	});

	it('confirms with the screen type that was chosen', () => {
		render();

		click(radio('ห้องพยาบาล'));
		click(radio('ตู้ใหญ่'));
		click(confirmButton());

		expect(onconfirm).toHaveBeenCalledWith({ groupId: GROUP_B, screen: 'portrait', prefill });
	});

	it('points to creating a group first when the shelter has none', () => {
		mocks.groups = [];
		render();

		expect(body()).toContain('ยังไม่มีกลุ่มแบนเนอร์ กรุณาสร้างกลุ่มก่อน');
		expect(confirmButton().disabled).toBe(true);
	});
});
