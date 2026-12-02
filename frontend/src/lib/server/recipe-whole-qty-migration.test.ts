import { describe, expect, it } from 'vitest';
import type { Recipe } from '$lib/features/catalog';
import {
	MIGRATION_UPDATED_BY,
	parseMigrationArgs,
	planRecipeMigration,
	type RecipeMigrationContext
} from './recipe-whole-qty-migration';

const NOW = '2026-12-02T00:00:00.000Z';
const ITEMS: Record<string, string> = {
	'item_master:rice': 'ข้าวสาร',
	'item_master:oil': 'น้ำมันพืช',
	'item_master:fish-sauce': 'น้ำปลา',
	'item_master:egg': 'ไข่ไก่'
};
const ctx: RecipeMigrationContext = { itemName: (id) => ITEMS[id], units: [], now: NOW };

function recipe(ingredients: Recipe['ingredients'], description?: string): Recipe {
	return {
		_id: 'recipe:fried-rice',
		_rev: '3-abc',
		type: 'recipe',
		schema_v: 1,
		created_at: '2026-01-01T00:00:00.000Z',
		updated_at: '2026-01-01T00:00:00.000Z',
		created_by: 'org.couchdb.user:staff',
		label: 'ข้าวผัด',
		ingredients,
		standard_portions: '100',
		standard_duration_hours: '1',
		...(description !== undefined ? { description } : {})
	};
}

const rice = { item_master_id: 'item_master:rice', quantity: '10', uom: 'kg' };
const oil = { item_master_id: 'item_master:oil', quantity: '0.015', uom: 'bottle' };
const fishSauce = { item_master_id: 'item_master:fish-sauce', quantity: '0.5', uom: 'bottle' };

describe('planRecipeMigration', () => {
	it('moves fractional count-unit ingredients into description lines', () => {
		const plan = planRecipeMigration(recipe([rice, oil, fishSauce]), ctx);

		expect(plan.kind).toBe('migrate');
		if (plan.kind !== 'migrate') return;
		expect(plan.doc.ingredients).toEqual([rice]);
		expect(plan.doc.description).toBe('น้ำมันพืช 0.015 ขวด\nน้ำปลา 0.5 ขวด');
		expect(plan.doc._rev).toBe('3-abc');
		expect(plan.doc.updated_at).toBe(NOW);
		expect(plan.doc.updated_by).toBe(MIGRATION_UPDATED_BY);
	});

	it('appends after an existing description', () => {
		const plan = planRecipeMigration(recipe([rice, oil], '  ผัดไฟแรง  '), ctx);

		expect(plan.kind === 'migrate' && plan.doc.description).toBe('ผัดไฟแรง\nน้ำมันพืช 0.015 ขวด');
	});

	it('leaves whole count quantities and fractional non-count quantities alone', () => {
		const eggs = { item_master_id: 'item_master:egg', quantity: '30', uom: 'egg' };
		const halfKgRice = { ...rice, quantity: '0.5' };

		expect(planRecipeMigration(recipe([halfKgRice, eggs]), ctx)).toEqual({ kind: 'unchanged' });
	});

	it('is idempotent: a migrated recipe plans no further change', () => {
		const first = planRecipeMigration(recipe([rice, oil]), ctx);
		if (first.kind !== 'migrate') throw new Error('expected migrate');

		expect(planRecipeMigration(first.doc, ctx)).toEqual({ kind: 'unchanged' });
	});

	it('skips when every ingredient would be removed', () => {
		expect(planRecipeMigration(recipe([oil]), ctx)).toEqual({
			kind: 'skip',
			reason: 'ingredients_empty',
			detail: ['น้ำมันพืช 0.015 ขวด']
		});
	});

	it('skips when the description would exceed 2000 characters', () => {
		const plan = planRecipeMigration(recipe([rice, oil], 'x'.repeat(1995)), ctx);

		expect(plan).toMatchObject({ kind: 'skip', reason: 'description_too_long' });
	});

	it('tolerates a legacy numeric quantity', () => {
		const legacyOil = { ...oil, quantity: 0.015 as unknown as string };

		const plan = planRecipeMigration(recipe([rice, legacyOil]), ctx);

		expect(plan.kind === 'migrate' && plan.doc.description).toBe('น้ำมันพืช 0.015 ขวด');
	});

	it('skips when a fractional ingredient has no item_master', () => {
		const ghost = { item_master_id: 'item_master:ghost', quantity: '0.2', uom: 'can' };

		expect(planRecipeMigration(recipe([rice, ghost]), ctx)).toEqual({
			kind: 'skip',
			reason: 'item_not_found',
			detail: ['item_master:ghost']
		});
	});

	it('uses the UOM master dimension and label over the built-in fallback', () => {
		const units = [
			{ code: 'scoop', label_th: 'ทัพพี', label_en: 'scoop', dimension: 'count' as const }
		];
		const scoop = { item_master_id: 'item_master:oil', quantity: '1.5', uom: 'scoop' };

		const plan = planRecipeMigration(recipe([rice, scoop]), { ...ctx, units });

		expect(plan.kind === 'migrate' && plan.doc.description).toBe('น้ำมันพืช 1.5 ทัพพี');
	});
});

describe('parseMigrationArgs', () => {
	it('defaults to dry-run', () => {
		expect(parseMigrationArgs([])).toEqual({ ok: true, write: false });
		expect(parseMigrationArgs(['--dry-run'])).toEqual({ ok: true, write: false });
	});

	it('writes only with --write --confirm', () => {
		expect(parseMigrationArgs(['--write', '--confirm'])).toEqual({ ok: true, write: true });
		expect(parseMigrationArgs(['--write']).ok).toBe(false);
		expect(parseMigrationArgs(['--confirm']).ok).toBe(false);
		expect(parseMigrationArgs(['--write', '--confirm', '--dry-run']).ok).toBe(false);
		expect(parseMigrationArgs(['--shelter', 'SH001']).ok).toBe(false);
	});
});
