import { describe, expect, it } from 'vitest';
import { buildCallBannerPrefill, CALL_BANNER_POINT_MAX } from './kiosk-banner-call-prefill';

const POINT = 'จุดแจกอาหาร';
const HEADING = 'ขอเชิญผู้มีรายชื่อต่อไปนี้ติดต่อที่จุดแจกอาหาร';

describe('buildCallBannerPrefill', () => {
	it('builds the template and a Bangkok window from now until the end of that day', () => {
		const result = buildCallBannerPrefill(
			['สมชาย ก.', 'สมหญิง ข.', 'มานี ค.'],
			new Date('2026-12-08T03:15:42Z'),
			POINT
		);

		expect(result).toEqual({
			ok: true,
			prefill: {
				title: HEADING,
				template: {
					heading: HEADING,
					body: 'ประจำวันที่ 8 ธ.ค. 2569\nสมชาย ก. • สมหญิง ข. • มานี ค.'
				},
				start_at: '2026-12-08T10:15',
				end_at: '2026-12-08T23:59'
			}
		});
	});

	it('uses the Bangkok calendar day when it is ahead of the UTC date', () => {
		const result = buildCallBannerPrefill(['สมชาย ก.'], new Date('2026-12-08T18:30:00Z'), POINT);

		expect(result).toMatchObject({
			ok: true,
			prefill: {
				template: { body: 'ประจำวันที่ 9 ธ.ค. 2569\nสมชาย ก.' },
				start_at: '2026-12-09T01:30',
				end_at: '2026-12-09T23:59'
			}
		});
	});

	it('trims names and drops blanks', () => {
		const result = buildCallBannerPrefill(
			['  สมชาย ก.  ', '', '   ', 'มานี ค.'],
			new Date('2026-12-08T03:00:00Z'),
			POINT
		);

		expect(result).toMatchObject({
			ok: true,
			prefill: {
				template: {
					body: 'ประจำวันที่ 8 ธ.ค. 2569\nสมชาย ก. • มานี ค.'
				}
			}
		});
	});

	it('reports empty when there are no usable names', () => {
		const now = new Date('2026-12-08T03:00:00Z');

		expect(buildCallBannerPrefill([], now, POINT)).toEqual({ ok: false, reason: 'empty' });
		expect(buildCallBannerPrefill(['  ', ''], now, POINT)).toEqual({ ok: false, reason: 'empty' });
	});

	it('reports too_long with the body length when the body exceeds 600 characters', () => {
		const names = Array.from({ length: 40 }, () => 'ก'.repeat(20));

		expect(buildCallBannerPrefill(names, new Date('2026-12-08T03:00:00Z'), POINT)).toEqual({
			ok: false,
			reason: 'too_long',
			length: 23 + 1 + 40 * 20 + 39 * 3
		});
	});

	it('accepts a body of exactly 600 characters and rejects 601', () => {
		const now = new Date('2026-12-08T03:00:00Z');

		// the date line is 23 characters + newline, so a single 576-character name makes 600
		expect(buildCallBannerPrefill(['ก'.repeat(576)], now, POINT)).toMatchObject({ ok: true });
		expect(buildCallBannerPrefill(['ก'.repeat(577)], now, POINT)).toEqual({
			ok: false,
			reason: 'too_long',
			length: 601
		});
	});

	it('invites people to the trimmed meeting point', () => {
		const result = buildCallBannerPrefill(
			['สมชาย ก.'],
			new Date('2026-12-08T03:00:00Z'),
			'  โต๊ะลงทะเบียน  '
		);

		const heading = 'ขอเชิญผู้มีรายชื่อต่อไปนี้ติดต่อที่โต๊ะลงทะเบียน';
		expect(result).toMatchObject({ ok: true, prefill: { title: heading, template: { heading } } });
	});

	it('reports no_point when the meeting point is blank', () => {
		expect(buildCallBannerPrefill(['สมชาย ก.'], new Date('2026-12-08T03:00:00Z'), '  ')).toEqual({
			ok: false,
			reason: 'no_point'
		});
	});

	it('keeps the heading within 120 characters', () => {
		const result = buildCallBannerPrefill(
			['สมชาย ก.'],
			new Date('2026-12-08T03:00:00Z'),
			'ก'.repeat(CALL_BANNER_POINT_MAX + 10)
		);

		expect(result.ok && result.prefill.template.heading.length).toBe(120);
	});
});
