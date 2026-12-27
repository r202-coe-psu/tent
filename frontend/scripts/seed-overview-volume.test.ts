import { describe, expect, it } from 'vitest';
import {
	isStockLedger,
	parseStockLedger,
	stockBalance
} from '$lib/features/operations/domain/operations';
import { isRequisitionTicket } from '$lib/features/tickets/domain/ticket';
import { isJob } from '$lib/features/volunteers/domain/job.schema';
import { isShiftAssignment } from '$lib/features/volunteers/domain/shift-assignment.schema';
import { buildOverviewVolume, parseOverviewArgs } from './seed-overview-volume';

const NOW = Date.parse('2026-12-26T05:00:00.000Z');
const DAY_MS = 86_400_000;
const ITEMS = [
	{ _id: 'item_master:rice', name: 'ข้าวสาร', base_unit: 'kg' },
	{ _id: 'item_master:soap', name: 'สบู่', base_unit: 'piece' }
];
const build = (days = 3) => buildOverviewVolume({ shelter: 'SH004', days, items: ITEMS, now: NOW });

describe('parseOverviewArgs', () => {
	it('requires a shelter, so a run never lands in a default one', () => {
		expect(() => parseOverviewArgs([])).toThrow('--shelter=<code> is required');
	});

	it('defaults to 90 days and reads --delete', () => {
		expect(parseOverviewArgs(['--shelter=sh004'])).toEqual({
			shelter: 'SH004',
			days: 90,
			remove: false
		});
		expect(parseOverviewArgs(['--shelter=SH004', '--days=30', '--delete'])).toEqual({
			shelter: 'SH004',
			days: 30,
			remove: true
		});
	});

	it.each(['0', '-1', '1.5', 'abc', '1001'])('rejects --days=%s', (days) => {
		expect(() => parseOverviewArgs(['--shelter=SH004', `--days=${days}`])).toThrow('--days');
	});
});

describe('buildOverviewVolume', () => {
	it('marks every id, so --delete can find exactly these docs', () => {
		const docs = build();
		expect(docs.every((doc) => /^[a-z_]+:perf-ov:sh004:/.test(doc._id))).toBe(true);
		expect(new Set(docs.map((doc) => doc._id)).size).toBe(docs.length);
	});

	it('writes docs the app accepts', () => {
		const docs = build();
		const of = (type: string) => docs.filter((doc) => doc.type === type);
		expect(of('stock_ledger').every((doc) => isStockLedger(doc) && !!parseStockLedger(doc))).toBe(
			true
		);
		expect(of('requisition_ticket').every(isRequisitionTicket)).toBe(true);
		expect(of('job').every(isJob)).toBe(true);
		expect(of('shift_assignment').every(isShiftAssignment)).toBe(true);
	});

	it('never takes out more stock than came in', () => {
		const ledger = build(10).filter(isStockLedger);
		for (const qty of stockBalance(ledger).values()) expect(Number(qty)).toBeGreaterThanOrEqual(0);
	});

	it('mixes closed history with open donations the worker will not expire', () => {
		const donations = build().filter((doc) => doc.type === 'donation') as unknown as {
			status: string;
			expires_at: string;
			logistics: { slot: { date: string } };
		}[];
		const open = donations.filter((d) => ['pending_review', 'verifying'].includes(d.status));
		expect(donations.some((d) => d.status === 'received')).toBe(true);
		expect(open.some((d) => d.status === 'pending_review')).toBe(true);
		expect(open.some((d) => d.logistics.slot.date > '2026-12-26')).toBe(true);
		expect(open.some((d) => d.logistics.slot.date < '2026-12-26')).toBe(true);
		expect(open.every((d) => Date.parse(d.expires_at) > NOW + 20 * DAY_MS)).toBe(true);
	});

	it('grows the closed history with the number of days, not the open work', () => {
		const count = (days: number, status: string) =>
			build(days).filter((doc) => (doc as { status?: string }).status === status).length;
		expect(count(20, 'verifying')).toBe(count(10, 'verifying'));
		expect(count(20, 'received')).toBe(2 * count(10, 'received'));
	});
});
