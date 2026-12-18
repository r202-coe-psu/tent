import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { adminRaw } from '$lib/server/couch-admin';
import {
	authorizeDonation,
	findDonationByQuery,
	isInCallerScope,
	routeErrorResponse as toRouteError,
	staleDecisionResponse
} from '$lib/server/donation-intake';
import { hasKeyedDonationStock, readCurrentDonationPoints } from '$lib/server/donation-docs';
import {
	allLinesRecorded,
	applyLineReview,
	closeDonationByPoints,
	hasLineReview,
	hasPointReceipts,
	needsCurrentDropOffPoints,
	recordedLineNos,
	refusedReceivedLines,
	reviewDonationInputSchema,
	reviewDropOffPoints,
	type LineReviewResult,
	type PublicDonationDoc
} from '$lib/features/donations/server';
import { canTransitionDonation, DONATION_SCHEMA_V } from '$lib/features/operations/server';
import { buildAuditEntry, type AuditEntry } from '$lib/features/shared';

function routeErrorResponse(e: unknown) {
	const { message, status } = toRouteError(e);
	return json({ success: false, error: message }, { status });
}

const linesLabel = (lines: number[]) => lines.map((n) => n + 1).join(', ');

const POINT_ERRORS = {
	INVALID_REVIEW: (lines: number[]) =>
		`รายการที่ ${linesLabel(lines)} จุดรับบริจาครับของไว้แล้ว — ไม่ต้องเลือกจุดรับบริจาค`,
	UNKNOWN_DROP_OFF_POINT: (lines: number[]) =>
		`จุดรับบริจาคของรายการที่ ${linesLabel(lines)} ไม่มีในศูนย์แล้ว — โหลดหน้าใหม่แล้วเลือกจุดอีกครั้ง`,
	POINT_REQUIRED: (lines: number[]) =>
		`เลือกจุดรับบริจาคให้รายการที่ ${linesLabel(lines)} ก่อนอนุมัติ`
} as const;

/**
 * R-16.2 — review a `pending_review` donation. Moves it off the "รอการประเมิน" tab;
 * counting/lot receipt still happens in the `[query]` POST route (R-16.5).
 *
 * CR-174: a schema_v 7 booking is reviewed line by line — `lines` decides every line
 * still `pending` (campaign lines were approved at booking time and cannot be decided
 * here), and the booking's status follows from its lines (FR-10): `verifying`, or
 * `rejected` with the lines' reasons when every one was refused. Without `lines` the
 * whole booking is approved, which is also how a doc from before schema_v 7 is
 * reviewed (AC-8).
 */
export const POST: RequestHandler = async ({ params, request }) => {
	try {
		const caller = await authorizeDonation(request.headers.get('cookie'));
		const { query } = params;
		if (!query) {
			return json({ success: false, error: 'Query parameter is required' }, { status: 400 });
		}

		const found = await findDonationByQuery(query);
		if (!found) {
			return json({ success: false, error: 'Donation not found' }, { status: 404 });
		}
		if (!isInCallerScope(caller, found.donation)) {
			return json({ success: false, error: 'Forbidden' }, { status: 403 });
		}

		const { donation, dbName } = found;
		const body = await request.json().catch(() => ({}));
		// Decisions are by line position (CR-174): they must be about the booking on file.
		// Checked before the status, so a booking the donor edited out of review reads as
		// "changed, reload" rather than as a refused transition.
		const stale = staleDecisionResponse(body, donation);
		if (stale) return stale;
		if (!canTransitionDonation(donation.status, 'verifying')) {
			return json(
				{
					success: false,
					error_code: 'INVALID_TRANSITION',
					error: `Cannot approve a donation with status "${donation.status}" (only pending_review can be approved)`
				},
				{ status: 422 }
			);
		}

		const parsed = reviewDonationInputSchema.safeParse(body);
		if (!parsed.success) {
			return json(
				{
					success: false,
					error_code: 'INVALID_REVIEW',
					error: parsed.error.issues[0]?.message ?? 'Invalid review',
					details: parsed.error.flatten()
				},
				{ status: 422 }
			);
		}
		const { memo, lines } = parsed.data;
		const items = donation.items ?? [];
		const lineReview = hasLineReview(items);
		if (lines && !lineReview) {
			return json(
				{
					success: false,
					error_code: 'INVALID_REVIEW',
					error: 'This booking is reviewed as a whole (no per-line review)'
				},
				{ status: 422 }
			);
		}

		let outcome: LineReviewResult<(typeof items)[number]>;
		try {
			outcome = lineReview
				? applyLineReview(
						items,
						// No `lines`: approve everything still waiting — the one-button approve.
						lines ??
							items.flatMap((item, index) =>
								item.review_status === 'pending' ? [{ index, decision: 'approved' as const }] : []
							)
					)
				: { items, status: 'verifying' };
		} catch (e) {
			return json(
				{
					success: false,
					error_code: 'INVALID_REVIEW',
					error: e instanceof Error ? e.message : 'Invalid review'
				},
				{ status: 422 }
			);
		}
		// Refusing every line rejects the booking — the same guard as the reject route: a
		// `pending_review` receipt can key rows and fail to close, and rejecting it then
		// hands the quota back with the goods on the shelf.
		if (outcome.status === 'rejected' && (await hasKeyedDonationStock(dbName, donation))) {
			return json(
				{
					success: false,
					error_code: 'GOODS_IN_STOCK',
					error:
						'ใบนี้มีของบันทึกเข้าคลังแล้ว — ปฏิเสธทุกรายการไม่ได้ ให้รับของต่อจากหน้าตรวจรับ หรือติดต่อผู้ดูแลเพื่อตรวจยอด'
				},
				{ status: 409 }
			);
		}

		// CR-206 — a line a point already took in cannot be refused afterwards: the receipt
		// and `received_summary` would count goods the donor reads as turned away.
		const refusedReceived = refusedReceivedLines(donation, lines ?? []);
		if (refusedReceived.length > 0) {
			return json(
				{
					success: false,
					error_code: 'LINE_ALREADY_RECEIVED',
					error: `รายการที่ ${refusedReceived.map((n) => n + 1).join(', ')} จุดรับบริจาครับของไว้แล้ว — ปฏิเสธไม่ได้`,
					lines: refusedReceived
				},
				{ status: 409 }
			);
		}

		// Draft CR FR-AP-17 steps 2–5 / FR-AP-17a — staff give each approved line its point.
		const pointInput = {
			items,
			lines,
			deliveryMethod: donation.logistics?.delivery_method,
			recordedLineNos: recordedLineNos(donation)
		};
		let currentPointIds: ReadonlySet<string> | 'not_needed' = 'not_needed';
		if (needsCurrentDropOffPoints(pointInput)) {
			try {
				const current = await readCurrentDonationPoints(donation.shelter_code);
				currentPointIds = new Set(current.map((point) => point.id));
			} catch {
				return json(
					{
						success: false,
						error_code: 'DONATION_UNAVAILABLE',
						error: 'อ่านจุดรับบริจาคของศูนย์ไม่ได้ — ลองใหม่อีกครั้ง'
					},
					{ status: 503 }
				);
			}
		}
		const pointed = reviewDropOffPoints({ ...pointInput, currentPointIds });
		if (!pointed.ok) {
			return json(
				{
					success: false,
					error_code: pointed.code,
					error: POINT_ERRORS[pointed.code](pointed.lines),
					lines: pointed.lines
				},
				{ status: 422 }
			);
		}
		const { points } = pointed;

		const nowStr = new Date().toISOString();
		let updated: PublicDonationDoc = {
			...donation,
			items: outcome.items.map((item, index) => {
				const point = points.get(index);
				return point === undefined ? item : { ...item, drop_off_point_id: point };
			}),
			status: outcome.status,
			...(outcome.reject_reason !== undefined
				? { reject_reason: outcome.reject_reason, reject_reason_code: outcome.reject_reason_code }
				: {}),
			...(lineReview ? { schema_v: Math.max(donation.schema_v ?? 0, DONATION_SCHEMA_V) } : {}),
			updated_at: nowStr
		};
		// CR-206 FR-MP-23 — refusing the last line no point recorded leaves nothing to receive:
		// close the booking here, or it waits for its expiry with no "ปิดใบ" to press.
		if (outcome.status !== 'rejected' && hasPointReceipts(updated) && allLinesRecorded(updated)) {
			const closed = closeDonationByPoints(updated, {
				closedBy: caller.name,
				closedReason: 'all_points',
				now: nowStr
			});
			if (closed.status !== 'rejected' || canTransitionDonation(outcome.status, 'rejected')) {
				updated = { ...updated, ...closed };
			}
		}
		const closedReason = updated.received_summary?.closed_reason ?? null;
		const ref = donation.booking_ref ?? donation._id;

		const ctx = { shelterCode: donation.shelter_code, createdBy: caller.name };
		const audit: AuditEntry = buildAuditEntry({
			module: 'donation',
			actor: ctx.createdBy,
			shelterCode: ctx.shelterCode,
			action: 'manual_adjust',
			entityType: 'donation',
			entityId: donation._id,
			reason: closedReason
				? `ประเมินรายการสุดท้ายแล้ว ปิดใบที่รับทีละจุด (${ref})`
				: updated.status === 'rejected'
					? `ปฏิเสธทุกรายการที่รอประเมิน (${ref})`
					: `อนุมัติคำขอบริจาคเข้าสู่การตรวจรับ (${ref})`,
			context: {
				booking_ref: donation.booking_ref ?? null,
				approved_by: caller.name,
				memo: memo ?? null,
				status: updated.status,
				...(closedReason ? { closed_reason: closedReason } : {}),
				...(lineReview
					? {
							lines: (lines ?? []).map(({ index, decision, reason_code }) => ({
								index,
								decision,
								reason_code: reason_code ?? null,
								drop_off_point_id: points.get(index) ?? null
							}))
						}
					: {})
			}
		});

		const appendRes = await adminRaw(`/${dbName}/_bulk_docs`, 'POST', { docs: [audit] });
		if (appendRes.status >= 400) {
			throw new Error(`Failed to write audit trail: ${JSON.stringify(appendRes.data)}`);
		}

		const saveRes = await adminRaw(`/${dbName}/${donation._id}`, 'PUT', updated);
		if (saveRes.status === 409) {
			return json(
				{
					success: false,
					error_code: 'DONATION_CONFLICT',
					error: 'Donation was updated by another process. Please search again and retry.'
				},
				{ status: 409 }
			);
		}
		if (saveRes.status >= 400) {
			throw new Error(`Failed to update donation to CouchDB: ${JSON.stringify(saveRes.data)}`);
		}

		return json({
			success: true,
			donation: { booking_ref: updated.booking_ref, status: updated.status }
		});
	} catch (e) {
		return routeErrorResponse(e);
	}
};
