<script lang="ts">
	/**
	 * Folder tabs of the volunteer profile on a wide screen (>=641px), styled like the evacuee
	 * profile: six equal columns, the active tab merges into the tinted panel below it. On a phone
	 * the page shows the topic list instead, so this stays hidden there.
	 */
	import type { Component } from 'svelte';
	import {
		PROFILE_TAB_STYLE,
		profileTabButtonStyle,
		profileTabIconStyle
	} from '$lib/features/people';
	import type { ProfileSectionKey } from '../domain/volunteer-profile-summary';

	type ProfileTabStyleKey = keyof typeof PROFILE_TAB_STYLE;

	let {
		tabs,
		active,
		onSelect
	}: {
		tabs: {
			key: ProfileSectionKey;
			label: string;
			short: string;
			icon: Component<{ class?: string }>;
			style: ProfileTabStyleKey;
		}[];
		active: ProfileSectionKey;
		onSelect: (key: ProfileSectionKey) => void;
	} = $props();

	const idOf = (key: ProfileSectionKey) => `volunteer-profile-tab-${key}`;
	const panelOf = (key: ProfileSectionKey) => `volunteer-profile-panel-${key}`;

	function onKeydown(event: KeyboardEvent, index: number) {
		const last = tabs.length - 1;
		const next =
			event.key === 'ArrowRight'
				? (index + 1) % tabs.length
				: event.key === 'ArrowLeft'
					? (index - 1 + tabs.length) % tabs.length
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? last
							: null;
		if (next === null) return;
		event.preventDefault();
		const key = tabs[next]!.key;
		onSelect(key);
		document.getElementById(idOf(key))?.focus();
	}
</script>

<div
	role="tablist"
	aria-label="หัวข้อโปรไฟล์อาสาสมัคร"
	style="grid-template-columns: repeat({tabs.length}, minmax(0, 1fr))"
	class="hidden min-w-0 items-stretch gap-2 min-[641px]:grid min-[641px]:@max-[1200px]:gap-1"
>
	{#each tabs as tab, index (tab.key)}
		{@const selected = tab.key === active}
		<button
			type="button"
			role="tab"
			id={idOf(tab.key)}
			aria-label={tab.label}
			aria-selected={selected}
			aria-controls={selected ? panelOf(tab.key) : undefined}
			tabindex={selected ? 0 : -1}
			style={profileTabButtonStyle(tab.style, selected)}
			onclick={() => onSelect(tab.key)}
			onkeydown={(event) => onKeydown(event, index)}
			class="relative z-[1] -mb-px flex min-h-16 min-w-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-t-xl border px-3 py-2.5 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none min-[641px]:@max-[1200px]:min-h-14 min-[641px]:@max-[1200px]:gap-2 min-[641px]:@max-[1200px]:px-2.5 min-[641px]:@max-[1200px]:py-2 min-[641px]:@max-[1200px]:whitespace-nowrap min-[641px]:@max-[860px]:flex-col min-[641px]:@max-[860px]:justify-center min-[641px]:@max-[860px]:gap-1 min-[641px]:@max-[860px]:px-1 min-[641px]:@max-[860px]:text-center min-[641px]:@max-[860px]:text-xs"
		>
			<span
				style={profileTabIconStyle(tab.style, selected)}
				class="flex size-9 shrink-0 items-center justify-center rounded-[10px] min-[641px]:@max-[1200px]:size-[30px] min-[641px]:@max-[1200px]:rounded-lg"
			>
				<tab.icon class="size-5 min-[641px]:@max-[1200px]:size-4" />
			</span>
			<span
				class="min-w-0 flex-1 truncate py-0.5 leading-normal min-[641px]:@max-[860px]:max-w-full min-[641px]:@max-[860px]:flex-none"
			>
				<span class="min-[641px]:@max-[1200px]:hidden">{tab.label}</span>
				<span class="hidden min-[641px]:@max-[1200px]:inline">{tab.short}</span>
			</span>
		</button>
	{/each}
</div>
