// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';

const mocks = vi.hoisted(() => ({
	page: { url: new URL('http://localhost/back-office/overview') },
	shelter: { selectedShelterCode: 'SH001' as string | null },
	shownFor: [] as string[]
}));
vi.mock('$app/state', () => ({ page: mocks.page }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/stores/shelter.svelte', () => ({ shelterStore: mocks.shelter }));
vi.mock('$lib/features/shelter-overview', () => ({
	ShelterOverviewPage: (_anchor: unknown, props: { shelterCode: string }) => {
		mocks.shownFor.push(props.shelterCode);
	}
}));

import Layout from './+layout.svelte';
import Page from './+page.svelte';

let instance: ReturnType<typeof mount> | null = null;

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	mocks.shownFor.length = 0;
	mocks.shelter.selectedShelterCode = 'SH001';
});

function renderTabs(path: string) {
	mocks.page.url = new URL(`http://localhost${path}`);
	instance = mount(Layout, {
		target: document.body,
		props: {
			data: {},
			params: {},
			children: createRawSnippet(() => ({ render: () => '<p>page</p>' }))
		} as never
	});
	flushSync();
	return [...document.querySelectorAll('nav a')];
}

describe('/back-office/overview tabs (CR-267 FR-MCR-68)', () => {
	it('lists the summary first', () => {
		const tabs = renderTabs('/back-office/overview');
		expect(tabs.map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
			['ภาพรวมศูนย์', '/back-office/overview'],
			['ผู้พักพิง', '/back-office/overview/evacuees'],
			['แจกจ่ายอาหาร', '/back-office/overview/food']
		]);
	});

	it.each([
		['/back-office/overview', 'ภาพรวมศูนย์'],
		['/back-office/overview/evacuees', 'ผู้พักพิง'],
		['/back-office/overview/food', 'แจกจ่ายอาหาร']
	])('%s marks only its own tab', (path, label) => {
		const current = renderTabs(path).filter((a) => a.getAttribute('aria-current') === 'page');
		expect(current.map((a) => a.textContent?.trim())).toEqual([label]);
	});

	it('shows the summary of the selected shelter, and waits when none is selected', async () => {
		instance = mount(Page, { target: document.body });
		flushSync();
		expect(mocks.shownFor).toEqual(['SH001']);
		await unmount(instance);

		mocks.shelter.selectedShelterCode = null;
		instance = mount(Page, { target: document.body });
		flushSync();
		expect(mocks.shownFor).toEqual(['SH001']);
		expect(document.body.textContent).toContain('กำลังโหลดข้อมูลศูนย์พักพิง');
	});
});
