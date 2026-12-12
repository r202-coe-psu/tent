import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
	getStoredTickets,
	getLatestStoredTicket,
	saveTicketToStorage,
	removeStoredTicket,
	clearStoredTickets,
	isTicketExpired,
	ticketRemovalAt,
	TICKET_TTL_MS
} from './ticket-storage';
import type { BookingTicket } from '../application/booking-store.svelte';

const MOCK_TICKET_1: BookingTicket = {
	code: '01JABCDEF1234567890',
	shelter_code: 'SH001',
	shelter_name: 'ศูนย์พักพิงโรงเรียนเทศบาล 1',
	first_name: 'สมชาย',
	last_name: 'ใจดี',
	status: 'pre_registered',
	booked_at: '2026-09-03T10:00:00Z'
};

const MOCK_TICKET_2: BookingTicket = {
	code: '01JXYZ9876543210',
	shelter_code: 'SH002',
	shelter_name: 'ศูนย์พักพิงสนามกีฬา',
	first_name: 'สมหญิง',
	last_name: 'รักสงบ',
	status: 'pre_registered',
	booked_at: '2026-09-03T11:00:00Z'
};

describe('ticket-storage', () => {
	let store: Record<string, string> = {};

	beforeEach(() => {
		store = {};
		globalThis.localStorage = {
			getItem: (k: string) => store[k] ?? null,
			setItem: (k: string, v: string) => {
				store[k] = v;
			},
			removeItem: (k: string) => {
				delete store[k];
			},
			clear: () => {
				store = {};
			},
			key: () => null,
			length: 0
		} as Storage;
		clearStoredTickets();
		// The mock tickets are booked on 2026-09-03; read them a day later.
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-04T00:00:00Z'));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('starts empty', () => {
		expect(getStoredTickets()).toEqual([]);
		expect(getLatestStoredTicket()).toBeNull();
	});

	it('saves and retrieves tickets, newest first', () => {
		saveTicketToStorage(MOCK_TICKET_1);
		expect(getStoredTickets()).toHaveLength(1);
		expect(getLatestStoredTicket()?.code).toBe(MOCK_TICKET_1.code);

		saveTicketToStorage(MOCK_TICKET_2);
		const tickets = getStoredTickets();
		expect(tickets).toHaveLength(2);
		expect(tickets[0].code).toBe(MOCK_TICKET_2.code);
		expect(tickets[1].code).toBe(MOCK_TICKET_1.code);
		expect(getLatestStoredTicket()?.code).toBe(MOCK_TICKET_2.code);
	});

	it('deduplicates tickets with the same code', () => {
		saveTicketToStorage(MOCK_TICKET_1);
		saveTicketToStorage({ ...MOCK_TICKET_1, shelter_name: 'Updated Name' });
		const tickets = getStoredTickets();
		expect(tickets).toHaveLength(1);
		expect(tickets[0].shelter_name).toBe('Updated Name');
	});

	it('removes a ticket by code', () => {
		saveTicketToStorage(MOCK_TICKET_1);
		saveTicketToStorage(MOCK_TICKET_2);
		removeStoredTicket(MOCK_TICKET_1.code);
		const tickets = getStoredTickets();
		expect(tickets).toHaveLength(1);
		expect(tickets[0].code).toBe(MOCK_TICKET_2.code);
	});

	it('clears all tickets', () => {
		saveTicketToStorage(MOCK_TICKET_1);
		saveTicketToStorage(MOCK_TICKET_2);
		clearStoredTickets();
		expect(getStoredTickets()).toEqual([]);
	});

	describe('30-day expiry (#1516)', () => {
		const DAY = 24 * 60 * 60 * 1000;
		const booked = Date.parse(MOCK_TICKET_1.booked_at);

		it('keeps a ticket for 30 days and expires it after', () => {
			expect(TICKET_TTL_MS).toBe(30 * DAY);
			expect(isTicketExpired(MOCK_TICKET_1, booked + 30 * DAY)).toBe(false);
			expect(isTicketExpired(MOCK_TICKET_1, booked + 30 * DAY + 1)).toBe(true);
		});

		it('keeps a ticket whose booking time cannot be read', () => {
			expect(isTicketExpired({ booked_at: 'not a date' }, booked + 365 * DAY)).toBe(false);
		});

		it('drops expired tickets from storage when read, keeping the rest', () => {
			saveTicketToStorage(MOCK_TICKET_1);
			saveTicketToStorage({ ...MOCK_TICKET_2, booked_at: '2026-10-01T00:00:00Z' });
			const now = Date.parse('2026-10-10T00:00:00Z');
			expect(getStoredTickets(now).map((t) => t.code)).toEqual([MOCK_TICKET_2.code]);
			expect(JSON.parse(store['smartshelter_public_booking_tickets'])).toHaveLength(1);
		});

		it('tells when a ticket leaves the device: 30 days after booking', () => {
			expect(ticketRemovalAt(MOCK_TICKET_1)).toBe('2026-10-03T10:00:00.000Z');
			expect(isTicketExpired(MOCK_TICKET_1, Date.parse(ticketRemovalAt(MOCK_TICKET_1)!))).toBe(
				false
			);
		});

		it('has no removal time for a ticket whose booking time cannot be read', () => {
			expect(ticketRemovalAt({ booked_at: '' })).toBeNull();
			expect(ticketRemovalAt({ booked_at: 'not a date' })).toBeNull();
		});

		it('removes the storage key once every ticket has expired', () => {
			saveTicketToStorage(MOCK_TICKET_1);
			expect(getStoredTickets(booked + 31 * DAY)).toEqual([]);
			expect(store['smartshelter_public_booking_tickets']).toBeUndefined();
		});
	});
});
