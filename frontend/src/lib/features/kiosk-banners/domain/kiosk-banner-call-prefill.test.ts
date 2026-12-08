import { describe, expect, it } from 'vitest';
import { buildCallBannerPrefill, CALL_BANNER_HEADING } from './kiosk-banner-call-prefill';

describe('buildCallBannerPrefill', () => {
	it('builds the template and a Bangkok window from now until the end of that day', () => {
		const result = buildCallBannerPrefill(
			['สมชาย ก.', 'สมหญิง ข.', 'มานี ค.'],
			new Date('2026-12-08T03:15:42Z')
		);

		expect(result).toEqual({
			ok: true,
			prefill: {
				title: 'ประกาศรายชื่อผู้ยังไม่ได้รับอาหาร ประจำวันที่ 8 ธ.ค. 2569',
				template: {
					heading: 'ประกาศรายชื่อผู้ยังไม่ได้รับอาหาร ประจำวันที่ 8 ธ.ค. 2569',
					body: 'ขอเชิญผู้มีรายชื่อต่อไปนี้ติดต่อจุดแจกอาหาร\nสมชาย ก. • สมหญิง ข. • มานี ค.'
				},
				start_at: '2026-12-08T10:15',
				end_at: '2026-12-08T23:59'
			}
		});
		expect(CALL_BANNER_HEADING).toBe('ประกาศรายชื่อผู้ยังไม่ได้รับอาหาร');
	});

	it('uses the Bangkok calendar day when it is ahead of the UTC date', () => {
		const result = buildCallBannerPrefill(['สมชาย ก.'], new Date('2026-12-08T18:30:00Z'));

		expect(result).toMatchObject({
			ok: true,
			prefill: {
				title: 'ประกาศรายชื่อผู้ยังไม่ได้รับอาหาร ประจำวันที่ 9 ธ.ค. 2569',
				start_at: '2026-12-09T01:30',
				end_at: '2026-12-09T23:59'
			}
		});
	});

	it('trims names and drops blanks', () => {
		const result = buildCallBannerPrefill(
			['  สมชาย ก.  ', '', '   ', 'มานี ค.'],
			new Date('2026-12-08T03:00:00Z')
		);

		expect(result).toMatchObject({
			ok: true,
			prefill: {
				template: {
					body: 'ขอเชิญผู้มีรายชื่อต่อไปนี้ติดต่อจุดแจกอาหาร\nสมชาย ก. • มานี ค.'
				}
			}
		});
	});

	it('reports empty when there are no usable names', () => {
		const now = new Date('2026-12-08T03:00:00Z');

		expect(buildCallBannerPrefill([], now)).toEqual({ ok: false, reason: 'empty' });
		expect(buildCallBannerPrefill(['  ', ''], now)).toEqual({ ok: false, reason: 'empty' });
	});

	it('reports too_long with the body length when the body exceeds 600 characters', () => {
		const names = Array.from({ length: 40 }, () => 'ก'.repeat(20));

		expect(buildCallBannerPrefill(names, new Date('2026-12-08T03:00:00Z'))).toEqual({
			ok: false,
			reason: 'too_long',
			length: 43 + 1 + 40 * 20 + 39 * 3
		});
	});

	it('accepts a body of exactly 600 characters and rejects 601', () => {
		const now = new Date('2026-12-08T03:00:00Z');

		// intro line is 43 characters + newline, so a single 556-character name makes 600
		expect(buildCallBannerPrefill(['ก'.repeat(556)], now)).toMatchObject({ ok: true });
		expect(buildCallBannerPrefill(['ก'.repeat(557)], now)).toEqual({
			ok: false,
			reason: 'too_long',
			length: 601
		});
	});
});
