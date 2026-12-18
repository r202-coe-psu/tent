import { describe, it, expect } from 'vitest';
import type { ItemMaster, Recipe } from '$lib/features/catalog';
import { assessIngredientLine, recommendRecipes } from './menu-recommendation';
import { scaleRecipeIngredientQty } from './meal-calc';

const AS_OF = '2026-12-13T08:00:00.000Z';

const itemMaster = (overrides: Partial<ItemMaster> & Pick<ItemMaster, '_id'>): ItemMaster => ({
	type: 'item_master',
	schema_v: 6,
	created_at: AS_OF,
	updated_at: AS_OF,
	created_by: 'tester',
	name: overrides._id,
	base_unit: 'kg',
	conversions: [],
	type_class: 'CONSUMABLE',
	dietary: [],
	...overrides
});

const recipe = (overrides: Partial<Recipe> & Pick<Recipe, '_id' | 'ingredients'>): Recipe => ({
	type: 'recipe',
	schema_v: 3,
	created_at: AS_OF,
	updated_at: AS_OF,
	created_by: 'tester',
	label: overrides._id,
	standard_portions: '1',
	standard_duration_hours: '1',
	...overrides
});

const ing = (item_master_id: string, quantity: string, uom: string) => ({
	item_master_id,
	quantity,
	uom
});

const rice = itemMaster({
	_id: 'item_master:rice',
	name: 'ข้าวสาร',
	base_unit: 'kg',
	conversions: [
		{ uom_name: 'g', multiplier: '0.001' },
		{ uom_name: 'bag', multiplier: '5' }
	]
});
const chicken = itemMaster({ _id: 'item_master:chicken', name: 'เนื้อไก่', base_unit: 'kg' });
const egg = itemMaster({ _id: 'item_master:egg', name: 'ไข่ไก่', base_unit: 'egg' });
const tofu = itemMaster({ _id: 'item_master:tofu', name: 'เต้าหู้', base_unit: 'kg' });

const isWholeUnit = (uom: string) => uom === 'egg';

describe('assessIngredientLine', () => {
	it('is ok when the stock covers the need, with nothing short', () => {
		const line = assessIngredientLine({
			itemId: rice._id,
			needed: '3',
			uom: 'kg',
			item: rice,
			onHandBase: '5'
		});
		expect(line).toEqual({
			kind: 'ok',
			itemId: rice._id,
			needed: '3',
			onHand: '5',
			shortfall: '0',
			uom: 'kg'
		});
	});

	it('is short by the missing amount when the stock does not cover the need', () => {
		const line = assessIngredientLine({
			itemId: rice._id,
			needed: '3',
			uom: 'kg',
			item: rice,
			onHandBase: '1.25'
		});
		expect(line).toMatchObject({ kind: 'short', onHand: '1.25', shortfall: '1.75' });
	});

	it('compares a gram recipe line against stock kept in kilograms', () => {
		const enough = assessIngredientLine({
			itemId: rice._id,
			needed: '500',
			uom: 'g',
			item: rice,
			onHandBase: '2'
		});
		expect(enough).toMatchObject({ kind: 'ok', onHand: '2000', uom: 'g' });

		const notEnough = assessIngredientLine({
			itemId: rice._id,
			needed: '2500',
			uom: 'g',
			item: rice,
			onHandBase: '2'
		});
		expect(notEnough).toMatchObject({ kind: 'short', onHand: '2000', shortfall: '500' });
	});

	it('compares a packaging line larger than the base unit', () => {
		const line = assessIngredientLine({
			itemId: rice._id,
			needed: '2',
			uom: 'bag',
			item: rice,
			onHandBase: '8'
		});
		expect(line).toMatchObject({ kind: 'short', onHand: '1.6', shortfall: '0.4', uom: 'bag' });
	});

	it('rounds a tiny shortfall up so a short line never displays a shortfall of 0', () => {
		const sackRice = itemMaster({
			_id: 'item_master:sack-rice',
			name: 'ข้าวสารกระสอบ',
			base_unit: 'kg',
			conversions: [{ uom_name: 'sack', multiplier: '50' }]
		});
		const line = assessIngredientLine({
			itemId: sackRice._id,
			needed: '1',
			uom: 'sack',
			item: sackRice,
			onHandBase: '49.998'
		});
		expect(line).toMatchObject({ kind: 'short', shortfall: '0.0001', uom: 'sack' });
	});

	it('matches the unit case-insensitively', () => {
		const line = assessIngredientLine({
			itemId: rice._id,
			needed: '500',
			uom: 'G',
			item: rice,
			onHandBase: '2'
		});
		expect(line.kind).toBe('ok');
	});

	it('treats an item with no ledger entry as holding nothing', () => {
		const line = assessIngredientLine({
			itemId: rice._id,
			needed: '1',
			uom: 'kg',
			item: rice,
			onHandBase: undefined
		});
		expect(line).toMatchObject({ kind: 'short', onHand: '0', shortfall: '1' });
	});

	it('counts a negative balance as no usable stock but still reports it', () => {
		const line = assessIngredientLine({
			itemId: rice._id,
			needed: '2',
			uom: 'kg',
			item: rice,
			onHandBase: '-3'
		});
		expect(line).toMatchObject({ kind: 'short', onHand: '-3', shortfall: '2' });
	});

	it.each(['', '0', '-2', 'abc'])('needs nothing when the quantity is %j', (needed) => {
		const line = assessIngredientLine({
			itemId: rice._id,
			needed,
			uom: 'kg',
			item: rice,
			onHandBase: '0'
		});
		expect(line).toMatchObject({ kind: 'ok', needed: '0', shortfall: '0' });
	});

	it('reports an item missing from the catalog as unknown_item', () => {
		const line = assessIngredientLine({
			itemId: 'item_master:gone',
			needed: '1',
			uom: 'kg',
			item: undefined,
			onHandBase: '9'
		});
		expect(line).toEqual({
			kind: 'unknown_item',
			itemId: 'item_master:gone',
			needed: '1',
			uom: 'kg'
		});
	});

	it.each([
		['deactivated', { deactivated: true }],
		['merged into another item', { deactivated: true, merged_into: 'item_master:rice' }]
	])('reports an item that is %s as unknown_item', (_label, patch) => {
		const line = assessIngredientLine({
			itemId: tofu._id,
			needed: '1',
			uom: 'kg',
			item: { ...tofu, ...patch },
			onHandBase: '9'
		});
		expect(line.kind).toBe('unknown_item');
	});

	it('reports a unit the item cannot convert as unknown_uom', () => {
		const line = assessIngredientLine({
			itemId: rice._id,
			needed: '1',
			uom: 'crate',
			item: rice,
			onHandBase: '9'
		});
		expect(line).toEqual({
			kind: 'unknown_uom',
			itemId: rice._id,
			needed: '1',
			uom: 'crate'
		});
	});
});

describe('recommendRecipes', () => {
	const recommend = (
		recipes: Recipe[],
		stock: Record<string, string>,
		portions: number | null,
		extra: { keepRecipeId?: string } = {}
	) =>
		recommendRecipes({
			recipes,
			itemMasters: [rice, chicken, egg, tofu],
			stock: new Map(Object.entries(stock)),
			portions,
			isWholeUnit,
			...extra
		});

	const verdictOf = (result: ReturnType<typeof recommend>, id: string) =>
		result.ranked.find((r) => r.recipe._id === id)?.verdict;

	describe('verdicts', () => {
		const chickenRice = recipe({
			_id: 'recipe:chicken-rice',
			label: 'ข้าวมันไก่',
			standard_portions: '10',
			ingredients: [ing(rice._id, '2', 'kg'), ing(chicken._id, '3', 'kg')]
		});

		it('is cookable when every ingredient covers the target', () => {
			const result = recommend([chickenRice], { [rice._id]: '100', [chicken._id]: '100' }, 40);
			expect(result.target).toBe(40);
			expect(result.ranked[0]).toMatchObject({
				verdict: 'cookable',
				maxPortions: 333,
				shortCount: 0,
				limiting: { itemId: chicken._id, itemName: 'เนื้อไก่', portionsAllowed: 333 }
			});
		});

		it('is partial when the stock stretches to some portions but not the target', () => {
			const result = recommend([chickenRice], { [rice._id]: '100', [chicken._id]: '24' }, 120);
			expect(result.ranked[0]).toMatchObject({
				verdict: 'partial',
				maxPortions: 80,
				shortCount: 1,
				limiting: { itemId: chicken._id, portionsAllowed: 80 }
			});
		});

		it('is blocked when an ingredient has none in stock, counting the short lines', () => {
			const result = recommend([chickenRice], {}, 120);
			expect(result.ranked[0]).toMatchObject({
				verdict: 'blocked',
				maxPortions: 0,
				shortCount: 2
			});
		});

		it('is unassessable when an ingredient is not in the catalog', () => {
			const lost = recipe({
				_id: 'recipe:lost',
				ingredients: [ing(rice._id, '1', 'kg'), ing('item_master:gone', '1', 'kg')]
			});
			const result = recommend([lost], { [rice._id]: '100' }, 10);
			expect(result.ranked[0]).toMatchObject({
				verdict: 'unassessable',
				maxPortions: null,
				limiting: null
			});
			expect(result.ranked[0].lines.map((l) => l.kind)).toEqual(['ok', 'unknown_item']);
		});

		it('is unassessable when an ingredient uses a unit the item does not know', () => {
			const odd = recipe({
				_id: 'recipe:odd',
				ingredients: [ing(rice._id, '1', 'crate')]
			});
			const result = recommend([odd], { [rice._id]: '100' }, 10);
			expect(result.ranked[0]).toMatchObject({ verdict: 'unassessable', maxPortions: null });
			expect(result.ranked[0].lines[0].kind).toBe('unknown_uom');
		});

		it('is unassessable when the recipe has no ingredient that needs stock', () => {
			const empty = recipe({ _id: 'recipe:empty', ingredients: [] });
			const zero = recipe({ _id: 'recipe:zero', ingredients: [ing(rice._id, '0', 'kg')] });
			const result = recommend([empty, zero], { [rice._id]: '100' }, 10);
			expect(verdictOf(result, 'recipe:empty')).toBe('unassessable');
			expect(verdictOf(result, 'recipe:zero')).toBe('unassessable');
		});

		it('judges a gram recipe against kilogram stock', () => {
			const porridge = recipe({
				_id: 'recipe:porridge',
				standard_portions: '1',
				ingredients: [ing(rice._id, '80', 'g')]
			});
			const result = recommend([porridge], { [rice._id]: '4' }, 100);
			expect(result.ranked[0]).toMatchObject({ verdict: 'partial', maxPortions: 50 });
			expect(recommend([porridge], { [rice._id]: '4' }, 50).ranked[0].verdict).toBe('cookable');
		});

		it('treats an emptied portions box as a target of zero and ranks by capacity', () => {
			const small = recipe({
				_id: 'recipe:small',
				label: 'ข้าวต้ม',
				ingredients: [ing(rice._id, '1', 'kg')]
			});
			const big = recipe({
				_id: 'recipe:big',
				label: 'ข้าวสวย',
				ingredients: [ing(rice._id, '0.5', 'kg')]
			});
			const result = recommend([small, big], { [rice._id]: '10' }, null);
			expect(result.target).toBe(0);
			expect(result.ranked.map((r) => [r.recipe._id, r.verdict, r.maxPortions])).toEqual([
				['recipe:big', 'cookable', 20],
				['recipe:small', 'cookable', 10]
			]);
		});
	});

	it.each([null, 0])(
		'does not call an out-of-stock recipe cookable when portions is %j',
		(portions) => {
			const porridge = recipe({ _id: 'recipe:porridge', ingredients: [ing(rice._id, '1', 'kg')] });
			const result = recommend([porridge], {}, portions);
			expect(result.target).toBe(0);
			expect(result.ranked[0]).toMatchObject({ verdict: 'blocked', maxPortions: 0, shortCount: 1 });
		}
	);

	describe('maxPortions agrees with scaleRecipeIngredientQty', () => {
		const cases: {
			name: string;
			ingredient: ReturnType<typeof ing>;
			standardPortions: string;
			stock: string;
			expected: number;
		}[] = [
			{
				name: 'an exact decimal quotient (no float noise)',
				ingredient: ing(tofu._id, '0.7', 'kg'),
				standardPortions: '1',
				stock: '2.1',
				expected: 3
			},
			{
				name: 'a quantity rounded half up to 4 decimals',
				ingredient: ing(tofu._id, '1', 'kg'),
				standardPortions: '3',
				stock: '0.3333',
				expected: 1
			},
			{
				name: 'a whole-unit need that rounds up on an even boundary',
				ingredient: ing(egg._id, '1', 'egg'),
				standardPortions: '3',
				stock: '10',
				expected: 30
			},
			{
				name: 'a whole-unit need that rounds up past the stock',
				ingredient: ing(egg._id, '2', 'egg'),
				standardPortions: '3',
				stock: '5',
				expected: 7
			},
			{
				name: 'a whole-unit need against a fractional balance',
				ingredient: ing(egg._id, '1', 'egg'),
				standardPortions: '3',
				stock: '2.5',
				expected: 6
			},
			{
				name: 'a base portion under 1 treated as 1',
				ingredient: ing(tofu._id, '2', 'kg'),
				standardPortions: '0',
				stock: '9',
				expected: 4
			},
			{
				name: 'a tiny quantity that rounds to nothing for the first portions',
				ingredient: ing(tofu._id, '0.0001', 'kg'),
				standardPortions: '1000',
				stock: '0',
				expected: 499
			}
		];

		it.each(cases)(
			'covers the need at max and not at max + 1: $name',
			({ ingredient, standardPortions, stock, expected }) => {
				const r = recipe({
					_id: 'recipe:probe',
					standard_portions: standardPortions,
					ingredients: [ingredient]
				});
				const { ranked } = recommend([r], { [ingredient.item_master_id]: stock }, 1);
				const max = ranked[0].maxPortions;
				expect(max).toBe(expected);

				const stockMap = new Map([[ingredient.item_master_id, stock]]);
				const masters = [tofu, egg];
				const item = masters.find((m) => m._id === ingredient.item_master_id);
				const lineAt = (n: number) =>
					assessIngredientLine({
						itemId: ingredient.item_master_id,
						needed: scaleRecipeIngredientQty(
							ingredient.quantity,
							standardPortions,
							n,
							isWholeUnit(ingredient.uom)
						),
						uom: ingredient.uom,
						item,
						onHandBase: stockMap.get(ingredient.item_master_id)
					});
				expect(lineAt(expected).kind).toBe('ok');
				expect(lineAt(expected + 1).kind).toBe('short');
			}
		);

		it('is capped by the scarcest ingredient across several lines', () => {
			const r = recipe({
				_id: 'recipe:multi',
				standard_portions: '10',
				ingredients: [ing(rice._id, '2', 'kg'), ing(egg._id, '5', 'egg'), ing(tofu._id, '1', 'kg')]
			});
			const { ranked } = recommend(
				[r],
				{ [rice._id]: '100', [egg._id]: '22', [tofu._id]: '100' },
				100
			);
			expect(ranked[0]).toMatchObject({
				maxPortions: 44,
				limiting: { itemId: egg._id, itemName: 'ไข่ไก่', portionsAllowed: 44 }
			});
		});
	});

	describe('ordering', () => {
		const make = (id: string, label: string, ingredients: Recipe['ingredients']) =>
			recipe({ _id: id, label, ingredients });

		it('ranks cookable, partial, blocked, then unassessable', () => {
			const stock = { [rice._id]: '100', [chicken._id]: '60' };
			const result = recommend(
				[
					make('recipe:unknown', 'ต้มยำ', [ing('item_master:gone', '1', 'kg')]),
					make('recipe:blocked', 'กะเพรา', [ing(tofu._id, '1', 'kg')]),
					make('recipe:partial', 'ข้าวมันไก่', [ing(chicken._id, '1', 'kg')]),
					make('recipe:cookable', 'ข้าวผัด', [ing(rice._id, '1', 'kg')])
				],
				stock,
				80
			);
			expect(result.ranked.map((r) => r.verdict)).toEqual([
				'cookable',
				'partial',
				'blocked',
				'unassessable'
			]);
		});

		it('orders cookable and partial by capacity, highest first, then by Thai label', () => {
			const stock = { [rice._id]: '180', [chicken._id]: '150', [tofu._id]: '150' };
			const result = recommend(
				[
					make('recipe:stirfry', 'ผัดผัก', [ing(chicken._id, '1', 'kg')]),
					make('recipe:fried', 'ข้าวผัด', [ing(rice._id, '1', 'kg')]),
					make('recipe:soup', 'ต้มจืด', [ing(tofu._id, '1', 'kg')])
				],
				stock,
				100
			);
			expect(result.ranked.map((r) => [r.recipe.label, r.maxPortions])).toEqual([
				['ข้าวผัด', 180],
				['ต้มจืด', 150],
				['ผัดผัก', 150]
			]);
		});

		it('orders blocked recipes with fewer short lines first', () => {
			const result = recommend(
				[
					make('recipe:two', 'ก', [ing(tofu._id, '1', 'kg'), ing(chicken._id, '1', 'kg')]),
					make('recipe:one', 'ข', [ing(tofu._id, '1', 'kg')])
				],
				{ [rice._id]: '100' },
				10
			);
			expect(result.ranked.map((r) => [r.recipe._id, r.shortCount])).toEqual([
				['recipe:one', 1],
				['recipe:two', 2]
			]);
		});

		it('re-ranks when the target changes', () => {
			const recipes = [make('recipe:chicken', 'ข้าวมันไก่', [ing(chicken._id, '1', 'kg')])];
			const stock = { [chicken._id]: '80' };
			expect(verdictOf(recommend(recipes, stock, 120), 'recipe:chicken')).toBe('partial');
			expect(verdictOf(recommend(recipes, stock, 60), 'recipe:chicken')).toBe('cookable');
		});
	});

	describe('deactivated recipes', () => {
		const live = recipe({
			_id: 'recipe:live',
			ingredients: [ing(rice._id, '1', 'kg')]
		});
		const retired = recipe({
			_id: 'recipe:retired',
			deactivated: true,
			ingredients: [ing(rice._id, '1', 'kg')]
		});

		it('leaves them out of the ranking', () => {
			const result = recommend([live, retired], { [rice._id]: '10' }, 5);
			expect(result.ranked.map((r) => r.recipe._id)).toEqual(['recipe:live']);
		});

		it('keeps the one already chosen for the batch being edited', () => {
			const result = recommend([live, retired], { [rice._id]: '10' }, 5, {
				keepRecipeId: 'recipe:retired'
			});
			expect(result.ranked.map((r) => r.recipe._id).sort()).toEqual([
				'recipe:live',
				'recipe:retired'
			]);
		});
	});

	describe('boundary and malformed recipe resilience', () => {
		it('handles a tiny quantity with large standard_portions without a linear walk', () => {
			const tiny = recipe({
				_id: 'recipe:tiny',
				standard_portions: '100000',
				ingredients: [ing(tofu._id, '0.0001', 'kg')]
			});
			const result = recommend([tiny], { [tofu._id]: '0' }, 1);
			expect(result.ranked[0]).toMatchObject({ verdict: 'cookable', maxPortions: 49999 });
		});

		it('caps maxPortions at MAX_SAFE_INTEGER instead of looping when stock is huge', () => {
			const massive = recipe({
				_id: 'recipe:massive',
				standard_portions: '1000',
				ingredients: [ing(rice._id, '0.0001', 'g')]
			});
			const result = recommend([massive], { [rice._id]: '999999999999' }, 10);
			expect(result.ranked[0]).toMatchObject({
				verdict: 'cookable',
				maxPortions: Number.MAX_SAFE_INTEGER
			});
		});

		it('does not throw on blank or non-numeric recipe quantities and standard_portions', () => {
			const corruptQty = recipe({
				_id: 'recipe:corrupt-qty',
				ingredients: [ing(rice._id, 'abc', 'kg')]
			});
			const corruptBase = recipe({
				_id: 'recipe:corrupt-base',
				standard_portions: 'abc',
				ingredients: [ing(rice._id, '2', 'kg')]
			});
			const result = recommend([corruptQty, corruptBase], { [rice._id]: '10' }, 3);
			expect(verdictOf(result, 'recipe:corrupt-qty')).toBe('unassessable');
			expect(result.ranked.find((r) => r.recipe._id === 'recipe:corrupt-base')).toMatchObject({
				verdict: 'cookable',
				maxPortions: 5
			});
		});
	});
});
