import Decimal from 'decimal.js';
import {
	itemMasterUnit,
	packagingMultiplier,
	type ItemMaster,
	type PackagingSource,
	type Recipe
} from '$lib/features/catalog';
import { parseQty, persistQty } from '$lib/utils/qty';
import { isPositiveQty } from './count-input';
import { scaleRecipeIngredientQty } from './meal-calc';

/** Best first. The position is the rank the picker sorts and groups by. */
export const RECIPE_VERDICTS = ['cookable', 'partial', 'blocked', 'unassessable'] as const;
export type RecipeVerdict = (typeof RECIPE_VERDICTS)[number];

/** Whether the stock and catalog behind a recommendation have arrived. Only `ready` verdicts are true. */
export type StockCheckState = 'ready' | 'loading' | 'error';

type CatalogItem = PackagingSource & Pick<ItemMaster, 'deactivated' | 'merged_into'>;

/** Quantities are `qty_str` in `uom`, the unit the recipe (or batch row) names. */
export type IngredientLineAssessment =
	| {
			kind: 'ok' | 'short';
			itemId: string;
			needed: string;
			/** Balance as stocked, converted to `uom`. Can be negative. */
			onHand: string;
			shortfall: string;
			uom: string;
	  }
	| { kind: 'unknown_item'; itemId: string; needed: string; uom: string }
	| { kind: 'unknown_uom'; itemId: string; needed: string; uom: string };

type CheckedLine = Extract<IngredientLineAssessment, { kind: 'ok' | 'short' }>;

const isChecked = (line: IngredientLineAssessment): line is CheckedLine =>
	line.kind === 'ok' || line.kind === 'short';

export interface AssessIngredientLineInput {
	itemId: string;
	/** A blank, zero or negative need (a half-typed quantity box) asks for nothing. */
	needed: string;
	uom: string;
	/** The catalog entry, or `undefined` when the id matches none. */
	item: CatalogItem | undefined;
	/** The ledger balance in the item's base unit, or `undefined` when it has no rows. */
	onHandBase: string | undefined;
}

/**
 * The one place stock is compared with a need. The picker ranks recipes through it and the
 * ingredient table judges each row through it, so the two cannot disagree.
 * A deactivated or merged item counts as unknown: pickers hide it, so a recipe still
 * pointing at it needs its data fixed.
 */
export function assessIngredientLine({
	itemId,
	needed,
	uom,
	item,
	onHandBase
}: AssessIngredientLineInput): IngredientLineAssessment {
	if (!item || item.deactivated || item.merged_into) {
		return { kind: 'unknown_item', itemId, needed, uom };
	}
	const multiplier = packagingMultiplier(item, uom);
	if (multiplier === null) return { kind: 'unknown_uom', itemId, needed, uom };

	const required = isPositiveQty(needed) ? parseQty(needed) : new Decimal(0);
	const balance = parseQty(onHandBase ?? 0);
	const usable = Decimal.max(balance, 0);
	const short = required.times(multiplier).gt(usable);
	return {
		kind: short ? 'short' : 'ok',
		itemId,
		needed: persistQty(required),
		onHand: persistQty(balance.div(multiplier)),
		shortfall: short ? persistQty(required.minus(usable.div(multiplier))) : '0',
		uom
	};
}

export interface LimitingIngredient {
	itemId: string;
	itemName: string;
	/** Portions this ingredient alone still covers. */
	portionsAllowed: number;
}

interface RecommendationBase {
	recipe: Recipe;
	/** One per recipe ingredient, judged at the target portions, or at one portion without a target. */
	lines: readonly IngredientLineAssessment[];
	shortCount: number;
}

export type RecipeRecommendation = RecommendationBase &
	(
		| { verdict: 'unassessable'; maxPortions: null; limiting: null }
		| {
				verdict: 'cookable' | 'partial' | 'blocked';
				/** The most portions every ingredient covers; 0 when one has none. */
				maxPortions: number;
				limiting: LimitingIngredient;
		  }
	);

export interface RecommendRecipesInput {
	recipes: readonly Recipe[];
	itemMasters: readonly ItemMaster[];
	/** item_id to balance (`qty_str`) in the item's base unit. */
	stock: ReadonlyMap<string, string>;
	/** Target portions; `null` or 0 while the box holds no valid number. */
	portions: number | null;
	isWholeUnit: (uom: string) => boolean;
	/** A deactivated recipe stays listed when a batch already uses it. */
	keepRecipeId?: string;
}

export interface RecipeRecommendations {
	target: number;
	ranked: readonly RecipeRecommendation[];
}

interface RecipeLine {
	itemId: string;
	item: ItemMaster | undefined;
	quantity: string;
	assessAt: (portions: number) => IngredientLineAssessment;
}

/**
 * The most portions one ingredient covers. Scaling rounds, so the exact quotient only
 * estimates the answer: start there, then walk to the real boundary. Covering is monotone
 * in portions, so the first portion count that no longer covers ends the walk.
 */
function portionsCovered(line: RecipeLine, standardPortions: string): number | null {
	if (!parseQty(line.quantity).gt(0)) return null;
	const covers = (portions: number) => line.assessAt(portions).kind === 'ok';

	const onHand = line.assessAt(0);
	if (!isChecked(onHand)) return null;
	const base = Decimal.max(new Decimal(standardPortions || 1), 1);
	let portions = Decimal.max(onHand.onHand, 0).times(base).div(line.quantity).floor().toNumber();
	while (!covers(portions)) portions -= 1;
	while (covers(portions + 1)) portions += 1;
	return portions;
}

function assessRecipe(
	recipe: Recipe,
	portions: number,
	masterById: ReadonlyMap<string, ItemMaster>,
	{ stock, isWholeUnit }: Pick<RecommendRecipesInput, 'stock' | 'isWholeUnit'>
): RecipeRecommendation {
	const recipeLines: RecipeLine[] = recipe.ingredients.map((ingredient) => {
		const itemId = ingredient.item_master_id;
		const item = masterById.get(itemId);
		const uom = ingredient.uom || (item ? itemMasterUnit(item) : '');
		const wholeUnit = isWholeUnit(uom);
		return {
			itemId,
			item,
			quantity: ingredient.quantity,
			assessAt: (portions) =>
				assessIngredientLine({
					itemId,
					needed: scaleRecipeIngredientQty(
						ingredient.quantity,
						recipe.standard_portions,
						portions,
						wholeUnit
					),
					uom,
					item,
					onHandBase: stock.get(itemId)
				})
		};
	});

	const lines = recipeLines.map((line) => line.assessAt(portions));
	const shortCount = lines.filter((line) => line.kind === 'short').length;
	const checkable = lines.every(isChecked);

	let limiting: LimitingIngredient | null = null;
	if (checkable) {
		for (const line of recipeLines) {
			const portionsAllowed = portionsCovered(line, recipe.standard_portions);
			if (portionsAllowed !== null && (!limiting || portionsAllowed < limiting.portionsAllowed)) {
				limiting = {
					itemId: line.itemId,
					itemName: line.item?.name ?? line.itemId,
					portionsAllowed
				};
			}
		}
	}

	if (!limiting) {
		return {
			recipe,
			lines,
			shortCount,
			verdict: 'unassessable',
			maxPortions: null,
			limiting: null
		};
	}
	const maxPortions = limiting.portionsAllowed;
	const verdict = maxPortions >= portions ? 'cookable' : maxPortions > 0 ? 'partial' : 'blocked';
	return { recipe, lines, shortCount, verdict, maxPortions, limiting };
}

const verdictRank = (verdict: RecipeVerdict) => RECIPE_VERDICTS.indexOf(verdict);

function compareRecommendations(a: RecipeRecommendation, b: RecipeRecommendation): number {
	return (
		verdictRank(a.verdict) - verdictRank(b.verdict) ||
		(b.maxPortions ?? 0) - (a.maxPortions ?? 0) ||
		a.shortCount - b.shortCount ||
		a.recipe.label.localeCompare(b.recipe.label, 'th')
	);
}

/**
 * Ranks every active recipe by how well the stock covers `portions`: cookable first, then
 * partial (most portions first), blocked (fewest short lines first), unassessable last.
 * It only ranks. The caller keeps every recipe selectable.
 * Without a target it judges one portion, because any stock at all covers zero.
 */
export function recommendRecipes(input: RecommendRecipesInput): RecipeRecommendations {
	const target = input.portions ?? 0;
	const masterById = new Map(input.itemMasters.map((master) => [master._id, master]));
	const ranked = input.recipes
		.filter((recipe) => !recipe.deactivated || recipe._id === input.keepRecipeId)
		.map((recipe) => assessRecipe(recipe, Math.max(target, 1), masterById, input))
		.sort(compareRecommendations);
	return { target, ranked };
}
