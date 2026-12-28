// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import type { ProfileTabId } from './evacuee-profile-tabs';
import EvacueeProfileTabNav from './evacuee-profile-tab-nav.svelte';
import type { ProfileMenuMeta } from './evacuee-profile-tab-style';

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	flushSync();
	await tick();
	flushSync();
}

async function renderNav(props: {
	tabs: ProfileTabId[];
	active: ProfileTabId;
	mobileMenuOpen?: boolean;
	menuMeta?: ProfileMenuMeta;
	onSelect?: (id: ProfileTabId) => void;
}) {
	langState.current = 'th';
	instance = mount(EvacueeProfileTabNav, {
		target: document.body,
		props: { mobileMenuOpen: false, onSelect: () => {}, ...props }
	});
	await settle();
}

const tabButtons = () => [...document.body.querySelectorAll<HTMLElement>('[role="tab"]')];
const tabNames = () => tabButtons().map((el) => el.getAttribute('aria-label'));

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	langState.current = 'th';
});

describe('EvacueeProfileTabNav', () => {
	it('renders one tab per id with its Thai label and marks only the active one selected', async () => {
		await renderNav({ tabs: ['general', 'health', 'consent'], active: 'health' });

		expect(tabNames()).toEqual(['ข้อมูลทั่วไป', 'ข้อมูลสุขภาพ', 'ความยินยอม']);
		expect(tabButtons().map((el) => el.getAttribute('aria-selected'))).toEqual([
			'false',
			'true',
			'false'
		]);
	});

	it('points aria-controls only at the mounted panel of the active tab', async () => {
		await renderNav({ tabs: ['general', 'health', 'consent'], active: 'health' });

		expect(tabButtons().map((el) => el.getAttribute('aria-controls'))).toEqual([
			null,
			'evacuee-profile-panel-health',
			null
		]);
	});

	it('keeps a short label next to the full one for the narrow tablet layout', async () => {
		await renderNav({ tabs: ['family'], active: 'family' });

		const tab = tabButtons()[0]!;
		expect(tab.querySelector('.tl-full')?.textContent).toBe('ข้อมูลครัวเรือน');
		expect(tab.querySelector('.tl-short')?.textContent).toBe('ครัวเรือน');
	});

	it('uses one equal-width grid column per visible tab', async () => {
		await renderNav({ tabs: ['general', 'health', 'consent'], active: 'general' });

		const list = document.body.querySelector<HTMLElement>('[role="tablist"]')!;
		expect(list.style.getPropertyValue('--tab-cols').trim()).toBe('3');
	});

	it('draws the bar as pinned when the page is already scrolled past it on mount', async () => {
		const rect = vi
			.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
			.mockImplementation(function (this: HTMLElement) {
				return new DOMRect(0, this.dataset.testid === 'profile-tab-bar' ? 64 : -200, 0, 0);
			});
		try {
			await renderNav({ tabs: ['general', 'health'], active: 'general' });
			const bar = document.body.querySelector<HTMLElement>('[data-testid="profile-tab-bar"]')!;
			expect(bar.className).toContain('shadow-sm');
		} finally {
			rect.mockRestore();
		}
	});

	it('moves selection with the arrow keys (roving tabindex)', async () => {
		const onSelect = vi.fn();
		await renderNav({ tabs: ['general', 'health', 'consent'], active: 'general', onSelect });

		expect(tabButtons().map((el) => el.tabIndex)).toEqual([0, -1, -1]);
		tabButtons()[0]!.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
		);

		expect(onSelect).toHaveBeenCalledWith('health');
	});

	it('turns the pinned tabs into whole cards once the bar is stuck, and back', async () => {
		await renderNav({ tabs: ['general', 'health'], active: 'general' });
		const bar = document.body.querySelector<HTMLElement>('[data-testid="profile-tab-bar"]')!;
		const marker = bar.previousElementSibling as HTMLElement;
		const markerRect = vi.spyOn(marker, 'getBoundingClientRect');
		vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 64, 0, 0));

		expect(bar.classList.contains('sticky')).toBe(true);
		markerRect.mockReturnValue(new DOMRect(0, -100, 0, 0));
		window.dispatchEvent(new Event('scroll'));
		await settle();
		expect(tabButtons()[0]!.classList.contains('rounded-xl')).toBe(true);

		markerRect.mockReturnValue(new DOMRect(0, 64, 0, 0));
		window.dispatchEvent(new Event('scroll'));
		await settle();
		expect(tabButtons()[0]!.classList.contains('rounded-t-xl')).toBe(true);
	});

	it('does not render a tab that is not in the visible list', async () => {
		await renderNav({ tabs: ['general', 'food'], active: 'general' });

		expect(tabNames()).not.toContain('บันทึกเหตุการณ์');
	});

	it('reports the clicked tab id', async () => {
		const onSelect = vi.fn();
		await renderNav({ tabs: ['general', 'family'], active: 'general', onSelect });

		tabButtons()[1]!.click();

		expect(onSelect).toHaveBeenCalledWith('family');
	});

	it('shows the mobile settings-style menu only while mobileMenuOpen is true', async () => {
		await renderNav({
			tabs: ['general', 'family'],
			active: 'general',
			mobileMenuOpen: true
		});
		const items = [...document.body.querySelectorAll<HTMLElement>('[data-profile-menu-item]')];
		expect(items.map((el) => el.dataset.profileMenuItem)).toEqual(['general', 'family']);
		// Design MobileMenu sub-lines: short topic list, not the long panel description.
		expect(items[0]!.textContent).toContain('ส่วนบุคคล · โซน · การส่งต่อ');
		expect(items[1]!.textContent).toContain('ผู้ติดต่อฉุกเฉิน');
		expect(items[1]!.textContent).not.toContain('หัวหน้าครัวเรือน');

		unmount(instance!);
		instance = null;
		document.body.innerHTML = '';
		await renderNav({ tabs: ['general', 'family'], active: 'general', mobileMenuOpen: false });
		expect(document.body.querySelectorAll('[data-profile-menu-item]')).toHaveLength(0);
	});

	it('shows a badge chip and a data-driven sub-line on menu rows when the view supplies them', async () => {
		await renderNav({
			tabs: ['health', 'family'],
			active: 'health',
			mobileMenuOpen: true,
			menuMeta: {
				health: { badge: { label: 'แพ้ 1', tone: 'amber' } },
				family: { sub: 'สมาชิก 4 คน · ผู้ติดต่อฉุกเฉิน' }
			}
		});
		const items = [...document.body.querySelectorAll<HTMLElement>('[data-profile-menu-item]')];
		expect(items[0]!.querySelector('[data-menu-badge]')?.textContent?.trim()).toBe('แพ้ 1');
		expect(items[1]!.textContent).toContain('สมาชิก 4 คน · ผู้ติดต่อฉุกเฉิน');
		expect(items[1]!.querySelector('[data-menu-badge]')).toBeNull();
	});

	it('draws the design menu group: one rounded bordered list, solid colour tiles, a chevron per row', async () => {
		await renderNav({ tabs: ['general', 'health'], active: 'general', mobileMenuOpen: true });
		const nav = document.body.querySelector('nav')!;
		expect(nav.querySelectorAll('ul')).toHaveLength(1);
		const tile = nav.querySelector<HTMLElement>(
			'[data-profile-menu-item="general"] [data-menu-tile]'
		)!;
		expect(tile.classList.contains('bg-tab-sky')).toBe(true);
		expect(nav.querySelectorAll('[data-menu-chevron]')).toHaveLength(2);
	});
});
