/**
 * Server-safe entry point for the operations feature.
 *
 * The feature barrel (`$lib/features/operations`) re-exports the application,
 * data, and UI layers — Svelte components, TanStack Query, and the remote CouchDB
 * client — none of which can be evaluated in a server/test context (importing it
 * from a `+server.ts` pulls Superforms and Svelte in and crashes at module load).
 *
 * This file re-exports only the pure domain layer (no I/O, no Svelte), so server
 * code can mint documents from the same factories the client uses. The path
 * `$lib/features/operations/server` intentionally does not match the
 * no-restricted-imports patterns (which only cover domain, data, application, ui),
 * mirroring `$lib/features/shelters/server`.
 */

export {
	createStockLedger,
	createWalkInDonation,
	keyDonationReceipt,
	receiveDonation,
	expireDonation,
	canTransitionDonation,
	DONATION_SCHEMA_V,
	stockBalance,
	deriveNeedAvailability,
	isDonationOutstanding,
	keyedDonationIds,
	recordedDonationQty,
	isStockLedger,
	isDonation,
	stockLedgerInputSchema,
	stockLedgerDocSchema,
	parseStockLedger,
	donationStatusSchema,
	ledgerReasonSchema,
	createTransfer,
	dispatchTransfer,
	receiveTransfer,
	cancelTransfer,
	isStockTransfer,
	transferInputSchema,
	transferStatusSchema,
	transferFilterSchema,
	TRANSFER_IDS_PER_REQUEST,
	receivedItemSchema,
	buildLotNos,
	maxLotSeq,
	lotSeedFindBody,
	parseLotSeedMax,
	lotCounterId,
	nextCounterLast,
	lotDateStamp,
	stockLotSchema,
	LOT_NO_PATTERN
} from './domain/operations';

// Lot-number reservation loop (CR-244) — pure of I/O, callers inject a connector.
export {
	reserveLotNos,
	LotReservationError,
	LOT_RESERVATION_MAX_ATTEMPTS
} from './data/lot-reservation';
export type {
	LotCounterConnector,
	LotCounterRecord,
	LotCounterPutResult,
	ReserveLotNosOptions
} from './data/lot-reservation';

export { projectLotsByItem, StockLotIntegrityError } from './domain/operations';
export { countLotsHoldingStock } from './domain/lot-storage';

export type {
	DonationPointReceipt,
	DonationPointReceiptItem,
	DonationCloseReason,
	CountedItem,
	Donation,
	DonationCampaign,
	DonationItem,
	DonationStatus,
	LedgerReason,
	StockLedger,
	StockLot,
	LotCounter,
	StockTransfer,
	StockTransferItem,
	TransferInput,
	TransferStatus,
	TransferFilter,
	ReceivedItemInput
} from './domain/operations';

export {
	assertActorMayTransition as assertActorMayTransitionTransfer,
	TransferAuthorizationError
} from './domain/transfer.authorization';

export {
	bookingQueue,
	countSlotBookings,
	isRealCalendarDate,
	SLOT_DATE_PATTERN,
	SLOT_TIME_PATTERN,
	slotMode,
	slotsOnDate
} from './domain/donation-slot';

export {
	deriveDonationCloseAuditId,
	deriveDonationReceiptAuditId,
	deriveDonationReceiptLineId,
	donationShortfall,
	type DonationShortfall,
	type DonationBatchLine
} from './domain/donation-batch';

export {
	aggregateIncoming,
	summarizeIncoming,
	INCOMING_ROWS_PER_ITEM,
	deriveDonationIncoming,
	deriveTransferIncoming,
	donationIncomingDate,
	DONATION_NOT_INCOMING_STATUSES,
	donationLinesToCome
} from './domain/incoming-stock';
export type {
	IncomingRow,
	IncomingStockResponse,
	IncomingStockResult,
	UnmatchedIncoming
} from './domain/incoming-stock';
