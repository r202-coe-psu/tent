import type { AuthorContext } from '$lib/db/model';
import type { ViewQuery, ViewRow } from '$lib/db/couch-view';
import type { LedgerRefDoc } from '../domain/ledger-ref';
import type { DayRange, LedgerFilter, LedgerMovementCounts } from '../domain/ledger-query';
import type {
	DonationCampaign,
	CampaignInput,
	StockLedger,
	ReceiveInput,
	DistributeInput,
	AdjustInput,
	Donation,
	WalkInDonationInput,
	DonationSlot,
	StockTransfer,
	TransferDestination,
	TransferInput,
	TransferFilter,
	DispatchInfoInput,
	CancelInfoInput,
	DisputeInfoInput
} from '../domain/operations';
import type { MergeItemsInput, ItemMergeResult } from '../domain/item-merge';
import type { DonationBatchLine, DonationBatchResult } from '../domain/donation-batch';
import type { CycleCountResult, CycleCountSubmission } from '../domain/cycle-count';
import type { AuditAction } from '$lib/features/shared';

/**
 * Options shared by the three stock-page receive paths. `issueLotNo` mints a
 * `lot.lot_no` (`L-YYMMDD-XXX`) per ledger row written; omitted = none, as before.
 * A lot number is never typed by the user (schema.md §2.1).
 */
export type ReceiveOptions = { issueLotNo?: boolean };

/** One bookmarked read of ledger rows, newest first. */
export interface LedgerFindPage {
	entries: StockLedger[];
	/** Rows CouchDB answered: whether the read came up short is judged on this. */
	rowCount: number;
	/** Where the next read continues; `null` when there is nothing to continue from. */
	bookmark: string | null;
}

/**
 * Persistence contract for the `operations` feature (stock, campaigns, donations).
 * Allows UI and query layers to query and mutate data independent of specific PouchDB API shapes.
 *
 * All stock ledger entries are append-only.
 */
export interface OperationsRepository {
	/**
	 * Persist a new stock ledger entry (append-only).
	 */
	addLedgerEntry(entry: StockLedger): Promise<StockLedger>;

	/**
	 * Fetch a single stock ledger entry by exact document ID.
	 * Returns null if not found. Used for deterministic LEDGER_ONLY recovery
	 * after a ConflictError from addLedgerEntry.
	 */
	getLedgerEntry(id: string): Promise<StockLedger | null>;

	/**
	 * Retrieve all stock ledger entries in the current shelter database.
	 */
	listLedger(): Promise<StockLedger[]>;

	/**
	 * Retrieve stock ledger entries filtered by item ID.
	 */
	listLedgerByItem(itemId: string): Promise<StockLedger[]>;

	/**
	 * The `reason: 'donation'` ledger rows a donation wrote on receipt (`ref_id` = its `_id`) —
	 * the lots it brought in (#821 FR-12). Read through the `['type','ref_id','item_id','reason']`
	 * Mango index, not by scanning the ledger.
	 */
	listDonationLedger(donationId: string): Promise<StockLedger[]>;

	/**
	 * Every ledger row of the given items — the history a per-lot balance is replayed from.
	 * Bounded by those items, paged by bookmark to the end (never the default `limit` of 25).
	 */
	listLedgerByItems(itemIds: readonly string[]): Promise<StockLedger[]>;

	/** One read of the rows `filter` matches, by the `stock-ledger-by-occurred-at` index (CR-281). */
	findLedgerPage(
		filter: LedgerFilter,
		options: { limit: number; bookmark?: string | null }
	): Promise<LedgerFindPage>;

	/** The bookmark after the first `skip` rows of `filter`, and how many rows there really were. */
	findLedgerBookmark(
		filter: LedgerFilter,
		skip: number
	): Promise<Pick<LedgerFindPage, 'rowCount' | 'bookmark'>>;

	/**
	 * Movement counts of a date range from the `stock_ledger_movements` view. `null` when this
	 * shelter does not have the view version this build reads, which is not the same as zero.
	 */
	countLedgerMovements(range: DayRange): Promise<LedgerMovementCounts | null>;

	/** Items that ever had a self-purchased lot; `null` as in {@link countLedgerMovements}. */
	listSelfPurchasedItemIds(): Promise<string[] | null>;

	/** Rows of one query on a `_design/app` view of this shelter. */
	readAppView(view: string, query: ViewQuery): Promise<ViewRow[]>;

	/**
	 * The docs ledger rows point at by `ref_id`. Missing or deleted ids are left out,
	 * so the caller falls back to the short ref.
	 */
	listLedgerRefDocs(refIds: readonly string[]): Promise<LedgerRefDoc[]>;

	/**
	 * Calculate current on-hand stock balance for all items (sum of signed deltas).
	 */
	getBalance(): Promise<Map<string, string>>;

	/**
	 * Process and persist an inbound stock receive entry.
	 */
	receiveStock(
		input: ReceiveInput,
		ctx: AuthorContext,
		options?: ReceiveOptions
	): Promise<StockLedger>;

	/**
	 * Receive goods that arrived without a booking (CR-055 R4 / D-1).
	 *
	 * Mints the walk-in donation document and the ledger row that points at it in
	 * a SINGLE request. They must not be split into two user actions: a donation
	 * written on its own stays `status: 'declared'` if the receipt never follows,
	 * and `calculateReserved` counts every declared donation as reserved stock
	 * with nothing to sweep it (`expireDonation` has no caller).
	 */
	receiveWalkInDonation(
		donationInput: WalkInDonationInput,
		receiveInput: ReceiveInput,
		ctx: AuthorContext,
		options?: ReceiveOptions
	): Promise<{ donation: Donation; entry: StockLedger }>;

	/**
	 * Receive every counted line of a donation ticket in one write (CR-143 §B).
	 *
	 * Rows are built with `keyDonationReceipt` (`reason: 'donation'`, `ref_id` = the
	 * donation) under deterministic `_id`s, written in a single `_bulk_docs`, and only
	 * then is the donation moved to `received`. A partial write is returned, not
	 * thrown: the caller re-sends the same lines and only the missing rows are written
	 * (FR-B7); when every row is already there only the status transition runs (FR-B8).
	 * Validation (catalog unit, `lot.expiry` for `requiresExpiry` items — FR-D2) throws
	 * before anything is written.
	 */
	receiveDonationBatch(
		donation: Donation,
		counted: readonly DonationBatchLine[],
		ctx: AuthorContext,
		options?: ReceiveOptions
	): Promise<DonationBatchResult>;

	/**
	 * Process and persist an outbound stock distribute entry.
	 * Will throw an error if the selected physical lot is missing, mismatched, or
	 * does not have enough stock.
	 */
	distributeStock(input: DistributeInput, ctx: AuthorContext): Promise<StockLedger>;

	/**
	 * Process and persist a stock adjustment entry (increases or decreases stock).
	 */
	adjustStock(input: AdjustInput, ctx: AuthorContext): Promise<StockLedger>;

	/**
	 * Persist a cycle count (#347, CR-143 §C): one `adjust` row with
	 * `adjust_reason: 'count_mismatch'` per differing lot, written in a single
	 * `_bulk_docs` under deterministic `_id`s. A partial write is returned, not thrown —
	 * re-sending the same submission writes only the rows still missing. Validation
	 * (known item, unit, enough stock for the write-offs) throws before anything is written.
	 */
	applyCycleCount(submission: CycleCountSubmission, ctx: AuthorContext): Promise<CycleCountResult>;

	/**
	 * Merge a duplicate item into another (CR-143 §F): move every on-hand lot of the source
	 * to the destination with paired `adjust`/`merge` rows in ONE `bulkDocs`, then deactivate
	 * the source with `merged_into`. Throws `ItemMergeError` when the actor may not merge it
	 * (FR-F4) or the units cannot be converted (FR-F3), before anything is written.
	 */
	mergeItems(input: MergeItemsInput, ctx: AuthorContext): Promise<ItemMergeResult>;

	// Campaign/Donation/Slot methods
	listCampaigns(): Promise<DonationCampaign[]>;
	getCampaign(id: string): Promise<DonationCampaign | null>;
	createCampaign(input: CampaignInput, ctx: AuthorContext): Promise<DonationCampaign>;
	updateCampaign(
		campaign: DonationCampaign,
		auditInput?: { action: AuditAction; reason: string; ctx: AuthorContext }
	): Promise<DonationCampaign>;
	listDonations(): Promise<Donation[]>;

	getDonation(id: string): Promise<Donation | null>;
	createDonation(donation: Donation): Promise<Donation>;
	updateDonation(donation: Donation): Promise<Donation>;

	listDonationSlots(): Promise<DonationSlot[]>;
	getDonationSlot(id: string): Promise<DonationSlot | null>;
	updateDonationSlot(slot: DonationSlot): Promise<DonationSlot>;
	/** Refuses while any booking holds a place in the window (`assertDonationSlotDeletable`). */
	deleteDonationSlot(slot: DonationSlot): Promise<void>;

	// --- Transfer methods (CR-059 Flow 1 / T-13) ---
	// `stock_transfer` lives in `central_ops`, not this shelter's DB — every method here goes
	// through the admin BFF (`/api/back-office/transfer/**`), not the session-authenticated write
	// path every method above uses. See `data/transfer.server-repository.ts` for the write path.

	listTransfers(filter?: TransferFilter): Promise<StockTransfer[]>;
	/**
	 * Shelters this shelter may send a transfer to (#570). Not `listShelters()`, which is scoped
	 * to the caller's own shelter for everyone but system_admin.
	 */
	listTransferDestinations(): Promise<TransferDestination[]>;
	getTransfer(id: string): Promise<StockTransfer | null>;
	createTransfer(input: TransferInput, ctx: AuthorContext): Promise<StockTransfer>;
	/** CR-089 FR-01 — the driver and plate travel with the transition; the domain rejects a
	 * dispatch that arrives without them, before any stock is deducted. */
	dispatchTransfer(id: string, info: DispatchInfoInput): Promise<StockTransfer>;
	receiveTransfer(
		id: string,
		receivedItems: { item_id: string; qty: string | number }[],
		notes?: string
	): Promise<StockTransfer>;
	/** CR-089 FR-03 — cancelling must say why. */
	cancelTransfer(id: string, info: CancelInfoInput): Promise<StockTransfer>;
	/** CR-089 FR-04 — source shelter holds a transfer at `requested` with a reason. */
	disputeTransfer(id: string, info: DisputeInfoInput): Promise<StockTransfer>;
	/** CR-089 FR-05 — source shelter releases the hold (`disputed` → `requested`). */
	resumeTransfer(id: string): Promise<StockTransfer>;
}
