<script lang="ts">
	/**
	 * One topic row of the mobile volunteer profile, laid out like the evacuee profile's mobile
	 * menu: a solid colour tile with a white icon, then title, subtitle and a small status chip in
	 * one column, and a chevron. The chip sits under the text, not beside it, so the text keeps the
	 * full width of a phone. The chip's data has three states — loading (skeleton), failed (message) and
	 * ready — so a row never shows a count it does not have yet.
	 */
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { Component } from 'svelte';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { TAB_TONE_CLASS, type TabTone } from '$lib/components/folder-tabs';
	import { PROFILE_CHIP_TONE } from '$lib/features/people';
	import type { SectionBadge } from '../domain/volunteer-profile-summary';

	let {
		href,
		icon: Icon,
		tone,
		title,
		subtitle,
		state,
		onclick
	}: {
		/** The profile with this topic open, already resolved. */
		href: string;
		icon: Component<{ class?: string }>;
		/** Topic colour of the tile (same tokens as the evacuee profile menu). */
		tone: TabTone;
		title: string;
		/** What the topic holds. */
		subtitle: string;
		/** The badge's own data: it shows nothing until that data is in. */
		state: { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; badge: SectionBadge | null };
		onclick?: (event: MouseEvent) => void;
	} = $props();

	const CHIP_TONE = {
		success: PROFILE_CHIP_TONE.green,
		info: PROFILE_CHIP_TONE.sky,
		warning: PROFILE_CHIP_TONE.amber,
		danger: PROFILE_CHIP_TONE.red,
		neutral: PROFILE_CHIP_TONE.slate
	} as const;
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -- the caller resolves it -->
<a
	{href}
	data-sveltekit-noscroll
	{onclick}
	class="box-border flex min-h-14 w-full items-center gap-3 bg-white px-3.5 py-3 text-left text-[#0F172A] hover:bg-[#F8FAFC] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:bg-[#F8FAFC]"
>
	<span
		class="flex size-8 shrink-0 items-center justify-center rounded-lg {TAB_TONE_CLASS[tone].solid}"
	>
		<Icon class="size-[18px]" />
	</span>
	<span class="flex min-w-0 flex-1 flex-col">
		<span class="text-base font-semibold break-words text-[#0F172A]">{title}</span>
		{#if state.kind === 'error'}
			<span class="text-sm text-destructive">โหลดข้อมูลไม่สำเร็จ แตะเพื่อดูรายละเอียด</span>
		{:else}
			<span class="text-sm text-[#64748B]">{subtitle}</span>
		{/if}
		{#if state.kind === 'loading'}
			<Skeleton class="mt-1.5 h-5 w-14 rounded-full" />
		{/if}
		{#if state.kind === 'ready' && state.badge}
			<span
				class={[
					'mt-1.5 inline-flex max-w-full items-center gap-1 self-start rounded-full px-2 text-xs leading-5 font-medium',
					CHIP_TONE[state.badge.tone]
				]}>{state.badge.label}</span
			>
		{/if}
	</span>
	<ChevronRight class="size-[18px] shrink-0 text-[#94A3B8]" aria-hidden="true" />
</a>
