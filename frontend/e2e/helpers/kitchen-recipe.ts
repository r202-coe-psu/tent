/**
 * The production board's BOM recipe picker (`RecipeRecommendationSelect`, #1254): a trigger
 * button plus an in-page listbox grouped by stock verdict. The list starts open and closes
 * once a recipe is picked.
 */
import { expect, type Locator, type Page } from '@playwright/test';

async function openList(page: Page): Promise<Locator> {
	const trigger = page.locator('#bom-recipe');
	await expect(trigger).toBeVisible({ timeout: 20_000 });
	if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
	return page.locator('#bom-recipe-options');
}

/** The option for `label`, matched on the recipe name line, with the list open. */
export async function recipeOption(page: Page, label: string): Promise<Locator> {
	const option = (await openList(page))
		.getByRole('option')
		.filter({ has: page.getByText(label, { exact: true }) });
	await expect(option).toHaveCount(1, { timeout: 20_000 });
	return option;
}

export async function pickRecipe(page: Page, label: string): Promise<void> {
	await (await recipeOption(page, label)).click();
	await expect(page.locator('#bom-recipe')).toContainText(label);
}

export async function expectRecipeListed(page: Page, label: string): Promise<void> {
	await recipeOption(page, label);
}
