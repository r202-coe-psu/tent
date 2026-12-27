import { describe, expect, it } from 'vitest';
import {
	appointmentLabel,
	attendanceShares,
	chartTicks,
	dayAxisLabel,
	overviewCsv,
	overviewRange,
	placesLabel,
	searchSlips,
	slipDays,
	slipsByWindow,
	waitLabel
} from './donation-overview-view';
import type { OverviewSlip } from '../domain/donation-overview';

/** A Friday. */
const TODAY = '2026-12-11';

describe('attendanceShares', () => {
	it('rounds to whole percents that always add up to 100', () => {
		expect(attendanceShares({ came: 1, noShow: 1, cancelled: 1 })).toEqual({
			came: 34,
			noShow: 33,
			cancelled: 33
		});
		expect(attendanceShares({ came: 76, noShow: 14, cancelled: 10 })).toEqual({
			came: 76,
			noShow: 14,
			cancelled: 10
		});
	});
	it('has no share when no booking came due', () => {
		expect(attendanceShares({ came: 0, noShow: 0, cancelled: 0 })).toBeNull();
	});
});

describe('lists of slips', () => {
	const slip = (ref: string, day: string, from: string | null, to: string | null, over = {}) =>
		({
			id: ref,
			ref,
			donorName: 'สมชาย ใจดี',
			donorPhone: '0812344021',
			vehiclePlate: 'บต 4021 กรุงเทพฯ',
			appointment: { day, from, to },
			...over
		}) as OverviewSlip;
	const A = slip('DN-1', TODAY, '13:00', '15:00');
	const B = slip('DN-2', TODAY, '13:00', '16:00', { donorName: 'สมหญิง รักดี' });
	const C = slip('DN-3', TODAY, '13:00', '15:00', { donorPhone: null, vehiclePlate: null });
	const D = slip('DN-4', '2026-12-12', null, null, { vehiclePlate: '70-6140 กรุงเทพฯ' });

	it('puts slips of the same window together, in the order given', () => {
		expect(
			slipsByWindow([A, B, C, D], TODAY).map(({ day, time, slips }) => [
				day,
				time,
				slips.map((s) => s.ref)
			])
		).toEqual([
			['วันนี้', '13:00–15:00', ['DN-1', 'DN-3']],
			['วันนี้', '13:00–16:00', ['DN-2']],
			['พรุ่งนี้', '', ['DN-4']]
		]);
	});

	it('names the first place and counts the others', () => {
		const at = (...points: string[]) => slip('P', TODAY, '13:00', '15:00', { points });
		expect(placesLabel([at('A'), at('A')])).toBe('A');
		expect(placesLabel([at('A'), at('B', 'C')])).toBe('A และอีก 2 จุด');
	});

	it('counts the slips found on every day of the list, also a day with none', () => {
		expect(slipDays([A, B, C, D], [B], TODAY)).toEqual([
			{ day: TODAY, label: 'วันนี้', count: 1 },
			{ day: '2026-12-12', label: 'พรุ่งนี้', count: 0 }
		]);
	});

	it('finds a slip by name, phone, plate or number, however it is typed', () => {
		const found = (query: string) => searchSlips([A, B, C, D], query).map((s) => s.ref);
		expect(found('  ')).toEqual(['DN-1', 'DN-2', 'DN-3', 'DN-4']);
		expect(found('สมหญิง  รัก')).toEqual(['DN-2']);
		expect(found('081-234')).toEqual(['DN-1', 'DN-2', 'DN-4']);
		expect(found('706140')).toEqual(['DN-4']);
		expect(found('dn-3')).toEqual(['DN-3']);
		expect(found('ไม่มี')).toEqual([]);
	});
});

describe('labels', () => {
	const at = (day: string, from: string | null = '13:00', to: string | null = '15:00') => ({
		day,
		from,
		to
	});
	it('names near days, and gives the full date of any other', () => {
		expect(appointmentLabel(at('2026-12-11'), TODAY)).toBe('วันนี้ 13:00–15:00');
		expect(appointmentLabel(at('2026-12-12'), TODAY)).toBe('พรุ่งนี้ 13:00–15:00');
		expect(appointmentLabel(at('2026-12-10'), TODAY)).toBe('เมื่อวาน 13:00–15:00');
		expect(appointmentLabel(at('2026-12-14'), TODAY)).toBe('14 ธ.ค. 2569 13:00–15:00');
		expect(appointmentLabel(at('2026-12-18'), TODAY)).toBe('18 ธ.ค. 2569 13:00–15:00');
		expect(appointmentLabel(at('2027-01-01'), TODAY)).toBe('1 ม.ค. 2570 13:00–15:00');
		expect(appointmentLabel(at('2026-12-08'), TODAY)).toBe('8 ธ.ค. 2569 13:00–15:00');
		expect(appointmentLabel(at('2026-12-12', null, null), TODAY)).toBe('พรุ่งนี้');
	});
	it('says how long a slip has waited', () => {
		const since = (iso: string) => waitLabel(iso, '2026-12-11T08:00:00.000Z');
		expect(since('2026-12-11T07:35:00.000Z')).toBe('25 น.');
		expect(since('2026-12-11T04:40:00.000Z')).toBe('3 ชม. 20 น.');
		expect(since('2026-12-08T03:00:00.000Z')).toBe('3 วัน 5 ชม.');
	});
	it('labels the days of a week by weekday and of a longer range by date', () => {
		expect(dayAxisLabel('2026-12-09', TODAY, 7)).toBe('พ.');
		expect(dayAxisLabel(TODAY, TODAY, 7)).toBe('วันนี้');
		expect(dayAxisLabel('2026-12-09', TODAY, 30)).toBe('9 ธ.ค.');
	});
});

describe('range', () => {
	it('covers N days including today', () => {
		const range = overviewRange('7d', TODAY);
		expect(range).toEqual({ from: '2026-12-05', to: '2026-12-11' });
	});
	it('is empty for a custom range that is not picked yet', () => {
		expect(overviewRange('custom', TODAY)).toBeNull();
	});
});

describe('chartTicks', () => {
	it.each([
		[27, [0, 10, 20, 30]],
		[2, [0, 1, 2, 3]],
		[0, [0, 1, 2, 3]],
		[32, [0, 10, 20, 30, 40]],
		[172, [0, 50, 100, 150, 200]]
	])('fits a top day of %i under round ticks', (top, ticks) => {
		expect(chartTicks(top)).toEqual(ticks);
	});
});

describe('overviewCsv', () => {
	it('writes one row per slip, names items from the catalog and defuses formulas', () => {
		const csv = overviewCsv(
			[
				{
					ref: 'DN-1',
					declaredAt: '2026-12-09T07:20:00.000Z',
					channel: 'public',
					status: 'awaiting',
					appointment: at('2026-12-12'),
					points: ['จุดรับ A', 'จุดรับ B'],
					receivedAt: null,
					items: [
						{ itemId: 'item:rice', qty: '80', unit: 'kg' },
						{ name: '=1+1', qty: '2', unit: 'ชิ้น' }
					]
				}
			],
			(line) => line.name ?? 'ข้าวสาร'
		);
		expect(csv.split('\r\n')).toEqual([
			'"เลขใบ","แจ้งเมื่อ","ช่องทาง","สถานะ","วันนัด","เวลานัด","จุดรับ","รับเมื่อ","รายการของ"',
			'"DN-1","9 ธ.ค. 2569 14:20","ผู้บริจาคจองผ่านเว็บ","รอมาส่ง","12 ธ.ค. 2569","13:00–15:00","จุดรับ A · จุดรับ B","","ข้าวสาร 80 kg · =1+1 2 ชิ้น"'
		]);
		const formula = overviewCsv(
			[
				{
					ref: '=HYPERLINK()',
					declaredAt: '2026-12-09T07:20:00.000Z',
					channel: 'public',
					status: 'awaiting',
					appointment: null,
					points: [],
					receivedAt: null,
					items: []
				}
			],
			() => ''
		);
		expect(formula).toContain(`"'=HYPERLINK()"`);
	});
	const at = (day: string) => ({ day, from: '13:00', to: '15:00' });
});
