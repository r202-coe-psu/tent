<script lang="ts">
	import type { Component } from 'svelte';
	import Check from '@lucide/svelte/icons/check';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import XCircle from '@lucide/svelte/icons/x-circle';
	import CircleHelp from '@lucide/svelte/icons/circle-help';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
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

	let { recommendations, value, onSelect, id = 'bom-recipe', class: className }: Props = $props();

	const VERDICTS: Record<
		RecipeVerdict,
		{ label: string; icon: Component; text: string; iconClass: string }
	> = {
		cookable: {
			label: 'ทำได้ครบ',
			icon: CheckCircle2,
			text: 'text-emerald-900',
			iconClass: 'text-emerald-600'
		},
		partial: {
			label: 'ทำได้บางส่วน',
			icon: AlertCircle,
			text: 'text-amber-900',
			iconClass: 'text-amber-500'
		},
		blocked: {
			label: 'วัตถุดิบไม่พอ',
			icon: XCircle,
			text: 'text-red-900',
			iconClass: 'text-red-600'
		},
		unassessable: {
			label: 'ตรวจสอบสต็อกไม่ได้',
			icon: CircleHelp,
			text: 'text-slate-500',
			iconClass: 'text-slate-500'
		}
	};

	let open = $state(true);

	const target = $derived(recommendations.target);
	const panelId = $derived(`${id}-options`);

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

	function choose(recipeId: string) {
		open = false;
		onSelect(recipeId);
	}
</script>

<div class={className}>
	<button
		{id}
		type="button"
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-controls={panelId}
		onclick={() => (open = !open)}
		class="flex h-11 w-full items-center justify-between gap-2 rounded-lg border border-input bg-white px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none md:h-12"
	>
		{#if selectedLabel}
			<span class="truncate">{selectedLabel}</span>
		{:else}
			<span class="text-muted-foreground">-- เลือกสูตรอาหาร (BOM) --</span>
		{/if}
		<ChevronDown
			class={cn(
				'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
				open && 'rotate-180'
			)}
		/>
	</button>

	{#if target > 0}
		<p class="mt-1.5 text-xs text-muted-foreground tabular-nums">
			{#if cookableCount > 0}
				แนะนำ: <b class="font-semibold text-emerald-900">{cookableCount} เมนู</b>ทำได้ครบ {target}
				จานจากสต็อกปัจจุบัน
			{:else}
				ยังไม่มีเมนูที่สต็อกพอทำครบ {target} จาน
			{/if}
		</p>
	{/if}

	{#if open}
		<div
			id={panelId}
			role="listbox"
			aria-label="สูตรอาหาร เรียงตามสต็อก"
			tabindex="-1"
			onkeydown={(e) => {
				if (e.key === 'Escape') {
					open = false;
					document.getElementById(id)?.focus();
				}
			}}
			class="mt-1.5 max-h-[28rem] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-md"
		>
			{#each groups as group, i (group.verdict)}
				{@const verdict = VERDICTS[group.verdict]}
				{#if i > 0}
					<div class="mx-0.5 my-1 h-px bg-slate-200"></div>
				{/if}
				<div role="group" aria-label={groupLabel(group.verdict)}>
					<div
						class="flex items-center gap-1.5 px-2 pt-2 pb-1 text-xs font-semibold tracking-wide {verdict.text}"
					>
						<verdict.icon class="h-3.5 w-3.5 shrink-0 {verdict.iconClass}" />
						{groupLabel(group.verdict)}
					</div>
					{#each group.items as rec (rec.recipe._id)}
						{@const selected = rec.recipe._id === value}
						<button
							type="button"
							role="option"
							aria-selected={selected}
							onclick={() => choose(rec.recipe._id)}
							class={cn(
								'flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
								selected && 'bg-slate-100'
							)}
						>
							<span class="min-w-0">
								<span class="block truncate text-sm">{rec.recipe.label}</span>
								<span class="block truncate text-xs text-slate-500 tabular-nums">{note(rec)}</span>
							</span>
							{#if selected}
								<Check class="h-4 w-4 shrink-0" />
							{/if}
						</button>
					{/each}
				</div>
			{/each}
		</div>
	{/if}
</div>
