import { addQty, formatQty } from '$lib/utils/qty';
import { isM6Donation } from './m6';
import type { PublicDonationDoc } from './public-donation';

/**
 * Donor profile (#1749): every donation of one phone number, as the back office shows it.
 *
 * There is no donor document. The identity is `donor.phone_hash`, resolved on the server from
 * one donation the caller opened; neither the hash nor the number is ever part of a URL.
 *
 * Pure: no I/O. The route reads the donations, the page renders what these functions return.
 */

/** The 8 stored statuses folded into what a donor's history asks: did the goods arrive? */
export type DonorSlipGroup = 'received' | 'waiting' | 'refused' | 'closed';

export const DONOR_SLIP_GROUP_LABELS: Record<DonorSlipGroup, string> = {
	received: 'รับแล้ว',
	waiting: 'รอนำส่ง',
	refused: 'ไม่รับ',
	closed: 'ยกเลิก / หมดอายุ / ส่งต่อ'
};

export function donorSlipGroup(status: string): DonorSlipGroup {
	switch (status) {
		case 'received':
			return 'received';
		case 'rejected':
			return 'refused';
		case 'cancelled':
		case 'expired':
		case 'redirected':
			return 'closed';
		default:
			return 'waiting';
	}
}

export type DonorItemOutcome = 'received' | 'waiting' | 'refused';

export interface DonorSlipLine {
	item_id?: string;
	name: string;
	qty: string;
	unit: string;
	/** `null` on a slip that closed without goods: it counts towards no total. */
	outcome: DonorItemOutcome | null;
}

/** One donation on the profile. Carries no hash and no `_rev`. */
export interface DonorSlip {
	donation_id: string;
	booking_ref?: string;
	shelter_code: string;
	shelter_name: string;
	status: string;
	donor_name: string | null;
	declared_at?: string;
	received_at?: string | null;
	delivery_method?: string;
	vehicle?: string | null;
	vehicle_plate?: string | null;
	pickup_address?: string | null;
	slot?: { date: string; from: string; to: string };
	eta?: string;
	reject_reason?: string | null;
	lines: DonorSlipLine[];
}

export interface DonorProfile {
	phone: string | null;
	email: string | null;
	/** Newest first. */
	slips: DonorSlip[];
}

/**
 * Whether a donation leads to a profile. A walk-in keyed without a number stores a random
 * `phone_hash`, so it could never match another donation; a public booking always had a number,
 * and keeps its hash after retention removes the number itself.
 */
export function hasDonorProfile(d: PublicDonationDoc): boolean {
	if (isM6Donation(d) || !d.donor?.phone_hash) return false;
	return Boolean(d.donor.phone?.trim()) || d.channel === 'public';
}

type ItemRef = { item_id?: string; free_text?: string };
/** One line as the counter or a drop-off point recorded it. */
type LineResult = ItemRef & { qty: string; unit?: string; rejected?: boolean };

const UNNAMED_ITEM = 'ไม่ระบุ';

/**
 * The lines of a donation with what became of each, at the counted quantity once received.
 *
 * A result belongs to a declared line by POSITION, never by item: one donation may list the same
 * item twice. `received_summary.items[]` holds one entry per declared line in order (then any line
 * counted off the ticket); a point receipt names its line in `line_no`.
 */
function slipLines(d: PublicDonationDoc, itemName: (id: string) => string | undefined) {
	const declared = d.items ?? [];
	const group = donorSlipGroup(d.status);
	const line = (it: ItemRef, qty: string, unit: string, outcome: DonorItemOutcome | null) => ({
		...(it.item_id ? { item_id: it.item_id } : {}),
		name:
			it.free_text?.trim() || (it.item_id && itemName(it.item_id)) || it.item_id || UNNAMED_ITEM,
		qty,
		unit,
		outcome
	});
	const resultLine = (it: LineResult, said: ItemRef & { qty?: string; unit?: string } = {}) => {
		const ref = { item_id: it.item_id, free_text: it.free_text ?? said.free_text };
		// A line turned away is recorded at 0: what was refused is what the donor offered.
		return it.rejected
			? line(ref, said.qty ?? it.qty, said.unit ?? it.unit ?? '', 'refused')
			: line(ref, it.qty, it.unit ?? said.unit ?? '', 'received');
	};

	const counted = d.received_summary?.items;
	if (group === 'received' && Array.isArray(counted)) {
		return counted.map((it, lineNo) => resultLine(it, declared[lineNo]));
	}
	// Still open, but a drop-off point may already have put its lines in stock (CR-206).
	const recorded = new Map(
		group === 'waiting'
			? (d.point_receipts ?? []).flatMap((r) => r.items ?? []).map((it) => [it.line_no, it])
			: []
	);
	return declared.map((it, lineNo) => {
		const result = recorded.get(lineNo);
		if (result) return resultLine(result, it);
		const outcome =
			group === 'closed' ? null : it.review_status === 'rejected' ? ('refused' as const) : group;
		return line(it, it.qty, it.unit, outcome);
	});
}

/** What the reading route knows that the documents do not. */
export interface DonorProfileNames {
	shelterName: (code: string) => string | undefined;
	itemName: (shelterCode: string, itemId: string) => string | undefined;
}

const newestFirst = (a: DonorSlip, b: DonorSlip) =>
	(b.declared_at ?? '').localeCompare(a.declared_at ?? '') ||
	b.donation_id.localeCompare(a.donation_id);

/** Build the profile from the donations of ONE phone hash; `m6` receipts are left out. */
export function toDonorProfile(
	donations: readonly PublicDonationDoc[],
	names: DonorProfileNames
): DonorProfile {
	const own = donations.filter((d) => !isM6Donation(d));
	const slips = own
		.map((d): DonorSlip => ({
			donation_id: d._id,
			booking_ref: d.booking_ref,
			shelter_code: d.shelter_code,
			shelter_name: names.shelterName(d.shelter_code) ?? d.shelter_code,
			status: d.status,
			donor_name: d.donor?.name?.trim() || null,
			declared_at: d.declared_at,
			received_at: d.received_at ?? null,
			delivery_method: d.logistics?.delivery_method,
			vehicle: d.logistics?.vehicle ?? null,
			vehicle_plate: d.logistics?.vehicle_plate?.trim() || null,
			pickup_address: d.logistics?.pickup_address ?? null,
			slot: d.logistics?.slot,
			eta: d.logistics?.eta,
			reject_reason: d.reject_reason ?? null,
			lines: slipLines(d, (id) => names.itemName(d.shelter_code, id))
		}))
		.sort(newestFirst);
	const donorOf = new Map(own.map((d) => [d._id, d.donor]));
	const latest = (field: 'phone' | 'email') => {
		for (const slip of slips) {
			const value = donorOf.get(slip.donation_id)?.[field]?.trim();
			if (value) return value;
		}
		return null;
	};
	return { phone: latest('phone'), email: latest('email'), slips };
}

// ------------------------------------------------------------------ what the page shows

/** `081-234-5678`; anything that is not 10 digits is shown as stored. */
export function formatDonorPhone(phone: string): string {
	return /^\d{10}$/.test(phone) ? phone.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3') : phone;
}

export function donorSlipLabel(slip: Pick<DonorSlip, 'booking_ref'>): string {
	return slip.booking_ref?.trim() || 'คีย์หน้าเคาน์เตอร์';
}

export type CountedValue = { value: string; count: number };

/** Distinct values with how many slips carry each, in the order of the slips (newest first). */
function countValues(values: readonly (string | null | undefined)[]): CountedValue[] {
	const counts = new Map<string, number>();
	for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
	return [...counts].map(([value, count]) => ({ value, count }));
}

export const donorNames = (slips: readonly DonorSlip[]) =>
	countValues(slips.map((s) => s.donor_name));
export const donorPlates = (slips: readonly DonorSlip[]) =>
	countValues(slips.map((s) => s.vehicle_plate));

/** The four groups add up to `total` (AC-5). */
export function countDonorSlips(slips: readonly DonorSlip[]) {
	const counts = { total: slips.length, received: 0, waiting: 0, refused: 0, closed: 0 };
	for (const slip of slips) counts[donorSlipGroup(slip.status)]++;
	return counts;
}

/** Shelters on the profile, by name — the options of the shelter filters. */
export function donorShelters(slips: readonly DonorSlip[]): { code: string; name: string }[] {
	return [...new Map(slips.map((s) => [s.shelter_code, s.shelter_name]))]
		.map(([code, name]) => ({ code, name }))
		.sort((a, b) => a.name.localeCompare(b.name, 'th'));
}

/** Bangkok wall-clock `YYYY-MM-DDTHH:mm` of an instant, comparable with a slot's. */
function bangkokMinute(date: Date): string {
	return new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 16);
}

/** When the goods are due: the booked window, else the ETA. `end` is when they become late. */
function dueWindow(slip: DonorSlip): { start: string; end: string } | null {
	if (slip.slot) {
		const { date, from, to } = slip.slot;
		return { start: `${date}T${from}`, end: `${date}T${to}` };
	}
	const eta = slip.eta ? new Date(slip.eta) : null;
	if (!eta || Number.isNaN(eta.getTime())) return null;
	const at = bangkokMinute(eta);
	return { start: at, end: at };
}

export function isDonorSlipOverdue(slip: DonorSlip, now: Date = new Date()): boolean {
	if (donorSlipGroup(slip.status) !== 'waiting') return false;
	const due = dueWindow(slip);
	return due !== null && due.end < bangkokMinute(now);
}

/** Slips still to arrive, soonest first (so a late one leads); no appointment goes last. */
export function incomingDonorSlips(slips: readonly DonorSlip[]): DonorSlip[] {
	return slips
		.filter((s) => donorSlipGroup(s.status) === 'waiting')
		.sort((a, b) => {
			const x = dueWindow(a)?.start;
			const y = dueWindow(b)?.start;
			if (x && y) return x.localeCompare(y) || newestFirst(b, a);
			return x ? -1 : y ? 1 : newestFirst(b, a);
		});
}

export function donorSlipItems(
	slip: Pick<DonorSlip, 'lines'>,
	unitLabel: (unit: string) => string
): string {
	return (
		slip.lines.map((l) => `${l.name} ${formatQty(l.qty)} ${unitLabel(l.unit)}`).join(', ') || '—'
	);
}

/** Only what is still to come: a drop-off point may already hold the rest of the slip. */
export function waitingSlipItems(
	slip: Pick<DonorSlip, 'lines'>,
	unitLabel: (unit: string) => string
): string {
	return donorSlipItems({ lines: slip.lines.filter((l) => l.outcome === 'waiting') }, unitLabel);
}

export interface DonorSlipFilter {
	text: string;
	shelter: string;
	group: '' | DonorSlipGroup;
	delivery: string;
	/** `YYYY-MM-DD`, Bangkok days, inclusive. */
	from: string;
	to: string;
}
export const EMPTY_SLIP_FILTER: DonorSlipFilter = {
	text: '',
	shelter: '',
	group: '',
	delivery: '',
	from: '',
	to: ''
};

export function filterDonorSlips(slips: readonly DonorSlip[], f: DonorSlipFilter): DonorSlip[] {
	const text = f.text.trim().toLowerCase();
	return slips.filter((s) => {
		if (f.shelter && s.shelter_code !== f.shelter) return false;
		if (f.group && donorSlipGroup(s.status) !== f.group) return false;
		if (f.delivery && s.delivery_method !== f.delivery) return false;
		if (f.from || f.to) {
			const at = s.declared_at ? new Date(s.declared_at) : null;
			if (!at || Number.isNaN(at.getTime())) return false;
			const day = bangkokMinute(at).slice(0, 10);
			if ((f.from && day < f.from) || (f.to && day > f.to)) return false;
		}
		if (!text) return true;
		return (
			donorSlipLabel(s).toLowerCase().includes(text) ||
			s.lines.some((l) => l.name.toLowerCase().includes(text))
		);
	});
}

export interface DonorItemTotal {
	key: string;
	name: string;
	unit: string;
	shelters: string[];
	received: string;
	waiting: string;
	refused: string;
}

export interface DonorItemFilter {
	text: string;
	shelter: string;
	outcome: '' | DonorItemOutcome;
}
export const EMPTY_ITEM_FILTER: DonorItemFilter = { text: '', shelter: '', outcome: '' };

/**
 * Totals per item, or per shelter and item. An item in two units is two rows: quantities of
 * different units are never added. The filters pick the lines first, so a row's numbers are
 * those of the shelter / status asked for.
 */
export function totalDonorItems(
	slips: readonly DonorSlip[],
	filter: DonorItemFilter,
	by: 'item' | 'shelter'
): DonorItemTotal[] {
	const text = filter.text.trim().toLowerCase();
	const rows = new Map<string, DonorItemTotal>();
	for (const slip of slips) {
		if (filter.shelter && slip.shelter_code !== filter.shelter) continue;
		for (const line of slip.lines) {
			if (!line.outcome || (filter.outcome && line.outcome !== filter.outcome)) continue;
			if (text && !line.name.toLowerCase().includes(text)) continue;
			// By name, not id: the donor's own words and the catalog item they matched are one thing.
			const key = JSON.stringify([
				by === 'shelter' ? slip.shelter_code : '',
				line.name.toLowerCase(),
				line.unit
			]);
			let row = rows.get(key);
			if (!row) {
				row = {
					key,
					name: line.name,
					unit: line.unit,
					shelters: [],
					received: '0',
					waiting: '0',
					refused: '0'
				};
				rows.set(key, row);
			}
			if (!row.shelters.includes(slip.shelter_name)) row.shelters.push(slip.shelter_name);
			row[line.outcome] = addQty(row[line.outcome], line.qty);
		}
	}
	return [...rows.values()].sort(
		(a, b) =>
			(by === 'shelter' ? a.shelters[0].localeCompare(b.shelters[0], 'th') : 0) ||
			a.name.localeCompare(b.name, 'th') ||
			a.unit.localeCompare(b.unit)
	);
}

// ------------------------------------------------------------------ the read

/** Mango index of the profile read (`DONATION_DONOR_PHONE_MANGO_INDEX`). */
export const DONATION_DONOR_PHONE_INDEX = {
	ddoc: '_design/donation-donor-phone',
	name: 'donation-donor-phone'
} as const;

/** Donations per `_find` round; the route follows the bookmark to the end. */
export const DONOR_PROFILE_PAGE_SIZE = 200;

/** Every donation of the phone hash, any status. */
export function buildDonorPhoneFindBody(phoneHash: string, bookmark?: string | null) {
	return {
		selector: { type: 'donation', 'donor.phone_hash': phoneHash },
		use_index: [DONATION_DONOR_PHONE_INDEX.ddoc, DONATION_DONOR_PHONE_INDEX.name],
		allow_fallback: false,
		limit: DONOR_PROFILE_PAGE_SIZE,
		...(bookmark ? { bookmark } : {})
	};
}
