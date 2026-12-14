<script lang="ts">
	import type { Component } from 'svelte';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import XCircle from '@lucide/svelte/icons/x-circle';
	import CircleHelp from '@lucide/svelte/icons/circle-help';
	import * as Select from '$lib/components/ui/select';
	import { cn } from '$lib/utils/shadcn';
	import {
		RECIPE_VERDICTS,
		type RecipeRecommendation,
		type RecipeRecommendations,
		type RecipeVerdict
	} from '../domain/menu-recommendation';

	interface Props {
		recommendations: RecipeRecommendations;
		/** The chosen recipe id, or `''` for none. */
		value: string;
		onSelect: (recipeId: string) => void;
		id?: string;
		class?: string;
	}

	let { recommendations, value, onSelect, id, class: className }: Props = $props();

	const VERDICTS: Record<RecipeVerdict, { label: string; icon: Component; class: string }> = {
		cookable: { label: 'ทำได้ครบ', icon: CheckCircle2, class: 'text-emerald-700' },
		partial: { label: 'ทำได้บางส่วน', icon: AlertCircle, class: 'text-amber-700' },
		blocked: { label: 'วัตถุดิบไม่พอ', icon: XCircle, class: 'text-red-700' },
		unassessable: { label: 'ตรวจสอบสต็อกไม่ได้', icon: CircleHelp, class: 'text-slate-600' }
	};

	const target = $derived(recommendations.target);

	const groups = $derived(
		RECIPE_VERDICTS.map((verdict) => ({
			verdict,
			items: recommendations.ranked.filter((rec) => rec.verdict === verdict)
		})).filter((group) => group.items.length > 0)
	);

	const cookableCount = $derived(
		recommendations.ranked.filter((rec) => rec.verdict === 'cookable').length
	);

	const selectedLabel = $derived(
		recommendations.ranked.find((rec) => rec.recipe._id === value)?.recipe.label
	);

	function groupLabel(verdict: RecipeVerdict): string {
		return verdict === 'cookable' && target > 0
			? `${VERDICTS[verdict].label} ${target} จาน`
			: VERDICTS[verdict].label;
	}

	function note(rec: RecipeRecommendation): string {
		switch (rec.verdict) {
			case 'cookable':
				return `ได้สูงสุด ${rec.maxPortions} จาน`;
			case 'partial':
				return `ได้ ${rec.maxPortions}/${target} จาน · ติดที่ ${rec.limiting.itemName}`;
			case 'blocked':
				return `ขาด ${rec.shortCount} รายการ`;
			case 'unassessable':
				return 'สูตรอ้างอิงวัตถุดิบ/หน่วยที่ไม่รู้จัก';
		}
	}
</script>

<div class={cn('space-y-1.5', className)}>
	<Select.Root type="single" {value} onValueChange={onSelect}>
		<Select.Trigger
			{id}
			class="h-11 w-full text-sm data-[size=default]:h-11 md:h-12 md:data-[size=default]:h-12"
		>
			{#if selectedLabel}
				<span class="truncate">{selectedLabel}</span>
			{:else}
				<span class="text-muted-foreground">-- เลือกสูตรอาหาร (BOM) --</span>
			{/if}
		</Select.Trigger>
		<Select.Content viewportClass="max-h-[28rem]">
			{#each groups as group, i (group.verdict)}
				{@const verdict = VERDICTS[group.verdict]}
				{#if i > 0}
					<Select.Separator />
				{/if}
				<Select.Group>
					<Select.GroupHeading
						class="flex items-center gap-1.5 text-xs font-semibold {verdict.class}"
					>
						<verdict.icon class="h-3.5 w-3.5" />
						{groupLabel(group.verdict)}
					</Select.GroupHeading>
					{#each group.items as rec (rec.recipe._id)}
						<Select.Item value={rec.recipe._id} label={rec.recipe.label}>
							<span class="flex min-w-0 flex-col">
								<span class="truncate text-sm">{rec.recipe.label}</span>
								<span class="truncate text-xs text-muted-foreground tabular-nums">{note(rec)}</span>
							</span>
						</Select.Item>
					{/each}
				</Select.Group>
			{/each}
		</Select.Content>
	</Select.Root>

	{#if target > 0}
		<p class="text-xs text-muted-foreground tabular-nums">
			{#if cookableCount > 0}
				แนะนำ: <span class="font-semibold text-emerald-700">{cookableCount} เมนู</span>ทำได้ครบ {target}
				จานจากสต็อกปัจจุบัน
			{:else}
				ยังไม่มีเมนูที่สต็อกพอทำครบ {target} จาน
			{/if}
		</p>
	{/if}
</div>
