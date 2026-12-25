// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import User from '@lucide/svelte/icons/user';
import FolderTabs from './folder-tabs.svelte';
import { folderTabClass, type FolderTab } from './folder-tabs';

let instance: ReturnType<typeof mount> | null = null;

const tab = (id: string, extra: Partial<FolderTab> = {}): FolderTab => ({
	id,
	domId: `tab-${id}`,
	panelId: `panel-${id}`,
	label: `Label ${id}`,
	short: id,
	icon: User,
	tone: 'sky',
	...extra
});

function render(tabs: FolderTab[], active: string, onSelect: (id: string) => void = () => {}) {
	instance = mount(FolderTabs, {
		target: document.body,
		props: { tabs, active, ariaLabel: 'Sections', onSelect }
	});
}

const button = (id: string) => document.getElementById(`tab-${id}`)!;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('FolderTabs', () => {
	it('reads the status out after the tab name and marks only that tab', () => {
		render([tab('a', { status: { kind: 'dirty', label: 'unsaved' } }), tab('b')], 'a');

		expect(button('a').getAttribute('aria-label')).toBe('Label a unsaved');
		expect(button('b').getAttribute('aria-label')).toBe('Label b');
		expect(document.querySelectorAll('[data-testid^="tab-dirty-"]')).toHaveLength(1);
	});

	it('shows a record count only on a tab that has one, a zero included', () => {
		render([tab('a', { count: 0 }), tab('b')], 'a');

		expect(button('a').querySelector('[data-tab-count]')?.textContent?.trim()).toBe('0');
		expect(button('b').querySelector('[data-tab-count]')).toBeNull();
	});

	it.each([
		['ArrowLeft', 'a', 'c'],
		['ArrowRight', 'c', 'a'],
		['Home', 'b', 'a'],
		['End', 'a', 'c']
	])('%s on tab %s selects and focuses tab %s', async (key, from, to) => {
		const onSelect = vi.fn();
		render([tab('a'), tab('b'), tab('c')], from, onSelect);

		button(from).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

		expect(onSelect).toHaveBeenCalledExactlyOnceWith(to);
		await vi.waitFor(() => expect(document.activeElement).toBe(button(to)));
	});

	it('joins the active tab to its panel, and closes its bottom edge when detached', () => {
		expect(folderTabClass('sky', true)).toContain('border-b-tab-sky-tint');
		expect(folderTabClass('sky', true, true)).toContain('border-b-tab-sky-border');
		expect(folderTabClass('sky', false)).toContain('border-b-0');
		expect(folderTabClass('sky', false, true)).not.toContain('border-b-0');
	});

	it('gives a wrapped tab a bottom edge in its own colour', () => {
		expect(folderTabClass('sky', true)).toContain('@max-[400px]:border-b-tab-sky-border');
		expect(folderTabClass('sky', false)).toContain('@max-[400px]:border-b-slate-200');
	});
});
