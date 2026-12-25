import { allDocsByIds, allDocsByType, findDocsPage, getDoc, putDoc } from '$lib/db/couch-db';
import { queryView } from '$lib/db/couch-view';
import { now, type AuthorContext } from '$lib/db/model';
import { parseQty, qtyLte } from '$lib/utils/qty';
import {
	assertDistributionLogIssuanceImmutable,
	assertDistributionLogCanBeVoided,
	buildTicketHistoryFindBody,
	createDistributionLog,
	distributionHistoryRowSchema,
	distributionLogDocSchema,
	HISTORY_PAGE_SIZE,
	readTicketCounts,
	readTicketItemTotals,
	TICKET_HISTORY_VIEW,
	TICKET_ITEM_TOTALS_VIEW,
	ticketCountsQuery,
	ticketItemTotalsQuery,
	ticketRecipientsQuery,
	type DistributionLog,
	type DistributionLogInput,
	type DistributionLogStatus,
	thailandDayBounds,
	type ReturnCondition,
	type TicketHistoryCounts,
	type TicketHistoryPage,
	type TicketHistoryQuery,
	type TicketItemTotals
} from '../../domain/food-supplies';
import { parseDocsOrSkip, type SkippedDoc } from './parse-or-skip';
import { NotFoundError, resolveShelterDbName, retryCas } from './shared';

/** Docs per `_find` page in `listByDistributedRange`. */
const FIND_PAGE_SIZE = 200;

/** Ids per `_all_docs` keys request in `getMany`. */
const GET_MANY_CHUNK_SIZE = 100;

export interface DistributionLogListFilter {
	ticket_id?: string;
	recipient_id?: string | null;
	item_id?: string;
	status?: DistributionLogStatus;
	is_returnable?: boolean;
}

/**
 * Whether a malformed raw doc could match `filter`. A filtered field that cannot be read (wrong type
 * or absent) counts as matching: it may be the very doc the caller is looking for.
 */
function rawMatchesFilter(raw: unknown, filter?: DistributionLogListFilter): boolean {
	if (!filter) return true;
	const doc = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
	const stringField = (key: 'ticket_id' | 'item_id' | 'status', want: string | undefined) =>
		!want || typeof doc[key] !== 'string' || doc[key] === want;
	if (!stringField('ticket_id', filter.ticket_id)) return false;
	if (!stringField('item_id', filter.item_id)) return false;
	if (!stringField('status', filter.status)) return false;
	if (
		filter.is_returnable !== undefined &&
		typeof doc.is_returnable === 'boolean' &&
		doc.is_returnable !== filter.is_returnable
	)
		return false;
	if (filter.recipient_id !== undefined) {
		const recipient = doc.recipient_id;
		const readable = recipient === null || typeof recipient === 'string';
		if (readable && recipient !== filter.recipient_id) return false;
	}
	return true;
}

export type PhysicalReturnReason = 'routine' | 'bulk_dropoff';
export type LoanResolutionReason = 'lost' | 'waived';

export interface RecordReturnInput {
	qty_returned: string;
	condition_on_return?: ReturnCondition;
	clear_reason: PhysicalReturnReason;
	bulk_pool_id?: string;
	notes?: string;
}

export interface RecordClearInput {
	clear_reason: LoanResolutionReason;
	notes: string;
}

export interface MutateLogCasOptions {
	/** Async hook run on every CAS attempt after the read and before the mutator (see `mutateLogCAS`). */
	beforeWrite?: (current: DistributionLog) => Promise<void>;
}

/** What the frontline desk reads about one ticket's logs (CR-281 part A). */
export interface TicketLogReader {
	/**
	 * One page of a ticket's logs, newest first (CR-281): a single `_find` on the ticket index with
	 * only the fields a history row shows. Without the index CouchDB refuses it and this rejects.
	 */
	findTicketHistoryPage(
		query: TicketHistoryQuery,
		bookmark?: string | null
	): Promise<TicketHistoryPage>;
	/** Chip numbers and handouts of a ticket; rejects when the view is not deployed. */
	countTicketHistory(ticketId: string): Promise<TicketHistoryCounts>;
	/** Distinct people a ticket was handed out to; rejects when the view is not deployed. */
	countTicketRecipients(ticketId: string): Promise<number>;
	/** Handed-out quantity per item of a ticket; rejects when the view is not deployed. */
	sumTicketItems(ticketId: string): Promise<TicketItemTotals>;
}

export interface DistributionLogRepository {
	create(
		logInput: DistributionLogInput | DistributionLog,
		ctx: AuthorContext
	): Promise<DistributionLog>;
	get(logId: string): Promise<DistributionLog | null>;
	/** Valid logs matching `filter`; malformed docs are skipped (see `listWithSkipped`). */
	list(filter?: DistributionLogListFilter): Promise<DistributionLog[]>;
	/**
	 * Like `list`, plus the malformed docs that could match `filter` (matched on their raw fields; an
	 * unreadable filtered field counts as matching). Write paths use it to fail closed.
	 */
	listWithSkipped(
		filter?: DistributionLogListFilter
	): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }>;
	/**
	 * Logs whose `distributed_at` falls in Thai calendar days `from`..`to` inclusive (`[00:00 of
	 * from, 24:00 of to)` UTC+7), read through `_find` page by page. A Mango index on `[type,
	 * distributed_at]` serves it; without the index CouchDB still answers by scanning. Any failed
	 * request rejects; a malformed day or a `to` before `from` throws a `RangeError`.
	 */
	listByDistributedRange(
		from: string,
		to: string
	): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }>;
	/**
	 * Every log whose `recipient_id` is `recipientId` in this shelter's db, voided ones included,
	 * read through `_find` page by page (Mango index `[type, recipient_id, status]`). Logs another
	 * person collected for them match; logs they collected for others do not (`recipient_id` only).
	 * Any failed request rejects.
	 */
	listByRecipient(
		recipientId: string
	): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }>;
	/**
	 * Batch get by id (`_all_docs` keys, chunked). Ids with no doc are simply absent from `items`;
	 * malformed docs are reported in `skipped` instead of failing the read.
	 */
	getMany(ids: readonly string[]): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }>;
	/**
	 * Read -> mutate -> put with `_rev` (409 re-reads and retries). The mutator is synchronous and
	 * may run again on a retry. `options.beforeWrite` is awaited on EVERY attempt, right after the
	 * log was read and before the mutator runs, for checks that need I/O against that fresh read.
	 */
	mutateLogCAS(
		logId: string,
		mutator: (current: DistributionLog) => DistributionLog,
		options?: MutateLogCasOptions
	): Promise<DistributionLog>;
	recordReturn(
		logId: string,
		input: RecordReturnInput,
		ctx: AuthorContext
	): Promise<DistributionLog>;
	recordClear(logId: string, input: RecordClearInput, ctx: AuthorContext): Promise<DistributionLog>;
	recordVoid(logId: string, ctx: AuthorContext, notes?: string): Promise<DistributionLog>;
}

export class DistributionLogRemoteRepository implements DistributionLogRepository, TicketLogReader {
	private readonly dbName: string;

	constructor(shelterCodeOrDbName: string) {
		this.dbName = shelterCodeOrDbName.startsWith('shelter_')
			? shelterCodeOrDbName
			: resolveShelterDbName(shelterCodeOrDbName);
	}

	async create(
		logInput: DistributionLogInput | DistributionLog,
		ctx: AuthorContext
	): Promise<DistributionLog> {
		let doc: DistributionLog;
		if ('_id' in logInput && logInput.type === 'distribution_log') {
			doc = distributionLogDocSchema.parse(logInput);
		} else {
			doc = createDistributionLog(logInput as DistributionLogInput, ctx);
		}
		return putDoc(this.dbName, doc);
	}

	async get(logId: string): Promise<DistributionLog | null> {
		const raw = await getDoc<DistributionLog>(this.dbName, logId);
		if (!raw) return null;
		return distributionLogDocSchema.parse(raw);
	}

	async listByDistributedRange(
		from: string,
		to: string
	): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }> {
		const { start } = thailandDayBounds(from);
		const { end } = thailandDayBounds(to);
		if (end <= start) throw new RangeError(`Range ends before it starts: ${from}..${to}`);
		return this.findAllPages({
			type: 'distribution_log',
			distributed_at: { $gte: start, $lt: end }
		});
	}

	async listByRecipient(
		recipientId: string
	): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }> {
		// `status` is not filtered: `$gt: null` only puts every indexed field in the selector so
		// the `[type, recipient_id, status]` index can answer it (voided logs are wanted too).
		return this.findAllPages({
			type: 'distribution_log',
			recipient_id: recipientId,
			status: { $gt: null }
		});
	}

	async findTicketHistoryPage(
		query: TicketHistoryQuery,
		bookmark?: string | null
	): Promise<TicketHistoryPage> {
		const page = await findDocsPage<unknown>(
			this.dbName,
			buildTicketHistoryFindBody(query, bookmark)
		);
		const rowCount = page.docs.length;
		return {
			rows: page.docs.flatMap((doc) => distributionHistoryRowSchema.safeParse(doc).data ?? []),
			rowCount,
			// Judged on what CouchDB answered: a dropped row does not make the page the last one.
			bookmark: rowCount === HISTORY_PAGE_SIZE ? page.bookmark : null
		};
	}

	async countTicketHistory(ticketId: string): Promise<TicketHistoryCounts> {
		return readTicketCounts(
			await queryView(this.dbName, TICKET_HISTORY_VIEW, ticketCountsQuery(ticketId))
		);
	}

	async countTicketRecipients(ticketId: string): Promise<number> {
		const query = ticketRecipientsQuery(ticketId);
		return (await queryView(this.dbName, TICKET_HISTORY_VIEW, query)).length;
	}

	async sumTicketItems(ticketId: string): Promise<TicketItemTotals> {
		return readTicketItemTotals(
			await queryView(this.dbName, TICKET_ITEM_TOTALS_VIEW, ticketItemTotalsQuery(ticketId))
		);
	}

	/** Reads every page of `_find` for `selector` by bookmark; any failed request rejects. */
	private async findAllPages(
		selector: Record<string, unknown>
	): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }> {
		const docs: unknown[] = [];
		let bookmark: string | undefined;
		for (;;) {
			const page = await findDocsPage<unknown>(this.dbName, {
				selector,
				limit: FIND_PAGE_SIZE,
				...(bookmark ? { bookmark } : {})
			});
			docs.push(...page.docs);
			if (page.docs.length < FIND_PAGE_SIZE || !page.bookmark || page.bookmark === bookmark) break;
			bookmark = page.bookmark;
		}
		return parseDocsOrSkip<DistributionLog>(docs, distributionLogDocSchema);
	}

	async getMany(
		ids: readonly string[]
	): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }> {
		const unique = [...new Set(ids)];
		const raws: unknown[] = [];
		for (let i = 0; i < unique.length; i += GET_MANY_CHUNK_SIZE) {
			raws.push(
				...(await allDocsByIds<DistributionLog>(
					this.dbName,
					unique.slice(i, i + GET_MANY_CHUNK_SIZE),
					(d): d is DistributionLog => typeof d === 'object' && d !== null
				))
			);
		}
		return parseDocsOrSkip<DistributionLog>(raws, distributionLogDocSchema);
	}

	async list(filter?: DistributionLogListFilter): Promise<DistributionLog[]> {
		return (await this.listWithSkipped(filter)).items;
	}

	async listWithSkipped(
		filter?: DistributionLogListFilter
	): Promise<{ items: DistributionLog[]; skipped: SkippedDoc[] }> {
		const docs = await allDocsByType<DistributionLog>(
			this.dbName,
			'distribution_log',
			(d): d is DistributionLog =>
				typeof d === 'object' && d !== null && (d as { type?: string }).type === 'distribution_log'
		);
		const { items, skipped } = parseDocsOrSkip<DistributionLog>(docs, distributionLogDocSchema);
		const rawById = new Map(docs.map((d) => [(d as { _id?: unknown })._id, d]));
		return {
			items: items.filter((log) => {
				if (filter?.ticket_id && log.ticket_id !== filter.ticket_id) return false;
				if (filter?.item_id && log.item_id !== filter.item_id) return false;
				if (filter?.status && log.status !== filter.status) return false;
				if (filter?.is_returnable !== undefined && log.is_returnable !== filter.is_returnable)
					return false;
				if (filter?.recipient_id !== undefined && log.recipient_id !== filter.recipient_id)
					return false;
				return true;
			}),
			skipped: skipped.filter((s) => rawMatchesFilter(rawById.get(s._id), filter))
		};
	}

	async mutateLogCAS(
		logId: string,
		mutator: (current: DistributionLog) => DistributionLog,
		options?: MutateLogCasOptions
	): Promise<DistributionLog> {
		return retryCas(async () => {
			const current = await this.get(logId);
			if (!current) {
				throw new NotFoundError(`Distribution log ${logId} not found`);
			}
			await options?.beforeWrite?.(current);

			const computed = mutator(current);
			// Same reference = "nothing to write" (e.g. an already-applied bulk entry); mirrors the pool repo.
			if (computed === current) return current;
			assertDistributionLogIssuanceImmutable(current, computed);

			const next = distributionLogDocSchema.parse({
				...computed,
				_id: current._id,
				_rev: current._rev,
				shelter_code: current.shelter_code,
				updated_at: now()
			});

			return putDoc(this.dbName, next);
		});
	}

	async recordReturn(
		logId: string,
		input: RecordReturnInput,
		ctx: AuthorContext
	): Promise<DistributionLog> {
		return this.mutateLogCAS(logId, (current) => {
			if (!current.is_returnable) {
				throw new Error(`Cannot return non-returnable distribution log ${logId}`);
			}
			if (['returned', 'lost', 'waived', 'voided'].includes(current.status)) {
				throw new Error(`Distribution log ${logId} is already closed as ${current.status}`);
			}
			if (input.clear_reason !== 'routine' && input.clear_reason !== 'bulk_dropoff') {
				throw new Error(
					`Invalid clear_reason '${input.clear_reason}' for physical return; use recordClear for non-physical resolutions`
				);
			}
			if (input.clear_reason === 'bulk_dropoff' && !input.bulk_pool_id) {
				throw new Error('bulk_dropoff requires bulk_pool_id');
			}

			const returnedQtyDec = parseQty(input.qty_returned);
			const totalQtyDec = parseQty(current.qty);
			if (returnedQtyDec.isNegative() || returnedQtyDec.isZero()) {
				throw new Error('qty_returned must be positive');
			}
			if (!qtyLte(input.qty_returned, current.qty)) {
				throw new Error(
					`qty_returned (${input.qty_returned}) cannot exceed issued qty (${current.qty})`
				);
			}

			const nextStatus: DistributionLogStatus = returnedQtyDec.eq(totalQtyDec)
				? 'returned'
				: 'partially_returned';

			return {
				...current,
				status: nextStatus,
				qty_returned: input.qty_returned,
				condition_on_return: input.condition_on_return,
				clear_reason: input.clear_reason,
				bulk_pool_id: input.bulk_pool_id,
				returned_at: now(),
				returned_by: ctx.createdBy,
				...(input.notes ? { notes: input.notes } : {})
			};
		});
	}

	async recordClear(
		logId: string,
		input: RecordClearInput,
		ctx: AuthorContext
	): Promise<DistributionLog> {
		return this.mutateLogCAS(logId, (current) => {
			if (!current.is_returnable) {
				throw new Error(`Cannot clear non-returnable distribution log ${logId}`);
			}
			if (['returned', 'lost', 'waived', 'voided'].includes(current.status)) {
				throw new Error(`Distribution log ${logId} is already closed as ${current.status}`);
			}
			if (input.clear_reason !== 'lost' && input.clear_reason !== 'waived') {
				throw new Error(
					`Invalid clear_reason '${input.clear_reason}' for recordClear; use recordReturn for physical returns`
				);
			}
			if (!input.notes || !input.notes.trim()) {
				throw new Error(`notes are required when clearing a loan as ${input.clear_reason}`);
			}

			return {
				...current,
				status: input.clear_reason,
				clear_reason: input.clear_reason,
				returned_at: now(),
				returned_by: ctx.createdBy,
				notes: input.notes.trim()
			};
		});
	}

	async recordVoid(logId: string, ctx: AuthorContext, notes?: string): Promise<DistributionLog> {
		return this.mutateLogCAS(logId, (current) => {
			if (current.status === 'voided') {
				return current;
			}
			assertDistributionLogCanBeVoided(current);
			return {
				...current,
				status: 'voided',
				voided_at: now(),
				voided_by: ctx.createdBy,
				...(notes ? { notes } : {})
			};
		});
	}
}
