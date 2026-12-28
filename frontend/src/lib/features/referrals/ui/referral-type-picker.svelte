<script lang="ts">
	import { useIntegrationStatus } from '../application/m5-queries';
	import { referralCreateOptionPath, type ReferralCreateOption } from './referral.ui-helpers';

	let {
		options,
		selected
	}: { options: ReferralCreateOption[]; selected: ReferralCreateOption | null } = $props();

	const statusQuery = useIntegrationStatus();
	const gateState = $derived(statusQuery.data?.m5.state);
	const gateDown = $derived(!!gateState && gateState !== 'ready');

	/** One card per option; M5 first (D-5). Picking a card opens its form right below. */
	const cards: Record<
		ReferralCreateOption,
		{ title: string; caption: string; desc: string; tone: string; active: string }
	> = {
		m5: {
			title: 'ส่งผ่านระบบส่งต่อผู้ป่วย',
			caption: 'OneData M5',
			desc: 'ส่งผู้ป่วยไปโรงพยาบาลเป็นชุด สธ. พิจารณา แล้วโรงพยาบาลปลายทางรับเรื่องผ่านระบบ',
			tone: 'text-indigo-700',
			active: 'border-indigo-500 bg-indigo-50/60'
		},
		tracking: {
			title: 'บันทึกติดตามการส่งผู้ป่วย',
			caption: 'Medical',
			desc: 'ใช้เมื่อส่งผ่านระบบไม่ได้และประสานโรงพยาบาลเอง บันทึกภายในศูนย์ ไม่ส่งข้อมูลออกนอกระบบ',
			tone: 'text-red-700',
			active: 'border-red-500 bg-red-50/60'
		},
		transfer: {
			title: 'ย้ายไปศูนย์อื่น',
			caption: 'Capacity',
			desc: 'ย้ายผู้เข้าพักไปศูนย์พักพิงอื่นเมื่อศูนย์เต็ม ศูนย์ปลายทางต้องตอบรับก่อนย้าย',
			tone: 'text-purple-700',
			active: 'border-purple-500 bg-purple-50/60'
		}
	};

	const focusRing =
		'focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none';
</script>

<div class="space-y-3">
	<h2 class="text-sm font-semibold text-foreground">
		เลือกประเภทการส่งต่อ <span class="text-red-600" aria-hidden="true">*</span>
	</h2>
	<nav
		aria-label="เลือกประเภทการส่งต่อ"
		class="grid grid-cols-1 gap-3 {options.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}"
	>
		{#each options as option (option)}
			{@const card = cards[option]}
			{@const isActive = selected === option}
			<a
				href={referralCreateOptionPath(option)}
				data-sveltekit-noscroll
				data-sveltekit-replacestate
				aria-current={isActive ? 'page' : undefined}
				class="flex min-h-11 flex-col gap-1 rounded-xl border-2 p-4 shadow-xs transition-colors {focusRing}
				{isActive ? card.active : 'border-border/70 bg-card hover:border-border hover:bg-muted/30'}"
			>
				<span class="flex items-start justify-between gap-2">
					<span class="font-bold {card.tone}">{card.title}</span>
					<span class="shrink-0 text-xs font-semibold text-muted-foreground uppercase"
						>{card.caption}</span
					>
				</span>
				<span class="text-xs text-muted-foreground">{card.desc}</span>
				{#if option === 'm5' && gateDown}
					<span
						class="mt-1 w-fit rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
						>ส่งไม่ได้ตอนนี้ — บันทึกร่างได้</span
					>
				{/if}
			</a>
		{/each}
	</nav>
</div>
