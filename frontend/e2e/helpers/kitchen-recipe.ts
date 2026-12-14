/**
 * The production board's BOM recipe picker (`RecipeRecommendationSelect`, #1254) is a
 * shadcn-svelte Select grouped by stock verdict, not a native `<select>`.
 */
import { expect, type Locator, type Page } from '@playwright/test';

/** Opens the picker and returns the option for `label` (matched on the recipe name line). */
export async function openRecipeOption(page: Page, label: string): Promise<Locator> {
	await page.locator('#bom-recipe').click();
	const option = page
		.getByRole('listbox')
		.getByRole('option')
		.filter({ has: page.getByText(label, { exact: true }) });
	await expect(option).toHaveCount(1, { timeout: 20_000 });
	return option;
}

export async function pickRecipe(page: Page, label: string): Promise<void> {
	await (await openRecipeOption(page, label)).click();
	await expect(page.locator('#bom-recipe')).toContainText(label);
}

/** Asserts the picker lists `label`, then closes it without choosing. */
export async function expectRecipeListed(page: Page, label: string): Promise<void> {
	await openRecipeOption(page, label);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('listbox')).toHaveCount(0);
}
