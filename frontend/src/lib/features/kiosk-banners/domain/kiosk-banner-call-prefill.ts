import { toBangkokLocalInput } from './kiosk-banner-datetime';
import { KIOSK_BANNER_TEMPLATE_LIMITS } from './kiosk-banner-template';

export const CALL_BANNER_INVITE = 'ขอเชิญผู้มีรายชื่อต่อไปนี้ติดต่อที่';
/** Prefilled in the dialog; staff can change it to wherever they meet people. */
export const CALL_BANNER_DEFAULT_POINT = 'จุดแจกอาหาร';
/** The heading is the invite plus the meeting point, so the point gets what the heading leaves. */
export const CALL_BANNER_POINT_MAX =
	KIOSK_BANNER_TEMPLATE_LIMITS.headingMax - CALL_BANNER_INVITE.length;
const NAME_SEPARATOR = ' • ';
// The banner runs for one Bangkok day, so its body opens with that day, e.g. "8 ธ.ค. 2569".
const BANNER_DAY = new Intl.DateTimeFormat('th-TH', {
	day: 'numeric',
	month: 'short',
	year: 'numeric',
	timeZone: 'Asia/Bangkok'
});

/** A person who can be listed on the banner; `name` is already display-ready (masked). */
export type CallBannerCandidate = { id: string; name: string };

export type CallBannerPrefill = {
	title: string;
	template: { heading: string; body: string };
	/** Asia/Bangkok `YYYY-MM-DDTHH:mm`, the value `KioskBannerForm` holds. */
	start_at: string;
	end_at: string;
};

export type CallBannerPrefillResult =
	| { ok: true; prefill: CallBannerPrefill }
	| { ok: false; reason: 'empty' }
	| { ok: false; reason: 'no_point' }
	| { ok: false; reason: 'too_long'; length: number };

/**
 * Prefill for the "people short of meals" announcement banner: a heading inviting the listed people
 * to `meetingPoint`, then the Asia/Bangkok day of `now` and the (display-ready) names, shown from
 * `now` until 23:59 of that day.
 */
export function buildCallBannerPrefill(
	names: readonly string[],
	now: Date,
	meetingPoint: string
): CallBannerPrefillResult {
	const usable = names.map((name) => name.trim()).filter((name) => name !== '');
	if (usable.length === 0) return { ok: false, reason: 'empty' };
	const point = meetingPoint.trim();
	if (point === '') return { ok: false, reason: 'no_point' };

	const body = `ประจำวันที่ ${BANNER_DAY.format(now)}\n${usable.join(NAME_SEPARATOR)}`;
	if (body.length > KIOSK_BANNER_TEMPLATE_LIMITS.bodyMax) {
		return { ok: false, reason: 'too_long', length: body.length };
	}

	const start = toBangkokLocalInput(now.toISOString());
	const heading = `${CALL_BANNER_INVITE}${point.slice(0, CALL_BANNER_POINT_MAX)}`;
	return {
		ok: true,
		prefill: {
			title: heading,
			template: { heading, body },
			start_at: start,
			end_at: `${start.slice(0, 10)}T23:59`
		}
	};
}
