<script lang="ts">
	import type { RecipeRecommendation, RecipeVerdict } from '../domain/menu-recommendation';

	interface Props {
		recommendation: RecipeRecommendation;
		/** The portions the batch is planned for. */
		target: number;
	}

	let { recommendation, target }: Props = $props();

	const TONES: Record<RecipeVerdict, string> = {
		cookable: 'border-emerald-200 bg-emerald-50 text-emerald-900',
		partial: 'border-amber-200 bg-amber-50 text-amber-900',
		blocked: 'border-red-200 bg-red-50 text-red-900',
		unassessable: 'border-slate-300 bg-slate-100 text-slate-700'
	};
</script>

<p class="rounded-lg border px-3 py-2 text-sm tabular-nums {TONES[recommendation.verdict]}">
	{#if recommendation.verdict === 'cookable'}
		วัตถุดิบพอสำหรับ {target} จาน (ได้สูงสุด <b>{recommendation.maxPortions}</b> จาน)
	{:else if recommendation.verdict === 'partial'}
		สต็อกพอทำ <b>{recommendation.maxPortions}</b> จาน · ลดจำนวนจาน หรือเบิกเพิ่ม {recommendation
			.limiting.itemName} ได้
	{:else if recommendation.verdict === 'blocked'}
		วัตถุดิบไม่พอ {recommendation.shortCount} รายการ · ยังสร้างใบเบิกได้ หากมีของกำลังเข้าคลัง
	{:else}
		สูตรนี้อ้างวัตถุดิบหรือหน่วยที่ระบบไม่รู้จัก · ควรแก้ข้อมูลสูตรในฐานสูตร
	{/if}
</p>
