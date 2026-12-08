import { toBangkokLocalInput } from './kiosk-banner-datetime';
import { KIOSK_BANNER_TEMPLATE_LIMITS } from './kiosk-banner-template';

export const CALL_BANNER_HEADING = 'ประกาศรายชื่อผู้ยังไม่ได้รับอาหาร';

const CALL_BANNER_INTRO = 'ขอเชิญผู้มีรายชื่อต่อไปนี้ติดต่อจุดแจกอาหาร';
const NAME_SEPARATOR = ' • ';
// The banner runs for one Bangkok day, so its heading names that day, e.g. "8 ธ.ค. 2569".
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
	| { ok: false; reason: 'too_long'; length: number };

/**
 * Prefill for the "people short of meals" announcement banner: template text listing the
 * (display-ready) names, headed with the Asia/Bangkok day of `now` and shown from `now` until 23:59
 * of that day.
 */
export function buildCallBannerPrefill(
	names: readonly string[],
	now: Date
): CallBannerPrefillResult {
	const usable = names.map((name) => name.trim()).filter((name) => name !== '');
	if (usable.length === 0) return { ok: false, reason: 'empty' };

	const body = `${CALL_BANNER_INTRO}\n${usable.join(NAME_SEPARATOR)}`;
	if (body.length > KIOSK_BANNER_TEMPLATE_LIMITS.bodyMax) {
		return { ok: false, reason: 'too_long', length: body.length };
	}

	const start = toBangkokLocalInput(now.toISOString());
	const heading = `${CALL_BANNER_HEADING} ประจำวันที่ ${BANNER_DAY.format(now)}`;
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
