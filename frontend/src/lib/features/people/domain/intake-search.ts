/**
 * Station 1 search-first intake helpers (#251).
 * Pure classification for federated local Couch + Central Pool results.
 */

import type { StayStatus } from './people';
import { isAnonymousId, isAwaitingReportIn, peopleLabelsByLanguage } from './people';
import type { LanguageCode } from '$lib/utils/language';

/** CTA when a local shelter hit still awaits report-in. */
export const REPORT_IN_CTA_LABEL = 'รับรายงานตัว (Report-in)';

/** Prominent not-found / walk-in CTA (#251 AC). */
export const NEW_REGISTRATION_CTA_LABEL = '+ ลงทะเบียนใหม่';

/** Quick-search placeholder: National ID / Passport / Name / Phone. */
export const INTAKE_SEARCH_PLACEHOLDER =
	'เลขบัตรประชาชน / หนังสือเดินทาง / ชื่อ-นามสกุล / เบอร์โทร';

/** Override confirm when staff insist the federated hit is a different person. */
export const OVERRIDE_NEW_REG_TITLE = 'ยืนยันลงทะเบียนใหม่?';
export const OVERRIDE_NEW_REG_BODY =
	'ระบบพบรายการที่ตรงกับการค้นหา หากเป็นคนละบุคคล กดยืนยันเพื่อลงทะเบียนใหม่';
/** Override confirm when central pool could not be verified. */
export const OVERRIDE_NEW_REG_POOL_ERROR_BODY =
	'ตรวจสอบคิวกลางไม่ครบ หากยืนยันว่าเป็นคนละบุคคล กดยืนยันเพื่อลงทะเบียนใหม่';
export const OVERRIDE_NEW_REG_CONFIRM = 'ยืนยันลงทะเบียนใหม่';
export const OVERRIDE_NEW_REG_CANCEL = 'ยกเลิก';

/** Minimal pool-error copy — cannot verify central queue. */
export const POOL_VERIFY_ERROR_COPY = 'ตรวจสอบคิวกลางไม่ได้ — ลองอีกครั้ง';

/** Hint when hits lock new-reg (before override). */
export const NEW_REG_LOCKED_HINT = 'พบรายการที่ตรงกัน — ใช้รายการด้านบน หรือยืนยันว่าเป็นคนละบุคคล';

/** Hint when pool error locks new-reg (before override). */
export const NEW_REG_POOL_ERROR_LOCKED_HINT =
	'ยังตรวจคิวกลางไม่ครบ — ลองอีกครั้ง หรือยืนยันเพื่อลงทะเบียนใหม่';

/** Trigger that opens the override confirm dialog. */
export const NEW_REG_OVERRIDE_TRIGGER_LABEL = 'ไม่ใช่คนนี้ — ลงทะเบียนใหม่';

/** Non-claim roles see pool rows without a claim button. */
export const POOL_CLAIM_FORBIDDEN_HINT = 'ต้องมีสิทธิ์รับเข้าศูนย์เพื่อ claim';

/** Every Station 1 search-first copy string, keyed for a language toggle. */
export type IntakeSearchCopy = {
	reportInCta: string;
	newRegistrationCta: string;
	searchPlaceholder: string;
	overrideTitle: string;
	overrideBody: string;
	overridePoolErrorBody: string;
	overrideConfirm: string;
	overrideCancel: string;
	poolVerifyError: string;
	newRegLockedHint: string;
	newRegPoolErrorLockedHint: string;
	newRegOverrideTrigger: string;
	poolClaimForbiddenHint: string;
};

/** English mirror of the Thai constants above — those stay the source of truth. */
export const intakeSearchCopyByLanguage: Record<LanguageCode, IntakeSearchCopy> = {
	th: {
		reportInCta: REPORT_IN_CTA_LABEL,
		newRegistrationCta: NEW_REGISTRATION_CTA_LABEL,
		searchPlaceholder: INTAKE_SEARCH_PLACEHOLDER,
		overrideTitle: OVERRIDE_NEW_REG_TITLE,
		overrideBody: OVERRIDE_NEW_REG_BODY,
		overridePoolErrorBody: OVERRIDE_NEW_REG_POOL_ERROR_BODY,
		overrideConfirm: OVERRIDE_NEW_REG_CONFIRM,
		overrideCancel: OVERRIDE_NEW_REG_CANCEL,
		poolVerifyError: POOL_VERIFY_ERROR_COPY,
		newRegLockedHint: NEW_REG_LOCKED_HINT,
		newRegPoolErrorLockedHint: NEW_REG_POOL_ERROR_LOCKED_HINT,
		newRegOverrideTrigger: NEW_REG_OVERRIDE_TRIGGER_LABEL,
		poolClaimForbiddenHint: POOL_CLAIM_FORBIDDEN_HINT
	},
	en: {
		reportInCta: 'Report in',
		newRegistrationCta: '+ New registration',
		searchPlaceholder: 'National ID / passport / name / phone',
		overrideTitle: 'Confirm new registration?',
		overrideBody:
			'A record matching this search was found. If this is a different person, confirm to register them as new.',
		overridePoolErrorBody:
			'The central queue could not be fully checked. If you are sure this is a different person, confirm to register them as new.',
		overrideConfirm: 'Confirm new registration',
		overrideCancel: 'Cancel',
		poolVerifyError: 'Could not check the central queue — try again',
		newRegLockedHint:
			'A matching record was found — use the one above, or confirm this is a different person',
		newRegPoolErrorLockedHint:
			'The central queue check is incomplete — try again, or confirm to register as new',
		newRegOverrideTrigger: 'Not this person — register new',
		poolClaimForbiddenHint: 'Intake permission is required to claim'
	}
};

export type ShelterHitAction = 'report_in' | 'show_status';

/** Station 1 new-registration CTA after federated search (#251 grill). */
export type NewRegistrationCtaKind = 'hidden' | 'prominent' | 'outlined_override';

/**
 * Local shelter hit → desk action.
 * `pre_registered` / `reserved` / `kiosk_registered` opens Report-in; every other stay status is shown to block duplicates.
 */
export function resolveShelterHitAction(status: StayStatus): ShelterHitAction {
	return isAwaitingReportIn(status) ? 'report_in' : 'show_status';
}

/** Label (Thai by default) for the stay status shown on already-registered hits. */
export function shelterHitStatusLabel(status: StayStatus, language: LanguageCode = 'th'): string {
	return peopleLabelsByLanguage[language].stayStatus[status] ?? status;
}

/** Minimal shape needed to derive a duplicate-check search string from a member card. */
export interface DuplicateCheckMember {
	first_name?: string | null;
	last_name?: string | null;
	phone?: string | null;
	person_id?: { number?: string | null } | null;
}

/**
 * Derive the single best search string to federated-search before a walk-in
 * `/new` submit (#251 hard anti-dupe — must also gate the actual write, not
 * just the Station 1 search-first UI). Mirrors what staff would type into
 * the Station 1 search box: identity document number > phone > full name.
 */
export function deriveDuplicateCheckQuery(member: DuplicateCheckMember): string | null {
	const idNumber = member.person_id?.number?.trim();
	// A system-minted `ANON-{ulid}` is unique by construction — it can never hit
	// an existing person, so fall through to phone / name instead.
	if (idNumber && !isAnonymousId(idNumber)) return idNumber;
	const phone = member.phone?.trim();
	if (phone) return phone;
	const name = `${member.first_name ?? ''} ${member.last_name ?? ''}`.trim();
	return name || null;
}

/** One de-duplicated search string and the member cards (0-based) it came from. */
export interface DuplicateCheckQuery {
	query: string;
	memberIndexes: number[];
}

/**
 * Duplicate-check queries for **every** member card of a walk-in submit, not
 * just members[0] — companions can already be registered too. Identical
 * queries (shared family phone) are searched once and keep all their indexes.
 */
export function deriveDuplicateCheckQueries(
	members: readonly DuplicateCheckMember[]
): DuplicateCheckQuery[] {
	const byQuery = new Map<string, number[]>();
	members.forEach((member, index) => {
		const query = deriveDuplicateCheckQuery(member);
		if (!query) return;
		const indexes = byQuery.get(query);
		if (indexes) indexes.push(index);
		else byQuery.set(query, [index]);
	});
	return [...byQuery].map(([query, memberIndexes]) => ({ query, memberIndexes }));
}

/** Stable key for a query set — the sticky override applies to this exact set only. */
export function duplicateCheckKey(queries: readonly DuplicateCheckQuery[]): string {
	return queries
		.map((q) => q.query)
		.sort()
		.join('\u0000');
}

/** True when at least one plane still has hits (hard anti-dupe predicate). */
export function hasFederatedIntakeHits(
	localHitCount: number,
	centralPoolHitCount: number
): boolean {
	return localHitCount > 0 || centralPoolHitCount > 0;
}

/**
 * Hard anti-dupe lock for page header + card new-reg.
 * Locked when search finished with federated hits **or** pool-error path,
 * until sticky override is confirmed for the current query.
 */
export function isIntakeNewRegistrationLocked(args: {
	hasSearched: boolean;
	poolError: boolean;
	hasFederatedHits: boolean;
	overrideConfirmed: boolean;
}): boolean {
	if (!args.hasSearched) return false;
	if (args.overrideConfirmed) return false;
	return args.hasFederatedHits || args.poolError;
}

/**
 * Hard anti-dupe gate for `[ + ลงทะเบียนใหม่ ]`.
 * - Zero hits, no pool error → prominent not-found CTA
 * - Federated hits or pool error → hidden until sticky override, then outlined/warned
 * - Override stays available under pool error (central queue may be unverified)
 */
export function resolveNewRegistrationCta(args: {
	hasSearched: boolean;
	poolError: boolean;
	hasFederatedHits: boolean;
	overrideConfirmed: boolean;
}): NewRegistrationCtaKind {
	if (!args.hasSearched) return 'hidden';
	if (args.overrideConfirmed && (args.hasFederatedHits || args.poolError)) {
		return 'outlined_override';
	}
	if (args.poolError) return 'hidden';
	if (!args.hasFederatedHits) return 'prominent';
	return 'hidden';
}
