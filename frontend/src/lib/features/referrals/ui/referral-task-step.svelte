<script lang="ts">
	import Ambulance from '@lucide/svelte/icons/ambulance';
	import ArrowRightLeft from '@lucide/svelte/icons/arrow-right-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { Component } from 'svelte';
	import { referralCreatePath, type ReferralCreateTask } from './referral.ui-helpers';

	let { tasks }: { tasks: ReferralCreateTask[] } = $props();

	/** CR-274 §1: two ways in, named for the user's task. */
	const cards: Record<
		ReferralCreateTask,
		{ title: string; desc: string; icon: Component; accent: string }
	> = {
		hospital: {
			title: 'ส่งผู้ป่วยไปโรงพยาบาล',
			desc: 'ส่งผู้ป่วยฉุกเฉินไปโรงพยาบาล ผ่านระบบส่งต่อผู้ป่วย หรือบันทึกติดตามเมื่อประสานโรงพยาบาลเอง',
			icon: Ambulance,
			accent: 'text-red-700'
		},
		transfer: {
			title: 'ย้ายไปศูนย์อื่น',
			desc: 'ย้ายผู้เข้าพักไปศูนย์พักพิงอื่นเมื่อศูนย์เต็ม ศูนย์ปลายทางต้องตอบรับก่อนย้าย',
			icon: ArrowRightLeft,
			accent: 'text-purple-700'
		}
	};

	const focusRing =
		'focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none';
</script>

<nav aria-label="เลือกงานส่งต่อ" class="grid grid-cols-1 gap-4 md:grid-cols-2">
	{#each tasks as task (task)}
		{@const card = cards[task]}
		{@const Icon = card.icon}
		<a
			href={referralCreatePath({ task })}
			class="flex min-h-11 items-start gap-4 rounded-xl border-2 border-border/70 bg-card p-5 shadow-xs transition-colors hover:border-primary/60 hover:bg-muted/30 {focusRing}"
		>
			<Icon class="mt-0.5 h-7 w-7 shrink-0 {card.accent}" aria-hidden="true" />
			<span class="min-w-0 flex-1 space-y-1">
				<span class="block text-lg font-bold text-foreground">{card.title}</span>
				<span class="block text-sm text-muted-foreground">{card.desc}</span>
			</span>
			<ChevronRight class="mt-1 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
		</a>
	{/each}
</nav>
