<script lang="ts">
	/**
	 * Folder tabs of the volunteer profile on a wide screen (>=641px): the shared row the evacuee
	 * profile uses, merging into the tinted panel below it. The row stays pinned under the
	 * back-office header while the page scrolls; pinned, the tabs turn into whole cards so they do
	 * not look joined to the content passing underneath. On a phone the page shows the topic list
	 * instead, so this stays hidden there.
	 */
	import { onMount, type Component } from 'svelte';
	import FolderTabs from '$lib/components/folder-tabs.svelte';
	import type { FolderTab, TabTone } from '$lib/components/folder-tabs';
	import type { ProfileSectionKey } from '../domain/volunteer-profile-summary';

	let {
		tabs,
		active,
		onSelect
	}: {
		tabs: {
			key: ProfileSectionKey;
			label: string;
			short: string;
			/** Records behind the tab; absent while unknown, so a tab never shows a made-up zero. */
			count?: number;
			icon: Component<{ class?: string }>;
			tone: TabTone;
		}[];
		active: ProfileSectionKey;
		onSelect: (key: ProfileSectionKey) => void;
	} = $props();

	const folderTabs = $derived(
		tabs.map(({ key, ...tab }): FolderTab<ProfileSectionKey> => {
			return {
				...tab,
				id: key,
				domId: `volunteer-profile-tab-${key}`,
				// Only the active panel is mounted.
				panelId: key === active ? `volunteer-profile-panel-${key}` : undefined
			};
		})
	);

	// Pinned once the marker right before the row has scrolled above it.
	let marker = $state<HTMLElement | null>(null);
	let bar = $state<HTMLElement | null>(null);
	let stuck = $state(false);
	function measureStuck() {
		if (!marker || !bar) return;
		stuck = marker.getBoundingClientRect().top < bar.getBoundingClientRect().top - 1;
	}
	// The page may already be scrolled when the row appears, with no scroll event to follow.
	onMount(measureStuck);
</script>

<svelte:window onscroll={measureStuck} onresize={measureStuck} />

<div bind:this={marker} class="min-[641px]:-mt-2" aria-hidden="true"></div>
<div
	bind:this={bar}
	data-testid="volunteer-profile-tab-bar"
	class={[
		'sticky top-[var(--bo-sticky-top)] z-10 hidden min-w-0 bg-[#F8FAFC] pt-2 transition-shadow min-[641px]:block',
		stuck && '-mb-2 border-b border-slate-200 pb-2 shadow-sm'
	]}
>
	<FolderTabs
		tabs={folderTabs}
		{active}
		ariaLabel="หัวข้อโปรไฟล์อาสาสมัคร"
		detached={stuck}
		{onSelect}
	/>
</div>
