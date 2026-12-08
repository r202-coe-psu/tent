// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { CallBannerPrefill } from '$lib/features/kiosk-banners';
import Page from './+page.svelte';

type PanelProps = { onCallBanner?: (prefill: CallBannerPrefill) => void };
type DialogProps = {
	prefill: CallBannerPrefill | null;
	onconfirm: (choice: { groupId: string; screen: string; prefill: CallBannerPrefill }) => void;
};

const seen = vi.hoisted(() => ({
	panel: null as PanelProps | null,
	dialog: null as DialogProps | null
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/stores/shelter.svelte', () => ({ shelterStore: { selectedShelterCode: 'SH001' } }));
vi.mock('$lib/features/distribution', () => ({
	MealCoveragePanel: (_anchor: unknown, props: PanelProps) => {
		seen.panel = props;
	}
}));
vi.mock('$lib/features/kiosk-banners', () => ({
	KioskBannerCallDialog: (_anchor: unknown, props: DialogProps) => {
		seen.dialog = props;
	}
}));

const { goto } = await import('$app/navigation');

const prefill: CallBannerPrefill = {
	title: 'เรียกพบเจ้าหน้าที่',
	template: { heading: 'เรียกพบเจ้าหน้าที่', body: 'ขอเชิญผู้มีรายชื่อ\nสมชาย ใ****' },
	start_at: '2026-12-08T09:30',
	end_at: '2026-12-08T23:59'
};

let instance: ReturnType<typeof mount> | null = null;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	seen.panel = null;
	seen.dialog = null;
	vi.mocked(goto).mockClear();
});

describe('food overview call banner', () => {
	it('opens the banner form for the picked group and screen, the names riding in history state', () => {
		instance = mount(Page, { target: document.body });
		flushSync();

		seen.panel?.onCallBanner?.(prefill);
		flushSync();
		const dialog = seen.dialog as DialogProps;
		expect(dialog.prefill).toEqual(prefill);
		// The dialog hands back the prefill it was given, as the real one does.
		dialog.onconfirm({ groupId: 'kiosk_banner_group:G1', screen: 'tv', prefill: dialog.prefill! });

		expect(goto).toHaveBeenCalledTimes(1);
		const [url, opts] = vi.mocked(goto).mock.calls[0];
		expect(url).toBe('/back-office/kiosks/banners/new?group=kiosk_banner_group%3AG1&screen=tv');
		expect(String(url)).not.toContain('สมชาย');
		// history.pushState structured-clones the state: a Svelte proxy would throw here.
		expect(structuredClone(opts?.state)).toEqual({ bannerPrefill: prefill });
	});
});
