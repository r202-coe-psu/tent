<script lang="ts">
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

	const VERDICT_LABELS: Record<RecipeVerdict, string> = {
		cookable: 'ทำได้ครบ',
		partial: 'ทำได้บางส่วน',
		blocked: 'วัตถุดิบไม่พอ',
		unassessable: 'ตรวจสอบสต็อกไม่ได้'
	};

	const groups = $derived(
		RECIPE_VERDICTS.map((verdict) => ({
			verdict,
			items: recommendations.ranked.filter((rec) => rec.verdict === verdict)
		})).filter((group) => group.items.length > 0)
	);

	function groupLabel(verdict: RecipeVerdict, target: number): string {
		return verdict === 'cookable' && target > 0
			? `${VERDICT_LABELS[verdict]} ${target} จาน`
			: VERDICT_LABELS[verdict];
	}

	function note(rec: RecipeRecommendation, target: number): string {
		switch (rec.verdict) {
			case 'cookable':
				return `ได้สูงสุด ${rec.maxPortions} จาน`;
			case 'partial':
				return `ได้ ${rec.maxPortions}/${target} จาน · ติดที่ ${rec.limiting.itemName}`;
			case 'blocked':
				return `ขาด ${rec.shortCount} รายการ`;
			case 'unassessable':
				return 'สูตรอ้างอิงวัตถุดิบ/หน่วยที่ระบบไม่รู้จัก';
		}
	}
</script>

<select
	{id}
	{value}
	onchange={(e) => onSelect(e.currentTarget.value)}
	class={cn(
		'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs shadow-sm focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none',
		className
	)}
>
	<option value="">-- เลือกสูตรอาหาร (BOM) --</option>
	{#each groups as group (group.verdict)}
		<optgroup label={groupLabel(group.verdict, recommendations.target)}>
			{#each group.items as rec (rec.recipe._id)}
				<option value={rec.recipe._id}>
					{rec.recipe.label} · {note(rec, recommendations.target)}
				</option>
			{/each}
		</optgroup>
	{/each}
</select>
