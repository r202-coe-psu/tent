import { z } from 'zod';
import { thaiMobilePhoneSchema } from '$lib/db/model';
import { qtyStrCoercePositiveSchema } from '$lib/utils/qty';
import { isRealCalendarDate } from '$lib/features/operations/server';
import type { M6Summary } from './m6';

/**
 * Redacted back-office donation queue row (T-16) — shared between the
 * `GET /api/back-office/donations?status=` list route and the review UI
 * (`PendingReviewBoard`/`PendingReviewDialog`/verifying tab) so both sides
 * agree on shape without the UI reaching into a route module.
 */
export interface PendingDonationRow {
	/** `_rev` the row was read at — sent back with a review decision (CR-174). */
	rev?: string;
	booking_ref?: string;
	/**
	 * CouchDB doc id. Not decoration: a walk-in has no `booking_ref` (FastAPI mints
	 * those for public bookings only), and every back-office action is addressed by
	 * one handle or the other — see `donationActionRef`.
	 */
	donation_id?: string;
	shelter_code: string;
	status: string;
	/** `m6` = a central-warehouse withdrawal in transit (no donor, no phone). Absent = a donor's. */
	channel?: string;
	/** Present only on an `m6` row: where it comes from and whether M6 has been told it arrived. */
	m6?: M6Summary;
	donor_name: string;
	donor_phone: string | null;
	donor_email?: string | null;
	/**
	 * `true` on a row of the "รับแล้ว" list / search (#821 FR-10): `donor_*` carry the masked
	 * forms, never the full value. Absent on the review queue, which shows contact in full (FR-7).
	 */
	contact_masked?: boolean;
	/** `true` when the donation leads to a donor profile (#1749): a donor with a phone number. */
	has_donor_profile?: boolean;
	item_count: number;
	items: Array<{
		item_id?: string;
		free_text?: string;
		qty: string;
		unit: string;
		category?: string;
		condition?: string;
		note?: string;
		/** Per-line review (CR-174) — absent on bookings before schema_v 7. */
		review_status?: 'approved' | 'pending' | 'rejected';
		review_reason?: string | null;
		reserved_qty?: string;
		/** The drop-off point the donor takes this line to (CR-206 FR-MP-25); `null` = any point. */
		drop_off_point_id?: string | null;
	}>;
	/** Campaign the booking was made against — tells an automatic approval from a person's (FR-8). */
	campaign_id?: string | null;
	declared_at?: string;
	/** Set on a received donation (#821). */
	received_at?: string | null;
	eta?: string;
	slot?: { date: string; from: string; to: string };
	delivery_method?: string;
	vehicle?: string | null;
	vehicle_plate?: string | null;
	pickup_address?: string | null;
	donor_note?: string | null;
	is_unsolicited?: boolean;
	/**
	 * What was actually received (#821 FR-4 "รายการที่รับ"): `received_summary.items` without the
	 * lines staff turned away (CR-172), at the counted quantity. Absent on a donation received
	 * before `received_summary.items` existed — the list then falls back to `items`.
	 */
	received_items?: Array<{ item_id?: string; free_text?: string; qty: string; unit: string }>;
	/** Donor photos, `image:{ulid}` in `shelter_code`'s DB (CR-175 donor photos FR-12). */
	photos?: string[];
	/** Lines a drop-off point already recorded, and where: review gives those no point (FR-AP-20a). */
	point_receipts: { point_id: string | null; line_nos: number[] }[];
}

/**
 * Counter walk-in intake (`POST /api/back-office/donations`).
 *
 * A walk-in is declared and received in the same breath — the donor is standing at
 * the counter — so one payload carries the donor, what was handed over, and where it
 * is being shelved. Lot numbers are NOT accepted: the server mints the per-day
 * sequence (CR-088), exactly as it does for a scanned pre-declaration.
 *
 * `shelter_code` is only honoured for a system admin, who has no shelter of their
 * own; shelter staff always write to their own shelter (scope isolation).
 */
export const walkInIntakeInputSchema = z.object({
	shelter_code: z.string().trim().min(1).optional(),
	donor: z.object({
		name: z.string().trim().min(1, 'ต้องระบุชื่อผู้บริจาค'),
		// Normalized to `^0\d{9}$` (null when blank): `donor.phone` feeds `phone_hash`, so the same
		// donor must always produce the same string (schema.md §2.3).
		phone: thaiMobilePhoneSchema,
		email: z.string().trim().email().optional()
	}),
	items: z
		.array(
			z.object({
				// Walk-in lines always name a catalog item: they become ledger rows
				// immediately, and `stock_ledger.item_id` has to point at a real item.
				item_id: z.string().trim().min(1),
				qty: qtyStrCoercePositiveSchema,
				unit: z.string().trim().min(1),
				lot: z
					.object({
						expiry: z
							.string()
							.trim()
							.refine(
								(v) => v === '' || isRealCalendarDate(v),
								'วันหมดอายุต้องเป็นวันที่จริงในรูปแบบ YYYY-MM-DD'
							)
							.optional(),
						storage_zone: z.string().trim().max(100).optional(),
						// → shelter sub_storage[].id (draft-shelter-storage-points); kept, not stripped
						storage_point_id: z.string().trim().min(1).optional()
					})
					.optional()
			})
		)
		.min(1, 'ต้องมีรายการสิ่งของอย่างน้อย 1 รายการ'),
	remarks: z.string().trim().optional()
});
export type WalkInIntakeInput = z.infer<typeof walkInIntakeInputSchema>;

/**
 * The handle to address a donation by in `/api/back-office/donations/[query]/…`.
 *
 * Prefers the donor-facing `booking_ref` (what staff read off the ticket) and falls
 * back to the doc id, which every donation has. Callers used to reach for
 * `booking_ref` alone and bail out when it was missing, so a counter-keyed donation
 * could not be approved, rejected, redirected, or received at all.
 */
export function donationActionRef(row: {
	booking_ref?: string;
	donation_id?: string;
}): string | null {
	return row.booking_ref?.trim() || row.donation_id?.trim() || null;
}

/** What to show when a donation has no donor-facing reference of its own. */
export function donationRefLabel(row: { booking_ref?: string }): string {
	return row.booking_ref?.trim() || 'ไม่มีรหัสจอง (คีย์หน้าเคาน์เตอร์)';
}
