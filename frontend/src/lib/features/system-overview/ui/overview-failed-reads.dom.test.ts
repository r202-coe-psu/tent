// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import SystemOverviewPage from './system-overview-page.svelte';

const mocks = vi.hoisted(() => ({
	movement: 3 as number | null,
	demographicsFailed: false
}));

const LOAD_ERROR = 'ไม่สามารถโหลดข้อมูลภาพรวมได้';

vi.mock('../application/queries', () => {
	const settled = { isError: false, isPending: false, isPlaceholderData: false };
	return {
		useOverviewSummary: () => ({ ...settled, data: undefined }),
		useOverviewOrigin: () => ({ ...settled, data: undefined }),
		useOverviewSites: () => ({
			...settled,
			data: {
				total: 1,
				hidden_total: 0,
				offset: 0,
				sites: [
					{
						shelter_code: 'SH001',
						name: 'ศูนย์ 1',
						site_kind: 'evacuation_center',
						operation_status: 'active',
						present: 317,
						forecast: 404,
						checkin: mocks.movement,
						checkout: mocks.movement,
						public_visible: true,
						dashboard_href: '/back-office/overview/evacuees'
					}
				]
			}
		}),
		useOverviewDemographics: () => ({
			...settled,
			isError: mocks.demographicsFailed,
			data: undefined
		})
	};
});
vi.mock('$lib/features/master-data', () => ({
	useMasterData: () => ({ data: { items: [] } }),
	formatMasterLabelByCode: (code: string) => code
}));
vi.mock('./overview-filter-bar.svelte', () => ({ default: () => {} }));

let instance: ReturnType<typeof mount> | null = null;

beforeEach(() => {
	mocks.movement = 3;
	mocks.demographicsFailed = false;
});
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

async function render() {
	instance = mount(SystemOverviewPage, { target: document.body });
	await tick();
	flushSync();
	const cells = [...document.querySelectorAll('tbody tr td')].map((c) => c.textContent?.trim());
	return { cells, alert: document.querySelector('[data-slot="alert"]')?.textContent ?? '' };
}

describe('system overview after a failed read (#1780)', () => {
	it('shows the check-in counts and no alert when every read succeeded', async () => {
		const { cells, alert } = await render();
		expect(cells.slice(3, 9)).toEqual(['317', '404', '—', '—', '3', '3']);
		expect(alert).toBe('');
	});

	it('shows a dash and an alert when the check-ins are unknown, and keeps the other counts', async () => {
		mocks.movement = null;
		const { cells, alert } = await render();
		expect(cells.slice(3, 9)).toEqual(['317', '404', '—', '—', '—', '—']);
		expect(alert).toContain('อ่านยอดเข้า–ออกไม่ได้: ศูนย์ 1 (SH001)');
	});

	it('says the demographics could not be loaded instead of listing age bands as 0', async () => {
		mocks.demographicsFailed = true;
		const { alert } = await render();
		expect(alert).toContain(LOAD_ERROR);
		expect(document.body.textContent).not.toContain('ผู้สูงอายุ');
	});
});
