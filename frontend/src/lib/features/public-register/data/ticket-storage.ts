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

/**
 * The only fields a ticket keeps on this device (#1516 C-FR-1): enough to show the QR, the
 * shelter, when it was booked and when it leaves. No name or other personal data, so a shared
 * phone does not show whose booking it is.
 */
const STORED_FIELDS = [
	'code',
	'type',
	'shelter_code',
	'shelter_name',
	'status',
	'booked_at',
	'expires_at',
	'member_count'
] as const satisfies readonly (keyof BookingTicket)[];

/** A ticket as kept on this device: the booking minus the booker's name. */
export type StoredTicket = Pick<BookingTicket, (typeof STORED_FIELDS)[number]>;

function toStoredTicket(ticket: BookingTicket): StoredTicket {
	const kept: Record<string, unknown> = {};
	for (const field of STORED_FIELDS) {
		if (ticket[field] !== undefined) kept[field] = ticket[field];
	}
	return kept as StoredTicket;
}

/** Whether a stored entry holds anything beyond the kept fields (a name saved before C-FR-1). */
function hasExtraFields(ticket: object): boolean {
	return Object.keys(ticket).some((k) => !(STORED_FIELDS as readonly string[]).includes(k));
}

/**
 * When a ticket leaves this device (epoch ms): its saved `expires_at`, else 30 days after
 * `booked_at` (tickets saved before `expires_at` existed). `null` when neither can be read.
 */
function expiresAtMs(ticket: Pick<BookingTicket, 'booked_at' | 'expires_at'>): number | null {
	const saved = ticket.expires_at ? Date.parse(ticket.expires_at) : NaN;
	if (Number.isFinite(saved)) return saved;
	const bookedAt = Date.parse(ticket.booked_at);
	return Number.isFinite(bookedAt) ? bookedAt + TICKET_TTL_MS : null;
}

/**
 * Whether a stored ticket is past its time on this device. A ticket whose expiry cannot be
 * read is treated as expired, so a damaged entry cannot keep a citizen's name here forever.
 */
export function isTicketExpired(
	ticket: Pick<BookingTicket, 'booked_at' | 'expires_at'>,
	now: number
): boolean {
	const at = expiresAtMs(ticket);
	return at === null || now > at;
}

/** When a ticket leaves this device (ISO), so the slip can say so up front; `null` when unknown. */
export function ticketRemovalAt(
	ticket: Pick<BookingTicket, 'booked_at' | 'expires_at'>
): string | null {
	const at = expiresAtMs(ticket);
	return at === null ? null : new Date(at).toISOString();
}

/**
 * The stored tickets still in date. Expired ones are dropped from storage as they are read, and a
 * ticket saved with the booker's name before #1516 C-FR-6 is written back without it.
 */
export function getStoredTickets(now: number = Date.now()): StoredTicket[] {
	if (typeof localStorage === 'undefined') {
		return [];
	}
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		// An entry that is not an object (`null`, a string) cannot be a ticket: drop it with the
		// expired ones, so one damaged entry does not stop the rest being cleaned.
		const inDate = (parsed as unknown[]).filter(
			(t): t is BookingTicket =>
				typeof t === 'object' && t !== null && !isTicketExpired(t as BookingTicket, now)
		);
		const kept = inDate.map(toStoredTicket);
		if (kept.length !== parsed.length || inDate.some(hasExtraFields)) {
			if (kept.length === 0) localStorage.removeItem(STORAGE_KEY);
			else localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
		}
		return kept;
	} catch (e) {
		console.warn('Failed to read booking tickets from localStorage:', e);
		return [];
	}
}

export function getLatestStoredTicket(): StoredTicket | null {
	const tickets = getStoredTickets();
	return tickets.length > 0 ? tickets[0] : null;
}

/**
 * Drop expired tickets from this device. Run when the public site opens, so a ticket does not
 * wait for the citizen to come back to the booking page before it is removed.
 */
export function pruneExpiredTickets(now: number = Date.now()): void {
	getStoredTickets(now);
}

/** Save a ticket, fixing when it leaves the device: 30 days after booking, or after `now`. */
export function saveTicketToStorage(ticket: BookingTicket, now: number = Date.now()): void {
	if (typeof localStorage === 'undefined') {
		return;
	}
	try {
		const bookedAt = Date.parse(ticket.booked_at);
		const from = Number.isFinite(bookedAt) ? bookedAt : now;
		const stored = toStoredTicket({
			...ticket,
			expires_at: new Date(from + TICKET_TTL_MS).toISOString()
		});
		const current = getStoredTickets(now);
		// Remove existing entry with same code if any, then prepend the new one
		const filtered = current.filter((t) => t.code !== stored.code);
		const updated = [stored, ...filtered].slice(0, MAX_TICKETS);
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
