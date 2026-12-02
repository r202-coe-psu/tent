/**
 * Pure planning for the recipe whole-qty migration (CR-269 FR-7, #1553).
 *
 * A count-unit ingredient whose quantity is not a whole number (e.g. 0.015 bottle of oil) breaks
 * recipe edits and makes `meal-calc` round each meal up to a full unit. The migration moves each
 * such ingredient out of `ingredients` into a `<item name> <quantity> <unit>` line appended to
 * `description`. Free of I/O so `scripts/migrate-recipe-whole-qty.ts` runs under plain `tsx`.
 */

// The catalog barrel re-exports .svelte components, which plain `tsx` (the migrate script) cannot load.
import { RECIPE_DESCRIPTION_MAX_LENGTH, type Recipe } from '$lib/features/catalog/domain/catalog';
import { formatUnit, type FallbackUnitDef } from '$lib/features/catalog/domain/unit-of-measure';
import { resolveUnitDimension, wholeQtyError } from '$lib/features/catalog/domain/unit-quantity';

/** Writer stamped in `updated_by` on every recipe the migration rewrites. */
export const MIGRATION_UPDATED_BY = 'system:migrate-recipe-whole-qty';

/** The `description` line for an ingredient moved out of `ingredients`; the seed uses it too. */
export function movedIngredientLine(
	name: string,
	quantity: string | number,
	uom: string,
	units?: readonly FallbackUnitDef[]
): string {
	return `${name} ${String(quantity).trim()} ${formatUnit(uom, units)}`;
}

export type MigrationArgs = { ok: true; write: boolean } | { ok: false; error: string };

/** Dry-run by default; `--write --confirm` applies. */
export function parseMigrationArgs(argv: readonly string[]): MigrationArgs {
	let write = false;
	let confirm = false;
	let dryRun = false;
	for (const arg of argv) {
		if (arg === '--write') write = true;
		else if (arg === '--confirm') confirm = true;
		else if (arg === '--dry-run') dryRun = true;
		else return { ok: false, error: `unknown argument: ${arg}` };
	}
	if (write && dryRun) return { ok: false, error: '--dry-run and --write cannot be combined' };
	if (write && !confirm) {
		return { ok: false, error: '--write requires --confirm (a typo could write to production)' };
	}
	if (confirm && !write) return { ok: false, error: '--confirm only applies with --write' };
	return { ok: true, write };
}

export interface RecipeMigrationContext {
	/** `item_master` name by id; `undefined` when the item cannot be found. */
	itemName: (itemMasterId: string) => string | undefined;
	/** UOM master rows; built-in fallbacks cover codes missing here. */
	units: readonly FallbackUnitDef[];
	/** ISO timestamp stamped as `updated_at`. */
	now: string;
}

export type RecipeSkipReason = 'ingredients_empty' | 'description_too_long' | 'item_not_found';

/** A migrated recipe, stamped with the migration as its writer. */
export type MigratedRecipe = Recipe & { updated_by: typeof MIGRATION_UPDATED_BY };

export type RecipeMigrationPlan =
	| { kind: 'unchanged' }
	| { kind: 'migrate'; doc: MigratedRecipe; moved: string[] }
	| { kind: 'skip'; reason: RecipeSkipReason; detail: string[] };

export function planRecipeMigration(
	recipe: Recipe,
	ctx: RecipeMigrationContext
): RecipeMigrationPlan {
	const fractional = recipe.ingredients.filter((ing) =>
		wholeQtyError(ing.quantity, resolveUnitDimension(ing.uom, ctx.units))
	);
	if (fractional.length === 0) return { kind: 'unchanged' };

	const missing = fractional
		.filter((ing) => ctx.itemName(ing.item_master_id) === undefined)
		.map((ing) => ing.item_master_id);
	if (missing.length > 0) return { kind: 'skip', reason: 'item_not_found', detail: missing };

	const moved = fractional.map((ing) =>
		movedIngredientLine(ctx.itemName(ing.item_master_id) ?? '', ing.quantity, ing.uom, ctx.units)
	);
	const kept = recipe.ingredients.filter((ing) => !fractional.includes(ing));
	if (kept.length === 0) return { kind: 'skip', reason: 'ingredients_empty', detail: moved };

	const description = [recipe.description?.trim(), ...moved].filter(Boolean).join('\n');
	if (description.length > RECIPE_DESCRIPTION_MAX_LENGTH) {
		return { kind: 'skip', reason: 'description_too_long', detail: moved };
	}

	return {
		kind: 'migrate',
		doc: {
			...recipe,
			ingredients: kept,
			description,
			updated_at: ctx.now,
			updated_by: MIGRATION_UPDATED_BY
		},
		moved
	};
}
