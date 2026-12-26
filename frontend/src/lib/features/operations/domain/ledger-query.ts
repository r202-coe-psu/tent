import type { ViewQuery, ViewRow } from '$lib/db/couch-view';
import { adjustReasonSchema, type AdjustReason, type LedgerReason } from './operations';

/**
 * How the stock movements tab reads `stock_ledger` (CR-281 part C): one page of a date range by
 * the `(type, occurred_at, _id)` index, and the card numbers and totals from the
 * `stock_ledger_movements` view. Pure: the repository does the reads.
 */

/**
 * The movement kinds the movements tab groups ledger rows into. `self_purchased` is not a
 * reason: it is a manual receipt flagged "ซื้อเอง" (CR-234 FR-9), which would otherwise count
 * as an `adjust`.
 */
export type LedgerGroup = 'in' | 'out' | 'adjust' | 'transfer' | 'self_purchased';
export type LedgerTypeFilter = LedgerGroup | 'all';
export type LedgerReasonFilter = AdjustReason | 'all';

/** Inclusive Bangkok-day bounds, `YYYY-MM-DD`; `null` = open on that side. */
export interface DayRange {
	from: string | null;
	to: string | null;
}

/** A search box text resolved to what the ledger rows themselves hold. */
export interface LedgerSearch {
	/** Trimmed and capped by {@link ledgerSearchText}; matched as plain text, any case. */
	text: string;
	/** Items whose name holds the text. */
	itemIds: readonly string[];
	/** Storage points whose name holds the text. */
	storagePointIds: readonly string[];
	/** Adjust reasons whose Thai label holds the text. */
	adjustReasons: readonly AdjustReason[];
	/** `ref_id` prefixes whose document name holds the text. */
	refPrefixes: readonly string[];
	/** Received donations whose donor is named by the text. */
	donationIds: readonly string[];
}

export interface LedgerFilter {
	range: DayRange;
	type: LedgerTypeFilter;
	/** Only read while `type` is `adjust`. */
	reason: LedgerReasonFilter;
	/** `null` = the search box is empty. */
	search: LedgerSearch | null;
}

type Selector = Record<string, unknown>;

/** `ddoc` and `name` of `STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX`. */
export const LEDGER_OCCURRED_AT_INDEX = 'stock-ledger-by-occurred-at';
export const LEDGER_MOVEMENTS_VIEW = 'stock_ledger_movements';

const LEDGER_SORT = [{ type: 'desc' }, { occurred_at: 'desc' }, { _id: 'desc' }] as const;

/** What a movements row, its CSV line and the type guard need; nothing else leaves CouchDB. */
export const LEDGER_ROW_FIELDS = [
	'_id',
	'type',
	'item_id',
	'qty',
	'unit',
	'reason',
	'adjust_reason',
	'ref_id',
	'note',
	'lot.lot_no',
	'lot.note',
	'lot.storage_zone',
	'lot.storage_point_id',
	'lot.self_purchased',
	'occurred_at',
	'created_by'
] as const;

const SEARCH_FIELDS = [
	'ref_id',
	'lot.lot_no',
	'lot.note',
	'lot.storage_zone',
	'note',
	'created_by'
] as const;

export const LEDGER_SEARCH_MAX = 100;

/** The search text as it is matched: trimmed, at most 100 characters. */
export function ledgerSearchText(raw: string): string {
	return Array.from(raw.trim()).slice(0, LEDGER_SEARCH_MAX).join('').trim();
}

/** Text as a literal inside a CouchDB `$regex` (PCRE), so typed text is never a pattern. */
export function escapeRegex(text: string): string {
	return text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
}

const DAY_MS = 24 * 60 * 60 * 1000;
const bangkokMidnight = (day: string) => new Date(`${day}T00:00:00+07:00`);

function occurredAtSelector({ from, to }: DayRange): Selector {
	if (!from && !to) return { $gt: null };
	return {
		...(from ? { $gte: bangkokMidnight(from).toISOString() } : {}),
		...(to ? { $lt: new Date(bangkokMidnight(to).getTime() + DAY_MS).toISOString() } : {})
	};
}

/** Same rule as the `self_purchased` group of the view and `isSelfPurchasedReceipt`. */
const SELF_PURCHASED: Selector = {
	reason: 'adjust',
	adjust_reason: 'found',
	'lot.self_purchased': true,
	qty: { $not: { $regex: '^-' } }
};

export const LEDGER_REASONS_BY_TYPE = {
	in: ['receive', 'donation', 'distribution_return'],
	out: ['distribute', 'requisition'],
	transfer: ['transfer_out', 'transfer_in']
} as const satisfies Partial<Record<LedgerGroup, readonly LedgerReason[]>>;

function typeSelector(type: LedgerTypeFilter): Selector[] {
	switch (type) {
		case 'all':
			return [];
		case 'self_purchased':
			return [SELF_PURCHASED];
		case 'adjust':
			// Mango reads a negated condition on a missing field as "no match", so `$nor` alone would
			// drop every adjust row without the flag or without an adjust reason.
			return [
				{ reason: 'adjust' },
				{
					$or: [
						{ adjust_reason: { $exists: false } },
						{ 'lot.self_purchased': { $exists: false } },
						{ $nor: [SELF_PURCHASED] }
					]
				}
			];
		default:
			return [{ reason: { $in: LEDGER_REASONS_BY_TYPE[type] } }];
	}
}

const NAMED_ADJUST_REASONS = adjustReasonSchema.options.filter((reason) => reason !== 'other');

/** Rows of one adjust reason; a row with none or an unknown one reads as `other` (CR-143 FR-C4). */
function adjustReasonSelector(reason: AdjustReason): Selector {
	return reason === 'other'
		? {
				$or: [
					{ adjust_reason: { $exists: false } },
					{ adjust_reason: { $nin: NAMED_ADJUST_REASONS } }
				]
			}
		: { adjust_reason: reason };
}

function searchSelector(search: LedgerSearch): Selector {
	const contains = { $regex: `(?i)${escapeRegex(search.text)}` };
	const oneOf = (field: string, values: readonly string[]): Selector[] =>
		values.length > 0 ? [{ [field]: { $in: values } }] : [];
	return {
		$or: [
			...SEARCH_FIELDS.map((field) => ({ [field]: contains })),
			...oneOf('item_id', search.itemIds),
			...oneOf('lot.storage_point_id', search.storagePointIds),
			...oneOf('ref_id', search.donationIds),
			...search.refPrefixes.map((prefix) => ({
				ref_id: { $regex: `^${escapeRegex(prefix)}:` }
			})),
			...search.adjustReasons.map((reason) => ({
				reason: 'adjust',
				...adjustReasonSelector(reason)
			}))
		]
	};
}

/** Every condition under one `$and`: the reason filter and the search are both an `$or`. */
export function ledgerSelector(filter: LedgerFilter): Selector {
	return {
		$and: [
			{ type: 'stock_ledger' },
			{ occurred_at: occurredAtSelector(filter.range) },
			...typeSelector(filter.type),
			...(filter.type === 'adjust' && filter.reason !== 'all'
				? [adjustReasonSelector(filter.reason)]
				: []),
			...(filter.search ? [searchSelector(filter.search)] : [])
		]
	};
}

/** `_find` body of `limit` rows after `bookmark`, newest first. */
export function buildLedgerFindBody(
	filter: LedgerFilter,
	options: { limit: number; bookmark?: string | null; fields?: readonly string[] }
) {
	return {
		selector: ledgerSelector(filter),
		sort: LEDGER_SORT,
		use_index: LEDGER_OCCURRED_AT_INDEX,
		fields: options.fields ?? LEDGER_ROW_FIELDS,
		limit: options.limit,
		...(options.bookmark ? { bookmark: options.bookmark } : {})
	};
}

/** Every row, whatever the date: what "does this shelter have any movement?" asks. */
export const ANY_LEDGER_FILTER: LedgerFilter = {
	range: { from: null, to: null },
	type: 'all',
	reason: 'all',
	search: null
};

// ------------------------------------------------------------------ card numbers and totals

/** How many movements of a date range fall into each group, from `stock_ledger_movements`. */
export interface LedgerMovementCounts {
	groups: Record<LedgerGroup, number>;
	/** Adjust rows per reason. */
	adjustReasons: Record<AdjustReason, number>;
	/** `out` rows that went to the kitchen. */
	kitchen: number;
	/** Adjust rows that took stock away. */
	writtenOff: number;
	transferOut: number;
	transferIn: number;
	/** Distinct donations behind the `donation` rows. */
	donations: number;
}

const GROUPS: readonly LedgerGroup[] = ['in', 'out', 'adjust', 'transfer', 'self_purchased'];
const DONATION_PREFIX = ['in', 'donation_source'];

/** One counted key prefix per query, in the order the queries are sent. */
const COUNTED_PREFIXES: readonly (readonly [string, string])[] = [
	...GROUPS.map((group) => [group, ''] as const),
	['out', 'requisition'],
	['adjust', 'written_off'],
	...adjustReasonSchema.options.map((reason) => ['adjust', `reason:${reason}`] as const),
	['transfer', 'transfer_out'],
	['transfer', 'transfer_in']
];

/** The queries of one `POST …/stock_ledger_movements/queries`; read back by {@link readMovementCounts}. */
export function buildMovementCountQueries({ from, to }: DayRange): ViewQuery[] {
	const start = (prefix: readonly string[]) => (from ? [...prefix, from] : [...prefix]);
	return [
		...COUNTED_PREFIXES.map((prefix): ViewQuery => ({
			startkey: start(prefix),
			endkey: [...prefix, to ?? {}],
			reduce: true
		})),
		{
			startkey: start(DONATION_PREFIX),
			// This key has a fourth part, `ref_id`. A shorter array sorts first, so ending at
			// `[…, to]` would leave out every donation of the last day.
			endkey: to ? [...DONATION_PREFIX, to, {}] : [...DONATION_PREFIX, {}],
			reduce: true,
			group_level: 4
		}
	];
}

export function readMovementCounts(results: readonly (readonly ViewRow[])[]): LedgerMovementCounts {
	if (results.length !== COUNTED_PREFIXES.length + 1) {
		throw new Error(`stock_ledger_movements answered ${results.length} queries`);
	}
	const count = (group: string, name: string) => {
		const index = COUNTED_PREFIXES.findIndex(([g, n]) => g === group && n === name);
		// A reduce over no rows answers no row, not a zero.
		return Number(results[index][0]?.value ?? 0);
	};
	const donationRows = results[COUNTED_PREFIXES.length];
	return {
		groups: Object.fromEntries(GROUPS.map((group) => [group, count(group, '')])) as Record<
			LedgerGroup,
			number
		>,
		adjustReasons: Object.fromEntries(
			adjustReasonSchema.options.map((reason) => [reason, count('adjust', `reason:${reason}`)])
		) as Record<AdjustReason, number>,
		kitchen: count('out', 'requisition'),
		writtenOff: count('adjust', 'written_off'),
		transferOut: count('transfer', 'transfer_out'),
		transferIn: count('transfer', 'transfer_in'),
		donations: new Set(donationRows.map((row) => (row.key as unknown[])[3])).size
	};
}

/** Rows a filter without a search text matches. */
export function totalMovements(
	counts: LedgerMovementCounts,
	type: LedgerTypeFilter,
	reason: LedgerReasonFilter
): number {
	if (type === 'all') return GROUPS.reduce((sum, group) => sum + counts.groups[group], 0);
	if (type === 'adjust' && reason !== 'all') return counts.adjustReasons[reason];
	return counts.groups[type];
}

/** One row per item that ever had a self-purchased lot. */
export const SELF_PURCHASED_ITEMS_QUERY: ViewQuery = {
	startkey: ['self_purchased', 'item'],
	endkey: ['self_purchased', 'item', {}],
	reduce: true,
	group_level: 3
};
