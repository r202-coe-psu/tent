/**
 * Volunteer Access Portal domain — types + validation, no I/O.
 *
 * Field shapes follow CR-092 §1.1 (`job`, `job_application`) and the FastAPI contract
 * in `$lib/api/openapi.d.ts`. Kept hand-written rather than re-exported from the
 * generated types so the rules live somewhere a test can reach without a server.
 */
import { z } from 'zod';
import type { LanguageCode } from '$lib/utils/language';
import { isValidThaiNationalId } from '$lib/utils/thai-id';
import { volunteerMobileSchema } from '$lib/utils/volunteer-phone';
// Deep import: the volunteers barrel re-exports UI that imports this domain (cycle).
import { openShifts } from '$lib/features/volunteers/domain/shift-closing';

/** CR-092 §4 ticket statuses. `rejected` is deliberately absent — see the module notes. */
export const TICKET_STATUSES = ['confirmed', 'pending_review', 'cancelled'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

/** CR-092 §4 — the shift lifecycle the portal renders. */
export const SHIFT_STATUSES = [
	'assigned',
	'standby',
	'checked_in',
	'completed',
	'no_show',
	'cancelled'
] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const DISPATCH_STATUSES = ['dispatched', 'accepted', 'declined'] as const;
export type DispatchStatus = (typeof DISPATCH_STATUSES)[number];

export type JobShiftTemplate = {
	shift_name: string;
	start_time: string;
	end_time: string;
	days: string[];
};

export type PublicJob = {
	job_id: string;
	shelter_code: string;
	shelter_name: string;
	title: string;
	description: string;
	tier: string;
	skills_required: string[];
	shift_template: JobShiftTemplate;
	/** Empty only for legacy projections during the compatibility rollout. */
	shifts?: PublicJobShift[];
	quota: number;
	slots_confirmed: number;
	slots_remaining: number;
	applicants_count?: number;
	status: string;
	requires_review: boolean;
	/** Staff flagged the job as needing people urgently; absent from older projections. */
	is_urgent?: boolean;
};

export type PublicJobShift = {
	shift_id: string;
	date: string;
	end_date: string | null;
	start_time: string;
	end_time: string;
	station: string | null;
	quota: number;
	slots_confirmed: number;
	slots_remaining: number;
	applicants_count?: number;
};

export type TicketShift = {
	shift_id?: string | null;
	date: string;
	start_time: string;
	end_time: string;
	station: string | null;
};

export type VolunteerTicket = {
	token: string;
	/**
	 * False when the pass was reached through a phone lookup rather than the applicant's
	 * own ticket link. Reading is fine; cancelling is not, because a phone number is
	 * guessable and a withdrawn shift cannot be taken back. The API enforces this too —
	 * hiding the button is the courtesy, not the control.
	 */
	can_cancel: boolean;
	/** The application this pass shows; sent back on cancel so a stale pass cannot cancel another one. */
	application_id?: string;
	status: TicketStatus | string;
	job_id: string;
	shift_id?: string | null;
	job_title: string;
	shelter_code: string;
	shelter_name: string;
	applicant_name: string;
	phone_masked: string;
	skills: string[];
	selected_shift: TicketShift;
	applied_at: string;
	qr_payload: string;
};

/**
 * One shift on ตารางทำงานอาสาสมัคร (CR-092 หน้าจอ 6).
 *
 * Sourced from `shift_assignment`, not from an application: this is what the volunteer
 * is rostered to turn up for, and it carries the duty window the Time-Bound access
 * guard reads and the check-in stamps the tablet station writes.
 */
export type ScheduleShift = {
	assignment_id: string;
	job_id: string;
	shift_id?: string | null;
	job_title: string;
	shelter_code: string;
	shelter_name: string;
	date: string;
	shift: string;
	station: string;
	start_ts: string | null;
	end_ts: string | null;
	check_in_at: string | null;
	check_out_at: string | null;
	status: ShiftStatus | string;
	/** `dispatched` is an offer awaiting the volunteer's answer — CR-092 FR-VOL-06. */
	dispatch_status: DispatchStatus | string | null;
};

export type TicketSummary = {
	job_id: string;
	/** The name on the application, so the portal can greet the right person. */
	applicant_name: string;
	status: TicketStatus | string;
	job_title: string;
	shelter_code: string;
	shift_date: string;
	end_date?: string | null;
	shift_id?: string | null;
	start_time?: string;
	end_time?: string;
};

/** Volunteer mobile (10 digits, #951), tolerant of the separators people actually type. */
const phoneField = z.string().trim().min(1, 'กรุณากรอกเบอร์โทรศัพท์').pipe(volunteerMobileSchema);

/**
 * Optional on purpose. CR-092 lists the 13-digit ID as a main field, but a volunteer
 * holding a passport or a pink card has none, and turning them away at the form is a
 * worse outcome than a profile that dedupes on phone alone. The checksum is the
 * standard Thai mod-11 so a typo is caught here rather than at the shelter gate.
 */
const nationalIdField = z
	.string()
	.trim()
	.transform((value) => value.replace(/[\s-]/g, ''))
	.refine((value) => value === '' || isValidThaiNationalId(value), 'เลขประจำตัวประชาชนไม่ถูกต้อง')
	.optional();

// Shared with registration (CR-148) — re-exported for existing volunteer-portal callers.
export { isValidThaiNationalId };

/** How many shifts one application request may carry — a month of daily shifts (#716). */
export const MAX_SHIFTS_PER_APPLICATION = 31;

/** One shift picked on the apply form, identified the same way a single-shift request is. */
export const applyShiftSchema = z.object({
	shift_id: z.string().trim().min(1).optional(),
	shift_date: z
		.string()
		.trim()
		.regex(/^\d{4}-\d{2}-\d{2}$/, 'รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)')
		.optional(),
	start_time: z.string().trim().optional(),
	end_time: z.string().trim().optional()
});

export type ApplyShift = z.infer<typeof applyShiftSchema>;

export const volunteerApplySchema = z.object({
	/** Used by the direct CouchDB writer to select the job's shelter database. */
	shelter_code: z.string().trim().min(1).optional(),
	first_name: z.string().trim().min(1, 'กรุณากรอกชื่อ').max(100),
	last_name: z.string().trim().min(1, 'กรุณากรอกนามสกุล').max(100),
	phone: phoneField,
	national_id: nationalIdField,
	email: z.union([z.literal(''), z.email('อีเมลไม่ถูกต้อง')]).optional(),
	occupation: z.string().trim().max(100, 'อาชีพต้องไม่เกิน 100 ตัวอักษร').optional(),
	skills: z.array(z.string().trim().min(1)).default([]),
	shift_id: z.string().trim().min(1, 'กรุณาเลือกกะ').optional(),
	shift_date: z.string().trim().optional(),
	/**
	 * Several shifts of the same job in one request (#716). Each one becomes its own
	 * `job_application`, exactly as if it had been sent alone; `shift_id` / `shift_date`
	 * above stay for clients that still send a single shift.
	 */
	shifts: z
		.array(applyShiftSchema)
		.min(1, 'กรุณาเลือกกะ')
		.max(MAX_SHIFTS_PER_APPLICATION, `เลือกได้ไม่เกิน ${MAX_SHIFTS_PER_APPLICATION} กะต่อครั้ง`)
		.optional(),
	station: z.string().trim().optional(),
	/**
	 * reCAPTCHA v3 token (FR-VOL-13.4). Optional in the schema because the BFF decides
	 * whether a token is required — a developer with no Google keys must still be able to
	 * run the flow, while production fails closed. Never forwarded upstream.
	 */
	captchaToken: z.string().optional()
});

export type VolunteerApplyInput = z.infer<typeof volunteerApplySchema>;

/**
 * What the public board may narrow by on the server. Kept to what FastAPI's
 * `GET /public/v1/jobs` actually accepts — everything else the board offers (free-text
 * search, "ใกล้เต็ม", controlled-skill) is decided client-side from the projected quota,
 * because there is no server-side index for it.
 */
export type PublicJobFilter = {
	shelter_code?: string;
	skill?: string;
};

/**
 * A card can be applied to only while the projection still shows a free seat and a shift
 * that has not ended (#972).
 */
export function isJobApplicable(job: PublicJob, now: Date = new Date()): boolean {
	if (job.status === 'closed' || job.status === 'cancelled') return false;
	const shifts = job.shifts ?? [];
	// With shift rows only the shifts that have not ended count; the job-level counter also
	// includes ended ones. Without rows (an older projection) it is all there is (FR-6).
	if (shifts.length === 0) return job.slots_remaining > 0;
	return openShifts(shifts, now).some((shift) => (shift.slots_remaining ?? 0) > 0);
}

export const ticketFindSchema = z.object({ phone: phoneField });
export type TicketFindInput = z.infer<typeof ticketFindSchema>;

/**
 * How the portal identifies the signed-in volunteer on every request.
 *
 * Exactly one of the two, mirroring the API. Both are sign-in routes for someone with
 * no account (CR-092 หน้าจอ 6): the phone they applied with, or the ticket token behind
 * the QR on their pass — which is why scanning that QR signs in rather than merely
 * re-opening the pass.
 */
export type PortalCredential =
	| { phone: string; token?: undefined; portal_id?: string }
	| { token: string; phone?: undefined; portal_id?: string };

/**
 * Validates whichever credential a portal request carries — the BFF's gate before
 * anything reaches FastAPI, which refuses "neither" and "both" the same way.
 *
 * The phone goes through the same normalisation the apply form uses, so a number typed
 * with dashes here hashes to the one stored at sign-up.
 */
export const portalCredentialSchema = z.union([
	z.object({ phone: phoneField, portal_id: z.string().trim().min(1).max(120).optional() }),
	z.object({
		token: z.string().trim().min(6).max(200),
		portal_id: z.string().trim().min(1).max(120).optional()
	})
]);

/**
 * One selectable skill, as Master Data defines it (`volunteer_skills`).
 *
 * The public form reads the same list the back office edits, so a skill added on the
 * settings screen appears here without a deploy — which is the point of FR-VOL-08.5
 * moving this off the hard-coded constant it used to live in.
 */
export type VolunteerSkillOption = {
	code: string;
	/** Single display label — Thai first; kept for callers that do not switch language. */
	label: string;
	label_th: string;
	label_en: string;
	category: string;
	description: string;
	is_default: boolean;
};

/**
 * The volunteer's own profile, merged across every shelter they hold one at.
 *
 * `volunteer` is a per-shelter document, so someone who has helped at two centres has
 * two of them; the API merges them into this one shape. Everything except `skills` is
 * read-only here — the rest is either identity the shelter recorded or a decision only
 * staff may make (`identity_verified`, `volunteer_code`, `personnel_type`).
 */
export type VolunteerProfile = {
	first_name: string;
	last_name: string;
	nickname: string | null;
	phone_masked: string;
	email: string | null;
	occupation: string | null;
	volunteer_code: string;
	skills: string[];
	organization: string | null;
	identity_verified: boolean;
	personnel_type: string;
	shelter_codes: string[];
	/** Opaque public reference used in `/volunteers/portal/volunteer/{portal_id}`. */
	portal_id: string;
};

/**
 * What a volunteer may change about themselves — skills only, for now.
 *
 * Deliberately a separate schema from the profile it edits: a request body that cannot
 * express `identity_verified` or `status` cannot be forged into changing them, whatever
 * the caller sends. Capped at the same 30 the API caps at so an oversized list is
 * refused before it costs a round trip.
 */
export const volunteerProfileUpdateSchema = z.object({
	skills: z.array(z.string().trim().min(1)).max(30, 'เลือกทักษะได้สูงสุด 30 รายการ').default([])
});
export type VolunteerProfileUpdateInput = z.infer<typeof volunteerProfileUpdateSchema>;

/**
 * Where a just-made booking leaves its tracking token for the portal to pick up.
 *
 * `sessionStorage`, not the URL: the token is a bearer credential for that person's
 * PII, and a query string would put it in history, in any referrer, and in whatever the
 * browser syncs. Read once and cleared — it is a one-hop handoff between two screens of
 * the same tab, not a stored session.
 */
export const PORTAL_TOKEN_HANDOFF_KEY = 'volunteer-portal-handoff-token';

/** Short-lived browser handoff between the public login screen and dashboard route. */
export const PORTAL_SESSION_KEY = 'volunteer-portal-session';

/**
 * How long a token-based portal session is trusted before it must sign in again.
 *
 */
export const PORTAL_TOKEN_SESSION_TTL_MS = 30 * 60 * 1000;

/**
 * What actually lands in `sessionStorage` for a portal session — the credential plus,
 * for a token sign-in only, when it stops being trusted. See
 * `PORTAL_TOKEN_SESSION_TTL_MS`.
 */
export type StoredPortalSession = PortalCredential & { expires_at?: number };

/** Attach the 30-minute clock to a token sign-in before it is persisted; pass a phone
 * credential through unchanged. */
export function buildStoredPortalSession(
	credential: PortalCredential,
	now: number = Date.now()
): StoredPortalSession {
	return credential.token
		? { ...credential, expires_at: now + PORTAL_TOKEN_SESSION_TTL_MS }
		: credential;
}

/**
 * `localStorage` key for an opt-in "จดจำเครื่องนี้" sign-in (#625, CR-127 note).
 *
 * The `TKT-VOL-` token is a permanent bearer credential, so remembering it lets anyone
 * using this browser in the next week open that volunteer's portal. It is therefore
 * opt-in (unticked by default), token sign-ins only, bounded by
 * `PORTAL_REMEMBER_TTL_MS`, and dropped on sign-out or when the server no longer
 * recognises the token.
 */
export const PORTAL_REMEMBER_KEY = 'volunteer-portal-remembered';

/** How long a remembered device keeps signing in on its own — fixed from when it was ticked. */
export const PORTAL_REMEMBER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** What lands in `localStorage` for a remembered device. */
export type RememberedPortalCredential = {
	token: string;
	portal_id: string;
	remembered_until: number;
};

/**
 * The record to remember for a sign-in, or `null` when it may not be remembered — only
 * a ticket token is (a phone sign-in is cheap to repeat and not a secret worth keeping).
 */
export function buildRememberedPortalCredential(
	credential: PortalCredential & { portal_id: string },
	now: number = Date.now()
): RememberedPortalCredential | null {
	const token = credential.token ? normalizeTicketToken(credential.token) : null;
	if (!token) return null;
	return {
		token,
		portal_id: credential.portal_id,
		remembered_until: now + PORTAL_REMEMBER_TTL_MS
	};
}

/**
 * Read a remembered device back out of `localStorage` (the parsed JSON). `null` when it
 * is missing, malformed, expired, or claims to last longer than a remembered device
 * ever may — the caller then forgets it and shows the sign-in screen.
 */
export function readRememberedPortalCredential(
	raw: unknown,
	now: number = Date.now()
): (PortalCredential & { token: string; portal_id: string }) | null {
	if (!raw || typeof raw !== 'object') return null;
	const until = (raw as { remembered_until?: unknown }).remembered_until;
	if (typeof until !== 'number' || now > until || until - now > PORTAL_REMEMBER_TTL_MS) {
		return null;
	}
	const parsed = portalCredentialSchema.safeParse(raw);
	if (!parsed.success || !('token' in parsed.data) || !parsed.data.portal_id) return null;
	const token = normalizeTicketToken(parsed.data.token);
	return token ? { token, portal_id: parsed.data.portal_id } : null;
}

/**
 * Whether a record just read back out of `sessionStorage` has aged past its clock.
 *
 * `raw` is the untyped, parsed JSON — not the schema-validated credential — because
 * `portalCredentialSchema` strips `expires_at` as an unrecognised field. A phone session
 * never carries the field and so is never considered expired here.
 */
export function isStoredPortalSessionExpired(raw: unknown, now: number = Date.now()): boolean {
	if (!raw || typeof raw !== 'object') return false;
	const expiresAt = (raw as { expires_at?: unknown }).expires_at;
	return typeof expiresAt === 'number' && now > expiresAt;
}

const TRACKING_TOKEN_PREFIX = 'TKT-VOL-';
/**
 * A role card can be rebuilt from the volunteer document's hash without recovering the
 * original plaintext token.  This is deliberately an opaque bearer payload: the staff
 * checker compares the embedded hash directly with `volunteer.tracking_token_hash`.
 */
export const TRACKING_TOKEN_HASH_PREFIX = 'TKT-VOL-HASH-';

/** Random bytes in a minted tracking token — 128 bits, so it cannot be guessed. */
export const TRACKING_TOKEN_RANDOM_BYTES = 16;

/**
 * Turn CSPRNG output into a tracking token: the prefix plus the bytes as uppercase hex.
 * The one place the minted format is written down — every mint site passes its own
 * random bytes here (`randomBytes` on the server, `crypto.getRandomValues` in the
 * browser), and {@link isMintedTicketToken} checks against the same constants, so the
 * two can never drift apart.
 */
export function formatMintedTicketToken(bytes: Uint8Array): string {
	if (bytes.length !== TRACKING_TOKEN_RANDOM_BYTES) {
		throw new RangeError(`expected ${TRACKING_TOKEN_RANDOM_BYTES} random bytes`);
	}
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
	return `${TRACKING_TOKEN_PREFIX}${hex.toUpperCase()}`;
}

const MINTED_TOKEN_RE = new RegExp(
	`^${TRACKING_TOKEN_PREFIX}[0-9A-F]{${TRACKING_TOKEN_RANDOM_BYTES * 2}}$`,
	'i'
);

/**
 * True only for a full, freshly minted `TKT-VOL-` token — 128 random bits, so it cannot
 * be guessed. Lookups with one may use the looser token rate limit; anything else
 * (a phone number, a short or legacy code) keeps the strict lookup limit, because those
 * can be enumerated (#625).
 */
export function isMintedTicketToken(credential: unknown): boolean {
	if (!credential || typeof credential !== 'object') return false;
	const token = (credential as { token?: unknown }).token;
	return typeof token === 'string' && MINTED_TOKEN_RE.test(token.trim());
}

/**
 * Clean up a code that was typed, pasted or scanned, or `null` if it is not a tracking
 * token. A tracking token is uppercase hex and people type it off a printed pass in
 * whatever case they like, so the prefix is matched case-insensitively and the whole
 * thing is normalised to uppercase.
 */
export function normalizeTicketToken(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	if (trimmed.toUpperCase().startsWith(TRACKING_TOKEN_PREFIX)) {
		return trimmed.toUpperCase();
	}
	return null;
}

/** Return the stored volunteer hash when a role-card payload carries one directly. */
export function trackingTokenHashFromPayload(raw: string): string | null {
	const normalized = raw.trim().toUpperCase();
	if (!normalized.startsWith(TRACKING_TOKEN_HASH_PREFIX)) return null;
	const hash = normalized.slice(TRACKING_TOKEN_HASH_PREFIX.length);
	return /^[0-9A-F]{64}$/.test(hash) ? hash.toLowerCase() : null;
}

/** A QR on a pass encodes its URL, so a scan hands us a link, not a bare token. */
export function ticketTokenFromScan(scanned: string): string | null {
	const direct = normalizeTicketToken(scanned);
	if (direct) return direct;
	const fromUrl = scanned.trim().split(/[?#]/)[0]?.split('/').filter(Boolean).pop();
	return fromUrl ? normalizeTicketToken(fromUrl) : null;
}

export function ticketStatusLabel(status: string, lang: LanguageCode = 'th'): string {
	if (lang === 'en') {
		switch (status) {
			case 'confirmed':
				return 'Confirmed';
			case 'pending_review':
				return 'Pending Review';
			case 'cancelled':
				return 'Cancelled';
			default:
				return status;
		}
	}
	switch (status) {
		case 'confirmed':
			return 'ยืนยันแล้ว';
		case 'pending_review':
			return 'รอการพิจารณา';
		case 'cancelled':
			return 'ยกเลิกแล้ว';
		default:
			return status;
	}
}

export function shiftStatusLabel(status: string, lang: LanguageCode = 'th'): string {
	if (lang === 'en') {
		switch (status) {
			case 'assigned':
				return 'Assigned';
			case 'standby':
				return 'Standby';
			case 'checked_in':
				return 'On duty';
			case 'completed':
			case 'done':
				return 'Checked out';
			case 'no_show':
				return 'No-show';
			case 'cancelled':
				return 'Cancelled';
			default:
				return status;
		}
	}
	switch (status) {
		case 'assigned':
			return 'ได้รับมอบหมาย';
		case 'standby':
			return 'รอเข้ากะ';
		case 'checked_in':
			return 'กำลังปฏิบัติหน้าที่';
		case 'completed':
		case 'done':
			return 'เช็คเอาต์แล้ว';
		case 'no_show':
			return 'ไม่มาปฏิบัติงาน';
		case 'cancelled':
			return 'ยกเลิกแล้ว';
		default:
			return status;
	}
}

/**
 * Whether this shift is still ahead of the volunteer.
 *
 * Falls back to the date when no duty window was set, and treats an entry with neither
 * as upcoming: a shift with no time on it is one the volunteer should still be shown,
 * not one quietly filed under history.
 */
export function isUpcomingShift(shift: ScheduleShift, now: Date = new Date()): boolean {
	const end = shift.end_ts ?? (shift.date ? `${shift.date}T23:59:59Z` : null);
	if (!end) return true;
	const parsed = new Date(end);
	return Number.isNaN(parsed.getTime()) ? true : parsed.getTime() >= now.getTime();
}

/** The offer is live only while it is still awaiting an answer (CR-092 FR-VOL-06). */
export function needsDispatchResponse(shift: ScheduleShift): boolean {
	return shift.dispatch_status === 'dispatched' && shift.status !== 'cancelled';
}

/**
 * The code a shelter manager reads out when offering a shift.
 *
 * Six characters from an alphabet with the look-alikes removed, shown as `4K7-2M9`.
 * Accepted however it was heard and typed: any case, with or without the dash, and
 * with the spaces someone writing it down mid-call tends to add.
 */
export const responseCodeSchema = z
	.string()
	.trim()
	.min(1, 'กรุณากรอกรหัสที่เจ้าหน้าที่แจ้ง')
	.transform((value) => value.replace(/[\s-]/g, '').toUpperCase())
	// Exactly the alphabet the server mints from: no I, L, O, U, 0 or 1. Written out as
	// two ranges around K–N rather than J-N, which would let the L back in.
	.refine((value) => /^[2-9A-HJKMNP-TV-Z]{6}$/.test(value), 'รหัสไม่ถูกต้อง');

export const dispatchRespondSchema = z.object({
	assignment_id: z.string().min(1),
	code: responseCodeSchema,
	action: z.enum(['accepted', 'declined'])
});

export type DispatchRespondInput = z.infer<typeof dispatchRespondSchema>;

/**
 * Where a volunteer stands on staff-system access in one shelter (CR-221 FR-26): `none` = no
 * linked account, or an account the public answer must not tell apart from it (a suspended
 * account: phone-only callers must not learn that, Amendment A2); `lapsed` = account with
 * nothing left in this shelter; `active`.
 */
export type PortalAccessStatusCode = 'none' | 'lapsed' | 'active';

/**
 * One shelter's row of the portal's "สิทธิ์ใช้งานระบบ" card. Exactly these keys and no more
 * (CR-221 FR-28): the portal opens with a phone number, so nothing that names the account
 * (username, email, issuer) may ever be added here.
 */
export type PortalAccessStatus = {
	shelter_code: string;
	shelter_name: string;
	status: PortalAccessStatusCode;
	/** Display label of the role shown; `null` unless `active`. */
	role_label: string | null;
	/**
	 * Every role held here now, permanent ones first (#1755); empty unless `active`. `role_label`
	 * and `expires_at` stay one of them, for clients that read only those.
	 */
	roles: { role_label: string; expires_at: string | null }[];
	/**
	 * `active`: ISO instant the grant ends (`null` for a permanent role). `lapsed`: when access
	 * here ended (`null` when unknown). `null` for `none`.
	 */
	expires_at: string | null;
};
