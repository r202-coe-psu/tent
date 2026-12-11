import { addQty, qtyGt } from '$lib/utils/qty';
import { canAccessDonations, canChangeStock } from '$lib/auth/roles';
import { formatThaiShortDate } from '$lib/utils/date';
import { expiryInstant } from '../../domain/expiry-instant';
import type { IncomingItemSummary, IncomingRow } from '../../domain/incoming-stock';
import type { StockLotBalance } from '../../domain/operations';
import { formatTimeUntilExpiry } from '../../domain/lot-age';
import { DEFAULT_STORAGE_LABEL, type StoragePointRef } from '../../domain/lot-storage';
import type { StockExpiryState, StockQtyStatus } from '../../domain/stock-summary';

/** A card / filter value: which kind of "needs attention" row to show. */
export type StockStatusFilter = 'expired' | 'empty' | 'low' | 'expiring' | 'has_expiry';

export type StockSort = 'expiry' | 'name' | 'qty';

export type StockBadgeTone = 'critical' | 'warning' | 'ok';

/** Incoming goods (#1153) of one item, attached to a row only while the switch is on. */
export interface RowIncoming {
	/** Sum of base-unit qty over every incoming row, not only `rows`. */
	qty: string;
	/** Earliest dated row (Bangkok `YYYY-MM-DD`); null when none is dated. */
	earliestDate: string | null;
	/** The first rows only (#1280) — `rowCount` says how many the total covers. */
	rows: IncomingRow[];
	rowCount: number;
}

/** What the view logic needs to know about one stock row. */
export interface StockRowBase {
	_id: string;
	name: string;
	category: string;
	qtyOnHand: string;
	status: StockQtyStatus;
	expiryState: StockExpiryState;
	earliestExpiry: string | null;
	/** A lot still holding stock carries its own `lot.expiry` (the "มีวันหมดอายุ" filter). */
	hasLotExpiry: boolean;
	/** Distinct storage keys of lots still holding stock ('' = unspecified). */
	storageKeys: string[];
	/** True when this shelter has no ledger row for the item — catalog-only. */
	neverReceived: boolean;
	/** Names of items merged into this one, so searching an old name finds it (CR-143 FR-F5). */
	aliases?: string[];
	/**
	 * Goods on their way (#1153). Present only while "รวมของที่กำลังมา" is on and the item has some.
	 * `qtyOnHand` and everything derived from it (status, sort, attention) stay in-stock only.
	 */
	incoming?: RowIncoming;
	/** True when a lot with stock left (qty > 0) was bought by this shelter (schema_v 7). */
	hasSelfPurchased?: boolean;
	/** Qty still on hand in self-purchased lots; shown beside the total in the detail sheet. */
	selfPurchasedQty?: string;
	/** Qty a table row / card prints when it differs from `qtyOnHand` (the "ซื้อเอง" filter). */
	shownQty?: string;
}

/** A row as the table and cards render it — display strings resolved by the orchestrator. */
export interface StockDisplayRow extends StockRowBase {
	categoryLabel: string;
	unitLabel: string;
	reorderThreshold: string | null;
	/** Days the on-hand stock lasts at the configured daily use; null = unknown. */
	coverDays: number | null;
	/** Lots still holding stock. */
	lotCount: number;
	/** "ใช้ได้ N (ไม่นับล็อตติดลบ −M)" when a lot is overdrawn (CR-216 FR-6a); null otherwise. */
	usableNote: string | null;
	/** First storage point plus a "+N" count, or null when unspecified. */
	locationLabel: string | null;
}

/**
 * `loc` filter value for lots with no recorded location. Their storage key is ''
 * (`lotStorageKey`), which cannot round-trip through the URL, so it gets a token.
 */
export const MAIN_STORE_LOCATION = 'main';

export interface LocationOption {
	value: string;
	label: string;
	/** What a configured point can hold, e.g. "อาหารแห้ง, น้ำดื่ม" (#647 AC3). */
	hint?: string;
}

/**
 * "ที่เก็บ" filter options: the shelter's configured storage points first (so a
 * point that has never received stock is still offered), then names only found
 * on ledger lots (deleted points, legacy free text), then the main store.
 */
export function locationOptions(
	points: readonly StoragePointRef[],
	ledgerLocations: Iterable<{ key: string; name: string | null }>
): LocationOption[] {
	const options = new Map<string, LocationOption>();
	for (const p of points) {
		const value = `id:${p.id}`;
		const hint = p.typeLabels?.join(', ');
		options.set(value, hint ? { value, label: p.name, hint } : { value, label: p.name });
	}
	for (const { key, name } of ledgerLocations) {
		if (key && name && !options.has(key)) options.set(key, { value: key, label: name });
	}
	return [...options.values(), { value: MAIN_STORE_LOCATION, label: DEFAULT_STORAGE_LABEL }];
}

export interface StockFilterState {
	q: string;
	cat: string;
	loc: string;
	status: StockStatusFilter | 'all';
	/** Include catalog items this shelter never received. */
	all: boolean;
	/** Keep only items with a self-purchased lot still on hand ("ซื้อเอง"). */
	selfPurchased?: boolean;
}

/** The four "needs attention" cards; `has_expiry` is a plain filter with no card. */
export type AttentionCounts = Record<Exclude<StockStatusFilter, 'has_expiry'>, number>;

/** Rows the page shows by default: catalog-only items are hidden unless `all`. */
export function visibleRows<T extends StockRowBase>(rows: readonly T[], all: boolean): T[] {
	// A never-received item with goods on the way still gets a row (#1153 FR-17).
	return all ? [...rows] : rows.filter((r) => !r.neverReceived || r.incoming !== undefined);
}

/** How many catalog-only items the default view hides. */
export function hiddenCatalogCount(rows: readonly StockRowBase[]): number {
	return rows.filter((r) => r.neverReceived && r.incoming === undefined).length;
}

/**
 * The incoming switch cannot apply to one storage point (goods on the way have no place yet),
 * nor to the "ซื้อเอง" view (incoming goods are not self-purchased lots).
 */
export function incomingAvailable(loc: string, selfPurchased = false): boolean {
	return loc === 'all' && !selfPurchased;
}

/**
 * Attach per-item incoming totals to rows (#1153). Rows with nothing incoming are returned as is,
 * so with no totals the result equals the input. Never touches `qtyOnHand` / `status`, which keeps
 * urgency, badges, sorting and attention counts in-stock only (FR-20).
 */
export function attachIncoming<T extends StockRowBase>(
	rows: readonly T[],
	totals: readonly IncomingItemSummary[]
): T[] {
	const byItem = new Map(totals.filter((t) => qtyGt(t.qty, 0)).map((t) => [t.item_id, t]));
	if (byItem.size === 0) return [...rows];
	return rows.map((r) => {
		const t = byItem.get(r._id);
		if (!t) return r;
		const incoming = {
			qty: t.qty,
			earliestDate: t.earliest_date,
			rows: t.rows,
			rowCount: t.row_count
		};
		return { ...r, incoming };
	});
}

/** The "คงเหลือ" number: the "ซื้อเอง" qty when filtered, else in-stock plus any incoming. */
export function displayQty(row: Pick<StockRowBase, 'qtyOnHand' | 'incoming' | 'shownQty'>): string {
	if (row.shownQty !== undefined) return row.shownQty;
	return row.incoming ? addQty(row.qtyOnHand, row.incoming.qty) : row.qtyOnHand;
}

/** `YYYY-MM-DD` → "12 พ.ย." (Thai short month, no year). */
export function formatIncomingDay(date: string): string {
	const d = new Date(`${date}T00:00:00Z`);
	if (Number.isNaN(d.getTime())) return date;
	return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** "ในคลังมี X กก. · กำลังมาอีก Y กก. (เร็วสุด d MMM)" — the line under the bar (#1153 FR-16). */
export function incomingCaption(
	row: Pick<StockRowBase, 'qtyOnHand' | 'incoming'>,
	unitLabel = ''
): string | null {
	if (!row.incoming) return null;
	const earliest = row.incoming.earliestDate
		? ` (เร็วสุด ${formatIncomingDay(row.incoming.earliestDate)})`
		: '';
	const unit = unitLabel ? ` ${unitLabel}` : '';
	return `ในคลังมี ${row.qtyOnHand}${unit} · กำลังมาอีก ${row.incoming.qty}${unit}${earliest}`;
}

export const INCOMING_SOURCE_LABEL: Record<IncomingRow['source'], string> = {
	donation: 'บริจาค',
	transfer: 'โอน'
};

/**
 * Page an incoming row links to — only when the user may open it, else null:
 * donations need donation intake access, transfers need the warehouse (stock-changing) side.
 */
export function incomingRowHref(row: IncomingRow, roles: readonly string[]): string | null {
	if (row.source === 'donation') {
		return canAccessDonations(roles, row.shelter_code) ? '/back-office/stock-donations' : null;
	}
	return canChangeStock(roles, row.shelter_code) ? '/back-office/supply?tab=transfer' : null;
}

/** How many incoming rows the popover does not list (#1280); 0 when it lists them all. */
export function incomingHiddenCount(incoming: Pick<RowIncoming, 'rows' | 'rowCount'>): number {
	return Math.max(0, incoming.rowCount - incoming.rows.length);
}

/**
 * Where "และอีก N รายการ" links: the donation list, when the user may open it for the shelter the
 * goods go to. null otherwise.
 */
export function incomingMoreHref(
	incoming: Pick<RowIncoming, 'rows'>,
	roles: readonly string[]
): string | null {
	const shelter = incoming.rows[0]?.shelter_code;
	return shelter && canAccessDonations(roles, shelter) ? '/back-office/stock-donations' : null;
}

/**
 * Counts for the four attention cards. `expired` and `expiring` are exclusive;
 * `empty` and `low` are exclusive; an expiry state can overlap a qty status.
 */
export function attentionCounts(rows: readonly StockRowBase[]): AttentionCounts {
	const counts: AttentionCounts = { expired: 0, empty: 0, low: 0, expiring: 0 };
	for (const r of rows) {
		if (r.expiryState === 'expired') counts.expired += 1;
		else if (r.expiryState === 'expiring') counts.expiring += 1;
		if (r.status === 'empty') counts.empty += 1;
		else if (r.status === 'low') counts.low += 1;
	}
	return counts;
}

function matchesStatus(row: StockRowBase, status: StockStatusFilter): boolean {
	switch (status) {
		case 'expired':
			return row.expiryState === 'expired';
		case 'expiring':
			return row.expiryState === 'expiring';
		case 'empty':
			return row.status === 'empty';
		case 'low':
			return row.status === 'low';
		case 'has_expiry':
			return row.hasLotExpiry;
	}
}

/** Apply search, category, location, status, self-purchased and the catalog-only switch. */
export function filterRows<T extends StockRowBase>(
	rows: readonly T[],
	filter: StockFilterState
): T[] {
	const q = filter.q.toLowerCase().trim();
	return visibleRows(rows, filter.all).filter((r) => {
		if (
			q &&
			!r.name.toLowerCase().includes(q) &&
			!r._id.toLowerCase().includes(q) &&
			!r.aliases?.some((a) => a.toLowerCase().includes(q))
		)
			return false;
		if (filter.cat !== 'all' && r.category !== filter.cat) return false;
		if (filter.loc !== 'all') {
			const key = filter.loc === MAIN_STORE_LOCATION ? '' : filter.loc;
			if (!r.storageKeys.includes(key)) return false;
		}
		if (filter.status !== 'all' && !matchesStatus(r, filter.status)) return false;
		if (filter.selfPurchased && !r.hasSelfPurchased) return false;
		return true;
	});
}

const byName = (a: StockRowBase, b: StockRowBase) => a.name.localeCompare(b.name, 'th');

function byEarliestExpiry(a: StockRowBase, b: StockRowBase): number {
	if (a.earliestExpiry === b.earliestExpiry) return 0;
	if (a.earliestExpiry === null) return 1;
	if (b.earliestExpiry === null) return -1;
	return expiryInstant(a.earliestExpiry) - expiryInstant(b.earliestExpiry);
}

/** Sort a copy. `expiry` = earliest expiry (none last), then name; `qty` = least first. */
export function sortRows<T extends StockRowBase>(rows: readonly T[], sort: StockSort): T[] {
	const copy = [...rows];
	switch (sort) {
		case 'name':
			return copy.sort(byName);
		case 'qty':
			return copy.sort(
				(a, b) =>
					(qtyGt(a.qtyOnHand, b.qtyOnHand) ? 1 : qtyGt(b.qtyOnHand, a.qtyOnHand) ? -1 : 0) ||
					byName(a, b)
			);
		case 'expiry':
			return copy.sort((a, b) => byEarliestExpiry(a, b) || byName(a, b));
	}
}

export function totalPages(count: number, perPage: number): number {
	return Math.max(1, Math.ceil(count / perPage));
}

/** Clamp a 1-based page into range for `count` rows. */
export function clampPage(page: number, count: number, perPage: number): number {
	return Math.min(Math.max(1, Math.trunc(page) || 1), totalPages(count, perPage));
}

export function pageSlice<T>(rows: readonly T[], page: number, perPage: number): T[] {
	const p = clampPage(page, rows.length, perPage);
	return rows.slice((p - 1) * perPage, p * perPage);
}

export interface StockBadge {
	label: string;
	tone: StockBadgeTone;
}

/**
 * Status badges in urgency order. At most two: an expiry badge and a qty badge
 * can both apply (e.g. expired milk that is also below its threshold).
 */
export function statusBadges(row: Pick<StockRowBase, 'status' | 'expiryState'>): StockBadge[] {
	const badges: StockBadge[] = [];
	if (row.expiryState === 'expired') badges.push({ label: 'หมดอายุแล้ว', tone: 'critical' });
	if (row.status === 'empty') badges.push({ label: 'ของหมด', tone: 'critical' });
	else if (row.status === 'low') badges.push({ label: 'เหลือน้อย', tone: 'warning' });
	if (row.expiryState === 'expiring') badges.push({ label: 'ใกล้หมดอายุ', tone: 'warning' });
	return badges.length > 0 ? badges : [{ label: 'ปกติ', tone: 'ok' }];
}

export interface ExpiryLabel {
	/** "—" when no remaining lot has an expiry. */
	text: string;
	/** Relative clock, e.g. "หมดอายุแล้ว 1 วัน" or "2 วัน". */
	relative: string | null;
	tone: 'critical' | 'warning' | 'muted';
}

/** Earliest-expiry cell: Buddhist-era short date plus the time left (red / orange / grey). */
export function expiryLabel(
	earliestExpiry: string | null,
	expiryState: StockExpiryState,
	now: number = Date.now()
): ExpiryLabel {
	if (!earliestExpiry) return { text: '—', relative: null, tone: 'muted' };
	const text = formatThaiShortDate(earliestExpiry);
	if (expiryState === 'expired') {
		return { text, relative: formatTimeUntilExpiry(earliestExpiry, now), tone: 'critical' };
	}
	if (expiryState === 'expiring') {
		const left = formatTimeUntilExpiry(earliestExpiry, now);
		return { text, relative: left ? `อีก ${left}` : null, tone: 'warning' };
	}
	const left = formatTimeUntilExpiry(earliestExpiry, now);
	return { text, relative: left ? `อีก ${left}` : null, tone: 'muted' };
}

/** Keep only the lots whose `lot_ref` is in `refs`, per item (the "ซื้อเอง" filter). */
export function narrowToSelfPurchased(
	lotsByItem: ReadonlyMap<string, readonly StockLotBalance[]>,
	refs: ReadonlySet<string>
): Map<string, StockLotBalance[]> {
	const result = new Map<string, StockLotBalance[]>();
	for (const [itemId, lots] of lotsByItem) {
		result.set(
			itemId,
			lots.filter((lot) => refs.has(lot.lot_ref))
		);
	}
	return result;
}

/** Sum of the lots' quantities (overdrawn lots subtract), as a decimal string. */
export function sumLotQty(lots: readonly Pick<StockLotBalance, 'qty'>[]): string {
	return lots.reduce((sum, lot) => addQty(sum, lot.qty), '0');
}
