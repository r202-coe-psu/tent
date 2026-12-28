import { z } from 'zod';
import {
	type AuthorContext,
	type BaseDoc,
	type Timestamp,
	makeDoc,
	now,
	thaiMobilePhoneSchema
} from '$lib/db/model';
import {
	addQty,
	persistQty,
	qtyAbs,
	qtyGt,
	qtyGte,
	qtyIsZero,
	qtyNeg,
	qtyStrSignedNonZeroSchema,
	qtyStrCoercePositiveSchema,
	qtyStrCoerceSignedNonZeroSchema,
	qtyStrCoerceNonNegativeSchema,
	subQty
} from '$lib/utils/qty';
import { unitCodeSchema } from '$lib/features/catalog/domain/unit-of-measure';
import { rankLotsForIssue, type LotPriorityItem, type RankLotsOptions } from './lot-priority';
import { DISTRIBUTE_NOTE_MAX } from './distribute-destination';

/**
 * Operations domain — stock, donations, transfers (R2–R3).
 *
 * NOTE (CR-034 scope): `DonationLogistics`, `DonationSlot`, and donation
 * `schema_v` 2 fields pre-date CR-034 — aligned under CR-005 §F, not part of
 * the donation_campaign cutoff change set.
 *
 * Two invariants from the spec carry real weight here:
 *
 *  1. `stock_ledger` is append-only and event-sourced: the balance of an item
 *     is the SUM of its signed deltas, never a stored field (data-model.md §4,
 *     view `stock_balance`).
 *
 *  2. A declared donation does NOT become stock automatically. When goods
 *     physically arrive, staff count them and key the receipt by hand
 *     (`keyDonationReceipt`), which is what mints the `stock_ledger` entries.
 *     `donation.items` is a planning signal only
 *     (docs/data/data-model.md §4).
 */

// ---------------------------------------------------------------- enums

export const ledgerReasonSchema = z.enum([
	'receive',
	'distribute',
	'requisition',
	'adjust',
	'transfer_out',
	'transfer_in',
	'donation',
	'distribution_return'
]);
export type LedgerReason = z.infer<typeof ledgerReasonSchema>;

/**
 * Why a stock correction was made (schema.md §2.1 `adjust_reason`, CR-143 §C —
 * stock_ledger schema_v 6). Only meaningful on `reason: 'adjust'` rows.
 */
export const adjustReasonSchema = z.enum([
	'expired',
	'damaged',
	'count_mismatch',
	'lost',
	'found',
	'merge',
	'other'
]);
export type AdjustReason = z.infer<typeof adjustReasonSchema>;

/**
 * `merge` is written only by the item-merge flow (CR-143 §F), so the generic adjust
 * form offers — and `adjustInputSchema` accepts — everything else (FR-C6).
 */
export const manualAdjustReasonSchema = adjustReasonSchema.exclude(['merge']);
export type ManualAdjustReason = z.infer<typeof manualAdjustReasonSchema>;
export const MANUAL_ADJUST_REASONS: readonly ManualAdjustReason[] =
	manualAdjustReasonSchema.options;

/** Longest `note` an adjust row may carry (FR-C1). */
export const ADJUST_NOTE_MAX_LENGTH = 500;

/**
 * `pending_review` / `verifying` / `rejected` land here per the CR-052-approved
 * enum (schema.md §2.3, `donation.status`) — the code was behind the doc, not the
 * other way around (T-16).
 */
export const donationStatusSchema = z.enum([
	'declared',
	'pending_review',
	'verifying',
	'received',
	'redirected',
	'rejected',
	'expired',
	'cancelled'
]);
export type DonationStatus = z.infer<typeof donationStatusSchema>;

/**
 * Statuses where the goods have not reached the shelf yet but the booking still
 * holds its share of a campaign's target (schema.md §2.3 / §2.13).
 *
 * Since CR-052 a public booking opens at `pending_review`, walks through
 * `verifying`, and only becomes `received` once staff key the count. Every place
 * that asks "how much is still owed to us?" — reserved totals, cut-off, slot
 * capacity — has to count all three, or the moment the initial status moved off
 * `declared` the quota would read as free and the board would reopen a full need.
 */
export const DONATION_OUTSTANDING_STATUSES: readonly DonationStatus[] = [
	'declared',
	'pending_review',
	'verifying'
];

export function isDonationOutstanding(status: DonationStatus): boolean {
	return DONATION_OUTSTANDING_STATUSES.includes(status);
}

export const transferStatusSchema = z.enum([
	'requested',
	'shipped',
	'received',
	'cancelled',
	'disputed'
]);
export type TransferStatus = z.infer<typeof transferStatusSchema>;

/** `m6` = a withdrawal from the central warehouse in transit; written by the sync worker only. */
export const donationChannelSchema = z.enum(['public', 'walk_in', 'm6']);
export type DonationChannel = z.infer<typeof donationChannelSchema>;

export interface TransferTimelineEvent {
	at: Timestamp;
	by: string; // _users name
}

// ---------------------------------------------------------------- documents

export interface StockLot {
	expiry?: Timestamp;
	note?: string;
	/**
	 * Human-readable lot label `L-YYMMDD-XXX` minted at receive time (CR-088).
	 * A LABEL only — no business rule keys off it, so a duplicate would be a
	 * cosmetic clash, never a wrong balance. Balances always come from `qty`.
	 */
	lot_no?: string;
	/**
	 * Where the goods were physically put away. Since schema_v 5 it is the storage
	 * point's name AT WRITE TIME (snapshot); older rows hold free text (CR-088).
	 */
	storage_zone?: string;
	/**
	 * → `shelter.common_areas.sub_storage[].id` of the same shelter (schema_v 5,
	 * CR-139). Absent = unspecified / main store, or legacy row.
	 */
	storage_point_id?: string;
	/**
	 * Production timestamp for the "จากผลิต" clock (draft-lot-produced-at).
	 * On inbound receive, writers default this to `occurred_at` when omitted.
	 */
	produced_at?: Timestamp;
	/**
	 * The shelter bought this lot itself (schema_v 7, CR-234). Written
	 * `true` or absent — never `false`; absent = not self-purchased, which is also every row
	 * from before schema_v 7. Only the supply form's manual receipt (`adjust` / `found`, qty > 0)
	 * may carry it (`canCarrySelfPurchased`).
	 */
	self_purchased?: boolean;
}

/** `L-YYMMDD-XXX` — `YYMMDD` = receive date, `XXX` = per-day per-shelter sequence, 3 digits, or 4+ digits without a leading zero past 999 (CR-244 FR-3). */
export const LOT_NO_PATTERN = /^L-\d{6}-(\d{3}|[1-9]\d{3,})$/;

/**
 * Single source of truth for the shape of `stock_ledger.lot` (schema.md §2.1) —
 * every ledger/receipt input schema reuses it so the four writers cannot drift.
 */
export const stockLotSchema = z
	.object({
		expiry: z.string().optional(),
		note: z.string().trim().optional(),
		lot_no: z.string().regex(LOT_NO_PATTERN, 'lot_no must look like L-YYMMDD-XXX').optional(),
		storage_zone: z.string().trim().max(100).optional(),
		storage_point_id: z.string().trim().min(1).optional(),
		/** ISO date or datetime — DatePicker may submit `YYYY-MM-DD`. */
		produced_at: z.string().optional(),
		self_purchased: z.boolean().optional()
	})
	.refine((lot) => !lot.storage_point_id || !!lot.storage_zone, {
		message: 'storage_point_id requires storage_zone (the point name at write time)',
		path: ['storage_zone']
	});

const BANGKOK_DATE_PARTS = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Asia/Bangkok',
	year: '2-digit',
	month: '2-digit',
	day: '2-digit'
});

/** `YYMMDD` of a date on the Asia/Bangkok calendar — independent of the host TZ (server is UTC). */
export function lotDateStamp(date: Date): string {
	const part = (type: string) =>
		BANGKOK_DATE_PARTS.formatToParts(date).find((p) => p.type === type)?.value ?? '';
	return `${part('year')}${part('month')}${part('day')}`;
}

/** `lot_counter` doc `_id` for a day stamp (`YYMMDD`) — CR-244 FR-1. */
export function lotCounterId(stamp: string): string {
	return `lot_counter:L-${stamp}`;
}

/** `lot_counter` doc shape (schema.md §2.1 · schema_v 1). */
export interface LotCounter extends BaseDoc {
	type: 'lot_counter';
	/** Last sequence number already reserved for the day (int ≥ 0, only ever increases). */
	last: number;
}

/** The counter value after reserving `count` numbers on top of `last` (FR-4). */
export function nextCounterLast(last: number, count: number): number {
	return last + count;
}

/**
 * Build `count` consecutive lot numbers `L-YYMMDD-XXX` starting at sequence `firstSeq`
 * (3-digit zero pad; past 999 the number simply grows to 4+ digits — CR-244 FR-3/FR-15).
 * Pure string building: which sequence range a caller owns is decided by the reservation loop.
 */
export function buildLotNos(date: Date, firstSeq: number, count: number): string[] {
	const prefix = `L-${lotDateStamp(date)}-`;
	return Array.from(
		{ length: Math.max(0, count) },
		(_, i) => `${prefix}${String(firstSeq + i).padStart(3, '0')}`
	);
}

/** Rows scanned when seeding a day's counter (once per shelter per day, CR-244 FR-6). */
export const LOT_SEED_LOOKUP_LIMIT = 10_000;

/**
 * Mango `_find` body that lists the `lot_no`s already on `stock_ledger` for a day (`YYMMDD`) — the
 * one-time seed of a new `lot_counter` (CR-244 FR-6). Shared by every connector.
 */
export function lotSeedFindBody(stamp: string) {
	const prefix = `L-${stamp}-`;
	return {
		selector: {
			type: 'stock_ledger',
			'lot.lot_no': { $gte: prefix, $lt: `${prefix}\uFFF0` }
		},
		fields: ['lot.lot_no'],
		limit: LOT_SEED_LOOKUP_LIMIT
	};
}

/** Highest sequence of the day in the rows a {@link lotSeedFindBody} query returned (0 if none). */
export function parseLotSeedMax(
	rows: readonly { lot?: { lot_no?: string } }[],
	stamp: string
): number {
	return maxLotSeq(
		rows.map((r) => r.lot?.lot_no).filter((v): v is string => typeof v === 'string'),
		stamp
	);
}

/**
 * Highest sequence among `lotNos` that belong to `stamp`'s day, or 0 — used once, to seed a
 * day's counter from rows issued before it existed (CR-244 FR-6). Other days / junk are ignored.
 */
export function maxLotSeq(lotNos: readonly string[], stamp: string): number {
	const prefix = `L-${stamp}-`;
	let max = 0;
	for (const lot of lotNos) {
		if (!lot.startsWith(prefix)) continue;
		const tail = lot.slice(prefix.length);
		if (!/^\d+$/.test(tail)) continue;
		const seq = Number.parseInt(tail, 10);
		if (seq > max) max = seq;
	}
	return max;
}

export interface StockLedger extends BaseDoc {
	type: 'stock_ledger';
	item_id: string;
	qty: string; // qty_str signed: + in, − out; never 0
	unit: string;
	reason: LedgerReason;
	ref_id: string | null; // originating doc (donation/transfer/requisition)
	/** Stable physical-lot identity. New inbound rows self-reference their own `_id`. */
	lot_ref?: string;
	lot?: StockLot;
	/** schema_v 6: required on `reason: 'adjust'` rows, absent on every other reason. */
	adjust_reason?: AdjustReason;
	/** schema_v 6: free-text detail of an adjust row (not `lot.note`). */
	note?: string;
	occurred_at: Timestamp;
}

export interface DonationItem {
	item_id?: string;
	free_text?: string;
	qty: string; // qty_str
	unit: string;
	category?: string;
	condition?: string;
	note?: string;
	/**
	 * Per-line review (CR-174 FR-1 · schema_v 7): a line the shelter asked for in its
	 * campaign is `approved` at booking time, a typed-in one waits as `pending`. Absent on
	 * docs before schema_v 7 — those are reviewed as a whole, by `status`.
	 */
	review_status?: 'approved' | 'pending' | 'rejected';
	review_reason_code?: string | null;
	review_reason?: string | null;
	/**
	 * Which line this is (CR-196 · schema_v 8): a ULID FastAPI gives every public line at
	 * booking, and the donor's edit form sends back to name the line it changes. Absent on
	 * walk-in lines and on docs before schema_v 8.
	 */
	line_key?: string;
	/**
	 * What the campaign counter holds for this line's item (CR-080) — stamped by FastAPI
	 * only when the counter really took it, so it is also how an automatic approval
	 * (FR-2) is told from a person's (FR-8).
	 */
	reserved_qty?: string;
	/**
	 * The drop-off point (`sub_storage[].id` ticked `accepts_donations`) the donor takes this
	 * line to (CR-206 · schema_v 11). `null` or absent = no point: the line may be received at
	 * any point of the shelter. Only `self_dropoff` bookings carry one.
	 */
	drop_off_point_id?: string | null;
}

/** One line's result in a {@link DonationPointReceipt} — `received_summary.items[]` plus `line_no`. */
export interface DonationPointReceiptItem {
	line_no: number;
	item_id?: string;
	free_text?: string;
	qty: string;
	unit: string;
	rejected?: boolean;
	reject_reason?: string;
	reject_reason_code?: string;
}

/**
 * One receipt at a drop-off point (CR-206 FR-MP-5): the lines one point recorded, received or
 * turned away. Appended, never rewritten; `items[]` stays what was declared.
 */
export interface DonationPointReceipt {
	/** The recorder's point. `null` = recorded after the shelter had no drop-off point left (FR-MP-18b). */
	point_id: string | null;
	line_nos: number[];
	received_at: Timestamp;
	received_by: string;
	audit_id: string;
	ledger_ids: string[];
	items: DonationPointReceiptItem[];
	remarks?: string;
}

/** How a booking with point receipts was closed (CR-206 FR-MP-27a). */
export type DonationCloseReason = 'all_points' | 'staff_close' | 'expired';

/**
 * `schema_v` every donation writer stamps — the walk-in factory here, the donor edit
 * route, and `worker/inbound/donations.py`. 12 = M6 central-warehouse `channel: 'm6'` +
 * `external` (11 = CR-206 `items[].drop_off_point_id` +
 * `point_receipts[]`, 10 CR-209 `logistics.vehicle_plate`, 9 CR-175 donor `photos`, 8 CR-196
 * `items[].line_key`, 7 CR-174 `items[].review_status`, 6 CR-172 `reject_reason`,
 * 5 CR-087 `redirect_to_shelter_code`, 4 CR-080 `revisions[]`).
 */
export const DONATION_SCHEMA_V = 12;

export interface Donor {
	name: string;
	phone: string | null;
	phone_hash: string;
	line_id?: string | null;
	email?: string | null;
}

//  public logistics & queue booking
export interface DonationLogistics {
	delivery_method: 'self_dropoff' | 'parcel' | 'shelter_pickup';
	vehicle?: 'motorcycle' | 'car' | 'pickup' | 'truck';
	vehicle_plate?: string;
	slot?: {
		date: string;
		from: string;
		to: string;
	} | null;
	eta?: Timestamp | null;
	courier_tracking_no?: string | null;
}

/**
 * Link back to the M6 central-warehouse withdrawal an `m6` donation was made from.
 * Written by the sync worker: at creation, then `confirmed_at` / `confirm_error` once the
 * receipt has been confirmed back to M6. Absent before schema_v 12 and on every non-m6 donation.
 */
export interface DonationExternal {
	system: 'm6';
	request_code: string;
	external_ref: string;
	source_warehouse_code: string;
	source_warehouse_name?: string | null;
	confirmed_at?: Timestamp | null;
	confirm_error?: string | null;
}

export interface Donation extends BaseDoc {
	type: 'donation';
	channel: DonationChannel;
	donor: Donor;
	kind: 'items' | 'money';
	items?: DonationItem[];
	amount_thb?: number;
	campaign_id: string | null;
	status: DonationStatus;
	/** Absent on an `m6` donation: it has no donor-facing tracking page. */
	tracking_token_hash?: string;
	declared_at: Timestamp;
	received_at: Timestamp | null;
	/** Absent on an `m6` donation: goods in transit may outlast the reservation TTL. */
	expires_at?: Timestamp;
	booking_ref?: string;
	logistics?: DonationLogistics;
	/** `channel: 'm6'` only — absent before schema_v 12. */
	external?: DonationExternal;
	received_summary?: {
		total_items: number;
		received_at: Timestamp;
		remarks?: string;
		/** D20, m6 only: closed as received with nothing received — the worker tells M6 so. */
		nothing_received?: boolean;
		/** Booking closed from point receipts (CR-206): staff name or `system`. Absent on a whole-booking receipt. */
		closed_by?: string;
		closed_reason?: DonationCloseReason;
		shortfalls?: Array<{
			item_id?: string;
			item_name?: string;
			declared?: string;
			counted?: string;
			short?: string;
		}>;
		items?: Array<{
			item_id?: string;
			free_text?: string;
			qty: string;
			unit?: string;
			/** Staff turned this line away at the counter — no ledger row, qty `'0'` (CR-172 FR-10). */
			rejected?: boolean;
			reject_reason?: string;
			reject_reason_code?: string;
		}>;
	} | null;
	/**
	 * Why the booking was turned away, as the donor reads it on the tracking page.
	 * Written only with `status: 'rejected'` (CR-172 FR-1, FR-2 · schema_v 6).
	 */
	reject_reason?: string | null;
	reject_reason_code?: string | null;
	/**
	 * Destination shelter this request was handed to (CR-087). Set
	 * only alongside `status: 'redirected'`; the ticket the destination actually
	 * works from is a separate `donation_redirect` doc in THAT shelter's DB —
	 * scope isolation means a field here is invisible to them.
	 */
	redirect_to_shelter_code?: string | null;
	/**
	 * Donor photos of an unsolicited public booking, `image:{ulid}` ids in this shelter's
	 * DB (CR-175 donor photos · schema_v 9). Attached at booking only; an edit keeps them.
	 */
	photos?: string[];
	/** Receipts at drop-off points (CR-206 FR-MP-5 · schema_v 11). Absent or `[]` = no point recorded yet. */
	point_receipts?: DonationPointReceipt[];
}

/**
 * Which queue a window belongs to.
 *
 * A donor walking up and the shelter's own truck going out are two different
 * constraints: the counter can take whoever turns up, the fleet cannot. One
 * `capacity` covering both would claim 10 donors and 10 truck runs in the same hour.
 */
export type DonationSlotMode = 'dropoff' | 'pickup';

export interface DonationSlot extends BaseDoc {
	type: 'donation_slot';
	mode: DonationSlotMode;
	date: string; // YYYY-MM-DD
	from: string; // HH:mm
	to: string; // HH:mm
	/** `null` = no ceiling — the window is open hours, not a queue (drop-off). */
	capacity: number | null;
	status: 'open' | 'closed';
	note?: string;
}

export interface CampaignNeed {
	item_id: string;
	qty_target: string; // qty_str
	unit: string;
	status?: 'open' | 'closed';
	/** Drop-off point staff set for this need; lines booked against it inherit it. */
	drop_off_point_id?: string | null;
}

export interface DonationCampaign extends BaseDoc {
	type: 'donation_campaign';
	title: string;
	needs: CampaignNeed[];
	status: 'open' | 'closed';
	opens_at?: Timestamp;
	closes_at?: Timestamp | null;
	notes?: string;
	visible_on_home?: boolean;
	urgency?: 'critical' | 'important' | 'normal';
}

export interface StockTransferItem {
	item_id: string;
	qty: string; // qty_str > 0, as dispatched by the source shelter
	unit: string;
	received_qty?: string; // qty_str >= 0, as counted at the destination
}

export interface StockTransfer extends BaseDoc {
	type: 'stock_transfer';
	from_shelter: string;
	to_shelter: string;
	items: StockTransferItem[];
	status: TransferStatus;
	timeline: {
		requested: TransferTimelineEvent;
		shipped?: TransferTimelineEvent;
		received?: TransferTimelineEvent;
		/** CR-089 FR-11 — written on `requested` → `disputed`; a later dispute overwrites it
		 * (latest only, same rule as `dispute_reason`), and `resume` does not clear it. */
		disputed?: TransferTimelineEvent;
	};
	/** CR-089 FR-01/FR-02 — required to reach `shipped`, read-only afterwards. */
	driver_name?: string;
	vehicle_plate?: string;
	/** CR-089 FR-03 — required to reach `cancelled`. */
	cancel_reason?: string;
	/** CR-089 FR-04/FR-05 — required to reach `disputed`; latest value only (no history). */
	dispute_reason?: string;
	notes?: string;
}

export type OperationsDoc = StockLedger | Donation | DonationCampaign | StockTransfer;

// ---------------------------------------------------------------- stock_ledger

/**
 * CR-055 R2 — the one place `reason` → required `ref_id` prefix is defined.
 *
 * `null` means the row has no originating document and must carry no `ref_id`.
 * A CouchDB `_id` already names its own type (`donation:01J…`), so the pointer
 * is self-describing; this table is what stops a row from claiming one `reason`
 * while pointing at another kind of doc. Adding a source = adding a row here —
 * never re-derive the mapping with `if`s elsewhere.
 *
 * Exported so the audit script checks the same table it enforces.
 */
type LedgerRefPrefix = string | null;
export type LedgerRefRule = LedgerRefPrefix | readonly LedgerRefPrefix[];

/** `ref_id` prefix of a bulk return pool document; allowed for `receive` ledger rows only. */
export const BULK_RETURN_POOL_REF_PREFIX = 'bulk_return_pool:';

export const REF_PREFIX_BY_REASON: Record<LedgerReason, LedgerRefRule> = {
	donation: 'donation:',
	// kitchen_requisition: legacy doc type, deprecated (CR-141) — still accepted so
	// old rows remain valid; requisition_ticket: new unified ticket (CR-121/CR-141).
	requisition: ['requisition_ticket:', 'kitchen_requisition:'],
	// T-13 mints these; nothing writes `stock_transfer` docs yet.
	transfer_in: 'stock_transfer:',
	transfer_out: ['stock_transfer:', 'requisition_ticket:'],
	adjust: null, // manual correction — no source document by definition
	distribute: 'requisition_ticket:',
	// distribution_batch: legacy batch flow; requisition_ticket: leftovers received back from a
	// ticket into their source lot (CR-208), never a `direct-` issue — see isCanonicalLedgerRef.
	distribution_return: ['distribution_batch:', 'requisition_ticket:'],
	receive: [
		'meal_service:',
		'requisition_ticket:',
		'distribution_log:',
		BULK_RETURN_POOL_REF_PREFIX
	]
};

function matchesLedgerRefPrefix(refId: string, prefix: string): boolean {
	return refId.startsWith(prefix) && refId.length > prefix.length;
}

/** Current schema.md §2.1 reference predicate for Ticket-era ledger writes. */
export function isCanonicalLedgerRef(reason: LedgerReason, refId: string | null): boolean {
	const rule = REF_PREFIX_BY_REASON[reason];
	const accepted = Array.isArray(rule) ? rule : [rule];
	if (refId === null) return accepted.includes(null);
	if (isDirectIssueReturnRef(reason, refId)) return false;
	return accepted.some(
		(value) => typeof value === 'string' && matchesLedgerRefPrefix(refId, value)
	);
}

/** CR-208 FR-RTN-18 — a direct issue from the stock page has no return step to receive back. */
function isDirectIssueReturnRef(reason: LedgerReason, refId: string): boolean {
	return reason === 'distribution_return' && refId.startsWith('requisition_ticket:direct-');
}

/**
 * Shared by the write guard (R1, below) and the receive form's pre-validation
 * (R9, `receiveInputSchema`) so both read the same table — the form only mirrors
 * the rule for the user's benefit; this schema is where it is enforced.
 */
function checkRefIdAgainstRule(
	reason: LedgerReason,
	refId: string | null,
	rule: LedgerRefRule,
	ctx: z.RefinementCtx
): void {
	const accepted = Array.isArray(rule) ? rule : [rule];
	if (isCanonicalLedgerRef(reason, refId)) return;
	if (refId !== null && isDirectIssueReturnRef(reason, refId)) {
		ctx.addIssue({
			code: 'custom',
			path: ['ref_id'],
			message: `รายการประเภท '${reason}' ต้องไม่อ้างอิงการเบิกตรงจากหน้าคลัง (requisition_ticket:direct-)`
		});
		return;
	}
	if (accepted.length === 1 && accepted[0] === null) {
		ctx.addIssue({
			code: 'custom',
			path: ['ref_id'],
			message: `รายการประเภท '${reason}' ต้องไม่มีเลขอ้างอิง (ref_id ต้องเป็น null)`
		});
		return;
	}
	const prefixes = accepted.filter((value): value is string => typeof value === 'string');
	ctx.addIssue({
		code: 'custom',
		path: ['ref_id'],
		message: `รายการประเภท '${reason}' ต้องอ้างอิงเอกสารต้นทางที่ขึ้นต้นด้วย '${prefixes.join("' หรือ '")}'`
	});
}

/** Enforces the current schema.md §2.1 mapping for every new stock_ledger write. */
function checkRefId(reason: LedgerReason, refId: string | null, ctx: z.RefinementCtx): void {
	checkRefIdAgainstRule(reason, refId, REF_PREFIX_BY_REASON[reason], ctx);
}

/**
 * Historical rows may carry these pre-Ticket Flow 2 references. They are never
 * canonical Ticket-era writes; callers must opt into this compatibility path.
 */
export function isLegacyFlow2LedgerRef(reason: LedgerReason, refId: string | null): boolean {
	return (
		(reason === 'distribute' &&
			refId !== null &&
			matchesLedgerRefPrefix(refId, 'distribution_batch:')) ||
		(reason === 'receive' && refId === null)
	);
}

function checkLegacyFlow2RefId(
	reason: LedgerReason,
	refId: string | null,
	ctx: z.RefinementCtx
): void {
	if (isLegacyFlow2LedgerRef(reason, refId)) return;
	checkRefId(reason, refId, ctx);
}

/**
 * Rows are append-only, so a wrong `ref_id` can never be corrected — the
 * invariant is enforced on the way IN and nowhere else. Read paths
 * (`stockBalance`, `calculateReserved`, `LedgerTable`) must keep tolerating
 * older rows that predate this rule (CR-055 R5).
 */
const stockLedgerInputBaseSchema = z.object({
	item_id: z.string().min(1),
	qty: qtyStrCoerceSignedNonZeroSchema,
	unit: z.string().trim().min(1),
	reason: ledgerReasonSchema,
	ref_id: z.string().nullable().default(null),
	lot_ref: z
		.string()
		.regex(/^stock_ledger:.+/)
		.optional(),
	lot: stockLotSchema.optional(),
	adjust_reason: adjustReasonSchema.optional(),
	note: z.string().trim().max(ADJUST_NOTE_MAX_LENGTH).optional(),
	occurred_at: z.string().optional()
});

/**
 * CR-156 FR-C9 — `other` is the catch-all reason, so it must say what happened.
 * Write-side only: persisted rows are not refined (FR-C10 keeps old ones readable).
 */
function checkOtherNote(
	adjustReason: AdjustReason | undefined,
	note: string | undefined,
	ctx: z.RefinementCtx
): void {
	if (adjustReason === 'other' && !note?.trim()) {
		ctx.addIssue({
			code: 'custom',
			path: ['note'],
			message: 'กรุณาระบุรายละเอียดเมื่อเลือกเหตุผล "อื่น ๆ"'
		});
	}
}

function stockLedgerInputSchemaWith(
	validateRefId: (reason: LedgerReason, refId: string | null, ctx: z.RefinementCtx) => void
) {
	return stockLedgerInputBaseSchema.superRefine((d, ctx) => {
		validateRefId(d.reason, d.ref_id, ctx);
		// schema_v 7: a self-purchased lot is a manual receipt (adjust/found, qty > 0), nothing else.
		// `false` carries no information and is dropped by the factory, so only `true` is refused.
		if (
			d.lot?.self_purchased === true &&
			(!canCarrySelfPurchased(d.reason, d.adjust_reason) || !qtyGt(persistQty(d.qty), 0))
		) {
			ctx.addIssue({
				code: 'custom',
				path: ['lot', 'self_purchased'],
				message: `รายการประเภท '${d.reason}' ห้ามมี self_purchased (ใช้ได้เฉพาะรับเข้าแบบกรอกเอง adjust/found ที่เพิ่มยอด)`
			});
		}
		if ((d.reason === 'distribute' || d.reason === 'distribution_return') && !d.lot_ref) {
			ctx.addIssue({
				code: 'custom',
				path: ['lot_ref'],
				message: `รายการประเภท '${d.reason}' ต้องอ้างอิง physical lot`
			});
		}
		// CR-143 FR-C1/C2 — `adjust_reason` / `note` exist only on adjust rows.
		if (d.reason === 'adjust') {
			if (!d.adjust_reason) {
				ctx.addIssue({
					code: 'custom',
					path: ['adjust_reason'],
					message: 'กรุณาเลือกเหตุผลการปรับยอด'
				});
			}
			checkOtherNote(d.adjust_reason, d.note, ctx);
		} else {
			if (d.adjust_reason !== undefined) {
				ctx.addIssue({
					code: 'custom',
					path: ['adjust_reason'],
					message: `รายการประเภท '${d.reason}' ห้ามมี adjust_reason`
				});
			}
			// A blank note is dropped by the factory anyway, so only real text is refused.
			if (d.note) {
				ctx.addIssue({
					code: 'custom',
					path: ['note'],
					message: `รายการประเภท '${d.reason}' ห้ามมี note`
				});
			}
		}
	});
}

export const stockLedgerInputSchema = stockLedgerInputSchemaWith(checkRefId);
type StockLedgerInputBase = Omit<
	z.input<typeof stockLedgerInputBaseSchema>,
	'reason' | 'adjust_reason' | 'note'
>;

/**
 * Compile-time mirror of CR-143 FR-C1/C2, discriminated on `reason`: an adjust row must
 * carry `adjust_reason` (`note` optional), every other row must carry neither. The Zod
 * `superRefine` above stays as the runtime guard for data that never passed through TypeScript.
 */
export type StockLedgerInput =
	| (StockLedgerInputBase & {
			reason: 'adjust';
			adjust_reason: AdjustReason;
			note?: string;
	  })
	| (StockLedgerInputBase & {
			reason: Exclude<LedgerReason, 'adjust'>;
			adjust_reason?: never;
			note?: never;
	  });

/**
 * Which rows may say "the shelter bought this lot" (CR-234 FR-2): only the `adjust` / `found`
 * row a hand-keyed receipt from the supply receive form is booked as (CR-156 FR-C7).
 * Every `receive` row (kitchen output, leftover return, loan return, pooled), donation,
 * transfer-in and distribution return refuses the flag; a returned lot counts as self-purchased
 * through its `lot_ref` instead (CR-234 FR-5).
 */
export function canCarrySelfPurchased(
	reason: LedgerReason,
	adjustReason?: AdjustReason | null
): boolean {
	return reason === 'adjust' && adjustReason === 'found';
}

const legacyFlow2StockLedgerInputSchema = stockLedgerInputSchemaWith(checkLegacyFlow2RefId);

/** Full persisted stock_ledger contract used before signed-sum calculations. */
export const stockLedgerDocSchema = z
	.object({
		_id: z.string().regex(/^stock_ledger:/),
		_rev: z.string().optional(),
		type: z.literal('stock_ledger'),
		schema_v: z.union([
			z.literal(2),
			z.literal(3),
			z.literal(4),
			z.literal(5),
			z.literal(6),
			z.literal(7)
		]),
		shelter_code: z.string().min(1),
		created_at: z.string().datetime(),
		updated_at: z.string().datetime(),
		created_by: z.string().min(1),
		item_id: z.string().min(1),
		qty: qtyStrSignedNonZeroSchema,
		unit: z.string().trim().min(1),
		reason: ledgerReasonSchema,
		ref_id: z.string().nullable(),
		lot_ref: z
			.string()
			.regex(/^stock_ledger:.+/)
			.optional(),
		lot: stockLotSchema.optional(),
		// schema_v 6. Rows written before it carry neither; readers must not require them.
		adjust_reason: adjustReasonSchema.optional(),
		note: z.string().optional(),
		occurred_at: z.string().datetime()
	})
	.passthrough();

/** Parse one persisted ledger entry and fail closed before it contributes to a balance. */
export function parseStockLedger(input: unknown): StockLedger {
	return stockLedgerDocSchema.parse(input) as StockLedger;
}

/** Current persisted `stock_ledger` shape (CR-234). Every writer stamps this. */
export const STOCK_LEDGER_SCHEMA_V = 7;

/**
 * Canonical factory every new `stock_ledger` writer must go through (CR-055 R7) —
 * it is where the current `reason` ↔ `ref_id` invariant is enforced. The only
 * exception is the explicitly named legacy Flow 2 compatibility factory below.
 *
 * `id` exists for callers that need the `_id` BEFORE the write, so they can
 * store it on another doc in the same `bulkDocs` batch — kitchen
 * `issueRequisition` puts them on `kitchen_requisition.ledger_ids`. Omit it and
 * `makeDoc` mints a ULID as usual.
 */
function createParsedStockLedger(
	d: z.output<typeof stockLedgerInputBaseSchema>,
	ctx: AuthorContext,
	id?: string
): StockLedger {
	const occurredAt = d.occurred_at ?? now();
	// New inbound lots (qty > 0, not a distribution return) stamp produced_at
	// from occurred_at when the caller omits it (draft-lot-produced-at).
	const isNewInboundLot = qtyGt(persistQty(d.qty), 0) && d.reason !== 'distribution_return';
	let lot = d.lot;
	// `self_purchased: false` is the same as absent — keep the persisted row to `true` only.
	if (lot && lot.self_purchased === false) {
		const rest = { ...lot };
		delete rest.self_purchased;
		lot = Object.keys(rest).length > 0 ? rest : undefined;
	}
	if (isNewInboundLot) {
		if (!lot) {
			lot = { produced_at: occurredAt };
		} else if (!lot.produced_at) {
			lot = { ...lot, produced_at: occurredAt };
		}
	}

	const entry = makeDoc(
		'stock_ledger',
		STOCK_LEDGER_SCHEMA_V,
		{
			item_id: d.item_id,
			qty: persistQty(d.qty),
			unit: d.unit,
			reason: d.reason,
			ref_id: d.ref_id,
			...(d.lot_ref ? { lot_ref: d.lot_ref } : {}),
			...(lot ? { lot } : {}),
			...(d.adjust_reason ? { adjust_reason: d.adjust_reason } : {}),
			...(d.note ? { note: d.note } : {}),
			occurred_at: occurredAt
		},
		ctx,
		id
	);

	// Every newly-created inbound physical lot establishes its identity at write
	// time. A distribution return reuses the original lot instead of becoming a
	// new physical lot. Legacy persisted rows remain readable without this field.
	if (!isNewInboundLot) return entry;
	if (d.lot_ref && d.lot_ref !== entry._id) {
		throw new Error('New inbound stock ledger lot_ref must equal its own _id');
	}
	return { ...entry, lot_ref: entry._id };
}

export function createStockLedger(
	input: StockLedgerInput,
	ctx: AuthorContext,
	id?: string
): StockLedger {
	return createParsedStockLedger(stockLedgerInputSchema.parse(input), ctx, id);
}

/**
 * Explicit compatibility writer for the still-supported legacy Flow 2 runtime.
 * New Ticket-era code must call createStockLedger and therefore use the
 * canonical schema.md mapping above.
 */
export function createLegacyFlow2StockLedger(
	input: StockLedgerInput,
	ctx: AuthorContext,
	id?: string
): StockLedger {
	return createParsedStockLedger(legacyFlow2StockLedgerInputSchema.parse(input), ctx, id);
}

export const receiveSourceSchema = z.enum([
	'donation', // บริจาค (ประชาชน / เอกชน / มูลนิธิ)
	'transfer_in', // โอนมาจากศูนย์อื่น
	'manual' // กรอกเอง / ปรับปรุงสต็อก
]);
export type ReceiveSource = z.infer<typeof receiveSourceSchema>;

/**
 * What the inbound form calls a "source" and what the ledger calls a "reason"
 * are different vocabularies — this is the only translation between them, used
 * by both `createReceiveEntry` and the form's pre-validation (R9).
 *
 * TODO(T-13): `transfer_in` is here for schema completeness but is not wired to
 * a real transfer flow yet; inter-shelter transfers land via T-13's confirm
 * step, and until then the option is hidden in the form (CR-055 R4 / D-3).
 */
const REASON_BY_RECEIVE_SOURCE: Record<ReceiveSource, LedgerReason> = {
	donation: 'donation',
	transfer_in: 'transfer_in',
	manual: 'adjust'
};

/**
 * CR-055 R9 — mirrors the R1 invariant onto the schema the receive form
 * actually validates against, so a bad `ref_id` surfaces under the field
 * instead of throwing at mutation time as an opaque toast. `stockLedgerInputSchema`
 * stays the enforcement point; this is UX.
 */
export const receiveInputSchema = z
	.object({
		item_id: z.string().min(1, 'กรุณาเลือกสินค้า'),
		qty: qtyStrCoercePositiveSchema,
		unit: z.string().trim().min(1, 'กรุณาระบุหน่วย'),
		source: receiveSourceSchema,
		ref_id: z.string().nullable().default(null),
		lot: stockLotSchema.optional(),
		occurred_at: z.string().optional()
	})
	.superRefine((d, ctx) => {
		checkRefId(REASON_BY_RECEIVE_SOURCE[d.source], d.ref_id, ctx);
		// Mirrors the ledger rule for the form: "ซื้อเอง" belongs to a hand-keyed receipt only.
		if (d.lot?.self_purchased === true && d.source !== 'manual') {
			ctx.addIssue({
				code: 'custom',
				path: ['lot', 'self_purchased'],
				message: 'ซื้อเอง ใช้ได้เฉพาะการรับเข้าแบบกรอกเอง'
			});
		}
	});
export type ReceiveInput = z.input<typeof receiveInputSchema>;

/**
 * Converts a ReceiveInput into a StockLedger entry.
 *
 * INVARIANT: The caller is responsible for enforcing that `lot.expiry` is provided
 * when the corresponding SupplyItem is marked as `perishable`. This domain layer
 * cannot validate it because it does not load the catalog item synchronously.
 * See UI enforcement in receive-stock-form.svelte.
 * NOTE: CouchDB `validate_doc_update` should eventually enforce this server-side.
 */
export function createReceiveEntry(
	input: ReceiveInput,
	ctx: AuthorContext,
	id?: string
): StockLedger {
	const d = receiveInputSchema.parse(input);
	const common = {
		item_id: d.item_id,
		qty: d.qty,
		unit: d.unit,
		ref_id: d.ref_id,
		lot: d.lot,
		occurred_at: d.occurred_at
	};
	const reason = REASON_BY_RECEIVE_SOURCE[d.source];
	// A hand-keyed receipt is booked as an adjust (CR-143 §C needs a reason on those):
	// stock that turned up, so `found` (CR-156 FR-C7); the form offers no picker (FR-C8).
	if (reason === 'adjust') {
		return createStockLedger({ ...common, reason, adjust_reason: 'found' }, ctx, id);
	}
	return createStockLedger({ ...common, reason }, ctx, id);
}

export const distributeInputSchema = z.object({
	item_id: z.string().min(1),
	qty: qtyStrCoercePositiveSchema,
	unit: z.string().trim().min(1),
	ref_id: z.string().regex(/^requisition_ticket:.+/, 'ref_id must reference a requisition ticket'),
	lot_ref: z.string().regex(/^stock_ledger:.+/, 'lot_ref must reference an inbound stock ledger'),
	// CR-143 §E (FR-E1): a direct issue must name its destination, stored in lot.note.
	note: z
		.string({ error: 'กรุณาระบุปลายทาง / ผู้รับ' })
		.trim()
		.min(1, 'กรุณาระบุปลายทาง / ผู้รับ')
		.max(DISTRIBUTE_NOTE_MAX, `ปลายทางต้องไม่เกิน ${DISTRIBUTE_NOTE_MAX} ตัวอักษร`),
	occurred_at: z.string().optional()
});
export type DistributeInput = z.input<typeof distributeInputSchema>;

export function createDistributeEntry(
	input: DistributeInput,
	ctx: AuthorContext,
	id?: string
): StockLedger {
	const d = distributeInputSchema.parse(input);
	return createStockLedger(
		{
			item_id: d.item_id,
			qty: qtyNeg(qtyAbs(d.qty)), // force outbound negative delta
			unit: d.unit,
			reason: 'distribute',
			ref_id: d.ref_id,
			lot_ref: d.lot_ref,
			lot: { note: d.note },
			occurred_at: d.occurred_at
		},
		ctx,
		id
	);
}

export const distributionReturnInputSchema = z.object({
	item_id: z.string().min(1),
	qty: qtyStrCoercePositiveSchema,
	unit: z.string().trim().min(1),
	ref_id: z
		.string()
		.regex(
			/^(?:distribution_batch|requisition_ticket):.+/,
			'ref_id must reference a distribution batch or requisition ticket'
		),
	lot_ref: z.string().regex(/^stock_ledger:.+/, 'lot_ref must reference an inbound stock ledger'),
	lot: stockLotSchema.optional(),
	occurred_at: z.string().optional()
});
export type DistributionReturnInput = z.input<typeof distributionReturnInputSchema>;

export function createDistributionReturnEntry(
	input: DistributionReturnInput,
	ctx: AuthorContext,
	id?: string
): StockLedger {
	const d = distributionReturnInputSchema.parse(input);
	return createStockLedger(
		{
			item_id: d.item_id,
			qty: qtyAbs(d.qty),
			unit: d.unit,
			reason: 'distribution_return',
			ref_id: d.ref_id,
			lot_ref: d.lot_ref,
			lot: d.lot,
			occurred_at: d.occurred_at
		},
		ctx,
		id
	);
}

export const adjustInputSchema = z
	.object({
		item_id: z.string().min(1),
		qty: qtyStrCoerceSignedNonZeroSchema,
		unit: z.string().trim().min(1),
		// CR-055 R8: a manual correction has no originating doc — the comment used to
		// say "always null" while the type still allowed a string.
		ref_id: z.null().default(null),
		// CR-143 FR-C1/C6 — a reason is mandatory; `merge` belongs to the merge flow only.
		adjust_reason: manualAdjustReasonSchema,
		note: z.string().trim().max(ADJUST_NOTE_MAX_LENGTH).optional(),
		lot: stockLotSchema.optional(),
		/**
		 * The physical lot a write-off comes out of (#569). Only on a negative adjust: a
		 * positive row always becomes a new lot of its own (see `createStockLedger`).
		 */
		lot_ref: z
			.string()
			.regex(/^stock_ledger:.+/, 'lot_ref must reference an inbound stock ledger')
			.optional(),
		occurred_at: z.string().optional()
	})
	.superRefine((d, ctx) => {
		checkOtherNote(d.adjust_reason, d.note, ctx);
		if (d.lot_ref && !qtyGt('0', persistQty(d.qty))) {
			ctx.addIssue({
				code: 'custom',
				path: ['lot_ref'],
				message: 'lot_ref is only for a negative adjustment; added stock becomes a new lot'
			});
		}
	});
export type AdjustInput = z.input<typeof adjustInputSchema>;

/** `id` pins the row's `_id` (see {@link createStockLedger}) — the cycle count derives it per lot. */
export function createAdjustEntry(
	input: AdjustInput,
	ctx: AuthorContext,
	id?: string
): StockLedger {
	const d = adjustInputSchema.parse(input);
	return createStockLedger(
		{
			item_id: d.item_id,
			qty: d.qty, // Keep signed quantity as is (+ for add, - for write-off)
			unit: d.unit,
			reason: 'adjust',
			ref_id: d.ref_id,
			adjust_reason: d.adjust_reason,
			note: d.note,
			lot: d.lot,
			...(d.lot_ref ? { lot_ref: d.lot_ref } : {}),
			occurred_at: d.occurred_at
		},
		ctx,
		id
	);
}

/**
 * The reason a ledger row was adjusted, for readers (CR-143 FR-C4). Rows written
 * before schema_v 6 have no `adjust_reason` and read as `other`; a non-adjust row
 * has none (`null`). Never throws.
 */
export function resolveAdjustReason(
	entry: Pick<StockLedger, 'reason' | 'adjust_reason'>
): AdjustReason | null {
	if (entry.reason !== 'adjust') return null;
	const parsed = adjustReasonSchema.safeParse(entry.adjust_reason);
	return parsed.success ? parsed.data : 'other';
}

/** Sum signed deltas per item — the `stock_balance` read model, computed client-side. */
export function stockBalance(ledger: readonly StockLedger[]): Map<string, string> {
	const balance = new Map<string, string>();
	for (const entry of ledger) {
		balance.set(entry.item_id, addQty(balance.get(entry.item_id) ?? '0', entry.qty));
	}
	return balance;
}

export interface StockLotBalance {
	lot_ref: string;
	item_id: string;
	unit: string;
	qty: string;
	lot?: StockLot;
	received_at: Timestamp;
}

/** A lot whose projected balance is below zero (#855): shown with a warning, never issued from. */
export function isNegativeLot(lot: Pick<StockLotBalance, 'qty'>): boolean {
	return qtyGt('0', lot.qty);
}

export function negativeLots<T extends Pick<StockLotBalance, 'qty'>>(lots: readonly T[]): T[] {
	return lots.filter(isNegativeLot);
}

/** The stock-table note for an item with an overdrawn lot (CR-216 FR-6a): the total nets the
 * negative lot in, but only the positive lots can be issued — `A = -3, B = 10` is total 7,
 * usable 10. Null when no lot is negative. */
export function negativeLotSummary(
	lots: readonly Pick<StockLotBalance, 'qty'>[]
): { usable: string; negative: string } | null {
	let usable = '0';
	let negative = '0';
	let anyNegative = false;
	for (const lot of lots) {
		if (qtyGt(lot.qty, 0)) usable = addQty(usable, lot.qty);
		else if (isNegativeLot(lot)) {
			anyNegative = true;
			negative = addQty(negative, lot.qty);
		}
	}
	return anyNegative ? { usable, negative } : null;
}

export class StockLotIntegrityError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'StockLotIntegrityError';
	}
}

/**
 * LEGACY order, kept only so `projectStockLotBalances` replays old outbound rows
 * (no `lot_ref`) exactly as before — changing it would change per-lot balances of
 * existing history (CR-143 §A decision). Never use it to choose a lot to issue;
 * use {@link sortStockLotsByConsumptionOrder} / `rankLotsForIssue` for that.
 */
function compareLotConsumptionOrder(a: StockLotBalance, b: StockLotBalance): number {
	const aExpiry = a.lot?.expiry;
	const bExpiry = b.lot?.expiry;
	if (aExpiry && bExpiry && aExpiry !== bExpiry) return aExpiry.localeCompare(bExpiry);
	if (aExpiry && !bExpiry) return -1;
	if (!aExpiry && bExpiry) return 1;
	if (a.received_at !== b.received_at) return a.received_at.localeCompare(b.received_at);
	return a.lot_ref.localeCompare(b.lot_ref);
}

/**
 * Canonical order for choosing which lot to issue (CR-143 §A, FR-A5): the weighted
 * expiry x days-in-stock priority of {@link rankLotsForIssue}. Pass `itemsById` so
 * shelf life and storage type are known; without it each item is assumed to have a
 * 365-day horizon. Lots with no quantity left are dropped; expired lots come last.
 */
export function sortStockLotsByConsumptionOrder(
	lots: readonly StockLotBalance[],
	itemsById?: ReadonlyMap<string, LotPriorityItem>,
	nowMs: number = Date.now(),
	options?: RankLotsOptions
): StockLotBalance[] {
	return rankLotsForIssue(lots, itemsById, nowMs, options);
}

/**
 * Project exact per-lot balances from ledger history. Explicit `lot_ref` rows
 * target that physical lot. A legacy inbound row uses its own `_id` as a
 * virtual reference; a legacy outbound row consumes eligible lots FEFO, then
 * FIFO (`occurred_at`, `_id`). A lot overdrawn by a row naming it (or by the shortfall of a legacy row,
 * attached to the last lot it consumed) goes negative instead of throwing (#855) — see
 * {@link isNegativeLot}. Genuinely corrupt histories (identity changes, unknown lots, a legacy
 * outbound with no lot to consume) still fail closed.
 */
export function projectStockLotBalances(ledger: readonly StockLedger[]): StockLotBalance[] {
	const balances = new Map<string, StockLotBalance>();
	const ordered = [...ledger].sort(
		(a, b) => a.occurred_at.localeCompare(b.occurred_at) || a._id.localeCompare(b._id)
	);

	for (const entry of ordered) {
		if (qtyGt(entry.qty, 0)) {
			const lotRef = entry.lot_ref ?? entry._id;
			const existing = balances.get(lotRef);
			if (existing) {
				if (existing.item_id !== entry.item_id || existing.unit !== entry.unit) {
					throw new StockLotIntegrityError(`Lot identity ${lotRef} changed item or unit`);
				}
				existing.qty = addQty(existing.qty, entry.qty);
				continue;
			}
			if (entry.reason === 'distribution_return') {
				throw new StockLotIntegrityError(`Return references unknown physical lot ${lotRef}`);
			}
			balances.set(lotRef, {
				lot_ref: lotRef,
				item_id: entry.item_id,
				unit: entry.unit,
				qty: persistQty(entry.qty),
				...(entry.lot ? { lot: entry.lot } : {}),
				received_at: entry.occurred_at
			});
			continue;
		}

		let remaining = qtyAbs(entry.qty);
		if (entry.lot_ref) {
			// A row naming its lot is never clamped: an overdrawn lot goes negative (#855).
			const lot = balances.get(entry.lot_ref);
			if (lot) {
				if (lot.item_id !== entry.item_id || lot.unit !== entry.unit) {
					throw new StockLotIntegrityError(`Lot identity ${entry.lot_ref} changed item or unit`);
				}
				lot.qty = subQty(lot.qty, remaining);
				continue;
			}
			throw new StockLotIntegrityError(
				`Historical outbound ${entry._id} references unknown lot ${entry.lot_ref}`
			);
		}

		let lastConsumed: StockLotBalance | undefined;
		const candidates = [...balances.values()]
			.filter(
				(lot) => lot.item_id === entry.item_id && lot.unit === entry.unit && qtyGt(lot.qty, 0)
			)
			.sort(compareLotConsumptionOrder);
		for (const lot of candidates) {
			lastConsumed = lot;
			if (qtyGte(lot.qty, remaining)) {
				lot.qty = subQty(lot.qty, remaining);
				remaining = '0';
				break;
			}
			remaining = subQty(remaining, lot.qty);
			lot.qty = '0';
		}

		if (!qtyIsZero(remaining)) {
			// Shortfall of a legacy row (no lot_ref): attach it to the last lot it consumed so the
			// history stays representable. With no lot to consume it cannot be placed (#855).
			if (!lastConsumed) {
				throw new StockLotIntegrityError(
					`Historical outbound ${entry._id} exceeds available stock by ${remaining}`
				);
			}
			lastConsumed.qty = subQty(lastConsumed.qty, remaining);
		}
	}

	return [...balances.values()].sort((a, b) => a.lot_ref.localeCompare(b.lot_ref));
}

/**
 * Per-lot balances of every item, from the same projection the stock table uses (#569):
 * `lot_ref` rows hit their own lot, older outbound rows are replayed in the legacy order.
 *
 * Projected one item at a time — lots never cross items, so the result is the same as one
 * whole-ledger pass, but one item with an impossible history only drops that item, named in
 * `brokenItemIds`, instead of the whole page or count.
 */
export function projectLotsByItem(ledger: readonly StockLedger[]): {
	lots: StockLotBalance[];
	brokenItemIds: string[];
} {
	const byItem = new Map<string, StockLedger[]>();
	for (const entry of ledger) {
		const rows = byItem.get(entry.item_id);
		if (rows) rows.push(entry);
		else byItem.set(entry.item_id, [entry]);
	}
	const lots: StockLotBalance[] = [];
	const brokenItemIds: string[] = [];
	for (const [itemId, rows] of byItem) {
		try {
			lots.push(...projectStockLotBalances(rows));
		} catch (error) {
			if (!(error instanceof StockLotIntegrityError)) throw error;
			brokenItemIds.push(itemId);
		}
	}
	return { lots, brokenItemIds };
}

/**
 * Stock a no-lot write-off can actually draw on, per item: the sum of lots with qty > 0 (#855).
 * A negative lot counts as 0 — it is never netted against healthy lots, so `A = -3, B = 10`
 * offers 10, not 7. An item whose history cannot be projected falls back to its plain total.
 */
export function usableStockByItem(ledger: readonly StockLedger[]): Map<string, string> {
	const { lots, brokenItemIds } = projectLotsByItem(ledger);
	const usable = new Map<string, string>();
	for (const lot of lots) {
		if (!qtyGt(lot.qty, 0)) continue;
		usable.set(lot.item_id, addQty(usable.get(lot.item_id) ?? '0', lot.qty));
	}
	if (brokenItemIds.length > 0) {
		// Never offer a negative total as stock on hand (CR-216 FR-9b).
		const totals = stockBalance(ledger);
		for (const id of brokenItemIds) {
			const total = totals.get(id) ?? '0';
			usable.set(id, qtyGt(total, 0) ? total : '0');
		}
	}
	return usable;
}

/**
 * A write-off that names its lot must fit in that lot (#569): an adjust or a count shortfall
 * carrying `lot_ref` is replayed against that one lot, so checking it against the item's total
 * would let it overdraw the lot and leave the item's history impossible to replay — for good,
 * the ledger being append-only. `entries` are the rows about to be written; rows without a
 * `lot_ref`, or adding stock, are not checked here. Several rows on one lot are summed.
 */
export function assertLotWriteOffsFit(
	ledger: readonly StockLedger[],
	entries: readonly Pick<StockLedger, 'item_id' | 'unit' | 'qty' | 'lot_ref'>[]
): void {
	const wanted = new Map<string, { item_id: string; unit: string; qty: string }>();
	for (const entry of entries) {
		if (!entry.lot_ref || !qtyGt('0', entry.qty)) continue;
		const prior = wanted.get(entry.lot_ref);
		if (prior && (prior.item_id !== entry.item_id || prior.unit !== entry.unit)) {
			throw new LotWriteOffError(`ล็อต ${entry.lot_ref} ถูกอ้างด้วยสินค้าหรือหน่วยต่างกัน`);
		}
		wanted.set(entry.lot_ref, {
			item_id: entry.item_id,
			unit: entry.unit,
			qty: addQty(prior?.qty ?? '0', qtyAbs(entry.qty))
		});
	}
	if (wanted.size === 0) return;

	const itemIds = new Set([...wanted.values()].map((w) => w.item_id));
	let projected: StockLotBalance[];
	try {
		projected = projectStockLotBalances(ledger.filter((row) => itemIds.has(row.item_id)));
	} catch (error) {
		if (!(error instanceof StockLotIntegrityError)) throw error;
		throw new LotWriteOffError(
			'ประวัติคลังของสินค้านี้คำนวณยอดรายล็อตไม่ได้ — กรุณาแจ้งผู้ดูแลระบบ'
		);
	}
	const lots = new Map(projected.map((lot) => [lot.lot_ref, lot]));
	for (const [lotRef, want] of wanted) {
		const lot = lots.get(lotRef);
		if (!lot || lot.item_id !== want.item_id || lot.unit !== want.unit) {
			throw new LotWriteOffError(
				'ไม่พบล็อตที่เลือกในคลังของสินค้านี้แล้ว — ข้อมูลอาจเปลี่ยนไป กรุณาโหลดใหม่แล้วเลือกล็อตอีกครั้ง'
			);
		}
		if (isNegativeLot(lot)) {
			throw new LotWriteOffError(
				`ล็อตที่เลือกติดลบ (${persistQty(lot.qty)} ${lot.unit}) ตัดยอดเพิ่มไม่ได้ — ต้องแก้ยอดล็อตนี้ก่อน`
			);
		}
		if (!qtyGte(lot.qty, want.qty)) {
			throw new LotWriteOffError(
				`ล็อตที่เลือกคงเหลือ ${persistQty(lot.qty)} ${lot.unit} ไม่พอตัด ${want.qty} ${want.unit} — ยอดอาจเปลี่ยนไปแล้ว กรุณาโหลดใหม่`
			);
		}
	}
}

/**
 * A count line names the lot it counted, whether it is short or over (#518). The lot list a
 * walker counts from is read before the save, so after a shelter switch it can belong to
 * ANOTHER shelter; a surplus carries no `lot_ref` on its row, so nothing else would notice.
 * Each counted lot must exist in this ledger with the same item and unit.
 */
export function assertCountedLotsExist(
	ledger: readonly StockLedger[],
	lines: readonly { item_id: string; unit: string; lot_ref: string }[]
): void {
	if (lines.length === 0) return;
	const itemIds = new Set(lines.map((l) => l.item_id));
	const { lots } = projectLotsByItem(ledger.filter((row) => itemIds.has(row.item_id)));
	const known = new Map(lots.map((lot) => [lot.lot_ref, lot]));
	for (const line of lines) {
		const lot = known.get(line.lot_ref);
		if (!lot || lot.item_id !== line.item_id || lot.unit !== line.unit) {
			throw new LotWriteOffError(
				'ไม่พบล็อตที่นับในคลังของศูนย์นี้ — ข้อมูลอาจเปลี่ยนไปหรือสลับศูนย์ กรุณาโหลดใหม่แล้วนับอีกครั้ง'
			);
		}
	}
}

/** A lot-bound write-off that does not fit its lot (`assertLotWriteOffsFit`). */
export class LotWriteOffError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'LotWriteOffError';
	}
}

// ---------------------------------------------------------------- donation

const donationItemSchema = z
	.object({
		item_id: z.string().optional(),
		free_text: z.string().trim().optional(),
		qty: qtyStrCoercePositiveSchema,
		unit: z.string().trim().min(1)
	})
	.refine((i) => Boolean(i.item_id) !== Boolean(i.free_text), {
		message: 'Provide exactly one of item_id or free_text'
	});

/** Walk-in donation captured at the shelter. Public donations arrive via sync already shaped. */
export const walkInDonationInputSchema = z
	.object({
		donor: z.object({
			name: z.string().trim().min(1),
			phone: thaiMobilePhoneSchema,
			phone_hash: z.string().min(1),
			// Same rule as the back-office walk-in (`walkInIntakeInputSchema`): a blank is NOT an
			// email — callers leave the key out, and nothing is stored (#821 FR-11).
			email: z.string().trim().email().optional(),
			tax_receipt: z.boolean().optional(),
			tax_id: z.string().optional()
		}),
		kind: z.enum(['items', 'money']),
		items: z.array(donationItemSchema).optional(),
		amount_thb: z.coerce.number().positive().optional(),
		campaign_id: z.string().nullable().default(null),
		tracking_token_hash: z.string().min(1),
		reservation_ttl_hours: z.coerce.number().int().positive().default(72)
	})
	.refine((d) => (d.kind === 'items' ? !!d.items?.length : d.amount_thb != null), {
		message: 'items donations need items; money donations need amount_thb'
	});
export type WalkInDonationInput = z.input<typeof walkInDonationInputSchema>;

export function createWalkInDonation(input: WalkInDonationInput, ctx: AuthorContext): Donation {
	const d = walkInDonationInputSchema.parse(input);
	const declaredAt = now();
	const expiresAt = new Date(
		Date.parse(declaredAt) + d.reservation_ttl_hours * 3600_000
	).toISOString();
	return makeDoc(
		'donation',
		// A walk-in has none of the later fields yet, but the version has to say which
		// shape a reader should expect — and the public writer stamps the same.
		DONATION_SCHEMA_V,
		{
			channel: 'walk_in' as const,
			donor: d.donor,
			kind: d.kind,
			...(d.items ? { items: d.items.map((i) => ({ ...i, qty: persistQty(i.qty) })) } : {}),
			...(d.amount_thb != null ? { amount_thb: d.amount_thb } : {}),
			campaign_id: d.campaign_id,
			status: 'declared' as const,
			tracking_token_hash: d.tracking_token_hash,
			declared_at: declaredAt,
			received_at: null,
			expires_at: expiresAt
		},
		ctx
	);
}

/**
 * Forward-only transitions for a donation (schema.md §2.3).
 *
 * The CR-052 review chain is `declared → pending_review → verifying → received`,
 * with `redirected` / `rejected` branching out of EITHER review step: a delivery can
 * be turned away when staff open the boxes, not only before it arrives — refusing it
 * writes no ledger row either way, which is what keeps it out of stock. `declared` keeps
 * its direct edge to `received` for the walk-in path (`createWalkInDonation`), which
 * is keyed by staff at the counter and never goes through public review.
 */
const DONATION_TRANSITIONS: Record<DonationStatus, DonationStatus[]> = {
	declared: ['pending_review', 'received', 'expired', 'cancelled'],
	// `redirected` is terminal HERE — the destination shelter continues on its own
	// `donation_redirect` ticket, not on this doc (CR-087).
	pending_review: ['verifying', 'redirected', 'rejected', 'expired', 'cancelled'],
	// `verifying` spans "approved, waiting for the donor to turn up" AND "the boxes are
	// open on the counter" — so it keeps every exit `pending_review` has:
	//   · `redirected` / `rejected` — staff open the boxes and find the expired tin or
	//     the wrong size (CR-087 / R-16.3);
	//   · `expired` — the donor never came and the TTL lapsed. The worker's expiry job
	//     already writes this for every outstanding status (`quota/expiry.py`,
	//     `EXPIRABLE_STATUSES`), so leaving it out here made the two implementations
	//     disagree about a transition that happens nightly.
	//   · `pending_review` — the donor edits a booking that already has its QR and adds
	//     a line that needs review (CR-174 FR-21): the QR waits until staff decide.
	verifying: ['received', 'pending_review', 'redirected', 'rejected', 'expired', 'cancelled'],
	received: [],
	redirected: [],
	rejected: [],
	expired: [],
	cancelled: []
};

export function canTransitionDonation(from: DonationStatus, to: DonationStatus): boolean {
	return DONATION_TRANSITIONS[from].includes(to);
}

/**
 * Mark a declared donation received. This ONLY moves the lifecycle — it does
 * not touch stock. Keying the physical count is a separate, deliberate step
 * (`keyDonationReceipt`).
 */
export function receiveDonation(donation: Donation): Donation {
	if (!canTransitionDonation(donation.status, 'received')) {
		throw new Error(`Cannot receive a donation in status "${donation.status}"`);
	}
	return { ...donation, status: 'received', received_at: now(), updated_at: now() };
}

/** Expire a declared donation past its TTL (run by a job — schema.md §2.3). */
export function expireDonation(donation: Donation): Donation {
	if (!canTransitionDonation(donation.status, 'expired')) {
		throw new Error(`Cannot expire a donation in status "${donation.status}"`);
	}
	return { ...donation, status: 'expired', updated_at: now() };
}

/** A line staff actually counted when the goods arrived — may differ from what was declared. */
export interface CountedItem {
	item_id: string;
	qty: string; // qty_str, as physically counted (positive; a batch line may be '0' = not received)
	unit: string;
	lot?: StockLot;
}

/**
 * Turn a hand counted donation into stock. This is the ONLY path from a
 * donation to `stock_ledger`; there is no automatic conversion of the declared
 * items. Each counted line becomes one positive `receive` ledger entry
 * referencing the donation.
 *
 * `ids` (CR-143 FR-B4a) pins each row's `_id`, index-aligned with `counted`, so a
 * retry re-derives the same ids and CouchDB's put-if-absent refuses the duplicate.
 * Omitted, every row gets a fresh ULID (the one-off path).
 */
export function keyDonationReceipt(
	donation: Donation,
	counted: CountedItem[],
	ctx: AuthorContext,
	ids?: readonly string[]
): StockLedger[] {
	if (ids && ids.length !== counted.length) {
		throw new Error('keyDonationReceipt: ids must line up one-to-one with counted lines');
	}
	return counted.map((c, index) =>
		createStockLedger(
			{
				item_id: c.item_id,
				qty: qtyAbs(c.qty),
				unit: c.unit,
				reason: 'donation',
				ref_id: donation._id,
				...(c.lot ? { lot: c.lot } : {})
			},
			ctx,
			ids?.[index]
		)
	);
}

/** Why the batch receive page turns away a booking split across drop-off points (CR-206 FR-MP-24a). */
export const POINT_SPLIT_DONATION_ERROR = 'ใบนี้แยกส่งหลายจุด — รับที่หน้าสแกน';

/**
 * A booking received point by point at the scan station (CR-206 FR-MP-24a): a line names a
 * drop-off point, or a point already recorded a receipt. The batch page has no shelter doc to
 * tell a current point from one unticked since, so any named point counts — closing such a
 * booking whole would record the other points' lines as missing before they arrive.
 */
export function isPointSplitDonation(
	donation: Pick<Donation, 'items' | 'point_receipts'>
): boolean {
	return (
		(donation.point_receipts ?? []).length > 0 ||
		(donation.items ?? []).some((item) => (item.drop_off_point_id ?? null) !== null)
	);
}

/**
 * Close a donation whose rows are all in the ledger (CR-143 FR-B4b).
 *
 * Unlike {@link receiveDonation} this accepts every outstanding status, not only the
 * ones with a `received` edge in the state machine: `pending_review` is received
 * straight from the counter by the scan route too (`api/back-office/donations/[query]`),
 * because the count IS the verification. Terminal statuses other than `received` stay
 * refused. An already `received` donation comes back unchanged so a retry that lost
 * the response of a transition that did land is a no-op (FR-B8). A booking split across
 * drop-off points is closed from its point receipts instead, never here (CR-206 FR-MP-24a).
 */
export function completeDonationReceipt(donation: Donation): Donation {
	if (isPointSplitDonation(donation)) throw new Error(POINT_SPLIT_DONATION_ERROR);
	if (donation.status === 'received') return donation;
	if (!isDonationOutstanding(donation.status)) {
		throw new Error(`Cannot receive a donation in status "${donation.status}"`);
	}
	const at = now();
	return { ...donation, status: 'received', received_at: at, updated_at: at };
}

// ---------------------------------------------------------------- transfer

export const transferItemSchema = z.object({
	item_id: z.string().min(1),
	qty: qtyStrCoercePositiveSchema,
	unit: unitCodeSchema
});

export const transferInputSchema = z.object({
	from_shelter: z.string().min(1),
	to_shelter: z.string().min(1),
	items: z.array(transferItemSchema).min(1, 'A transfer needs at least one item'),
	notes: z.string().trim().optional()
});
export type TransferInput = z.input<typeof transferInputSchema>;

export const receivedItemSchema = z.object({
	item_id: z.string().min(1),
	qty: qtyStrCoerceNonNegativeSchema
});
export type ReceivedItemInput = z.input<typeof receivedItemSchema>;

/**
 * CR-089 FR-01 — a transfer may not reach `shipped` without naming who drives it.
 * Parsed at the domain boundary so the rule holds for every caller, not just the form:
 * `central_ops` has no `validate_doc_update` and every write goes through `adminRaw`,
 * so this schema (plus `transition()`) is the only thing enforcing it.
 */
export const dispatchInfoSchema = z.object({
	driver_name: z.string().trim().min(1, 'กรุณาระบุชื่อผู้ขับขี่'),
	vehicle_plate: z.string().trim().min(1, 'กรุณาระบุทะเบียนรถ')
});
export type DispatchInfoInput = z.input<typeof dispatchInfoSchema>;

/** CR-089 FR-03 — cancelling a transfer must say why. */
export const cancelInfoSchema = z.object({
	cancel_reason: z.string().trim().min(1, 'กรุณาระบุเหตุผลที่ยกเลิก')
});
export type CancelInfoInput = z.input<typeof cancelInfoSchema>;

/** CR-089 FR-04 — disputing (holding) a transfer must say why. */
export const disputeInfoSchema = z.object({
	dispute_reason: z.string().trim().min(1, 'A reason is required to dispute a transfer')
});
export type DisputeInfoInput = z.input<typeof disputeInfoSchema>;

/** Most transfer ids one list request may name — keeps the BFF query string short (#811). */
export const TRANSFER_IDS_PER_REQUEST = 50;

export const transferFilterSchema = z.object({
	status: transferStatusSchema.optional(),
	limit: z.number().int().positive().max(1000).default(50),
	skip: z.number().int().nonnegative().default(0),
	sort: z.enum(['created_at_desc', 'created_at_asc']).default('created_at_desc'),
	/** Read exactly these transfers (ledger ref labels, #811) — `limit` does not cap them. */
	ids: z.array(z.string().min(1)).min(1).max(TRANSFER_IDS_PER_REQUEST).optional()
});
export type TransferFilter = z.input<typeof transferFilterSchema>;

export function createTransfer(input: TransferInput, ctx: AuthorContext): StockTransfer {
	const d = transferInputSchema.parse(input);
	return makeDoc(
		'stock_transfer',
		3,
		{
			from_shelter: d.from_shelter,
			to_shelter: d.to_shelter,
			items: d.items.map((i) => ({ ...i, qty: persistQty(i.qty) })),
			status: 'requested',
			timeline: {
				requested: { at: now(), by: ctx.createdBy }
			},
			...(d.notes ? { notes: d.notes } : {})
		},
		ctx
	);
}

/**
 * Dispatches a transfer (changes status to shipped and creates corresponding transfer_out ledger entries).
 * This function returns both the updated Transfer document and the StockLedger entries that must be persisted.
 */
export function dispatchTransfer(
	transfer: StockTransfer,
	ctx: AuthorContext,
	info: DispatchInfoInput
): { transfer: StockTransfer; ledgers: StockLedger[] } {
	if (transfer.status !== 'requested') {
		throw new Error(`Cannot dispatch transfer in status "${transfer.status}"`);
	}

	// Parsed before the ledger entries are built so a missing driver/plate rejects the whole
	// transition rather than leaving stock already deducted (CR-089 FR-01).
	const d = dispatchInfoSchema.parse(info);

	const updatedTransfer: StockTransfer = {
		...transfer,
		status: 'shipped',
		driver_name: d.driver_name,
		vehicle_plate: d.vehicle_plate,
		timeline: {
			...transfer.timeline,
			shipped: { at: now(), by: ctx.createdBy }
		},
		updated_at: now()
	};

	// One row per item, summed over its lines (CR-118 FR-17): the stock check and the retry check
	// both work per item, so a second row for the same item would escape them. Lines of one item
	// share its catalog unit (`validateTransferUnits`).
	const totals = new Map<string, { qty: string; unit: string }>();
	for (const item of transfer.items) {
		const qty = addQty(totals.get(item.item_id)?.qty ?? '0', qtyAbs(item.qty));
		totals.set(item.item_id, { qty, unit: item.unit });
	}
	const ledgers = [...totals].map(([item_id, { qty, unit }]) =>
		createStockLedger(
			{
				item_id,
				qty: qtyNeg(qty),
				unit,
				reason: 'transfer_out',
				ref_id: transfer._id,
				occurred_at: now()
			},
			ctx
		)
	);

	return { transfer: updatedTransfer, ledgers };
}

/**
 * Receives a transfer (changes status to received and creates corresponding transfer_in ledger entries).
 * This function supports partial receipt by allowing the user to specify actual received quantities.
 */
export function receiveTransfer(
	transfer: StockTransfer,
	receivedItems: { item_id: string; qty: string | number }[],
	ctx: AuthorContext,
	notes?: string
): { transfer: StockTransfer; ledgers: StockLedger[] } {
	if (transfer.status !== 'shipped') {
		throw new Error(`Cannot receive transfer in status "${transfer.status}"`);
	}

	const receivedQtyMap = new Map(receivedItems.map((i) => [i.item_id, persistQty(i.qty)]));

	const updatedItems = transfer.items.map((item) => {
		const receivedQty = receivedQtyMap.get(item.item_id) ?? '0';
		if (qtyGt(receivedQty, item.qty)) {
			throw new Error(
				`Received quantity for item "${item.item_id}" (${receivedQty}) exceeds dispatched quantity (${item.qty})`
			);
		}
		return { ...item, received_qty: receivedQty };
	});

	const updatedTransfer: StockTransfer = {
		...transfer,
		items: updatedItems,
		status: 'received',
		timeline: {
			...transfer.timeline,
			received: { at: now(), by: ctx.createdBy }
		},
		updated_at: now(),
		...(notes ? { notes } : {})
	};

	const ledgers = updatedItems
		.filter((item) => qtyGt(item.received_qty, 0))
		.map((item) =>
			createStockLedger(
				{
					item_id: item.item_id,
					qty: qtyAbs(item.received_qty), // ensure positive delta for transfer in
					unit: item.unit,
					reason: 'transfer_in',
					ref_id: transfer._id,
					occurred_at: now()
				},
				ctx
			)
		);

	return { transfer: updatedTransfer, ledgers };
}

/**
 * Cancels a transfer before it has shipped. No ledger entries — nothing was
 * ever deducted from source stock, so there is nothing to return. Does not add
 * a `timeline` key (schema.md's `timeline` shape has no `cancelled` slot —
 * adding one is a persisted-doc shape change that needs its own CR); `status`
 * + `updated_at` (common envelope) already record the transition.
 */
export function cancelTransfer(
	transfer: StockTransfer,
	info: CancelInfoInput
): { transfer: StockTransfer } {
	if (transfer.status !== 'requested') {
		throw new Error(`Cannot cancel transfer in status "${transfer.status}"`);
	}

	const d = cancelInfoSchema.parse(info);

	const updatedTransfer: StockTransfer = {
		...transfer,
		status: 'cancelled',
		cancel_reason: d.cancel_reason,
		updated_at: now()
	};

	return { transfer: updatedTransfer };
}

/**
 * Disputes (holds) a transfer — CR-089 FR-04/FR-07.
 *
 * `disputed` is reachable from `requested` only and leads back to `requested` only, so a held
 * transfer can never skip ahead to `shipped`/`received` or be cancelled without first being
 * resumed. Writes `timeline.disputed` (FR-11); a second dispute overwrites both the timeline
 * entry and `dispute_reason` — the document keeps the latest hold, not a history of them.
 */
export function disputeTransfer(
	transfer: StockTransfer,
	ctx: AuthorContext,
	info: DisputeInfoInput
): { transfer: StockTransfer } {
	if (transfer.status !== 'requested') {
		throw new Error(`Cannot dispute transfer in status "${transfer.status}"`);
	}

	const d = disputeInfoSchema.parse(info);

	const updatedTransfer: StockTransfer = {
		...transfer,
		status: 'disputed',
		dispute_reason: d.dispute_reason,
		timeline: {
			...transfer.timeline,
			disputed: { at: now(), by: ctx.createdBy }
		},
		updated_at: now()
	};

	return { transfer: updatedTransfer };
}

/**
 * Resumes a disputed transfer back to `requested` — CR-089 FR-05.
 *
 * Keeps `dispute_reason` and `timeline.disputed` so the last hold stays visible after the
 * transfer moves on; only a later dispute overwrites them.
 */
export function resumeTransfer(transfer: StockTransfer): { transfer: StockTransfer } {
	if (transfer.status !== 'disputed') {
		throw new Error(`Cannot resume transfer in status "${transfer.status}"`);
	}

	const updatedTransfer: StockTransfer = {
		...transfer,
		status: 'requested',
		updated_at: now()
	};

	return { transfer: updatedTransfer };
}

// ---------------------------------------------------------------- campaign

export const campaignInputSchema = z.object({
	title: z.string().trim().min(1),
	needs: z
		.array(
			z.object({
				item_id: z.string().min(1),
				qty_target: qtyStrCoercePositiveSchema,
				unit: unitCodeSchema,
				status: z.enum(['open', 'closed']).optional().default('open'),
				drop_off_point_id: z.string().min(1).nullable().optional().default(null)
			})
		)
		.min(1, 'A campaign needs at least one item'),
	opens_at: z.string().optional(),
	closes_at: z.string().nullable().optional(),
	notes: z.string().trim().optional(),
	visible_on_home: z.boolean().optional().default(true),
	urgency: z.enum(['critical', 'important', 'normal']).optional().default('normal')
});
export type CampaignInput = z.input<typeof campaignInputSchema>;

/** CR-206 A2 FR-AP-1: `needs[].drop_off_point_id`. */
export const DONATION_CAMPAIGN_SCHEMA_V = 4;

export function createCampaign(input: CampaignInput, ctx: AuthorContext): DonationCampaign {
	const d = campaignInputSchema.parse(input);
	return makeDoc(
		'donation_campaign',
		DONATION_CAMPAIGN_SCHEMA_V,
		{
			title: d.title,
			needs: d.needs.map((n) => ({ ...n, qty_target: persistQty(n.qty_target) })),
			status: 'open' as const,
			visible_on_home: d.visible_on_home,
			urgency: d.urgency,
			...(d.opens_at ? { opens_at: d.opens_at } : {}),
			...(d.closes_at !== undefined ? { closes_at: d.closes_at } : {}),
			...(d.notes ? { notes: d.notes } : {})
		},
		ctx
	);
}

/**
 * Calculates the reserved donation amount that has been quota-cleared.
 * This reserved amount includes:
 * - Donation documents with a 'declared' status.
 * - Donation documents with a 'received' status that have not yet been added to the inventory stock (no referenced ledger entry).
 */
/**
 * `_id`s of the donations that have already been keyed into stock.
 *
 * "Keyed" means a `donation` ledger row points at it, which after CR-055 R2 is
 * a reliable signal: `reason: 'donation'` can only carry a `donation:` id, so a
 * typo can no longer make a keyed donation look unkeyed (or unreserve someone
 * else's). Shared by `calculateReserved` and `keyableDonations` so the receive
 * form and the campaign board agree on what is still outstanding.
 */
export function keyedDonationIds(stockLedgers: StockLedger[]): Set<string> {
	const keyed = new Set<string>();
	for (const ledger of stockLedgers) {
		if (ledger.reason === 'donation' && ledger.ref_id) {
			keyed.add(ledger.ref_id);
		}
	}
	return keyed;
}

/**
 * Quantity already in the ledger per donation per item (reason `donation` rows only).
 * `Map<donation _id, Map<item_id, qty>>`. Shared by `calculateReserved` and the batch
 * receive so "recorded so far" has one definition (CR-143 FR-B9).
 */
export function recordedDonationQty(
	stockLedgers: readonly StockLedger[]
): Map<string, Map<string, string>> {
	const recorded = new Map<string, Map<string, string>>();
	for (const ledger of stockLedgers) {
		if (ledger.reason !== 'donation' || !ledger.ref_id || !qtyGt(ledger.qty, 0)) continue;
		const perItem = recorded.get(ledger.ref_id) ?? new Map<string, string>();
		perItem.set(ledger.item_id, addQty(perItem.get(ledger.item_id) ?? '0', ledger.qty));
		recorded.set(ledger.ref_id, perItem);
	}
	return recorded;
}

/**
 * Donations the receive form may still key stock against (CR-055 R4).
 *
 * Goods-in-kind only — a `money` donation never produces a ledger row. An
 * outstanding donation is one whose goods are arriving now; a `received` one was
 * marked as arrived but never keyed. Both still owe stock. `expired`, `cancelled`,
 * `redirected` and `rejected` are terminal, and anything already keyed would
 * double-count.
 *
 * An OUTSTANDING donation that already has rows is a batch receipt interrupted
 * half way (CR-143 FR-B7): it stays offered so staff can finish it. Only a
 * `received` donation with rows counts as done.
 */
export function keyableDonations(donations: Donation[], stockLedgers: StockLedger[]): Donation[] {
	const keyed = keyedDonationIds(stockLedgers);
	return donations.filter(
		(d) =>
			d.kind === 'items' &&
			(isDonationOutstanding(d.status) || (d.status === 'received' && !keyed.has(d._id)))
	);
}

/**
 * Goods still owed to the shelter, per item: outstanding donations plus `received`
 * ones the ledger has not recorded, minus what a batch receipt already recorded.
 *
 * With `campaignId`, only that campaign's donations count — a donation with no
 * `campaign_id` belongs to none, and a line with no `item_id` (free text) to no item.
 * Both used to be attributed anyway (every campaign; an item guessed from the text),
 * so the back-office board showed one booking under every campaign asking for the
 * item while the public board and the quota counter counted it nowhere (#689). Now
 * the three copies of the T-22 rule agree — see `packages/needs-fixtures`.
 */
export function calculateReserved(
	donations: Donation[],
	stockLedgers: StockLedger[],
	campaignId?: string
): Map<string, string> {
	const keyed = keyedDonationIds(stockLedgers);
	const recorded = recordedDonationQty(stockLedgers);

	const reserved = new Map<string, string>();
	for (const don of donations) {
		if (campaignId && don.campaign_id !== campaignId) continue;
		const isUnkeyedReceived = don.status === 'received' && !keyed.has(don._id);
		if (!isDonationOutstanding(don.status) && !isUnkeyedReceived) continue;

		const declared = new Map<string, string>();
		for (const item of don.items ?? []) {
			// A line staff rejected one by one owes nothing, whatever the donation's status (#928).
			if (!item.item_id || item.review_status === 'rejected' || !qtyGt(item.qty, 0)) continue;
			declared.set(item.item_id, addQty(declared.get(item.item_id) ?? '0', item.qty));
		}

		// FR-B9: a donation part-way through a batch receipt already has some of its
		// goods in the ledger (and so in on-hand). Reserving them again would count the
		// same boxes twice, so only the part not yet recorded stays reserved. Once the
		// donation is `received` it leaves this branch altogether, which is also what
		// releases a shortfall (FR-B6).
		const alreadyRecorded = recorded.get(don._id);
		for (const [itemId, qty] of declared) {
			const left = subQty(qty, alreadyRecorded?.get(itemId) ?? '0');
			if (!qtyGt(left, 0)) continue;
			reserved.set(itemId, addQty(reserved.get(itemId) ?? '0', left));
		}
	}
	return reserved;
}

export interface NeedAvailability {
	item_id: string;
	qty_target: string;
	qty_on_hand: string;
	qty_reserved: string;
	qty_remaining: string;
	is_cut_off: boolean;
	/** `is_cut_off` split by cause — `is_cut_off === (close_state !== 'open')`. */
	close_state: NeedCloseState;
	status: 'open' | 'closed';
	unit: string;
}

export function deriveNeedAvailability(
	campaign: DonationCampaign,
	donations: Donation[],
	stockLedgers: StockLedger[]
): NeedAvailability[] {
	const onHand = stockBalance(stockLedgers);
	const reserved = calculateReserved(donations, stockLedgers, campaign._id);

	return campaign.needs.map((need) => {
		const currentOnHand = onHand.get(need.item_id) ?? '0';
		const currentReserved = reserved.get(need.item_id) ?? '0';
		const covered = addQty(currentOnHand, currentReserved);
		const rem = subQty(need.qty_target, covered);
		const remaining = qtyGte(rem, 0) ? rem : '0';
		const closeState = needCloseState(
			need.qty_target,
			currentOnHand,
			currentReserved,
			need.status,
			campaign.status
		);

		return {
			item_id: need.item_id,
			qty_target: need.qty_target,
			qty_on_hand: currentOnHand,
			qty_reserved: currentReserved,
			// What the board offers a donor: nothing once the need is cut off (met, or
			// closed by hand), the same zero `computeNeeds` folds a closed need into.
			qty_remaining: closeState !== 'open' ? '0' : remaining,
			is_cut_off: closeState !== 'open',
			close_state: closeState,
			status: need.status ?? 'open',
			unit: need.unit
		};
	});
}

/**
 * Remaining open need per item: target minus on-hand stock, active reservations,
 * and donations (declared+received, not expired/cancelled) already cover.
 * Drives `GET /public/v1/needs` (data-model.md §4, view `needs_open`).
 *
 * **Migration (CR-034):** callers must pass `stockLedgers` so cut-off reflects
 * warehouse on-hand + reserved donations. Omit or pass `[]` only when stock
 * context is unavailable (legacy two-arg call sites).
 */
export function openNeeds(
	campaign: DonationCampaign,
	donations: Donation[],
	stockLedgers: StockLedger[] = []
): CampaignNeed[] {
	const availabilities = deriveNeedAvailability(campaign, donations, stockLedgers);
	return availabilities
		.filter((avail) => !avail.is_cut_off)
		.map((avail) => ({
			item_id: avail.item_id,
			qty_target: avail.qty_remaining,
			unit: avail.unit,
			status: avail.status
		}));
}

// ---------------------------------------------------------------- type guards

export const isStockLedger = (d: unknown): d is StockLedger =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'stock_ledger';
export const isDonation = (d: unknown): d is Donation =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'donation';
export const isDonationCampaign = (d: unknown): d is DonationCampaign =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'donation_campaign';
export const isStockTransfer = (d: unknown): d is StockTransfer =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'stock_transfer';

/** A shelter a transfer request may be sent to (#570) — code and name only. */
export type TransferDestination = { code: string; name: string };
export const isTransferDestination = (d: unknown): d is TransferDestination =>
	!!d &&
	typeof d === 'object' &&
	typeof (d as { code?: unknown }).code === 'string' &&
	typeof (d as { name?: unknown }).name === 'string';

/**
 * The transfer API refused this account (HTTP 403) — the tab must say so rather than show an
 * empty list (#571). Carries no `status` on purpose: the app's query client treats an error
 * with `status` 401/403 as a session problem, and this is a permission answer, not an expiry.
 */
export class TransferForbiddenError extends Error {
	constructor(message = 'Not allowed to read transfers') {
		super(message);
		this.name = 'TransferForbiddenError';
	}
}

/**
 * Determines the donation cut-off status (T-22 Cut-off Rule).
 * Automatically closes when: On-hand inventory (onHand) + Reserved amount (reserved) >= Target (target)
 * Or when the campaign is manually closed.
 */
export function isNeedCutOff(
	qtyTarget: string | number,
	onHandStock: string | number,
	reservedQty: string | number,
	needStatus?: 'open' | 'closed',
	campaignStatus?: 'open' | 'closed'
): boolean {
	return needCloseState(qtyTarget, onHandStock, reservedQty, needStatus, campaignStatus) !== 'open';
}

/** Why a need takes no more donations — or `open` when it still does (#816/#817). */
export type NeedCloseState = 'open' | 'reached' | 'closed';

/**
 * The one answer the needs board reads a row's badge, bar, buttons and filter from.
 *
 * A stored `closed` (need or campaign) always wins: the docs carry no close reason, so a
 * closed need whose stock later passes the target is still `closed`, not `reached`.
 * Otherwise `reached` is derived live from on-hand + reserved ≥ target — the same T-22
 * formula the public projection uses to drop the need — so it falls back to `open` as
 * soon as stock is distributed or a reservation is released.
 */
export function needCloseState(
	qtyTarget: string | number,
	onHandStock: string | number,
	reservedQty: string | number,
	needStatus?: 'open' | 'closed',
	campaignStatus?: 'open' | 'closed'
): NeedCloseState {
	if (campaignStatus === 'closed' || needStatus === 'closed') return 'closed';
	return qtyGte(addQty(onHandStock, reservedQty), qtyTarget) ? 'reached' : 'open';
}

/** The needs-board status filter. */
export type NeedStatusFilter = 'all' | 'showing' | 'hidden' | 'reached' | 'closed';

/**
 * Which rows a status filter keeps. The buckets don't overlap: "showing"/"hidden" are
 * the campaign toggle of rows still accepting donations; a reached or closed row is
 * neither, it sits under its own state.
 */
export function matchesStatusFilter(
	state: NeedCloseState,
	showOnHome: boolean,
	filter: NeedStatusFilter
): boolean {
	if (filter === 'showing') return state === 'open' && showOnHome;
	if (filter === 'hidden') return state === 'open' && !showOnHome;
	if (filter === 'reached') return state === 'reached';
	if (filter === 'closed') return state === 'closed';
	return true;
}

/**
 * Manual force cut-off of a single need (T-22 / CR-052 §1.6).
 *
 * Closing a need by hand stops donors mid-flow while the target is still short, so
 * CR-052 makes the reason mandatory: it is what the transparency report shows and
 * what the audit entry is written from. Enforcing it here rather than in the dialog
 * means no caller — board button, keyboard shortcut, future API — can close a need
 * with an empty explanation.
 *
 * Returns a new campaign; the caller persists it together with the audit entry.
 */
export function forceCutOffNeed(
	campaign: DonationCampaign,
	itemId: string,
	reason: string
): DonationCampaign {
	const trimmed = reason.trim();
	if (!trimmed) {
		throw new Error('Force cut-off requires a reason');
	}
	if (!campaign.needs.some((need) => need.item_id === itemId)) {
		throw new Error(`Campaign ${campaign._id} has no need for ${itemId}`);
	}
	return {
		...campaign,
		needs: campaign.needs.map((need) =>
			need.item_id === itemId ? { ...need, status: 'closed' as const } : need
		),
		updated_at: now()
	};
}

/**
 * Reopen a need staff had closed by hand (FR-36 — stock falling back under target
 * reopens automatically; this is the manual counterpart). No reason required: going
 * back to the campaign's declared target needs no justification.
 */
export function reopenNeed(campaign: DonationCampaign, itemId: string): DonationCampaign {
	if (!campaign.needs.some((need) => need.item_id === itemId)) {
		throw new Error(`Campaign ${campaign._id} has no need for ${itemId}`);
	}
	return {
		...campaign,
		needs: campaign.needs.map((need) =>
			need.item_id === itemId ? { ...need, status: 'open' as const } : need
		),
		updated_at: now()
	};
}

/**
 * A campaign need whose `unit` is not its catalog item's `base_unit` (schema.md §2.1).
 *
 * Carries the item and both unit codes so the needs board can name them in Thai — the
 * message alone left staff reading `item_master:01M4…: expected cloth, got piece` with
 * no idea which row it meant. Every write re-checks every need, so one stale need
 * blocks cut-off and promote on the whole campaign until that row is re-saved.
 */
export class CampaignUnitMismatchError extends Error {
	readonly itemId: string;
	readonly expected: string;
	readonly actual: string;

	constructor(itemId: string, expected: string, actual: string) {
		super(`Unit mismatch for campaign item ${itemId}: expected ${expected}, got ${actual}`);
		this.name = 'CampaignUnitMismatchError';
		this.itemId = itemId;
		this.expected = expected;
		this.actual = actual;
	}
}

/**
 * Change what a campaign asks for on ONE need (back-office needs board — T-22 edit).
 *
 * Targets the need by `item_id`, never by position: the board renders one row per
 * need, so editing "the first need" would rewrite a different item than the row the
 * user clicked. `drop_off_point_id` is only written when the patch carries it (`null`
 * clears it). `status` is left untouched — closing/reopening is `forceCutOffNeed` /
 * `reopenNeed`, which carry their own audit reason.
 */
export function editNeed(
	campaign: DonationCampaign,
	itemId: string,
	patch: { qty_target: string; unit?: string; drop_off_point_id?: string | null }
): DonationCampaign {
	if (!campaign.needs.some((need) => need.item_id === itemId)) {
		throw new Error(`Campaign ${campaign._id} has no need for ${itemId}`);
	}
	const qtyTarget = qtyStrCoercePositiveSchema.parse(patch.qty_target);
	return {
		...campaign,
		needs: campaign.needs.map((need) =>
			need.item_id === itemId
				? {
						...need,
						qty_target: qtyTarget,
						...(patch.unit?.trim() ? { unit: patch.unit.trim() } : {}),
						...(patch.drop_off_point_id !== undefined
							? { drop_off_point_id: patch.drop_off_point_id }
							: {})
					}
				: need
		),
		updated_at: now()
	};
}

/**
 * `donation_campaign.notes` doubles as the board's free-text blurb AND the only place
 * the needs-board form's urgency/category survive (§2.4 has no field for either).
 * Encoding it in one place means the create form and the edit form agree, and — with
 * `parseCampaignNotes` below — that reopening the edit form shows what was saved
 * instead of resetting urgency to "normal" and blanking the text.
 *
 * Shape: `[ด่วน] หมวด: อาหาร รูป: https://… รายละเอียด...`
 *
 * Every tagged part is parsed off the FRONT in a fixed order, so the untagged
 * remainder is unambiguously the description. Adding a part means adding it here and
 * in `parseCampaignNotes` in the same position — otherwise the new tag is swallowed
 * into the description.
 */
export const CAMPAIGN_URGENCY_TAG: Record<'critical' | 'important', string> = {
	critical: '[ด่วน]',
	important: '[สำคัญ]'
};

const CAMPAIGN_CATEGORY_PREFIX = 'หมวด:';
const CAMPAIGN_IMAGE_PREFIX = 'รูป:';

export type CampaignNotesParts = {
	urgency: 'critical' | 'important' | 'normal';
	category?: string;
	/** Illustration for the donor-facing card. §2.4 has no field for it either. */
	imageUrl?: string;
	description?: string;
};

export function buildCampaignNotes(
	input: Partial<CampaignNotesParts> & { location?: string }
): string {
	const parts: string[] = [];
	if (input.urgency === 'critical' || input.urgency === 'important') {
		parts.push(CAMPAIGN_URGENCY_TAG[input.urgency]);
	}
	const category = input.category?.trim();
	if (category && category !== 'ถูกกำหนดอัตโนมัติ') {
		parts.push(`${CAMPAIGN_CATEGORY_PREFIX} ${category}`);
	}
	// A URL carries no whitespace, so it reads back as one token like the category.
	// A value with spaces in it would be unparseable, so it is dropped rather than
	// written into a string the edit form would then re-read as description.
	const imageUrl = input.imageUrl?.trim();
	if (imageUrl && !/\s/.test(imageUrl)) {
		parts.push(`${CAMPAIGN_IMAGE_PREFIX} ${imageUrl}`);
	}
	const description = input.description?.trim();
	if (description) {
		parts.push(description);
	} else if (input.location?.trim()) {
		parts.push(`ประกาศสำหรับคลัง: ${input.location.trim()}`);
	}
	return parts.join(' ');
}

/** Inverse of `buildCampaignNotes` — what the edit form seeds its fields from. */
export function parseCampaignNotes(notes?: string | null): CampaignNotesParts {
	let rest = (notes ?? '').trim();
	let urgency: CampaignNotesParts['urgency'] = 'normal';
	for (const [level, tag] of Object.entries(CAMPAIGN_URGENCY_TAG) as [
		'critical' | 'important',
		string
	][]) {
		if (rest.startsWith(tag)) {
			urgency = level;
			rest = rest.slice(tag.length).trim();
			break;
		}
	}

	let category: string | undefined;
	if (rest.startsWith(CAMPAIGN_CATEGORY_PREFIX)) {
		// The category is one whitespace-separated token in every value the form
		// offers; the remainder is the description.
		const afterPrefix = rest.slice(CAMPAIGN_CATEGORY_PREFIX.length).trim();
		const [head, ...tail] = afterPrefix.split(/\s+/);
		if (head) {
			category = head;
			rest = tail.join(' ');
		}
	}

	let imageUrl: string | undefined;
	if (rest.startsWith(CAMPAIGN_IMAGE_PREFIX)) {
		const afterPrefix = rest.slice(CAMPAIGN_IMAGE_PREFIX.length).trim();
		const [head, ...tail] = afterPrefix.split(/\s+/);
		if (head) {
			imageUrl = head;
			rest = tail.join(' ');
		}
	}

	return {
		urgency,
		...(category ? { category } : {}),
		...(imageUrl ? { imageUrl } : {}),
		...(rest.trim() ? { description: rest.trim() } : {})
	};
}

// public donation time-slot booking (R2.3)
// The slot is “used” when a donation is received into it.
export const isDonationSlot = (d: unknown): d is DonationSlot =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'donation_slot';

/**
 * How many OPEN campaigns of this shelter ask for the same item, and what the donor
 * board therefore shows as one number.
 *
 * The public projection is keyed `{shelter}:{item_id}` (schema.md §2.4 / T-60): two
 * campaigns for `item:water` are one card whose quantity is their sum. Staff who filed
 * the second campaign kept reporting it "missing" from `/donate` — it had merged. This
 * is what the board row uses to say so.
 *
 * Counts only what the public side counts: a campaign that is closed, hidden
 * (`visible_on_home === false`), or whose own need is closed contributes nothing.
 */
export function publicItemAggregate(
	campaigns: DonationCampaign[],
	itemId: string
): { campaignCount: number; totalTarget: string } {
	let campaignCount = 0;
	let totalTarget = '0';

	for (const campaign of campaigns) {
		if (campaign.status !== 'open' || campaign.visible_on_home === false) continue;
		const need = campaign.needs.find((n) => n.item_id === itemId && n.status !== 'closed');
		if (!need) continue;
		campaignCount += 1;
		totalTarget = addQty(totalTarget, need.qty_target);
	}

	return { campaignCount, totalTarget };
}
