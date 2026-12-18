import { describe, expect, it } from 'vitest';
import {
	findLeftoverTermPaths,
	findOldTermPaths,
	parseMigrationArgs,
	planTermMigration
} from './shelter-term';

const NOW = '2026-12-15T03:00:00.000Z';
const RUN = 'shelter-term-1';

describe('planTermMigration', () => {
	it('rewrites the site-kind master item label and keeps other items as they are', () => {
		const doc = {
			_id: 'master_data:site_kind',
			_rev: '3-a',
			type: 'master_data',
			items: [
				{ code: 'evacuation_center', label_th: 'ศูนย์อพยพ', label_en: 'Evacuation Center' },
				{ code: 'host_house', label_th: 'บ้านพี่เลี้ยง', label_en: 'Host House' }
			]
		};
		const plan = planTermMigration(doc, NOW, RUN);
		expect(plan?.changes).toEqual([
			{ field: 'items[0].label_th', from: 'ศูนย์อพยพ', to: 'ศูนย์พักพิง' }
		]);
		expect(plan?.doc).toEqual({
			...doc,
			items: [
				{ code: 'evacuation_center', label_th: 'ศูนย์พักพิง', label_en: 'Evacuation Center' },
				doc.items[1]
			],
			updated_at: NOW,
			updated_by: `migration:${RUN}`
		});
	});

	it('rewrites a shelter name and legacy shelter_type, keeping _rev for the PUT', () => {
		const doc = {
			_id: 'shelter:01',
			_rev: '7-b',
			type: 'shelter',
			name: 'ศูนย์อพยพสำนักงานเทศบาลนครหาดใหญ่',
			shelter_type: 'ศูนย์อพยพ',
			code: 'SH002'
		};
		const plan = planTermMigration(doc, NOW, RUN);
		expect(plan?.doc).toMatchObject({
			_rev: '7-b',
			name: 'ศูนย์พักพิงสำนักงานเทศบาลนครหาดใหญ่',
			shelter_type: 'ศูนย์พักพิง',
			code: 'SH002'
		});
		expect(plan?.changes.map((c) => c.field)).toEqual(['name', 'shelter_type']);
	});

	it('returns null once migrated, so a re-run changes nothing', () => {
		const doc = { _id: 'shelter:01', type: 'shelter', name: 'ศูนย์อพยพ ม.อ.' };
		const once = planTermMigration(doc, NOW, RUN);
		expect(once).not.toBeNull();
		expect(planTermMigration(once!.doc, NOW, RUN)).toBeNull();
	});

	it('leaves other doc types and other words alone', () => {
		expect(
			planTermMigration({ _id: 'audit:1', type: 'audit', note: 'ศูนย์อพยพ' }, NOW, RUN)
		).toBeNull();
		expect(
			planTermMigration({ _id: 'shelter:2', type: 'shelter', name: 'บ้านผู้อพยพ' }, NOW, RUN)
		).toBeNull();
	});
});

describe('findOldTermPaths', () => {
	it('lists nested string fields that still hold the old term', () => {
		expect(
			findOldTermPaths({ _rev: 'ศูนย์อพยพ', a: { b: ['x', 'ไปศูนย์อพยพ'] }, c: 'ok' })
		).toEqual(['a.b[1]']);
	});
});

describe('findLeftoverTermPaths', () => {
	it('reports unmigrated fields on a partially migrated registry shelter during dry-run', () => {
		const doc = {
			_id: 'shelter:01',
			type: 'shelter',
			name: 'ศูนย์อพยพ ม.อ.',
			name_short: 'ศูนย์อพยพ ม.อ.'
		};
		expect(
			findLeftoverTermPaths(doc, { isRegistry: true, write: false, now: NOW, runId: RUN })
		).toEqual(['name_short']);
	});

	it('returns empty during dry-run when migration rewrites every old-term field on the doc', () => {
		const doc = {
			_id: 'shelter:01',
			type: 'shelter',
			name: 'ศูนย์อพยพ ม.อ.'
		};
		expect(
			findLeftoverTermPaths(doc, { isRegistry: true, write: false, now: NOW, runId: RUN })
		).toEqual([]);
	});

	it('reports remaining fields on the stored doc in write mode (e.g. after a failed PUT)', () => {
		const doc = {
			_id: 'shelter:01',
			type: 'shelter',
			name: 'ศูนย์อพยพ ม.อ.'
		};
		expect(
			findLeftoverTermPaths(doc, { isRegistry: true, write: true, now: NOW, runId: RUN })
		).toEqual(['name']);
	});
});

describe('parseMigrationArgs', () => {
	it('defaults to dry-run and needs --confirm to write', () => {
		expect(parseMigrationArgs([])).toEqual({ ok: true, write: false, scanAll: false });
		expect(parseMigrationArgs(['--write', '--confirm'])).toEqual({
			ok: true,
			write: true,
			scanAll: false
		});
		expect(parseMigrationArgs(['--scan-all'])).toEqual({ ok: true, write: false, scanAll: true });
		expect(parseMigrationArgs(['--write']).ok).toBe(false);
		expect(parseMigrationArgs(['--confirm']).ok).toBe(false);
		expect(parseMigrationArgs(['--bogus']).ok).toBe(false);
	});
});
