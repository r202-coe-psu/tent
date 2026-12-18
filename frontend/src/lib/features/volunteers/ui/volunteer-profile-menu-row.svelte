<script lang="ts">
	/**
	 * One topic row of the mobile volunteer profile: coloured icon box, title, one-line subtitle,
	 * an optional badge and a chevron. The badge slot has three states — loading (skeleton),
	 * failed (chip) and ready — so a row never shows a count it does not have yet.
	 */
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { resolve } from '$app/paths';
	import type { Component } from 'svelte';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import type { SectionBadge } from '../domain/volunteer-profile-summary';

	let {
		volunteerId,
		section,
		icon: Icon,
		title,
		state,
		onnavigate
	}: {
		volunteerId: string;
		/** The `?section=` this row opens. */
		section: string;
		icon: Component<{ class?: string }>;
		title: string;
		state:
			| { kind: 'loading' }
			| { kind: 'error' }
			| { kind: 'ready'; subtitle: string; badge: SectionBadge | null };
		onnavigate?: () => void;
	} = $props();

	const TONE_CLASS = {
		success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
		info: 'border-sky-200 bg-sky-50 text-sky-900',
		warning: 'border-amber-200 bg-amber-50 text-amber-900',
		danger: 'border-red-200 bg-red-50 text-red-900'
	} as const;
</script>

<a
	href={resolve(`/back-office/volunteers/profile/${encodeURIComponent(volunteerId)}`) +
		`?section=${section}`}
	data-sveltekit-noscroll
	onclick={onnavigate}
	class="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none"
>
	<span
		class="grid size-10 shrink-0 place-items-center rounded-xl border border-domain-volunteer-border bg-domain-volunteer-subtle text-domain-volunteer-strong"
	>
		<Icon class="size-5" />
	</span>
	<span class="min-w-0 flex-1">
		<span class="block text-base font-bold whitespace-nowrap text-foreground">{title}</span>
		{#if state.kind === 'loading'}
			<Skeleton class="mt-1.5 h-3.5 w-3/4" />
		{:else if state.kind === 'error'}
			<span class="block text-sm text-destructive">โหลดข้อมูลไม่สำเร็จ แตะเพื่อดูรายละเอียด</span>
		{:else}
			<span class="block text-sm text-muted-foreground">{state.subtitle}</span>
		{/if}
	</span>
	{#if state.kind === 'ready' && state.badge}
		<span
			class="shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap {TONE_CLASS[
				state.badge.tone
			]}"
		>
			{state.badge.label}
		</span>
	{/if}
	<ChevronRight class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
</a>
