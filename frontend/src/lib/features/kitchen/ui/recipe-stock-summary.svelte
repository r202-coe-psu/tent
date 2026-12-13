<script lang="ts">
	import type { Component } from 'svelte';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import CircleHelp from '@lucide/svelte/icons/circle-help';
	import type { RecipeRecommendation, RecipeVerdict } from '../domain/menu-recommendation';

	interface Props {
		recommendation: RecipeRecommendation;
		/** The portions the batch is planned for. */
		target: number;
	}

	let { recommendation, target }: Props = $props();

	const TONES: Record<RecipeVerdict, { icon: Component; class: string }> = {
		cookable: { icon: CheckCircle2, class: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
		partial: { icon: AlertCircle, class: 'border-amber-200 bg-amber-50 text-amber-900' },
		blocked: { icon: AlertCircle, class: 'border-red-200 bg-red-50 text-red-900' },
		unassessable: { icon: CircleHelp, class: 'border-slate-200 bg-slate-100 text-slate-700' }
	};

	const tone = $derived(TONES[recommendation.verdict]);

	const message = $derived.by(() => {
		switch (recommendation.verdict) {
			case 'cookable':
				return target > 0
					? `สต็อกพอทำครบ ${target} จาน · ทำได้สูงสุด ${recommendation.maxPortions} จาน`
					: `สต็อกพอทำได้สูงสุด ${recommendation.maxPortions} จาน`;
			case 'partial':
				return `สต็อกพอทำ ${recommendation.maxPortions} จาน · ลดจำนวนจาน หรือเบิกเพิ่ม${recommendation.limiting.itemName}ได้`;
			case 'blocked':
				return `สต็อกยังไม่พอทำแม้แต่ 1 จาน · ขาด ${recommendation.shortCount} รายการ เบิกเพิ่มวัตถุดิบที่ขาดได้`;
			case 'unassessable':
				return 'ตรวจสอบสต็อกไม่ได้ · สูตรอ้างอิงวัตถุดิบหรือหน่วยที่ระบบไม่รู้จัก ควรแก้ข้อมูลสูตร';
		}
	});
</script>

<p class="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs font-medium {tone.class}">
	<tone.icon class="mt-0.5 h-3.5 w-3.5 shrink-0" />
	<span>{message}</span>
</p>
