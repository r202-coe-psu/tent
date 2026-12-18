import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
	getStoredTickets,
	getLatestStoredTicket,
	saveTicketToStorage,
	removeStoredTicket,
	clearStoredTickets,
	pruneExpiredTickets,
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

		it('treats a ticket whose expiry cannot be read as expired', () => {
			expect(isTicketExpired({ booked_at: 'not a date' }, booked)).toBe(true);
			expect(isTicketExpired({ booked_at: '', expires_at: 'not a date' }, booked)).toBe(true);
		});

		it('stamps expires_at 30 days after booking when the ticket is saved', () => {
			saveTicketToStorage(MOCK_TICKET_1);
			expect(getStoredTickets()[0].expires_at).toBe('2026-10-03T10:00:00.000Z');
		});

		it('stamps expires_at 30 days after saving when the booking time cannot be read', () => {
			const now = Date.parse('2026-09-04T00:00:00Z');
			saveTicketToStorage({ ...MOCK_TICKET_1, booked_at: 'not a date' }, now);
			expect(getStoredTickets(now)[0].expires_at).toBe('2026-10-04T00:00:00.000Z');
		});

		it('goes by the saved expires_at over booked_at', () => {
			const ticket = { ...MOCK_TICKET_1, expires_at: '2026-09-10T00:00:00Z' };
			expect(isTicketExpired(ticket, Date.parse('2026-09-10T00:00:00Z'))).toBe(false);
			expect(isTicketExpired(ticket, Date.parse('2026-09-10T00:00:00Z') + 1)).toBe(true);
			expect(ticketRemovalAt(ticket)).toBe('2026-09-10T00:00:00.000Z');
		});

		it('drops a stored ticket whose dates cannot be read', () => {
			store['smartshelter_public_booking_tickets'] = JSON.stringify([
				{ ...MOCK_TICKET_1, booked_at: 'not a date' },
				MOCK_TICKET_2
			]);
			expect(getStoredTickets().map((t) => t.code)).toEqual([MOCK_TICKET_2.code]);
		});

		it('prunes expired tickets from storage without reading them back', () => {
			saveTicketToStorage(MOCK_TICKET_1);
			saveTicketToStorage({ ...MOCK_TICKET_2, booked_at: '2026-10-01T00:00:00Z' });
			pruneExpiredTickets(Date.parse('2026-10-10T00:00:00Z'));
			const kept = JSON.parse(store['smartshelter_public_booking_tickets']) as { code: string }[];
			expect(kept.map((t) => t.code)).toEqual([MOCK_TICKET_2.code]);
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

	describe('code only on the device (#1516 C-FR-1, C-FR-6)', () => {
		const KEY = 'smartshelter_public_booking_tickets';
		const DAY = 24 * 60 * 60 * 1000;
		const raw = () => JSON.parse(store[KEY] ?? '[]') as Record<string, unknown>[];

		it('saves a ticket without the booker name', () => {
			saveTicketToStorage({ ...MOCK_TICKET_1, member_count: 3, type: 'shelter_booking' });
			const [saved] = raw();
			expect(saved).not.toHaveProperty('first_name');
			expect(saved).not.toHaveProperty('last_name');
			expect(Object.keys(saved).sort()).toEqual(
				[
					'booked_at',
					'code',
					'expires_at',
					'member_count',
					'shelter_code',
					'shelter_name',
					'status',
					'type'
				].sort()
			);
		});

		it('rewrites a ticket saved with a name before this change, keeping the ticket', () => {
			const now = Date.parse(MOCK_TICKET_1.booked_at) + DAY;
			store[KEY] = JSON.stringify([{ ...MOCK_TICKET_1, phone: '0812345678' }]);
			pruneExpiredTickets(now);
			const [kept] = raw();
			expect(kept.code).toBe(MOCK_TICKET_1.code);
			expect(kept).not.toHaveProperty('first_name');
			expect(kept).not.toHaveProperty('last_name');
			expect(kept).not.toHaveProperty('phone');
			expect(getStoredTickets(now)[0]).not.toHaveProperty('first_name');
		});

		it('drops an entry that is not a ticket and still cleans the rest', () => {
			const now = Date.parse(MOCK_TICKET_1.booked_at) + DAY;
			store[KEY] = JSON.stringify([null, 'x', { ...MOCK_TICKET_1, phone: '0812345678' }]);
			expect(getStoredTickets(now).map((t) => t.code)).toEqual([MOCK_TICKET_1.code]);
			const stored = raw();
			expect(stored).toHaveLength(1);
			expect(stored[0]).not.toHaveProperty('first_name');
			expect(stored[0]).not.toHaveProperty('phone');
		});
	});
});
