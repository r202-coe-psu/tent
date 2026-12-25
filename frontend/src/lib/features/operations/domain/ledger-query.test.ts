import { describe, expect, it } from 'vitest';
import type { ViewQuery, ViewRow } from '$lib/db/couch-view';
import { SHELTER_DASHBOARD_VIEWS } from '$lib/features/shelters/domain/views';
import { STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX } from '$lib/server/shelter-access-design';
import {
	ANY_LEDGER_FILTER,
	buildLedgerFindBody,
	buildMovementCountQueries,
	escapeRegex,
	LEDGER_ROW_FIELDS,
	ledgerSearchText,
	ledgerSelector,
	readMovementCounts,
	totalMovements,
	type LedgerFilter,
	type LedgerSearch
} from './ledger-query';

const filter = (over: Partial<LedgerFilter> = {}): LedgerFilter => ({
	...ANY_LEDGER_FILTER,
	...over
});
const search = (over: Partial<LedgerSearch> = {}): LedgerSearch => ({
	text: 'x',
	itemIds: [],
	storagePointIds: [],
	adjustReasons: [],
	refPrefixes: [],
	donationIds: [],
	...over
});
const conditions = (f: LedgerFilter) => ledgerSelector(f).$and as Record<string, unknown>[];
const occurredAt = (from: string | null, to: string | null) =>
	conditions(filter({ range: { from, to } }))[1].occurred_at;

describe('ledger find body (CR-281 part C)', () => {
	it('uses exactly the deployed index, with a limit and without skip', () => {
		const body = buildLedgerFindBody(filter(), { limit: 50, bookmark: 'b1' });
		expect(body.sort).toEqual(STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX.index.fields);
		expect(body.use_index).toBe(STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX.ddoc);
		expect(body).toMatchObject({ limit: 50, bookmark: 'b1', fields: LEDGER_ROW_FIELDS });
		expect(body).not.toHaveProperty('skip');
		expect(buildLedgerFindBody(filter(), { limit: 50 })).not.toHaveProperty('bookmark');
	});

	it('reads whole Bangkok days', () => {
		expect(occurredAt('2026-12-25', '2026-12-25')).toEqual({
			$gte: '2026-12-24T17:00:00.000Z',
			$lt: '2026-12-25T17:00:00.000Z'
		});
		expect(occurredAt('2026-12-25', null)).toEqual({ $gte: '2026-12-24T17:00:00.000Z' });
		expect(occurredAt(null, '2026-12-31')).toEqual({ $lt: '2026-12-31T17:00:00.000Z' });
		expect(occurredAt(null, null)).toEqual({ $gt: null });
	});

	it('keeps the "other" reason and the search apart, though both are an $or', () => {
		const all = conditions(filter({ type: 'adjust', reason: 'other', search: search() }));
		// Self-purchased exclusion, reason, search.
		expect(all.filter((c) => '$or' in c)).toHaveLength(3);
		expect(all).toContainEqual({
			$or: [
				{ adjust_reason: { $exists: false } },
				{
					adjust_reason: {
						$nin: ['expired', 'damaged', 'count_mismatch', 'lost', 'found', 'merge']
					}
				}
			]
		});
	});

	it('keeps adjust rows that have no flag or no reason: Mango would drop them under $nor alone', () => {
		const [, , , notSelfPurchased] = conditions(filter({ type: 'adjust' }));
		expect(notSelfPurchased.$or).toEqual([
			{ adjust_reason: { $exists: false } },
			{ 'lot.self_purchased': { $exists: false } },
			{ $nor: conditions(filter({ type: 'self_purchased' })).slice(2) }
		]);
	});

	it('ignores an adjust reason under another type', () => {
		expect(ledgerSelector(filter({ type: 'in', reason: 'lost' }))).toEqual(
			ledgerSelector(filter({ type: 'in' }))
		);
	});

	it('searches the row text and what the text was resolved to', () => {
		const or = conditions(
			filter({
				search: search({
					text: 'ป้า (1)',
					itemIds: ['item:1'],
					storagePointIds: ['p1'],
					adjustReasons: ['lost', 'other'],
					refPrefixes: ['donation'],
					donationIds: ['donation:1']
				})
			})
		)[2].$or as Record<string, unknown>[];
		const text = { $regex: '(?i)ป้า \\(1\\)' };
		expect(or.slice(0, 6)).toEqual([
			{ ref_id: text },
			{ 'lot.lot_no': text },
			{ 'lot.note': text },
			{ 'lot.storage_zone': text },
			{ note: text },
			{ created_by: text }
		]);
		expect(or).toContainEqual({ item_id: { $in: ['item:1'] } });
		expect(or).toContainEqual({ 'lot.storage_point_id': { $in: ['p1'] } });
		expect(or).toContainEqual({ ref_id: { $in: ['donation:1'] } });
		expect(or).toContainEqual({ ref_id: { $regex: '^donation:' } });
		expect(or).toContainEqual({ reason: 'adjust', adjust_reason: 'lost' });
		expect(or.at(-1)).toMatchObject({ reason: 'adjust', $or: expect.any(Array) });
	});

	it('adds no condition for a name nothing matches', () => {
		expect(conditions(filter({ search: search() }))[2].$or).toHaveLength(6);
	});
});

describe('search text', () => {
	it('is trimmed and capped at 100 characters', () => {
		expect(ledgerSearchText('  ข้าว ')).toBe('ข้าว');
		expect(ledgerSearchText('ก'.repeat(150))).toHaveLength(100);
	});

	it('never reaches the regex engine as a pattern', () => {
		const nasty = '(a+)+$ .*[x]{2}|^\\ ?/-';
		expect(new RegExp(`^${escapeRegex(nasty)}$`).test(nasty)).toBe(true);
		expect(new RegExp(escapeRegex('.*')).test('anything')).toBe(false);
	});
});

// ---- the counts, against the real map function and CouchDB's key order

const rank = (v: unknown) =>
	v === null ? 0 : typeof v === 'number' ? 1 : typeof v === 'string' ? 2 : Array.isArray(v) ? 3 : 4;
/** CouchDB collation for the keys of this view: a shorter array sorts first, `{}` sorts last. */
function compare(a: unknown, b: unknown): number {
	if (rank(a) !== rank(b)) return rank(a) - rank(b);
	if (Array.isArray(a) && Array.isArray(b)) {
		for (let i = 0; i < Math.min(a.length, b.length); i++) {
			const c = compare(a[i], b[i]);
			if (c !== 0) return c;
		}
		return a.length - b.length;
	}
	return typeof a === 'string' ? (a < b! ? -1 : a > b! ? 1 : 0) : 0;
}

function runView(docs: Record<string, unknown>[], queries: ViewQuery[]): ViewRow[][] {
	const keys: unknown[][] = [];
	const map = new Function(
		'doc',
		'emit',
		`(${SHELTER_DASHBOARD_VIEWS.views.stock_ledger_movements.map})(doc);`
	);
	for (const doc of docs) map(doc, (key: unknown[]) => keys.push(key));
	return queries.map(({ startkey, endkey, group_level }) => {
		const inRange = keys.filter((k) => compare(k, startkey) >= 0 && compare(k, endkey) <= 0);
		const groups = new Map<string, ViewRow>();
		for (const key of inRange) {
			const group = group_level ? key.slice(0, group_level) : null;
			const id = JSON.stringify(group);
			groups.set(id, { key: group, value: Number(groups.get(id)?.value ?? 0) + 1 });
		}
		return [...groups.values()];
	});
}

const doc = (over: Record<string, unknown>) => ({
	type: 'stock_ledger',
	qty: '1',
	item_id: 'item:1',
	occurred_at: '2026-12-25T05:00:00.000Z',
	...over
});
const DOCS = [
	doc({ reason: 'donation', ref_id: 'donation:a' }),
	doc({ reason: 'donation', ref_id: 'donation:a' }),
	doc({ reason: 'donation', ref_id: 'donation:b' }),
	// 23:30 on the 24th and 00:10 on the 26th, Bangkok.
	doc({ reason: 'donation', ref_id: 'donation:c', occurred_at: '2026-12-24T16:30:00.000Z' }),
	doc({ reason: 'donation', ref_id: 'donation:d', occurred_at: '2026-12-25T17:10:00.000Z' }),
	doc({ reason: 'requisition', qty: '-1' }),
	doc({ reason: 'distribute', qty: '-1' }),
	doc({ reason: 'transfer_out', qty: '-1' }),
	doc({ reason: 'transfer_in' }),
	doc({ reason: 'adjust', adjust_reason: 'lost', qty: '-1' }),
	doc({ reason: 'adjust', qty: '-1' }),
	doc({ reason: 'adjust', adjust_reason: 'found' }),
	doc({ reason: 'adjust', adjust_reason: 'found', lot: { self_purchased: true } })
];
const countsOf = (from: string | null, to: string | null) =>
	readMovementCounts(runView(DOCS, buildMovementCountQueries({ from, to })));

describe('movement counts', () => {
	it('counts one day, its donations included (from = to)', () => {
		const counts = countsOf('2026-12-25', '2026-12-25');
		expect(counts.donations).toBe(2);
		expect(counts.groups).toEqual({ in: 3, out: 2, adjust: 3, transfer: 2, self_purchased: 1 });
		expect(counts).toMatchObject({ kitchen: 1, writtenOff: 2, transferOut: 1, transferIn: 1 });
		expect(counts.adjustReasons).toMatchObject({ lost: 1, found: 1, other: 1, merge: 0 });
	});

	it('counts open ranges on either side', () => {
		expect(countsOf(null, null).donations).toBe(4);
		expect(countsOf('2026-12-25', null).donations).toBe(3);
		expect(countsOf(null, '2026-12-25').donations).toBe(3);
		expect(countsOf(null, '2026-12-24').groups.in).toBe(1);
		expect(countsOf('2026-12-26', null).groups).toMatchObject({ in: 1, out: 0 });
	});

	it('totals what a filter without a search matches', () => {
		const counts = countsOf('2026-12-25', '2026-12-25');
		expect(totalMovements(counts, 'all', 'all')).toBe(11);
		expect(totalMovements(counts, 'in', 'all')).toBe(3);
		expect(totalMovements(counts, 'adjust', 'all')).toBe(3);
		expect(totalMovements(counts, 'adjust', 'other')).toBe(1);
	});

	it('refuses an answer that does not line up with the queries', () => {
		expect(() => readMovementCounts([[]])).toThrow('stock_ledger_movements');
	});
});
