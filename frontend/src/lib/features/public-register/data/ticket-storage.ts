/**
 * Local storage manager for public pre-registration tickets.
 *
 * Persists issued tickets on the citizen's device so that when they arrive
 * at the evacuation center, they can instantly open their booking ticket and
 * Person QR code even if they reload the page or navigate away.
 */
import type { BookingTicket } from '../application/booking-store.svelte';

const STORAGE_KEY = 'smartshelter_public_booking_tickets';
const MAX_TICKETS = 20;

/**
 * How long a ticket stays on the device after it was booked (#1516). A ticket holds the
 * citizen's first and last name, so it should not sit in the browser indefinitely; a booking
 * still unused a month later is no longer the way in.
 */
export const TICKET_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Whether a stored ticket is past its time on this device. An unreadable `booked_at` is kept. */
export function isTicketExpired(ticket: Pick<BookingTicket, 'booked_at'>, now: number): boolean {
	const bookedAt = Date.parse(ticket.booked_at);
	return Number.isFinite(bookedAt) && now - bookedAt > TICKET_TTL_MS;
}

/**
 * When a ticket leaves this device (ISO), so the slip can say so up front. `null` when
 * `booked_at` cannot be read — such a ticket is never dropped (`isTicketExpired`).
 */
export function ticketRemovalAt(ticket: Pick<BookingTicket, 'booked_at'>): string | null {
	const bookedAt = Date.parse(ticket.booked_at);
	return Number.isFinite(bookedAt) ? new Date(bookedAt + TICKET_TTL_MS).toISOString() : null;
}

/** The stored tickets still in date; expired ones are dropped from storage as they are read. */
export function getStoredTickets(now: number = Date.now()): BookingTicket[] {
	if (typeof localStorage === 'undefined') {
		return [];
	}
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		const kept = (parsed as BookingTicket[]).filter((t) => !isTicketExpired(t, now));
		if (kept.length !== parsed.length) {
			if (kept.length === 0) localStorage.removeItem(STORAGE_KEY);
			else localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
		}
		return kept;
	} catch (e) {
		console.warn('Failed to read booking tickets from localStorage:', e);
		return [];
	}
}

export function getLatestStoredTicket(): BookingTicket | null {
	const tickets = getStoredTickets();
	return tickets.length > 0 ? tickets[0] : null;
}

export function saveTicketToStorage(ticket: BookingTicket): void {
	if (typeof localStorage === 'undefined') {
		return;
	}
	try {
		const current = getStoredTickets();
		// Remove existing entry with same code if any, then prepend the new one
		const filtered = current.filter((t) => t.code !== ticket.code);
		const updated = [ticket, ...filtered].slice(0, MAX_TICKETS);
		localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
	} catch (e) {
		console.warn('Failed to save booking ticket to localStorage:', e);
	}
}

export function removeStoredTicket(code: string): void {
	if (typeof localStorage === 'undefined') {
		return;
	}
	try {
		const current = getStoredTickets();
		const updated = current.filter((t) => t.code !== code);
		localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
	} catch (e) {
		console.warn('Failed to remove booking ticket from localStorage:', e);
	}
}

export function clearStoredTickets(): void {
	if (typeof localStorage === 'undefined') {
		return;
	}
	try {
		localStorage.removeItem(STORAGE_KEY);
	} catch (e) {
		console.warn('Failed to clear booking tickets from localStorage:', e);
	}
}
