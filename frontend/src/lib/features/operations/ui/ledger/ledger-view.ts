import { DISPLAY_LOCALE, DISPLAY_TIME_ZONE } from '$lib/utils/date';
import { lotStorageName, type StoragePointRef } from '../../domain/lot-storage';
import { ledgerRefPrefixesByLabel, shortLedgerRef } from '../../domain/ledger-ref';
import type { LedgerGroup, LedgerMovementCounts, LedgerSearch } from '../../domain/ledger-query';
import { isSelfPurchasedReceipt } from '../../domain/self-purchased';
import {
	adjustReasonSchema,
	BULK_RETURN_POOL_REF_PREFIX,
	resolveAdjustReason,
	type AdjustReason,
	type LedgerReason,
	type StockLedger
} from '../../domain/operations';

export type {
	DayRange,
	LedgerGroup,
	LedgerReasonFilter,
	LedgerTypeFilter
} from '../../domain/ledger-query';

export const LEDGER_GROUP_LABELS: Record<LedgerGroup, string> = {
	in: 'รับเข้า',
	out: 'เบิกจ่าย',
	adjust: 'ปรับยอด',
	transfer: 'โอน',
	self_purchased: 'ซื้อเอง'
};

export const LEDGER_GROUP_BY_REASON: Record<
	LedgerReason,
	Exclude<LedgerGroup, 'self_purchased'>
> = {
	receive: 'in',
	donation: 'in',
	distribute: 'out',
	requisition: 'out',
	distribution_return: 'in',
	adjust: 'adjust',
	transfer_out: 'transfer',
	transfer_in: 'transfer'
};

export const REASON_LABELS: Record<LedgerReason, string> = {
	receive: 'รับเข้าคลัง',
	donation: 'รับบริจาค',
	distribute: 'แจกจ่าย',
	requisition: 'เบิกจ่ายโรงครัว',
	distribution_return: 'รับคืนจากการแจกจ่าย',
	adjust: 'ปรับปรุงคลัง',
	transfer_out: 'โอนย้ายออก',
	transfer_in: 'โอนย้ายเข้า'
};

/**
 * The type label a ledger entry shows (CR-234 FR-9): "ซื้อเอง" for a flagged manual receipt,
 * otherwise the label of its reason. Shared by the movements tab and the per-item history.
 */
export function ledgerEntryLabel(entry: StockLedger): string {
	return isSelfPurchasedReceipt(entry)
		? LEDGER_GROUP_LABELS.self_purchased
		: (REASON_LABELS[entry.reason] ?? entry.reason);
}

/** CR-143 §C — why a stock correction was made. Thai labels shared by the adjust form and the ledger. */
export const ADJUST_REASON_LABELS: Record<AdjustReason, string> = {
	expired: 'หมดอายุ',
	damaged: 'เสียหาย / เน่าเสีย',
	count_mismatch: 'นับไม่ตรง',
	lost: 'สูญหาย',
	found: 'พบของเพิ่ม',
	merge: 'รวมสินค้า',
	other: 'อื่น ๆ'
};

/** A ledger entry flattened to what the movements tab shows and exports. */
export interface LedgerRow {
	id: string;
	occurredAt: string;
	/** Bangkok calendar day, `YYYY-MM-DD`. */
	dayKey: string;
	/** Bangkok time, `HH:mm`. */
	time: string;
	group: LedgerGroup;
	reason: LedgerReason;
	reasonLabel: string;
	/** Adjust rows only; a row from before schema_v 6 reads as `other` (FR-C4). */
	adjustReason: AdjustReason | null;
	adjustReasonLabel: string;
	itemName: string;
	/** Signed quantity string, exactly as persisted. */
	qty: string;
	unit: string;
	/** Adjust reason, destination (distribute / requisition) or the originating document's label. */
	detail: string;
	lotNo: string;
	storage: string;
	createdBy: string;
	refId: string;
	/** Deep link to the source document, when one exists (bulk return pool receives). */
	refHref?: BulkReturnPoolLedgerHref;
}

/** Deep link to a bulk return pool in the distribution back-office. */
export type BulkReturnPoolLedgerHref = `/back-office/distribution?view=bulk_pools&pool=${string}`;

/**
 * Link target for a ledger `ref_id` that points at a bulk return pool, else `undefined`.
 * Receive-only: the `reason` gate is a render-side guard that mirrors `REF_PREFIX_BY_REASON.receive`
 * (CR-193 §29), the write-side rule that allows this prefix for `receive` only.
 * Mirrors `bulkReturnPoolHref` of the distribution feature; inlined here because this module is
 * pure and must not import the distribution barrel (UI components, import cycle risk).
 */
export function ledgerRefHref(
	reason: LedgerReason,
	refId: string | null | undefined
): BulkReturnPoolLedgerHref | undefined {
	if (reason !== 'receive') return undefined;
	if (!refId || !refId.startsWith(BULK_RETURN_POOL_REF_PREFIX)) return undefined;
	const poolId = refId.slice(BULK_RETURN_POOL_REF_PREFIX.length);
	if (!poolId) return undefined;
	return `/back-office/distribution?view=bulk_pools&pool=${encodeURIComponent(poolId)}`;
}

/** Name resolvers the row builder needs; kept as functions so this module stays pure. */
export interface LedgerLookup {
	itemName: (itemId: string) => string;
	unitLabel: (unit: string) => string;
	points: readonly StoragePointRef[];
	/** Readable label of the doc a `ref_id` points at; unknown refs show `shortLedgerRef`. */
	refLabel?: (refId: string) => string | undefined;
}

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
/** The Bangkok wall clock as an ISO string: the day the date filter and the counts go by. */
const bangkokIso = (date: Date) =>
	Number.isNaN(date.getTime()) ? '' : new Date(date.getTime() + BANGKOK_OFFSET_MS).toISOString();

/** Bangkok `YYYY-MM-DD` of an instant; `''` when it is not a valid date. */
export function toDayKey(date: Date): string {
	return bangkokIso(date).slice(0, 10);
}

/** Bangkok `HH:mm`; `''` when it is not a valid date. */
export function toTime(date: Date): string {
	return bangkokIso(date).slice(11, 16);
}

export function toLedgerRow(entry: StockLedger, lookup: LedgerLookup): LedgerRow {
	const selfPurchased = isSelfPurchasedReceipt(entry);
	const group: LedgerGroup = selfPurchased
		? 'self_purchased'
		: LEDGER_GROUP_BY_REASON[entry.reason];
	const date = new Date(entry.occurred_at);
	// A distribute/requisition row keeps its destination in `lot.note`, which
	// `lotStorageName` would otherwise read as a legacy location.
	const isOut = group === 'out';
	const destination = isOut ? (entry.lot?.note?.trim() ?? '') : '';
	const adjustReason = resolveAdjustReason(entry);
	const adjustReasonLabel = adjustReason ? ADJUST_REASON_LABELS[adjustReason] : '';
	const adjustDetail = adjustReason
		? [adjustReasonLabel, entry.note?.trim()].filter(Boolean).join(' · ')
		: '';
	const lot = entry.lot && isOut ? { ...entry.lot, note: undefined } : entry.lot;
	const refDetail = entry.ref_id
		? (lookup.refLabel?.(entry.ref_id) ?? shortLedgerRef(entry.ref_id))
		: '';
	// Adjust / destination text replaces the ref text as the row detail, so it wins over the ref link.
	const refHref =
		adjustDetail || destination ? undefined : ledgerRefHref(entry.reason, entry.ref_id);
	return {
		id: entry._id,
		occurredAt: entry.occurred_at,
		dayKey: toDayKey(date),
		time: toTime(date),
		group,
		reason: entry.reason,
		reasonLabel: ledgerEntryLabel(entry),
		adjustReason,
		adjustReasonLabel,
		itemName: lookup.itemName(entry.item_id),
		qty: entry.qty,
		unit: lookup.unitLabel(entry.unit),
		detail: adjustDetail || destination || refDetail,
		lotNo: entry.lot?.lot_no ?? '',
		storage: lotStorageName(lot, lookup.points) ?? '',
		createdBy: entry.created_by,
		refId: entry.ref_id ?? '',
		...(refHref ? { refHref } : {})
	};
}

/** What the search has to look up by name, because a ledger row holds only the id. */
export interface LedgerSearchNames {
	itemNames: Readonly<Record<string, string>>;
	points: readonly StoragePointRef[];
	donationIds: readonly string[];
}

/** Turn a search text into the ids, reasons and reference kinds whose Thai name holds it. */
export function resolveLedgerSearch(text: string, names: LedgerSearchNames): LedgerSearch {
	const needle = text.toLowerCase();
	const matches = (label: string) => label.toLowerCase().includes(needle);
	return {
		text,
		itemIds: Object.keys(names.itemNames)
			.filter((id) => matches(names.itemNames[id]))
			.sort(),
		storagePointIds: names.points.filter((point) => matches(point.name)).map((point) => point.id),
		adjustReasons: adjustReasonSchema.options.filter((r) => matches(ADJUST_REASON_LABELS[r])),
		refPrefixes: ledgerRefPrefixesByLabel(text),
		donationIds: names.donationIds
	};
}

export interface LedgerDayGroup {
	dayKey: string;
	rows: LedgerRow[];
}

/** Group rows (already newest-first) by Bangkok day, keeping their order. */
export function groupByDay(rows: readonly LedgerRow[]): LedgerDayGroup[] {
	const groups: LedgerDayGroup[] = [];
	for (const row of rows) {
		const last = groups[groups.length - 1];
		if (last && last.dayKey === row.dayKey) last.rows.push(row);
		else groups.push({ dayKey: row.dayKey, rows: [row] });
	}
	return groups;
}

export interface DaySummaryCard {
	group: LedgerGroup;
	label: string;
	/** `null` = the summary could not be read; shown as "—", never as 0. */
	count: number | null;
	hint: string;
}

/** The five summary cards of a date range; `null` counts give cards without numbers. */
export function summaryCards(counts: LedgerMovementCounts | null): DaySummaryCard[] {
	const card = (
		group: LedgerGroup,
		label: string,
		hint: (counts: LedgerMovementCounts) => string
	): DaySummaryCard => ({
		group,
		label,
		count: counts?.groups[group] ?? null,
		hint: counts ? hint(counts) : ''
	});
	return [
		card('in', LEDGER_GROUP_LABELS.in, ({ donations }) =>
			donations > 0 ? `รายการ · จาก ${donations} ใบบริจาค` : 'รายการ'
		),
		card('out', LEDGER_GROUP_LABELS.out, ({ kitchen }) =>
			kitchen > 0 ? `รายการ · ครัวกลาง ${kitchen}` : 'รายการ'
		),
		card('adjust', LEDGER_GROUP_LABELS.adjust, ({ writtenOff }) =>
			writtenOff > 0 ? `รายการ · ตัดออก ${writtenOff}` : 'รายการ'
		),
		card(
			'transfer',
			'โอนย้าย',
			({ transferOut, transferIn }) => `ส่งออก ${transferOut} · รับเข้า ${transferIn}`
		),
		card('self_purchased', LEDGER_GROUP_LABELS.self_purchased, () => 'รายการ · ศูนย์ซื้อเอง')
	];
}

export const LEDGER_CSV_HEADER = [
	'วันที่',
	'เวลา',
	'ประเภท',
	'รายการ',
	'จำนวน',
	'หน่วย',
	'ที่มา/ปลายทาง/เหตุผล',
	'ล็อต',
	'จุดเก็บ',
	'ผู้บันทึก',
	'เลขอ้างอิง'
] as const;

function csvCell(value: string): string {
	// A leading = + - @ would run as a formula in Excel; a signed qty ("-20") is
	// a number, so only prefix cells that are not plain numbers.
	const risky = /^[=+\-@\t\r]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value);
	return `"${(risky ? `'${value}` : value).replace(/"/g, '""')}"`;
}

/**
 * RFC 4180 CSV (CRLF) of the given rows. No BOM here — the download step adds it so
 * Excel reads the Thai text as UTF-8.
 */
export function ledgerToCsv(rows: readonly LedgerRow[]): string {
	const lines = rows.map((r) =>
		[
			r.dayKey,
			r.time,
			r.reasonLabel,
			r.itemName,
			r.qty,
			r.unit,
			r.detail,
			r.lotNo,
			r.storage,
			r.createdBy,
			r.refId
		]
			.map(csvCell)
			.join(',')
	);
	return [LEDGER_CSV_HEADER.map(csvCell).join(','), ...lines].join('\r\n');
}

/** Heading of a day group: "วันนี้ · วันพฤหัสบดีที่ 2 ต.ค. 2569". */
export function dayHeading(dayKey: string, now: Date = new Date()): string {
	if (!dayKey || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return 'ไม่ทราบวันที่';
	// Noon Bangkok keeps the calendar day stable regardless of the machine TZ.
	const date = new Date(`${dayKey}T12:00:00+07:00`);
	if (Number.isNaN(date.getTime())) return 'ไม่ทราบวันที่';
	const full = date.toLocaleDateString(DISPLAY_LOCALE, {
		timeZone: DISPLAY_TIME_ZONE,
		weekday: 'long',
		day: 'numeric',
		month: 'short',
		year: 'numeric'
	});
	const yesterday = new Date(now);
	yesterday.setDate(yesterday.getDate() - 1);
	if (dayKey === toDayKey(now)) return `วันนี้ · ${full}`;
	if (dayKey === toDayKey(yesterday)) return `เมื่อวาน · ${full}`;
	return full;
}
