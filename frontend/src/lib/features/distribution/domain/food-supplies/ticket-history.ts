import type { ViewQuery, ViewRow } from '$lib/db/couch-view';
import { qtyFromUnits } from '$lib/utils/qty';
import type { DistributionHistoryRow } from './distribution-log';

/**
 * How the frontline desk reads one ticket's `distribution_log` (CR-281 part A): a page of the
 * history panel by the `(type, ticket_id, distributed_at)` index, and its numbers and the per-item
 * totals from `_design/app` views. Pure: the repository does the reads.
 */

export type HistoryFilter = 'all' | 'override' | 'expired' | 'voided';

/** A search box text resolved to what the logs themselves hold. */
export interface TicketHistorySearch {
	/** From {@link historySearchText}; matched as plain text, any case. */
	text: string;
	/** Recipients whose name holds the text. */
	recipientIds: readonly string[];
}

export interface TicketHistoryQuery {
	ticketId: string;
	filter: HistoryFilter;
	/** `null` = the search box is empty. */
	search: TicketHistorySearch | null;
}

/** One `_find` answer; malformed rows are left out of `rows` but still counted. */
export interface TicketHistoryPage {
	rows: DistributionHistoryRow[];
	/** Rows CouchDB answered. */
	rowCount: number;
	/** Where the next page starts; `null` = this was the last one. */
	bookmark: string | null;
}

export interface TicketHistoryCounts {
	/** Rows behind each chip, voided ones included. */
	chips: Record<HistoryFilter, number>;
	/** Handouts that were not voided. */
	handouts: number;
}

type Selector = Record<string, unknown>;

export const HISTORY_PAGE_SIZE = 20;
export const HISTORY_SEARCH_MAX = 100;

/** `ddoc` and `name` of `DISTRIBUTION_LOG_TICKET_MANGO_INDEX`. */
export const TICKET_HISTORY_INDEX = 'distlog-type-ticket-distributed-at-idx';
export const TICKET_HISTORY_VIEW = 'distribution_log_by_ticket';
export const TICKET_ITEM_TOTALS_VIEW = 'distribution_log_by_ticket_item';

/** What a history row shows; nothing else about the recipient leaves CouchDB. */
export const TICKET_HISTORY_FIELDS = [
	'_id',
	'item_id',
	'qty',
	'recipient_type',
	'recipient_id',
	'status',
	'is_returnable',
	'is_override',
	'override_reason',
	'is_expired_warning',
	'clear_reason',
	'bulk_pool_id',
	'distributed_at'
] as const;

const FILTER_SELECTORS: Record<HistoryFilter, Selector[]> = {
	all: [],
	override: [{ is_override: true }],
	expired: [{ is_expired_warning: true }],
	voided: [{ status: 'voided' }]
};

/** The search text as it is matched: trimmed, at most 100 characters. */
export function historySearchText(raw: string): string {
	return Array.from(raw.trim()).slice(0, HISTORY_SEARCH_MAX).join('').trim();
}

/** Text as a literal inside a CouchDB `$regex` (PCRE), so typed text is never a pattern. */
function escapeRegex(text: string): string {
	return text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
}

function searchSelector({ text, recipientIds }: TicketHistorySearch): Selector {
	return {
		$or: [
			{ override_reason: { $regex: `(?i)${escapeRegex(text)}` } },
			...(/^(evacuee|volunteer|user):/.test(text) ? [{ recipient_id: text }] : []),
			...(recipientIds.length > 0 ? [{ recipient_id: { $in: recipientIds } }] : [])
		]
	};
}

/** `_find` body of one page after `bookmark`, newest first. */
export function buildTicketHistoryFindBody(query: TicketHistoryQuery, bookmark?: string | null) {
	return {
		selector: {
			$and: [
				{ type: 'distribution_log' },
				{ ticket_id: query.ticketId },
				...FILTER_SELECTORS[query.filter],
				...(query.search ? [searchSelector(query.search)] : [])
			]
		},
		sort: [{ type: 'desc' }, { ticket_id: 'desc' }, { distributed_at: 'desc' }],
		use_index: TICKET_HISTORY_INDEX,
		fields: TICKET_HISTORY_FIELDS,
		limit: HISTORY_PAGE_SIZE,
		...(bookmark ? { bookmark } : {})
	};
}

/** Rows of every kind for one ticket, one row per kind. */
export function ticketCountsQuery(ticketId: string): ViewQuery {
	return { startkey: [ticketId], endkey: [ticketId, {}], group_level: 2 };
}

/** A kind with no row has none: the view answers no row for it, not a zero. */
export function readTicketCounts(rows: readonly ViewRow[]): TicketHistoryCounts {
	const byKind = new Map(rows.map((row) => [(row.key as unknown[])[1], Number(row.value)]));
	const count = (kind: HistoryFilter | 'person') => byKind.get(kind) ?? 0;
	return {
		chips: {
			all: count('all'),
			override: count('override'),
			expired: count('expired'),
			voided: count('voided')
		},
		handouts: count('person')
	};
}

/** One row per distinct recipient of a ticket. */
export function ticketRecipientsQuery(ticketId: string): ViewQuery {
	return { startkey: [ticketId, 'person'], endkey: [ticketId, 'person', {}], group_level: 4 };
}

/** One row per item of a ticket, value = units of 1/10,000. */
export function ticketItemTotalsQuery(ticketId: string): ViewQuery {
	return { startkey: [ticketId], endkey: [ticketId, {}], group_level: 2 };
}

/** Handed-out quantity by item id; an item missing here was never handed out. */
export type TicketItemTotals = Readonly<Record<string, string>>;

export function readTicketItemTotals(rows: readonly ViewRow[]): TicketItemTotals {
	return Object.fromEntries(
		rows.map((row) => [String((row.key as unknown[])[1]), qtyFromUnits(Number(row.value))])
	);
}
