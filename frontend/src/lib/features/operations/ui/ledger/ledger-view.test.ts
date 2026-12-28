import { describe, expect, it } from 'vitest';
import {
	BULK_RETURN_POOL_REF_PREFIX,
	REF_PREFIX_BY_REASON,
	type LedgerReason,
	type StockLedger
} from '../../domain/operations';
import type { LedgerMovementCounts } from '../../domain/ledger-query';
import {
	ADJUST_REASON_LABELS,
	dayHeading,
	groupByDay,
	ledgerRefHref,
	ledgerToCsv,
	LEDGER_CSV_HEADER,
	ledgerEntryLabel,
	resolveLedgerSearch,
	summaryCards,
	toDayKey,
	toLedgerRow,
	toTime,
	type LedgerLookup
} from './ledger-view';

const lookup: LedgerLookup = {
	itemName: (id) => ({ water: 'น้ำดื่ม', milk: 'นม UHT' })[id] ?? 'ไม่ระบุชื่อสิ่งของ',
	unitLabel: (u) => u,
	points: [{ id: 'sp1', name: 'A1' }],
	refLabel: (refId) => new Map([['donation:DN-0031', 'ผู้บริจาค ร้านป้าแดง']]).get(refId)
};

/** A Bangkok wall-clock time of October 2026. */
const at = (day: number, h: number, m = 0) =>
	new Date(Date.UTC(2026, 9, day, h - 7, m)).toISOString();

let seq = 0;
function entry(over: Partial<StockLedger> & Pick<StockLedger, 'reason' | 'qty'>): StockLedger {
	seq += 1;
	return {
		_id: `stock_ledger:${String(seq).padStart(3, '0')}`,
		type: 'stock_ledger',
		item_id: 'water',
		unit: 'pack',
		ref_id: null,
		occurred_at: at(2, 10),
		created_by: 'somchai',
		...over
	} as StockLedger;
}

const receive = entry({
	reason: 'donation',
	qty: '20',
	ref_id: 'donation:DN-0031',
	occurred_at: at(2, 10, 42),
	lot: { lot_no: 'L-261002-001', storage_point_id: 'sp1', storage_zone: 'A1' }
});
const kitchen = entry({
	reason: 'requisition',
	qty: '-20',
	ref_id: 'requisition_ticket:direct-1',
	occurred_at: at(2, 8, 12),
	lot: { note: 'ครัวกลาง' }
});
const adjustOut = entry({
	reason: 'adjust',
	qty: '-12',
	item_id: 'milk',
	occurred_at: at(2, 9, 30)
});
const sent = entry({
	reason: 'transfer_out',
	qty: '-40',
	ref_id: 'stock_transfer:TR-0007',
	occurred_at: at(2, 9, 5)
});
const yesterday = entry({ reason: 'receive', qty: '5', occurred_at: at(1, 23, 50) });
/** Newest first, as the index answers. */
const all = [receive, adjustOut, sent, kitchen, yesterday];
const toRows = (entries: StockLedger[]) => entries.map((e) => toLedgerRow(e, lookup));

describe('toLedgerRow', () => {
	it('keeps a distribute destination out of the storage column', () => {
		const row = toLedgerRow(kitchen, lookup);
		expect(row.detail).toBe('ครัวกลาง');
		expect(row.storage).toBe('');
		expect(row.group).toBe('out');
	});

	it('files a return into its source lot under "in" (CR-208)', () => {
		const returned = entry({
			reason: 'distribution_return',
			qty: '3',
			ref_id: 'requisition_ticket:T1',
			lot_ref: 'stock_ledger:001'
		});
		const row = toLedgerRow(returned, lookup);
		expect(row.group).toBe('in');
	});

	it('resolves lot number, storage point and reference for a receipt', () => {
		const row = toLedgerRow(receive, lookup);
		expect(row.lotNo).toBe('L-261002-001');
		expect(row.storage).toBe('A1');
		expect(row.detail).toBe('ผู้บริจาค ร้านป้าแดง');
		expect(row.refId).toBe('donation:DN-0031');
		expect(row.dayKey).toBe('2026-10-02');
		expect(row.time).toBe('10:42');
	});

	it('shows a short ref when the referenced doc has no label', () => {
		expect(toLedgerRow(sent, lookup).detail).toBe('ใบโอนย้าย · …-0007');
	});

	it('does not throw on an unparseable timestamp', () => {
		const row = toLedgerRow(entry({ reason: 'adjust', qty: '1', occurred_at: 'bad' }), lookup);
		expect(row.dayKey).toBe('');
	});

	it('links a bulk return pool ref to the pool detail', () => {
		const row = toLedgerRow(
			entry({ reason: 'receive', qty: '5', ref_id: 'bulk_return_pool:01ABC' }),
			lookup
		);
		expect(row.detail).toBe('คืนของรวม · 01ABC');
		expect(row.refHref).toBe('/back-office/distribution?view=bulk_pools&pool=01ABC');
	});

	it('adds no link for other refs, a bare prefix, or a missing ref', () => {
		expect(toLedgerRow(receive, lookup).refHref).toBeUndefined();
		expect(
			toLedgerRow(entry({ reason: 'receive', qty: '5', ref_id: 'bulk_return_pool:' }), lookup)
				.refHref
		).toBeUndefined();
		expect(toLedgerRow(entry({ reason: 'receive', qty: '5' }), lookup).refHref).toBeUndefined();
	});

	it('adds no link for a non-receive entry carrying a pool ref (CR-193 §29)', () => {
		const row = toLedgerRow(
			entry({ reason: 'transfer_in', qty: '5', ref_id: 'bulk_return_pool:01ABC' }),
			lookup
		);
		expect(row.detail).toBe('คืนของรวม · 01ABC');
		expect(row.refHref).toBeUndefined();
	});
});

describe('ledgerRefHref', () => {
	it('links a receive entry with a pool ref', () => {
		expect(ledgerRefHref('receive', 'bulk_return_pool:01ABC')).toBe(
			'/back-office/distribution?view=bulk_pools&pool=01ABC'
		);
	});

	it('returns undefined for non-receive reasons even with a pool ref', () => {
		const reasons = (Object.keys(REF_PREFIX_BY_REASON) as LedgerReason[]).filter(
			(reason) => reason !== 'receive'
		);
		for (const reason of reasons) {
			expect(ledgerRefHref(reason, 'bulk_return_pool:01ABC'), reason).toBeUndefined();
		}
	});

	it('stays in sync with REF_PREFIX_BY_REASON: only receive accepts the pool prefix', () => {
		for (const [reason, rule] of Object.entries(REF_PREFIX_BY_REASON)) {
			const rules = Array.isArray(rule) ? rule : [rule];
			expect(
				rules.includes(BULK_RETURN_POOL_REF_PREFIX),
				`${reason}: REF_PREFIX_BY_REASON changed — re-check ledgerRefHref's reason gate`
			).toBe(reason === 'receive');
		}
	});

	it('returns undefined for a receive with a missing, bare or other ref', () => {
		expect(ledgerRefHref('receive', null)).toBeUndefined();
		expect(ledgerRefHref('receive', 'bulk_return_pool:')).toBeUndefined();
		expect(ledgerRefHref('receive', 'donation:DN-1')).toBeUndefined();
	});
});

describe('self-purchased receipts (schema_v 7)', () => {
	const bought = entry({
		reason: 'adjust',
		adjust_reason: 'found',
		qty: '6',
		occurred_at: at(2, 11),
		lot: { self_purchased: true }
	});
	const transferIn = entry({
		reason: 'transfer_in',
		qty: '9',
		ref_id: 'stock_transfer:TR-1',
		occurred_at: at(2, 12),
		lot: { self_purchased: true }
	});
	const rows = toRows([...all, bought, transferIn]);

	it('groups only a flagged receipt as ซื้อเอง; old rows and a stray transfer_in keep their group', () => {
		expect(rows.filter((r) => r.group === 'self_purchased').map((r) => r.id)).toEqual([bought._id]);
		expect(toLedgerRow(bought, lookup).reasonLabel).toBe('ซื้อเอง');
		expect(toLedgerRow(receive, lookup).group).toBe('in');
		expect(toLedgerRow(transferIn, lookup).group).toBe('transfer');
	});

	it('ledgerEntryLabel gives the same label the per-item history prints', () => {
		expect(ledgerEntryLabel(bought)).toBe('ซื้อเอง');
		expect(ledgerEntryLabel(receive)).toBe(toLedgerRow(receive, lookup).reasonLabel);
	});

	it('an adjust/found row without the flag stays an adjust', () => {
		const found = entry({
			reason: 'adjust',
			adjust_reason: 'found',
			qty: '2',
			occurred_at: at(2, 13)
		});
		expect(toLedgerRow(found, lookup).group).toBe('adjust');
		expect(toLedgerRow(found, lookup).reasonLabel).toBe('ปรับปรุงคลัง');
	});
});

describe('groupByDay', () => {
	it('splits at Bangkok midnight and keeps order', () => {
		const groups = groupByDay(toRows(all));
		expect(groups.map((g) => [g.dayKey, g.rows.length])).toEqual([
			['2026-10-02', 4],
			['2026-10-01', 1]
		]);
	});

	it('returns nothing for no rows', () => {
		expect(groupByDay([])).toEqual([]);
	});
});

describe('Bangkok day and time', () => {
	it('goes by the Bangkok clock on both sides of its midnight', () => {
		expect(toDayKey(new Date('2026-12-24T16:59:00.000Z'))).toBe('2026-12-24');
		expect(toTime(new Date('2026-12-24T16:59:00.000Z'))).toBe('23:59');
		expect(toDayKey(new Date('2026-12-24T17:00:00.000Z'))).toBe('2026-12-25');
		expect(toTime(new Date('2026-12-24T17:00:00.000Z'))).toBe('00:00');
	});

	it('is empty for an unparseable date', () => {
		expect(toDayKey(new Date('bad'))).toBe('');
		expect(toTime(new Date('bad'))).toBe('');
	});
});

describe('resolveLedgerSearch', () => {
	const names = {
		itemNames: { milk: 'นม UHT', water: 'น้ำดื่ม', oil: 'น้ำมันพืช' },
		points: [
			{ id: 'sp1', name: 'ชั้น A1' },
			{ id: 'sp2', name: 'ห้องเย็น' }
		],
		donationIds: ['donation:1']
	};

	it('finds items and storage points by name, any case', () => {
		expect(resolveLedgerSearch('uht', names).itemIds).toEqual(['milk']);
		expect(resolveLedgerSearch('น้ำ', names).itemIds).toEqual(['oil', 'water']);
		expect(resolveLedgerSearch('a1', names).storagePointIds).toEqual(['sp1']);
	});

	it('finds adjust reasons and document kinds by their Thai label', () => {
		expect(resolveLedgerSearch(ADJUST_REASON_LABELS.expired, names).adjustReasons).toEqual([
			'expired'
		]);
		expect(resolveLedgerSearch('ใบบริจาค', names).refPrefixes).toEqual(['donation']);
	});

	it('keeps the donations found by donor name and nothing else for an unknown word', () => {
		expect(resolveLedgerSearch('zzz', names)).toEqual({
			text: 'zzz',
			itemIds: [],
			storagePointIds: [],
			adjustReasons: [],
			refPrefixes: [],
			donationIds: ['donation:1']
		});
	});
});

describe('summaryCards', () => {
	const counts: LedgerMovementCounts = {
		groups: { in: 5, out: 4, adjust: 3, transfer: 2, self_purchased: 1 },
		adjustReasons: {
			expired: 0,
			damaged: 0,
			count_mismatch: 0,
			lost: 3,
			found: 0,
			merge: 0,
			other: 0
		},
		kitchen: 2,
		writtenOff: 3,
		transferOut: 1,
		transferIn: 1,
		donations: 2
	};

	it('shows the five counts and their hints', () => {
		expect(summaryCards(counts).map((c) => [c.group, c.count, c.hint])).toEqual([
			['in', 5, 'รายการ · จาก 2 ใบบริจาค'],
			['out', 4, 'รายการ · ครัวกลาง 2'],
			['adjust', 3, 'รายการ · ตัดออก 3'],
			['transfer', 2, 'ส่งออก 1 · รับเข้า 1'],
			['self_purchased', 1, 'รายการ · ศูนย์ซื้อเอง']
		]);
	});

	it('leaves the parts that are zero out of the hint', () => {
		const none = { ...counts, donations: 0, kitchen: 0, writtenOff: 0 };
		expect(
			summaryCards(none)
				.slice(0, 3)
				.map((c) => c.hint)
		).toEqual(['รายการ', 'รายการ', 'รายการ']);
	});

	it('has no number, not a zero, when the counts could not be read', () => {
		expect(summaryCards(null).map((c) => [c.count, c.hint])).toEqual(Array(5).fill([null, '']));
	});
});

describe('ledgerToCsv', () => {
	it('writes the header and one CRLF-separated line per row', () => {
		const csv = ledgerToCsv(toRows([receive]));
		const lines = csv.split('\r\n');
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe(LEDGER_CSV_HEADER.map((h) => `"${h}"`).join(','));
		expect(lines[1]).toBe(
			'"2026-10-02","10:42","รับบริจาค","น้ำดื่ม","20","pack","ผู้บริจาค ร้านป้าแดง","L-261002-001","A1","somchai","donation:DN-0031"'
		);
	});

	it('is just the header for no rows', () => {
		expect(ledgerToCsv([])).toBe(LEDGER_CSV_HEADER.map((h) => `"${h}"`).join(','));
	});

	it('escapes quotes and keeps commas and newlines inside the cell', () => {
		const row = {
			...toLedgerRow(kitchen, lookup),
			detail: 'ครัว "กลาง", ชั้น 2\nประตูหลัง'
		};
		const line = ledgerToCsv([row]).split('\r\n').slice(1).join('\r\n');
		expect(line).toContain('"ครัว ""กลาง"", ชั้น 2\nประตูหลัง"');
	});

	it('keeps signed quantities numeric but neutralises text that starts like a formula', () => {
		const row = { ...toLedgerRow(kitchen, lookup), itemName: '=HYPERLINK("x")' };
		const csv = ledgerToCsv([row]);
		expect(csv).toContain('"-20"');
		expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
	});
});

describe('dayHeading', () => {
	const now = new Date('2026-10-02T12:00:00+07:00');

	it('prefixes today and yesterday', () => {
		expect(dayHeading('2026-10-02', now)).toMatch(/^วันนี้ · /);
		expect(dayHeading('2026-10-01', now)).toMatch(/^เมื่อวาน · /);
	});

	it('is the plain date otherwise, and safe on a bad key', () => {
		expect(dayHeading('2026-09-20', now)).not.toMatch(/ · /);
		expect(dayHeading('', now)).toBe('ไม่ทราบวันที่');
	});
});
