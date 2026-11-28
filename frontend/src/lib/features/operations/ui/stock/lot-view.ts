import { formatThaiShortDate } from '$lib/utils/date';
import { qtyGt } from '$lib/utils/qty';
import { EXPIRING_SOON_DAYS } from '../../domain/stock-summary';
import {
	enteredProducedAt,
	formatAgeInStock,
	formatLotClockLine,
	formatTimeUntilExpiry,
	timeUntilExpiryMs
} from '../../domain/lot-age';
import { lotStorageName, type StoragePointRef } from '../../domain/lot-storage';
import { isLotExpired, lotPriorityReason, type LotPriorityItem } from '../../domain/lot-priority';
import {
	isNegativeLot,
	sortStockLotsByConsumptionOrder,
	type StockLotBalance
} from '../../domain/operations';

export type LotExpiryState = 'expired' | 'expiring' | 'ok';

/** Countdown and state from `lot.expiry` alone; both null when the lot has none. */
function lotExpiryInfo(
	expiry: string | null,
	forceExpired: boolean,
	now: number
): Pick<LotRow, 'expiryRelative' | 'expiryState'> {
	if (!expiry) return { expiryRelative: null, expiryState: null };
	const left = timeUntilExpiryMs(expiry, now);
	if (Number.isNaN(left)) return { expiryRelative: null, expiryState: null };
	const relative = formatTimeUntilExpiry(expiry, now);
	if (forceExpired || left <= 0) {
		return { expiryRelative: relative, expiryState: 'expired' };
	}
	return {
		expiryRelative: relative ? `อีก ${relative}` : null,
		expiryState: left <= EXPIRING_SOON_DAYS * 86_400_000 ? 'expiring' : 'ok'
	};
}

/** One remaining lot as the item detail panel renders it. */
export interface LotRow {
	lotRef: string;
	lotNo: string | null;
	qty: string;
	unit: string;
	storageName: string | null;
	/** What the lot's storage point can hold, e.g. "อาหารแห้ง, น้ำดื่ม" (#647 AC3). */
	storageTypes: string | null;
	/** Buddhist-era short date, or null when the lot has no expiry. */
	expiry: string | null;
	/** Time left ("อีก 12 วัน") or time past ("หมดอายุแล้ว 2 วัน"); null without `lot.expiry`. */
	expiryRelative: string | null;
	/** Expiry badge state; null without `lot.expiry` (never inferred from shelf life). */
	expiryState: LotExpiryState | null;
	isExpired: boolean;
	/** "ในคลัง 3 วัน · หมดอายุใน 5 วัน" */
	clockLine: string;
	/** Time since receipt, whole days once a day has passed ("10 วัน"); null if unreadable. */
	inStock: string | null;
	/** Buddhist-era production date staff entered; null when only the receive time was filled in. */
	producedDate: string | null;
	/** Why the lot sits here in the issue order, e.g. "หมดอายุอีก 3 วัน" (CR-143 FR-A6). */
	reason: string;
	/** The lot a direct distribute would draw from first. */
	isNext: boolean;
	/** Overdrawn lot (#855): listed last with a warning, never issued from. */
	isNegative: boolean;
	/** The shelter bought this lot itself ("ซื้อเอง", schema_v 7). */
	isSelfPurchased: boolean;
}

/** In-stock age and entered production date for the lot card. */
function lotClocks(lot: StockLotBalance, now: number): Pick<LotRow, 'inStock' | 'producedDate'> {
	const producedAt = enteredProducedAt(lot);
	return {
		inStock: formatAgeInStock(lot.received_at, now),
		producedDate: producedAt ? formatThaiShortDate(producedAt) : null
	};
}

/** Type labels of the configured point a lot sits in; null for a deleted point or no point. */
function storagePointTypes(
	pointId: string | null | undefined,
	points: readonly StoragePointRef[]
): string | null {
	if (!pointId) return null;
	const labels = points.find((p) => p.id === pointId)?.typeLabels;
	return labels?.length ? labels.join(', ') : null;
}

/**
 * Remaining lots in issue-priority order (CR-143 §A). `isNext` marks the first lot
 * that has not expired — an expired lot must be adjusted out, not drawn from (FR-A4).
 * `itemsById` supplies shelf life / storage type; without it a 365-day horizon is assumed.
 */
export function buildLotRows(
	lots: readonly StockLotBalance[],
	points: readonly StoragePointRef[] = [],
	now: number = Date.now(),
	itemsById?: ReadonlyMap<string, LotPriorityItem>,
	selfPurchasedRefs?: ReadonlySet<string>
): LotRow[] {
	const ordered = sortStockLotsByConsumptionOrder(
		lots.filter((l) => qtyGt(l.qty, 0)),
		itemsById,
		now
	);
	let nextAssigned = false;
	const negatives = lots.filter(isNegativeLot).map((lot): LotRow => ({
		lotRef: lot.lot_ref,
		lotNo: lot.lot?.lot_no ?? null,
		qty: lot.qty,
		unit: lot.unit,
		storageName: lotStorageName(lot.lot, points),
		storageTypes: storagePointTypes(lot.lot?.storage_point_id, points),
		expiry: lot.lot?.expiry ? formatThaiShortDate(lot.lot.expiry) : null,
		...lotExpiryInfo(lot.lot?.expiry ?? null, false, now),
		isExpired: false,
		clockLine: formatLotClockLine(lot, now),
		...lotClocks(lot, now),
		reason: 'ล็อตนี้ยอดติดลบ — ต้องแก้ยอด (ห้ามเบิกจากล็อตนี้)',
		isNext: false,
		isNegative: true,
		isSelfPurchased: selfPurchasedRefs?.has(lot.lot_ref) ?? false
	}));
	const usable = ordered.map((lot) => {
		const expiry = lot.lot?.expiry ?? null;
		const isExpired = isLotExpired(lot, now, itemsById?.get(lot.item_id));
		const isNext = !isExpired && !nextAssigned;
		if (isNext) nextAssigned = true;
		return {
			lotRef: lot.lot_ref,
			lotNo: lot.lot?.lot_no ?? null,
			qty: lot.qty,
			unit: lot.unit,
			storageName: lotStorageName(lot.lot, points),
			storageTypes: storagePointTypes(lot.lot?.storage_point_id, points),
			expiry: expiry ? formatThaiShortDate(expiry) : null,
			...lotExpiryInfo(expiry, isExpired, now),
			isExpired,
			clockLine: formatLotClockLine(lot, now),
			...lotClocks(lot, now),
			reason: lotPriorityReason(lot, itemsById?.get(lot.item_id), now),
			isNext,
			isNegative: false,
			isSelfPurchased: selfPurchasedRefs?.has(lot.lot_ref) ?? false
		};
	});
	return [...usable, ...negatives];
}
