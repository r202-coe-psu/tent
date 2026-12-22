// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import MyAccessNotice from './my-access-notice.svelte';

const query = vi.hoisted(() => ({
	state: {
		data: undefined as unknown,
		isError: false,
		isFetching: false,
		refetch: vi.fn()
	}
}));
vi.mock('../application/queries', () => ({ useMyAccessNotice: () => query.state }));

let component: ReturnType<typeof mount> | null = null;
function render(state: Partial<typeof query.state>) {
	query.state = { data: undefined, isError: false, isFetching: false, refetch: vi.fn(), ...state };
	component = mount(MyAccessNotice, { target: document.body });
	flushSync();
	return document.querySelector<HTMLElement>('[data-notice]')!;
}

afterEach(() => {
	if (component) unmount(component);
	component = null;
	document.body.innerHTML = '';
	langState.current = 'th';
});

describe('MyAccessNotice (#1077)', () => {
	it('says nothing about why while the answer is on its way', () => {
		const box = render({});
		expect(box.dataset.notice).toBe('loading');
		expect(box.getAttribute('aria-busy')).toBe('true');
		expect(box.textContent).toContain('กำลังตรวจสอบสิทธิ์ใช้งานของคุณ');
		expect(box.textContent).not.toContain('ยังไม่ได้รับสิทธิ์');
	});

	it('does not claim the account never had access when the answer fails, and offers a retry', () => {
		const box = render({ isError: true });
		expect(box.dataset.notice).toBe('error');
		expect(box.textContent).toContain('ตรวจสอบสิทธิ์ใช้งานของคุณไม่สำเร็จ');
		expect(box.textContent).not.toContain('ยังไม่ได้รับสิทธิ์');
		box.querySelector('button')!.click();
		expect(query.state.refetch).toHaveBeenCalledOnce();
	});

	it('says the access expired once the answer arrives', () => {
		const box = render({
			data: {
				kind: 'ended',
				shelter_code: 'SH001',
				shelter_name: 'ศูนย์ทดสอบ',
				role: 'SH001:registration_staff',
				reason: 'expired',
				ended_at: '2026-12-09T15:48:13.697Z'
			}
		});
		expect(box.dataset.notice).toBe('ended');
		expect(box.textContent).toContain('สิทธิ์ใช้งานระบบของคุณหมดอายุแล้ว');
		// The role label leaves out the shelter code: the sentence names the shelter already.
		expect(box.textContent).toContain('สิทธิ์ตำแหน่งเจ้าหน้าที่ลงทะเบียน ที่ศูนย์ทดสอบ');
		expect(box.textContent).not.toContain('(SH001)');
		expect(box.querySelector('button')).toBeNull();
	});

	it('says the account has no access yet only when the answer says so', () => {
		const box = render({ data: { kind: 'none' } });
		expect(box.dataset.notice).toBe('none');
		expect(box.textContent).toContain('บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งานในศูนย์ใด');
	});

	it('follows the language picked on the portal', () => {
		langState.current = 'en';
		const box = render({ isError: true });
		expect(box.textContent).toContain('Could not check your access');
		expect(box.querySelector('button')!.textContent).toContain('Try again');
	});
});
