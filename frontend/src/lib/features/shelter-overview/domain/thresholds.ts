import { bangkokToday } from '$lib/utils/date';

/**
 * When work on the centre overview counts as overdue (CR-267 FR-MCR-87).
 *
 * Team proposal of 2026-12-26, waiting for the PO. This file is the only place the numbers live.
 */
export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** The Asia/Bangkok day (`YYYY-MM-DD`) a moment falls on. */
export const bangkokDay = (ms: number): string => bangkokToday(new Date(ms));

/** Any task waiting this long is worth a look, before it is overdue. */
export const WAITING_LONG_HOURS = 2;
/** Donation waiting for review. */
export const DONATION_REVIEW_OVERDUE_HOURS = 6;
/** Kitchen ticket waiting to be picked. */
export const TICKET_PICK_OVERDUE_HOURS = 4;
/** Outgoing referral waiting for an answer. */
export const REFERRAL_REPLY_OVERDUE_HOURS = 4;
/** Meal planned below its target, in percent of the target. */
export const MEAL_SHORT_OVERDUE_PCT = 5;
