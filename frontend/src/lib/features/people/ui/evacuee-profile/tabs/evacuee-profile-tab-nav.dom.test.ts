// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import type { ProfileTabId } from './evacuee-profile-tabs';
import EvacueeProfileTabNav from './evacuee-profile-tab-nav.svelte';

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

	it('keeps a short label next to the full one for the narrow tablet layout', async () => {
		await renderNav({ tabs: ['family'], active: 'family' });

		const tab = tabButtons()[0]!;
		expect(tab.querySelector('.tl-full')?.textContent).toBe('ครอบครัวและผู้ติดต่อ');
		expect(tab.querySelector('.tl-short')?.textContent).toBe('ครอบครัว');
	});

	it('uses one equal-width grid column per visible tab', async () => {
		await renderNav({ tabs: ['general', 'health', 'consent'], active: 'general' });

		const list = document.body.querySelector<HTMLElement>('[role="tablist"]')!;
		expect(list.style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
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
		expect(items[1]!.textContent).toContain('สมาชิกครัวเรือน');

		unmount(instance!);
		instance = null;
		document.body.innerHTML = '';
		await renderNav({ tabs: ['general', 'family'], active: 'general', mobileMenuOpen: false });
		expect(document.body.querySelectorAll('[data-profile-menu-item]')).toHaveLength(0);
	});
});
