<script lang="ts">
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import type { DispatchMode } from '../domain/referral.schema';
	import { useIntegrationStatus } from '../application/m5-queries';
	import M5GateAlert from './m5-gate-alert.svelte';
	import { referralCreatePath } from './referral.ui-helpers';

	const statusQuery = useIntegrationStatus();
	const gateState = $derived(statusQuery.data?.m5.state);
	const gateDown = $derived(!!gateState && gateState !== 'ready');

	// FR-2 / D-5: M5 is picked first while OneData is up; staff may switch to tracking. When it is
	// down tracking is picked instead — M5 stays open for drafts only (D-5b).
	let picked = $state<DispatchMode | null>(null);
	const channel = $derived<DispatchMode>(picked ?? (gateDown ? 'tracking' : 'm5'));

	const options: { value: DispatchMode; title: string; caption: string; desc: string }[] = [
		{
			value: 'm5',
			title: 'ส่งผ่านระบบส่งต่อผู้ป่วย',
			caption: 'OneData M5',
			desc: 'เลือกผู้ป่วยหลายคนเป็น 1 ชุด สธ. พิจารณา แล้วโรงพยาบาลปลายทางรับเรื่องผ่านระบบ สถานะอัปเดตเอง'
		},
		{
			value: 'tracking',
			title: 'บันทึกติดตาม (ประสานโรงพยาบาลเอง)',
			caption: 'ทางสำรอง',
			desc: 'ใช้เมื่อระบบส่งต่อผู้ป่วยไม่พร้อม หรือเจ้าหน้าที่ประสานโรงพยาบาลเอง บันทึกภายในศูนย์ ไม่ส่งข้อมูลออกนอกระบบ'
		}
	];
</script>

<div class="space-y-4">
	{#if gateState && gateState !== 'ready'}
		<M5GateAlert
			state={gateState}
			checking={statusQuery.isFetching}
			onRetry={() => statusQuery.refetch()}
		/>
	{/if}

	<fieldset class="space-y-3">
		<legend class="mb-2 text-sm font-semibold text-foreground">เลือกช่องทางส่งผู้ป่วย</legend>
		{#each options as option (option.value)}
			{@const checked = channel === option.value}
			<label
				class="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border-2 bg-card p-4 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-slate-900 has-focus-visible:ring-offset-2
				{checked ? 'border-primary bg-primary/5' : 'border-border/70 hover:border-border'}"
			>
				<input
					type="radio"
					name="dispatch_mode"
					value={option.value}
					{checked}
					onchange={() => (picked = option.value)}
					class="mt-1 h-4 w-4 accent-primary"
				/>
				<span class="min-w-0 flex-1 space-y-1">
					<span class="flex flex-wrap items-center gap-2">
						<span class="font-bold text-foreground">{option.title}</span>
						<Badge variant="outline" class="text-xs font-medium">{option.caption}</Badge>
						{#if option.value === 'm5' && gateDown}
							<Badge class="bg-amber-100 text-xs font-semibold text-amber-900"
								>ส่งไม่ได้ตอนนี้ — บันทึกร่างได้</Badge
							>
						{/if}
					</span>
					<span class="block text-sm text-muted-foreground">{option.desc}</span>
				</span>
			</label>
		{/each}
	</fieldset>

	<div class="flex justify-end">
		<a
			href={referralCreatePath({ task: 'hospital', channel })}
			class={buttonVariants({ class: 'h-11 gap-2 font-semibold' })}
		>
			ถัดไป
			<ArrowRight class="h-4 w-4" aria-hidden="true" />
		</a>
	</div>
</div>
