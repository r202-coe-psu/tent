import { describe, it, expect } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import BookingTicketView from './booking-ticket.svelte';
import type { BookingTicket } from '../application/booking-store.svelte';

describe('BookingTicketView (#415 Verification)', () => {
	const sampleTicket: BookingTicket = {
		code: '01JABCDEF1234567890',
		shelter_code: 'SH01',
		shelter_name: 'ศูนย์พักพิงโรงเรียนทดสอบ',
		first_name: 'สมชาย',
		last_name: 'ใจดี',
		member_count: 3,
		type: 'shelter_booking',
		status: 'pre_registered',
		booked_at: '2026-10-10T02:00:00Z'
	};

	it('does NOT render verifiedBtn (ยืนยันที่ศูนย์แล้ว / ลบใบลงทะเบียน)', () => {
		const result = render(BookingTicketView, {
			props: {
				ticket: sampleTicket,
				showSuccessHeader: false
			}
		});

		expect(result.body).not.toContain('ยืนยันที่ศูนย์แล้ว (ลบใบลงทะเบียน)');
		expect(result.body).not.toContain('Confirmed at shelter (remove slip)');
	});

	it('renders download options (PDF and PNG) and registrant details', () => {
		const result = render(BookingTicketView, {
			props: {
				ticket: sampleTicket,
				showSuccessHeader: false
			}
		});

		expect(result.body).toContain('ดาวน์โหลดใบลงทะเบียน (PDF)');
		expect(result.body).toContain('บันทึกเป็นรูปภาพ (PNG)');
		expect(result.body).toContain('สมชาย ใจดี');
		expect(result.body).toContain('ศูนย์พักพิงโรงเรียนทดสอบ');
	});

	describe('30-day removal notice (#1516)', () => {
		function renderIn(language: 'th' | 'en', ticket: BookingTicket = sampleTicket) {
			const previous = langState.current;
			langState.current = language;
			try {
				return render(BookingTicketView, { props: { ticket, showSuccessHeader: true } }).body;
			} finally {
				langState.current = previous;
			}
		}

		it('says the slip is removed from this device 30 days after booking, with the date', () => {
			const body = renderIn('th');
			expect(body).toContain('data-testid="ticket-retention-notice"');
			expect(body).toContain('ใบจองเก็บไว้ในเครื่องนี้ได้ 30 วัน');
			// booked 2026-10-10 09:00 Bangkok → removed after 2026-11-09 09:00
			expect(body).toContain('ใบนี้จะถูกนำออกหลัง');
			expect(body).toMatch(/data-testid="ticket-removal-at">9 พ\.ย\. 2569/);
		});

		it('gives the date in English without Thai script', () => {
			const body = renderIn('en');
			expect(body).toContain('30 days');
			expect(body).toContain('9/11/2569 09:00');
		});

		it('writes the booking date the same way as the removal date in English (#1516)', () => {
			const body = renderIn('en');
			expect(body).toContain('10/10/2569 09:00');
			expect(body).not.toContain('ต.ค.');
		});

		it('still states the 30-day rule, without a date, when the booking time cannot be read', () => {
			const body = renderIn('th', { ...sampleTicket, booked_at: '' });
			expect(body).toContain('ใบจองเก็บไว้ในเครื่องนี้ได้ 30 วัน');
			expect(body).not.toContain('ใบนี้จะถูกนำออกหลัง');
		});

		it('puts the notice before the download buttons, so the advice comes first', () => {
			const body = renderIn('th');
			expect(body.indexOf('ticket-retention-notice')).toBeLessThan(
				body.indexOf('ดาวน์โหลดใบลงทะเบียน (PDF)')
			);
		});
	});

	it('names the shelter inside the block the file is made from (#1516)', () => {
		const { body } = render(BookingTicketView, {
			props: {
				ticket: { ...sampleTicket, first_name: '', last_name: '' },
				showSuccessHeader: false
			}
		});
		const file = body.slice(body.indexOf('id="booking-ticket-print"'), body.indexOf('<dl'));
		expect(file).toContain('ศูนย์พักพิงโรงเรียนทดสอบ');
		expect(file).toContain('SH01');
	});

	describe('unassigned-queue ticket', () => {
		const unassignedTicket: BookingTicket = {
			code: '01JQUEUE1234567890',
			shelter_code: 'unassigned',
			shelter_name: '',
			first_name: 'Anna',
			last_name: 'Schmidt',
			member_count: 2,
			type: 'unassigned_queue',
			status: 'pre_registered',
			// Empty on purpose: ticket dates stay th-TH (CONVENTIONS §10), which would put Thai in the EN render.
			booked_at: ''
		};

		function renderUnassigned(language: 'th' | 'en') {
			const previous = langState.current;
			langState.current = language;
			try {
				return render(BookingTicketView, {
					props: { ticket: unassignedTicket, showSuccessHeader: false }
				}).body;
			} finally {
				langState.current = previous;
			}
		}

		it('shows the registration code with an English label and no Thai text when the language is EN', () => {
			const body = renderUnassigned('en');

			expect(body).toContain('Code: 01JQUEUE1234567890');
			expect(body).not.toMatch(/[฀-๿]/);
		});

		it('keeps the Thai code label when the language is TH', () => {
			expect(renderUnassigned('th')).toContain('รหัส: 01JQUEUE1234567890');
		});
	});

	describe('slip without the name on the device (#1516 C-FR-2, C-FR-3, C-FR-5, C-FR-8)', () => {
		function renderIn(language: 'th' | 'en', ticket: BookingTicket) {
			const previous = langState.current;
			langState.current = language;
			try {
				return render(BookingTicketView, { props: { ticket, showSuccessHeader: false } }).body;
			} finally {
				langState.current = previous;
			}
		}
		/** The part that is downloaded as PNG/PDF and printed. */
		const printable = (body: string) =>
			body.slice(body.indexOf('id="booking-ticket-print"'), body.indexOf('<dl'));
		const stored: BookingTicket = { ...sampleTicket, first_name: undefined, last_name: undefined };

		it('shows the name on a slip that was just booked', () => {
			const block = printable(renderIn('th', sampleTicket));
			expect(block).toContain('สมชาย ใจดี');
			expect(block).toContain('ชื่อผู้ลงทะเบียน');
		});

		it('says staff see the name after the scan on a slip opened from the device', () => {
			const block = printable(renderIn('th', stored));
			expect(block).not.toContain('ชื่อผู้ลงทะเบียน');
			expect(block).toContain('เจ้าหน้าที่จะเห็นชื่อของคุณหลังสแกน QR');
		});

		it('puts the removal date and the give-your-name advice in the downloaded part', () => {
			for (const ticket of [sampleTicket, stored]) {
				const block = printable(renderIn('th', ticket));
				expect(block).toContain('ใบนี้จะถูกนำออกหลัง');
				expect(block).toMatch(/9 พ\.ย\. 2569/);
				expect(block).toContain('หาก QR ใช้ไม่ได้ ให้แจ้งชื่อ-นามสกุลกับเจ้าหน้าที่ลงทะเบียน');
			}
		});

		it('says the same in English', () => {
			const block = printable(renderIn('en', stored));
			expect(block).toContain('This ticket will be removed after');
			expect(block).toContain('Staff will see your name after scanning the QR');
			expect(block).toContain(
				'If the QR does not work, give your full name to the registration staff'
			);
		});
	});
});
