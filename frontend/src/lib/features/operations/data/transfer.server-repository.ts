import { adminRaw } from '$lib/server/couch-admin';
import type { AuthorContext } from '$lib/db/model';
import { shelterDbName, TRANSFER_MANGO_INDEXES } from '$lib/server/shelter-access-design';
import {
	createTransfer,
	dispatchTransfer,
	receiveTransfer,
	cancelTransfer,
	disputeTransfer,
	resumeTransfer,
	isStockTransfer,
	isStockLedger,
	stockBalance,
	transferFilterSchema,
	type StockTransfer,
	type StockLedger,
	type TransferInput,
	type TransferStatus,
	type TransferFilter
} from '../domain/operations';
import {
	assertActorMayTransition,
	TransferAuthorizationError
} from '../domain/transfer.authorization';
import { formatUnit, type UnitOfMeasure } from '$lib/features/catalog/server';
import { formatQty, qtyAbs, qtyGte } from '$lib/utils/qty';

/**
 * Server-only repository for `stock_transfer` (CR-059 Flow 1 / T-13) — writes
 * `central_ops` via `adminRaw`, mirroring `referral.server-repository.ts`.
 *
 * Retry-safety note (CR-059 decision 2026-08-22): ledger entries use the same
 * `stock_ledger:{ulid}` `_id` as every other ledger reason (no deterministic id
 * — that would change stable-core `_id` pattern). Instead, `transition()` checks
 * whether a ledger with this transfer's `ref_id` + `item_id` + `reason` already
 * exists before writing (per item, so multi-item transfers can't have one item's
 * ledger entry shadow another's), so retrying the 409 loop in
 * `[id]/transition/+server.ts` cannot double-write. There is no mirror-write into
 * the other shelter's DB this round
 * (see CR-059 Decision Log 2026-08-22) — cross-shelter status sync is
 * refetch-on-interaction, same as `referral` today.
 *
 * The same already-written check also gates the `shipped` sufficiency check: a
 * retry after the ledger write succeeded but the final `central_ops` PUT below
 * failed must not re-validate stock against a balance this transfer's own
 * (already-committed) ledger entries already reduced — `assertSufficientStock`
 * only runs against ledger entries still pending, never ones already written.
 */

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_NOT_FOUND = 404;
const HTTP_FORBIDDEN = 403;
const HTTP_UNPROCESSABLE = 422;
const HTTP_INTERNAL_ERROR = 500;

const LEDGER_PAGE_SIZE = 1000;
/** Safety cap per item: 100,000 rows or more block the dispatch instead of being cut short. */
const LEDGER_MAX_PAGES = 100;

export class TransferServerRepositoryError extends Error {
	constructor(
		message: string,
		public readonly status: number,
		public readonly details?: unknown
	) {
		super(message);
		this.name = 'TransferServerRepositoryError';
	}
}

/** The stock check could not read the whole ledger, so nothing was dispatched (#1738). */
function incompleteLedgerError(details?: unknown): TransferServerRepositoryError {
	return new TransferServerRepositoryError(
		'อ่านประวัติสต็อกได้ไม่ครบ จึงตรวจยอดคงเหลือไม่ได้และยังไม่ได้ส่งมอบ กรุณาแจ้งผู้ดูแลระบบ',
		HTTP_INTERNAL_ERROR,
		details
	);
}

/** Whether this transfer's ledger row exists is unknown, so writing it is not safe. */
function ledgerCheckError(details?: unknown): TransferServerRepositoryError {
	return new TransferServerRepositoryError(
		'ตรวจไม่ได้ว่าใบโอนนี้บันทึกสต็อกไปแล้วหรือยัง จึงยังไม่ดำเนินการต่อ กรุณาลองใหม่',
		HTTP_INTERNAL_ERROR,
		details
	);
}

interface MangoFindResponse {
	// `unknown[]` (not `Record<string, unknown>[]`) — StockTransfer/StockLedger are hand-written
	// `interface`s, not Zod-inferred type aliases, so `.filter(isX)`'s type-guard narrowing only
	// type-checks against an `unknown` element type (interfaces aren't implicitly index-signature
	// compatible the way `type` aliases are).
	docs: unknown[];
	bookmark?: string;
	warning?: string;
}

interface PutResultResponse {
	ok: boolean;
	id: string;
	rev: string;
}

let centralOpsDbCreated = false;
async function ensureCentralDb() {
	if (centralOpsDbCreated) return;
	const { status } = await adminRaw('/central_ops', 'PUT');
	if (status === 201 || status === 412 || status === 200) {
		centralOpsDbCreated = true;
		for (const def of TRANSFER_MANGO_INDEXES) {
			await adminRaw('/central_ops/_index', 'POST', def);
		}
	}
}

export class TransferServerRepository {
	constructor(
		private readonly dbName: string,
		private readonly contextShelterCode: string
	) {}

	private async couchGet<T>(dbName: string, path: string): Promise<{ status: number; data: T }> {
		if (dbName === 'central_ops') await ensureCentralDb();
		const res = await adminRaw(`/${dbName}${path}`, 'GET');
		return { status: res.status, data: res.data as T };
	}

	private async couchPost<T>(
		dbName: string,
		path: string,
		body: unknown
	): Promise<{ status: number; data: T }> {
		if (dbName === 'central_ops') await ensureCentralDb();
		const res = await adminRaw(`/${dbName}${path}`, 'POST', body);
		return { status: res.status, data: res.data as T };
	}

	private async couchPut<T>(
		dbName: string,
		path: string,
		body: unknown
	): Promise<{ status: number; data: T }> {
		if (dbName === 'central_ops') await ensureCentralDb();
		const res = await adminRaw(`/${dbName}${path}`, 'PUT', body);
		return { status: res.status, data: res.data as T };
	}

	private async putDoc(dbName: string, doc: { _id: string; _rev?: string }): Promise<string> {
		const { status, data } = await this.couchPut<PutResultResponse>(
			dbName,
			`/${encodeURIComponent(doc._id)}`,
			doc
		);
		if (status !== HTTP_CREATED && status !== HTTP_OK) {
			throw new TransferServerRepositoryError(
				`Failed to write ${doc._id} in ${dbName}`,
				status,
				data
			);
		}
		return data.rev;
	}

	/** Retry-safety state-check (see file header) — has this transition's ledger entry already
	 * been written for this transfer? Throws when CouchDB does not answer: guessing "no" would
	 * deduct the same stock twice. */
	private async ledgerAlreadyWritten(
		dbName: string,
		transferId: string,
		itemId: string,
		reason: string
	): Promise<boolean> {
		const { status, data } = await this.couchPost<Partial<MangoFindResponse> | null>(
			dbName,
			'/_find',
			{
				selector: { type: 'stock_ledger', ref_id: transferId, item_id: itemId, reason },
				limit: 1,
				fields: ['_id']
			}
		).catch((e: unknown) => {
			throw ledgerCheckError(e);
		});
		if (status !== HTTP_OK || !Array.isArray(data?.docs)) throw ledgerCheckError(data);
		return data.docs.length > 0;
	}

	/** Every ledger row of one item, or a throw: a balance summed from part of the ledger can be
	 * wrong in either direction (#1738). One equality read per item, because an `$in` cannot
	 * range-scan `ledger-type-itemid-idx` and would read the shelter's whole ledger. */
	private async readFullLedger(dbName: string, itemId: string): Promise<StockLedger[]> {
		const ledger: StockLedger[] = [];
		let bookmark: string | undefined;
		for (let page = 0; page < LEDGER_MAX_PAGES; page++) {
			const { status, data } = await this.couchPost<Partial<MangoFindResponse> | null>(
				dbName,
				'/_find',
				{
					selector: { type: 'stock_ledger', item_id: itemId },
					limit: LEDGER_PAGE_SIZE,
					...(bookmark ? { bookmark } : {})
				}
			).catch((e: unknown) => {
				// `adminRaw` rejects on a timeout or network error.
				throw incompleteLedgerError(e);
			});
			if (status !== HTTP_OK || !Array.isArray(data?.docs)) throw incompleteLedgerError(data);
			ledger.push(...data.docs.filter(isStockLedger));
			if (data.docs.length < LEDGER_PAGE_SIZE) return ledger;
			if (!data.bookmark || data.bookmark === bookmark) break;
			bookmark = data.bookmark;
		}
		throw incompleteLedgerError();
	}

	/** Mirrors `OperationsRemoteRepository.distributeStock`'s balance check (same non-atomic
	 * read-then-write caveat), run against the source shelter's own DB via admin access. */
	private async assertSufficientStock(
		shelterCode: string,
		items: { item_id: string; qty: string; unit: string }[]
	): Promise<void> {
		const db = shelterDbName(shelterCode);
		// Unique ids: reading an item twice would count its stock twice.
		const itemIds = [...new Set(items.map((i) => i.item_id))];
		const ledgers = await Promise.all(itemIds.map((id) => this.readFullLedger(db, id)));
		const balances = stockBalance(ledgers.flat());
		for (const item of items) {
			const currentQty = balances.get(item.item_id) ?? '0';
			if (!qtyGte(currentQty, item.qty)) {
				throw new TransferServerRepositoryError(
					await this.insufficientStockMessage(item, currentQty),
					HTTP_UNPROCESSABLE
				);
			}
		}
	}

	/** Names the item and unit for staff; falls back to the raw codes if the catalog is unreadable,
	 * because the refusal itself must not depend on it. */
	private async insufficientStockMessage(
		item: { item_id: string; qty: string; unit: string },
		currentQty: string
	): Promise<string> {
		const unitId = `unit_of_measure:${item.unit}`;
		const response = await adminRaw('/catalog/_all_docs?include_docs=true', 'POST', {
			keys: [item.item_id, unitId]
		}).catch(() => null);
		const rows =
			(response?.data as { rows?: { doc?: { _id: string; name?: string } | null }[] } | null)
				?.rows ?? [];
		const docs = rows.flatMap((row) => row.doc ?? []);
		const name = docs.find((doc) => doc._id === item.item_id)?.name || item.item_id;
		const unitDoc = docs.find((doc) => doc._id === unitId) as UnitOfMeasure | undefined;
		const unit = formatUnit(item.unit, unitDoc ? [unitDoc] : []);
		return `${name}มีไม่พอ: ขอโอน ${formatQty(item.qty)} ${unit} คงเหลือ ${formatQty(currentQty)} ${unit}`;
	}

	private async validateTransferUnits(items: { item_id: string; unit: string }[]): Promise<void> {
		const response = await adminRaw('/catalog/_all_docs?include_docs=true', 'GET');
		if (response.status !== HTTP_OK) {
			throw new TransferServerRepositoryError(
				'Failed to read catalog master data for transfer validation',
				response.status,
				response.data
			);
		}

		const rows =
			(response.data as { rows?: { doc?: Record<string, unknown> }[] } | null)?.rows ?? [];
		const docs = rows.map((row) => row.doc).filter((doc): doc is Record<string, unknown> => !!doc);
		const unitCodes = new Map(
			docs
				.filter((doc) => doc.type === 'unit_of_measure' && doc.deactivated !== true)
				.map((doc) => [String(doc.code).toLowerCase(), doc])
		);

		for (const item of items) {
			if (!unitCodes.has(item.unit.toLowerCase())) {
				throw new TransferServerRepositoryError(
					`Unknown or deactivated unit of measure: ${item.unit}`,
					HTTP_UNPROCESSABLE
				);
			}
			const catalogItem = docs.find((doc) => doc._id === item.item_id);
			if (!catalogItem) {
				throw new TransferServerRepositoryError(
					`Unknown item: ${item.item_id} — transfer must reference the catalog`,
					HTTP_UNPROCESSABLE
				);
			}
			const expected =
				catalogItem.type === 'item_master'
					? String(catalogItem.base_unit ?? '')
					: String(catalogItem.unit ?? '');
			if (expected !== item.unit) {
				throw new TransferServerRepositoryError(
					`Unit mismatch for item ${item.item_id}: expected ${expected}, got ${item.unit}`,
					HTTP_UNPROCESSABLE
				);
			}
		}
	}

	async list(filter?: TransferFilter): Promise<StockTransfer[]> {
		const parsed = transferFilterSchema.parse(filter ?? {});
		const selector: Record<string, unknown> = {
			type: 'stock_transfer',
			$or: [{ from_shelter: this.contextShelterCode }, { to_shelter: this.contextShelterCode }]
		};
		if (parsed.status) {
			selector.status = parsed.status;
		}
		if (parsed.ids) {
			selector._id = { $in: parsed.ids };
		}

		const sort =
			parsed.sort === 'created_at_asc'
				? [{ type: 'asc' }, { created_at: 'asc' }]
				: [{ type: 'desc' }, { created_at: 'desc' }];

		const { status, data } = await this.couchPost<MangoFindResponse>(this.dbName, '/_find', {
			selector,
			limit: parsed.ids?.length ?? parsed.limit,
			skip: parsed.skip,
			sort
		});

		if (status !== HTTP_OK) {
			throw new TransferServerRepositoryError('CouchDB _find query failed', status, data);
		}

		return (data.docs || []).filter((d): d is StockTransfer => isStockTransfer(d));
	}

	async get(id: string): Promise<StockTransfer | null> {
		const { status, data } = await this.couchGet<unknown>(
			this.dbName,
			`/${encodeURIComponent(id)}`
		);

		if (status === HTTP_NOT_FOUND) return null;
		if (status !== HTTP_OK) {
			throw new TransferServerRepositoryError('Failed to fetch transfer', status, data);
		}

		return isStockTransfer(data) ? data : null;
	}

	async create(input: TransferInput, ctx: AuthorContext): Promise<StockTransfer> {
		await this.validateTransferUnits(input.items);
		const doc = createTransfer(input, ctx);

		const { status, data } = await this.couchPut<PutResultResponse>(
			this.dbName,
			`/${encodeURIComponent(doc._id)}`,
			doc
		);

		if (status !== HTTP_CREATED && status !== HTTP_OK) {
			throw new TransferServerRepositoryError('Failed to write transfer doc', status, data);
		}

		return { ...doc, _rev: data.rev };
	}

	async transition(
		id: string,
		to: TransferStatus,
		actor: string,
		actorShelter: string,
		opts?: {
			receivedItems?: { item_id: string; qty: string | number }[];
			notes?: string;
			driver_name?: string;
			vehicle_plate?: string;
			cancel_reason?: string;
			dispute_reason?: string;
		}
	): Promise<StockTransfer> {
		const latest = await this.get(id);
		if (!latest) {
			throw new TransferServerRepositoryError('Transfer not found', HTTP_NOT_FOUND);
		}

		try {
			assertActorMayTransition(latest, to, actorShelter);
		} catch (e: unknown) {
			if (e instanceof TransferAuthorizationError) {
				throw new TransferServerRepositoryError(e.message, HTTP_FORBIDDEN);
			}
			throw e;
		}

		const ctx: AuthorContext = { shelterCode: actorShelter, createdBy: actor };

		let transfer: StockTransfer;
		let ledgers: StockLedger[] = [];

		if (to === 'shipped') {
			// The domain schema rejects a missing driver/plate before any ledger row is built —
			// passing the raw values through keeps that the single enforcement point (CR-089 FR-01).
			({ transfer, ledgers } = dispatchTransfer(latest, ctx, {
				driver_name: opts?.driver_name ?? '',
				vehicle_plate: opts?.vehicle_plate ?? ''
			}));
		} else if (to === 'received') {
			({ transfer, ledgers } = receiveTransfer(
				latest,
				opts?.receivedItems ?? [],
				ctx,
				opts?.notes
			));
		} else if (to === 'cancelled') {
			({ transfer } = cancelTransfer(latest, { cancel_reason: opts?.cancel_reason ?? '' }));
		} else if (to === 'disputed') {
			({ transfer } = disputeTransfer(latest, ctx, {
				dispute_reason: opts?.dispute_reason ?? ''
			}));
		} else if (to === 'requested') {
			({ transfer } = resumeTransfer(latest));
		} else {
			throw new TransferServerRepositoryError(
				`Unsupported transition to "${to}"`,
				HTTP_UNPROCESSABLE
			);
		}

		// A retry after a partial failure (ledger already written, but the central status PUT
		// below failed last time — e.g. a 409) must not re-validate stock against a balance this
		// same transfer's own ledger entries already reduced. Only the entries NOT yet written
		// are "pending" — sufficiency and the write itself apply to those only.
		const ledgerDb = shelterDbName(actorShelter);
		const pendingLedgers: StockLedger[] = [];
		for (const ledger of ledgers) {
			const alreadyWritten = await this.ledgerAlreadyWritten(
				ledgerDb,
				transfer._id,
				ledger.item_id,
				ledger.reason
			);
			if (!alreadyWritten) {
				pendingLedgers.push(ledger);
			}
		}

		if (to === 'shipped' && pendingLedgers.length > 0) {
			await this.assertSufficientStock(
				latest.from_shelter,
				pendingLedgers.map((ledger) => ({
					item_id: ledger.item_id,
					qty: qtyAbs(ledger.qty),
					unit: ledger.unit
				}))
			);
		}

		for (const ledger of pendingLedgers) {
			await this.putDoc(ledgerDb, ledger);
		}

		const { status, data } = await this.couchPut<PutResultResponse>(
			this.dbName,
			`/${encodeURIComponent(transfer._id)}`,
			transfer
		);

		if (status !== HTTP_CREATED && status !== HTTP_OK) {
			throw new TransferServerRepositoryError('Failed to update transfer transition', status, data);
		}

		return { ...transfer, _rev: data.rev };
	}
}
