<script lang="ts">
	/**
	 * Status chip of the volunteer profile (#1743): border, icon and words together, so a status
	 * never relies on its colour. The tone picks the icon unless the status has a clearer one.
	 */
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleMinus from '@lucide/svelte/icons/circle-minus';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Clock from '@lucide/svelte/icons/clock';
	import type { Component } from 'svelte';
	import type { ClassValue } from 'svelte/elements';
	import { PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE } from '$lib/features/people';
	import type { BadgeTone } from '../domain/volunteer-profile-summary';

	let {
		tone,
		label,
		icon,
		class: className
	}: {
		tone: BadgeTone;
		label: string;
		icon?: Component<{ class?: string }>;
		class?: ClassValue;
	} = $props();

	const STYLE = {
		success: PROFILE_CHIP_TONE.green,
		info: PROFILE_CHIP_TONE.sky,
		warning: PROFILE_CHIP_TONE.amber,
		danger: PROFILE_CHIP_TONE.red,
		neutral: PROFILE_CHIP_TONE.slate
	} as const;
	const ICON = {
		success: CircleCheck,
		info: CalendarClock,
		warning: Clock,
		danger: CircleX,
		neutral: CircleMinus
	} as const;

	const Icon = $derived(icon ?? ICON[tone]);
</script>

<span class={[PROFILE_CHIP_CLASS, STYLE[tone], className]}>
	<Icon class="size-3.5 shrink-0" />
	{label}
</span>
