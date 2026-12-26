// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import SystemOverviewPage from './system-overview-page.svelte';

type Props = Record<string, unknown>;

const mocks = vi.hoisted(() => ({
	summaryGetters: [] as (() => Record<string, unknown>)[],
	onFilters: undefined as ((next: Record<string, unknown>) => void) | undefined,
	filters: {} as Record<string, unknown>,
	kindStrip: undefined as Props | undefined,
	phaseStrip: undefined as Props | undefined,
	origin: undefined as Props | undefined,
	sites: undefined as Props | undefined,
	demographics: undefined as Props | undefined,
	failed: false,
	unassigned: 0 as number | null,
	unread: [] as { code: string; name: string }[],
	siteRows: [] as Record<string, unknown>[],
	refetch: vi.fn()
}));

const idleQuery = {
	data: undefined,
	get isError() {
		return mocks.failed;
	},
	isPending: false,
	isFetching: false,
	isPlaceholderData: false,
	refetch: mocks.refetch
};

vi.mock('../application/queries', () => ({
	// Tag each result with the filters it was requested with, so the strips can be asserted on.
	useOverviewSummary: (get: () => Record<string, unknown>) => {
		mocks.summaryGetters.push(get);
		return {
			get data() {
				return {
					requested_with: get(),
					unassigned_members: mocks.unassigned,
					unread_shelters: mocks.unread
				};
			},
			isError: false,
			isPending: false,
			isFetching: false,
			refetch: mocks.refetch
		};
	},
	useOverviewSites: () => ({
		...idleQuery,
		get data() {
			return mocks.failed ? undefined : { sites: mocks.siteRows };
		},
		get isError() {
			return mocks.failed;
		}
	}),
	useOverviewOrigin: () => idleQuery,
	useOverviewDemographics: () => idleQuery
}));
vi.mock('./overview-filter-bar.svelte', () => ({
	default: (_anchor: unknown, props: { filters: Record<string, unknown>; onChange: never }) => {
		mocks.onFilters = props.onChange;
		Object.defineProperty(mocks, 'filters', { get: () => props.filters, configurable: true });
	}
}));
vi.mock('./overview-site-kind-strip.svelte', () => ({
	default: (_anchor: unknown, props: Props) => {
		mocks.kindStrip = props;
	}
}));
vi.mock('./overview-phase-strip.svelte', () => ({
	default: (_anchor: unknown, props: Props) => {
		mocks.phaseStrip = props;
	}
}));
vi.mock('./overview-sites-section.svelte', () => ({
	default: (_anchor: unknown, props: Props) => {
		mocks.sites = props;
	}
}));
vi.mock('./overview-origin-section.svelte', () => ({
	default: (_anchor: unknown, props: Props) => {
		mocks.origin = props;
	}
}));
vi.mock('./overview-demographics-section.svelte', () => ({
	default: (_anchor: unknown, props: Props) => {
		mocks.demographics = props;
	}
}));

const requestedWith = (props: Props | undefined) =>
	(props?.summary as { requested_with: Record<string, unknown> }).requested_with;

let instance: ReturnType<typeof mount> | null = null;

beforeEach(() => {
	mocks.summaryGetters.length = 0;
	mocks.kindStrip = undefined;
	mocks.phaseStrip = undefined;
	mocks.failed = false;
	mocks.unassigned = 0;
	mocks.unread = [];
	mocks.siteRows = [];
	mocks.refetch.mockClear();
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
}

describe('system-overview-page site-kind cards (CR-266 FR-14 / D-4)', () => {
	it('requests the summary twice: once filtered, once with no filters at all', async () => {
		await render();
		expect(mocks.summaryGetters).toHaveLength(2);
		const unfiltered = mocks.summaryGetters.filter((get) => Object.keys(get()).length === 0);
		expect(unfiltered).toHaveLength(1);
	});

	it('does not change the site-kind cards when a filter is applied', async () => {
		await render();
		expect(requestedWith(mocks.kindStrip)).toEqual({});

		mocks.onFilters?.({ ...mocks.filters, external: 'only', site_kind: undefined });
		await tick();
		flushSync();

		// Cards stay fleet-wide…
		expect(requestedWith(mocks.kindStrip)).toEqual({});
		// …while the phase strip follows the filter.
		expect(requestedWith(mocks.phaseStrip)).toMatchObject({ external: 'only' });
	});
});

describe('system-overview-page failed reads (#1741)', () => {
	const alertText = () => document.querySelector('[data-slot="alert"]')?.textContent ?? '';

	it('shows no alert when every read succeeded', async () => {
		await render();
		expect(alertText()).toBe('');
	});

	it('alerts and marks each section whose read failed', async () => {
		mocks.failed = true;
		await render();
		expect(alertText()).toContain('ไม่สามารถโหลดข้อมูลภาพรวมได้');
		for (const section of [mocks.sites, mocks.origin, mocks.demographics]) {
			expect(section?.failed).toBe(true);
		}
	});

	it('alerts when only the unassigned count is unknown', async () => {
		mocks.unassigned = null;
		await render();
		expect(alertText()).toContain('ไม่สามารถโหลดข้อมูลภาพรวมได้');
	});

	const shelters = (count: number) =>
		Array.from({ length: count }, (_, i) => ({ code: `SH00${i + 1}`, name: `ศูนย์ ${i + 1}` }));

	it('names the shelter that could not be read', async () => {
		mocks.unread = shelters(1);
		await render();
		expect(alertText()).toContain('ศูนย์ 1 (SH001)');
		expect(alertText()).not.toContain('และอีก');
	});

	it('names three shelters at most and counts the rest', async () => {
		mocks.unread = shelters(5);
		await render();
		expect(alertText()).toContain('ศูนย์ 3 (SH003) และอีก 2 แห่ง');
		expect(alertText()).not.toContain('SH004');
	});

	it('names a shelter whose check-ins and check-outs could not be read', async () => {
		mocks.siteRows = [
			{ shelter_code: 'SH001', name: 'ศูนย์ 1', present: 5, checkin: 0 },
			{ shelter_code: 'SH002', name: 'ศูนย์ 2', present: 5, checkin: null }
		];
		await render();
		expect(alertText()).toContain('อ่านยอดเข้า–ออกไม่ได้: ศูนย์ 2 (SH002)');
		expect(alertText()).not.toContain('ศูนย์ 1');
		expect(alertText()).not.toContain('ไม่สามารถโหลดข้อมูลภาพรวมได้');
	});

	it('reads everything again on retry, also when no read was an error', async () => {
		mocks.unassigned = null;
		await render();
		const button = document.querySelector<HTMLButtonElement>('[data-slot="alert"] button');
		expect(button?.textContent?.trim()).toBe('ลองใหม่');
		button?.click();
		expect(mocks.refetch).toHaveBeenCalledTimes(5);
	});
});
