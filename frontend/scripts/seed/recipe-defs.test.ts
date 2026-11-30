import { describe, expect, it } from 'vitest';
import { resolveUnitDimension, wholeQtyError } from '$lib/features/catalog/domain/unit-quantity';
import { RECIPE_DEFS, splitNonWholeCountIngredients } from './recipe-defs';

describe('splitNonWholeCountIngredients', () => {
	it('moves a fractional bottle ingredient into the description in ml', () => {
		const out = splitNonWholeCountIngredients({
			label: 'x',
			ingredients: [
				{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' },
				{ name: 'น้ำมันพืช', quantity: '0.015', uom: 'bottle' }
			]
		});
		expect(out.ingredients).toEqual([{ name: 'ข้าวสาร', quantity: '0.1', uom: 'kg' }]);
		expect(out.description).toContain('น้ำมันพืช');
		expect(out.description).toContain('15 มล.');
	});

	it('keeps whole counts and leaves description off when nothing moved', () => {
		const out = splitNonWholeCountIngredients({
			label: 'x',
			ingredients: [{ name: 'ไข่', quantity: '2', uom: 'egg' }]
		});
		expect(out.ingredients).toHaveLength(1);
		expect(out.description).toBeUndefined();
	});

	it('notes other fractional count units with their own unit label', () => {
		const out = splitNonWholeCountIngredients({
			label: 'x',
			ingredients: [{ name: 'มะนาว', quantity: '0.5', uom: 'fruit' }]
		});
		expect(out.ingredients).toEqual([]);
		expect(out.description).toContain('มะนาว 0.5');
	});
});

describe('RECIPE_DEFS', () => {
	it('has no ingredient the recipe form would reject as a non-whole count', () => {
		const bad = RECIPE_DEFS.flatMap((r) =>
			r.ingredients
				.filter((i) => wholeQtyError(i.quantity, resolveUnitDimension(i.uom)))
				.map((i) => `${r.label}: ${i.name} ${i.quantity} ${i.uom}`)
		);
		expect(bad).toEqual([]);
	});

	it('explains every recipe that lost a seasoning', () => {
		const withOil = RECIPE_DEFS.find((r) => r.label === 'ข้าวกะเพราไก่สับ');
		expect(withOil?.description).toMatch(/น้ำมันพืช/);
	});
});
