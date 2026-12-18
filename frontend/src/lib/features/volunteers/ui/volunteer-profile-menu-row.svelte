<script lang="ts">
	/**
	 * One topic row of the mobile volunteer profile, laid out like the evacuee profile's mobile
	 * menu: a solid colour tile with a white icon, title + one-line subtitle, a small status chip
	 * and a chevron. The subtitle slot has three states — loading (skeleton), failed (message) and
	 * ready — so a row never shows a count it does not have yet.
	 */
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { Component } from 'svelte';
	import { resolve } from '$app/paths';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { PROFILE_CHIP_TONE } from '$lib/features/people';
	import type { SectionBadge } from '../domain/volunteer-profile-summary';

	let {
		volunteerId,
		section,
		icon: Icon,
		tileColor,
		title,
		state,
		onnavigate
	}: {
		volunteerId: string;
		/** The `?section=` this row opens. */
		section: string;
		icon: Component<{ class?: string }>;
		/** Solid tile colour (same tokens as the evacuee profile menu). */
		tileColor: string;
		title: string;
		state:
			| { kind: 'loading' }
			| { kind: 'error' }
			| { kind: 'ready'; subtitle: string; badge: SectionBadge | null };
		onnavigate?: () => void;
	} = $props();

	const CHIP_TONE = {
		success: PROFILE_CHIP_TONE.green,
		info: PROFILE_CHIP_TONE.sky,
		warning: PROFILE_CHIP_TONE.amber,
		danger: PROFILE_CHIP_TONE.red
	} as const;
</script>

<a
	href={resolve(`/back-office/volunteers/profile/${encodeURIComponent(volunteerId)}`) +
		`?section=${section}`}
	data-sveltekit-noscroll
	onclick={onnavigate}
	class="box-border flex min-h-14 w-full items-center gap-3 bg-white px-3.5 py-2 text-left text-[#0F172A] hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:bg-[#F8FAFC]"
>
	<span
		style="background:{tileColor}"
		class="flex size-8 shrink-0 items-center justify-center rounded-lg text-white"
	>
		<Icon class="size-[18px]" />
	</span>
	<span class="flex min-w-0 flex-1 flex-col">
		<span class="text-base font-semibold whitespace-nowrap text-[#0F172A]">{title}</span>
		{#if state.kind === 'loading'}
			<Skeleton class="mt-1 h-3.5 w-3/4" />
		{:else if state.kind === 'error'}
			<span class="text-sm text-destructive">โหลดข้อมูลไม่สำเร็จ แตะเพื่อดูรายละเอียด</span>
		{:else}
			<span class="text-sm text-[#64748B]">{state.subtitle}</span>
		{/if}
	</span>
	{#if state.kind === 'ready' && state.badge}
		<span
			class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-xs leading-5 font-medium whitespace-nowrap"
			style={CHIP_TONE[state.badge.tone]}>{state.badge.label}</span
		>
	{/if}
	<ChevronRight class="size-[18px] shrink-0 text-[#94A3B8]" aria-hidden="true" />
</a>
