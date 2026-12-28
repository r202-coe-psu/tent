/**
 * Pure helpers for Intake Pipeline queues (Station 1 next-queue labels + Station 3 tabs).
 * No I/O — unit-tested.
 */
import { isBookedStayStatus, type Evacuee, type Screening, type TriageLevel } from './people';
import { isInShelterStayStatus } from '$lib/features/shared';
import { parsePersonQr } from '$lib/utils/evacuee-qr';
import type { LanguageCode } from '$lib/utils/language';

export type NextQueueLabel = 'รอแพทย์' | 'รอโซน' | 'รอยืนยันถึงโซน' | 'พักแล้ว' | '—';

/**
 * English mirror of the `NextQueueLabel` values (the Thai strings are the union members, so they
 * are the keys here).
 */
export const nextQueueLabelsEn: Record<NextQueueLabel, string> = {
	รอแพทย์: 'Awaiting doctor',
	รอโซน: 'Awaiting zone',
	รอยืนยันถึงโซน: 'Awaiting arrival confirmation',
	พักแล้ว: 'Settled in',
	'—': '—'
};

/** Display text for a `nextQueueLabel` result — Thai passes through, English maps it. */
export function nextQueueLabelText(label: NextQueueLabel, language: LanguageCode = 'th'): string {
	return language === 'en' ? nextQueueLabelsEn[label] : label;
}

export type ZoningQueueTab = 'pending' | 'awaiting_confirm' | 'assigned';

export type ScreeningQueueTab = 'pending' | 'screened';

export type ZoningRecommendKind = 'quarantine' | 'vulnerable' | 'general';

/**
 * 「คิวถัดไป」 column for Station 1 registration desk.
 * Flag on: arriving without screening → รอแพทย์; arriving with screening (or any arriving when
 * flag off) → รอโซน (a stale zone on arriving is ignored); active + zone → รอยืนยันถึงโซน; room_confirmed /
 * temporary_leave (and other legacy zoned stays) → พักแล้ว.
 */
export function nextQueueLabel(
	evacuee: Evacuee,
	opts: { enableMedicalScreening: boolean; hasScreening: boolean }
): NextQueueLabel {
	const status = evacuee.current_stay?.status;
	const zone = evacuee.current_stay?.zone;
	const hasZone = zone != null && zone !== '';

	// Arriving wins over a stale zone left on legacy / hand-edited docs — still in the intake pipeline
	if (status === 'arriving') {
		if (opts.enableMedicalScreening && !opts.hasScreening) {
			return 'รอแพทย์';
		}
		return 'รอโซน';
	}

	if (status === 'active' && hasZone) {
		return 'รอยืนยันถึงโซน';
	}

	if (status === 'room_confirmed' || status === 'temporary_leave' || hasZone) {
		return 'พักแล้ว';
	}

	return '—';
}

const NOT_REPORTED_IN = new Set(['pre_registered', 'reserved', 'kiosk_registered', 'cancelled']);

/**
 * How many intake stations a person has passed, in order: เช็คอิน (1, reported in) → คัดกรอง
 * (2, medically screened) → ที่พัก (3, given a zone). The printed QR label ticks this many of its
 * checklist boxes. Arriving wins over a stale zone, as in {@link nextQueueLabel}; a zone counts as
 * all three even where the shelter skips medical screening.
 */
export function intakeStationsPassed(
	stay: { status?: string; zone?: string | null } | undefined,
	hasScreening: boolean
): 0 | 1 | 2 | 3 {
	const status = stay?.status;
	if (!status || NOT_REPORTED_IN.has(status)) return 0;
	const hasZone = stay.zone != null && stay.zone !== '';
	if (
		status !== 'arriving' &&
		(hasZone || status === 'room_confirmed' || status === 'temporary_leave')
	) {
		return 3;
	}
	return hasScreening ? 2 : 1;
}

/**
 * 「พักในศูนย์แล้ว」 on the Station 1 desk: checked in (active) or zone arrival confirmed.
 * Never includes arriving / pre_registered / reserved — those are still in the intake pipeline.
 */
export function isInShelterStatus(evacuee: Evacuee): boolean {
	return isInShelterStayStatus(evacuee.current_stay?.status);
}

/**
 * Station 2 queue tab classification.
 * - pending (รอตรวจ): arriving/pre_registered/reserved with no screening yet
 * - screened (ตรวจแล้ว): has screening and still in the intake pipeline (arriving/pre_registered/reserved)
 * - null: checked-in / left pipeline — cleared from medical waiting queues
 */
export function classifyScreeningQueueTab(
	evacuee: Evacuee,
	screenedEvacueeIds: Set<string>
): ScreeningQueueTab | null {
	const status = evacuee.current_stay?.status;
	if (status !== 'arriving' && !isBookedStayStatus(status)) {
		return null;
	}
	if (screenedEvacueeIds.has(evacuee._id)) {
		return 'screened';
	}
	return 'pending';
}

/**
 * Next person for the Station 2 「คนถัดไปในคิว」 button: first `arriving` person still waiting
 * for screening (queue order), skipping `excludeId`. Pre-registered people are not on site yet,
 * so they are never auto-opened.
 */
export function nextScreeningQueueEvacuee<T extends Evacuee>(
	evacuees: readonly T[],
	screenedEvacueeIds: Set<string>,
	excludeId?: string | null
): T | null {
	return (
		evacuees.find(
			(e) =>
				e._id !== excludeId &&
				e.current_stay?.status === 'arriving' &&
				classifyScreeningQueueTab(e, screenedEvacueeIds) === 'pending'
		) ?? null
	);
}

/**
 * Station 3 queue tab classification ("Cleared for Zoning" = pending).
 * - pending (รอจัด / พร้อมจัดโซน): arriving, zone null; when flag on also requires a screening doc
 * - awaiting_confirm (รอยืนยันถึงโซน): active with zone — Zone Arrival Confirmation pending
 * - assigned (จัดแล้ว / ยืนยันแล้ว): room_confirmed with zone only
 *   (temporary_leave keeps Present occupancy but is not Zone Arrival Confirmation)
 */
export function classifyZoningQueueTab(
	evacuee: Evacuee,
	opts: { enableMedicalScreening: boolean; hasScreening: boolean }
): ZoningQueueTab | null {
	const status = evacuee.current_stay?.status;
	const zone = evacuee.current_stay?.zone;
	const hasZone = zone != null && zone !== '';

	if (hasZone && status === 'active') {
		return 'awaiting_confirm';
	}

	if (hasZone && status === 'room_confirmed') {
		return 'assigned';
	}

	if (status === 'arriving' && !hasZone) {
		if (opts.enableMedicalScreening && !opts.hasScreening) {
			return null;
		}
		return 'pending';
	}

	return null;
}

/** People waiting at each intake station right now (CR-192 FR-STL-23); derived, never stored. */
export interface StationQueueCounts {
	/** Station 1 has no on-site queue status, so it reports the two not-yet-reported-in states. */
	station1: {
		/** Booked ahead and not yet arrived (`pre_registered` or `reserved`). */
		preRegistered: number;
		/** Registered at a kiosk and waiting for staff to confirm (legacy `kiosk_registered`). */
		kioskRegistered: number;
	};
	/** On site and waiting for medical screening; `null` when the shelter skips Station 2. */
	station2: number | null;
	/** On site, cleared for zoning and not yet zoned ({@link classifyZoningQueueTab} `pending`). */
	station3: number;
}

/**
 * Current queue per intake station from existing state only — no new field.
 * Station 2 counts only people already on site (`arriving`): a pre-registered person is not at
 * the desk yet, the same rule {@link nextScreeningQueueEvacuee} uses.
 */
export function countStationQueues(
	evacuees: readonly Evacuee[],
	screenedEvacueeIds: ReadonlySet<string>,
	opts: { enableMedicalScreening: boolean }
): StationQueueCounts {
	const station1 = { preRegistered: 0, kioskRegistered: 0 };
	let station2 = 0;
	let station3 = 0;
	for (const evacuee of evacuees) {
		const status = evacuee.current_stay?.status;
		if (isBookedStayStatus(status)) station1.preRegistered += 1;
		if (status === 'kiosk_registered') station1.kioskRegistered += 1;
		if (
			opts.enableMedicalScreening &&
			status === 'arriving' &&
			classifyScreeningQueueTab(evacuee, screenedEvacueeIds as Set<string>) === 'pending'
		) {
			station2 += 1;
		}
		if (
			classifyZoningQueueTab(evacuee, {
				enableMedicalScreening: opts.enableMedicalScreening,
				hasScreening: screenedEvacueeIds.has(evacuee._id)
			}) === 'pending'
		) {
			station3 += 1;
		}
	}
	return { station1, station2: opts.enableMedicalScreening ? station2 : null, station3 };
}

/** Each evacuee's latest screening (by `screened_at`, else `created_at`). */
export function latestScreeningByEvacuee<
	T extends Pick<Screening, 'evacuee_id' | 'screened_at' | 'created_at'>
>(screenings: readonly T[]): Map<string, T> {
	const latest = new Map<string, T>();
	for (const s of screenings) {
		const prev = latest.get(s.evacuee_id);
		const at = s.screened_at ?? s.created_at;
		if (!prev || at > (prev.screened_at ?? prev.created_at)) latest.set(s.evacuee_id, s);
	}
	return latest;
}

/**
 * Triage colour from each evacuee's latest screening.
 * An evacuee whose latest screening has no colour gets no entry — an older colour is never used.
 */
export function latestTriageByEvacuee(
	screenings: readonly Pick<
		Screening,
		'evacuee_id' | 'screened_at' | 'created_at' | 'triage_level'
	>[]
): Map<string, TriageLevel> {
	const out = new Map<string, TriageLevel>();
	for (const [id, s] of latestScreeningByEvacuee(screenings))
		if (s.triage_level) out.set(id, s.triage_level);
	return out;
}

/**
 * Colour the UI shows for a screened evacuee: a screening saved without a colour (before
 * CR-258, or by a writer that skips it) reads as green. Display only — never written back.
 */
export function displayTriageLevel(level: TriageLevel | null | undefined): TriageLevel {
	return level ?? 'green';
}

/** What Station 2 recorded that drives the Station 3 zone recommendation. */
export interface ZoningScreeningSignals {
	symptoms?: readonly string[] | null;
	triage?: TriageLevel | null;
}

/**
 * Zone type recommendation for Station 3:
 * EWAR surveillance symptoms or yellow/red triage → quarantine;
 * else Vulnerable Groups / Special Needs → vulnerable; else general.
 */
export function recommendZoneKind(
	evacuee: Pick<Evacuee, 'vulnerable_groups' | 'special_needs'>,
	screening?: ZoningScreeningSignals | null
): ZoningRecommendKind {
	if ((screening?.symptoms?.length ?? 0) > 0) return 'quarantine';
	if (screening?.triage === 'red' || screening?.triage === 'yellow') return 'quarantine';
	if (evacuee.vulnerable_groups && evacuee.vulnerable_groups.length > 0) {
		return 'vulnerable';
	}
	// Legacy docs may still carry coded tags in special_needs until staff re-save.
	if (evacuee.special_needs && evacuee.special_needs.length > 0) {
		return 'vulnerable';
	}
	return 'general';
}

/** Zone type names shared by Station 2 (screening summary) and Station 3 (zone picker). */
export const ZONE_KIND_LABELS: Record<ZoningRecommendKind, string> = {
	quarantine: 'โซนกักตัว (มีอาการเฝ้าระวัง / triage เหลือง-แดง)',
	vulnerable: 'โซนกลุ่มเปราะบาง',
	general: 'โซนทั่วไป'
};

const zoneKindLabelsEn: Record<ZoningRecommendKind, string> = {
	quarantine: 'Quarantine zone (watch-list symptoms / yellow-red triage)',
	vulnerable: 'Vulnerable group zone',
	general: 'General zone'
};

export const zoneKindLabelsByLanguage: Record<LanguageCode, Record<ZoningRecommendKind, string>> = {
	th: ZONE_KIND_LABELS,
	en: zoneKindLabelsEn
};

/**
 * First open zone whose type matches `kind` (zones without a type count as general).
 * Returns null when none matches — callers must not fall back to an unrelated zone,
 * or the recommendation text would contradict the zone shown.
 */
export function pickRecommendedZone<Z extends { type?: string; status?: string }>(
	zones: readonly Z[],
	kind: ZoningRecommendKind
): Z | null {
	return zones.find((z) => z.status !== 'closed' && (z.type || 'general') === kind) ?? null;
}

export type PreferredZoneOutcome =
	| { kind: 'none' }
	| { kind: 'use'; code: string }
	/** EWAR symptoms or yellow/red triage: quarantine is recommended instead, the suggestion is shown read-only (FR-07). */
	| { kind: 'quarantine_overrides'; code: string }
	/** The suggested zone is closed or no longer in the shelter (FR-08). */
	| { kind: 'unavailable'; code: string };

/**
 * CR-159: what Station 3 does with the zone Station 1 suggested.
 * Only `use` pre-selects it; staff can always pick another zone.
 */
export function resolvePreferredZone<Z extends { code: string; status?: string }>(
	preferredZone: string | null | undefined,
	zones: readonly Z[],
	recommendKind: ZoningRecommendKind
): PreferredZoneOutcome {
	const code = preferredZone?.trim();
	if (!code) return { kind: 'none' };
	if (recommendKind === 'quarantine') return { kind: 'quarantine_overrides', code };
	const zone = zones.find((z) => z.code === code);
	if (!zone || zone.status === 'closed') return { kind: 'unavailable', code };
	return { kind: 'use', code };
}

/**
 * Present occupancy per zone: occupants whose stay is still "present"
 * (`active` | `room_confirmed` | `temporary_leave`) — not In-zone-only.
 * Includes Zone Arrival Confirmation pending (`active` + zone).
 */
export function countPresentOccupantsByZone(evacuees: readonly Evacuee[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const e of evacuees) {
		const status = e.current_stay?.status;
		const zone = e.current_stay?.zone;
		if (!zone) continue;
		if (status !== 'active' && status !== 'room_confirmed' && status !== 'temporary_leave') {
			continue;
		}
		counts.set(zone, (counts.get(zone) ?? 0) + 1);
	}
	return counts;
}

/**
 * Parses scanned QR text for Station 3: zoning path, medical path, or bare evacuee id.
 */
export function parseZoningQrCode(input: string): string | null {
	if (!input) return null;
	const trimmed = input.trim();
	if (!trimmed) return null;

	const zoningMatch = trimmed.match(/\/onsite\/zoning\/([^/?#]+)/);
	if (zoningMatch?.[1]) {
		return decodeURIComponent(zoningMatch[1]).trim() || null;
	}

	const medicalMatch = trimmed.match(/\/onsite\/medical-screening\/([^/?#]+)/);
	if (medicalMatch?.[1]) {
		return decodeURIComponent(medicalMatch[1]).trim() || null;
	}

	if (trimmed.includes('evacuee_id=')) {
		try {
			const url =
				trimmed.startsWith('http://') || trimmed.startsWith('https://')
					? new URL(trimmed)
					: new URL(trimmed, 'http://dummy.local');
			const id = url.searchParams.get('evacuee_id');
			return id ? id.trim() : null;
		} catch {
			const match = trimmed.match(/[?&]evacuee_id=([^&#]+)/);
			return match ? decodeURIComponent(match[1]).trim() : null;
		}
	}

	if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
		return null;
	}

	if (
		trimmed === '/onsite/zoning' ||
		trimmed.endsWith('/onsite/zoning') ||
		trimmed === '/onsite/medical-screening' ||
		trimmed.endsWith('/onsite/medical-screening')
	) {
		return null;
	}

	// Person QR `evacuee:{ULID}@{hash6}` (CR-233): the id handed onward never carries `@` (FR-EQR-6);
	// the hash is read separately by the scan-rule evaluation. A malformed `@` suffix is not a
	// Person QR at all (FR-EQR-5).
	if (/^evacuee:/i.test(trimmed) && trimmed.includes('@')) {
		return parsePersonQr(trimmed)?.evacuee_id ?? null;
	}

	return trimmed;
}

export function buildZoningPath(evacueeId: string, opts: { focusZone?: boolean } = {}): string {
	const path = `/onsite/zoning/${evacueeId}`;
	return opts.focusZone ? `${path}?focus=zone` : path;
}

/**
 * When a person joined the Station 3 「พร้อมจัดโซน」 queue: their latest screening time when
 * medical screening produced one, otherwise the last update of the arriving record.
 */
export function zoningQueueSince(evacuee: Evacuee, latestScreeningAt?: string | null): string {
	return latestScreeningAt || evacuee.updated_at || evacuee.created_at;
}

/** Oldest-waiting first for the 「พร้อมจัดโซน」 queue. Does not mutate the input. */
export function sortByZoningQueueSince<T extends Evacuee>(
	evacuees: readonly T[],
	latestScreeningAt: Readonly<Record<string, string>>
): T[] {
	return [...evacuees].sort((a, b) =>
		zoningQueueSince(a, latestScreeningAt[a._id]).localeCompare(
			zoningQueueSince(b, latestScreeningAt[b._id])
		)
	);
}

/** 「รอ 5 นาที」 / 「รอ 2 ชม. 10 นาที」 / 「รอ 1 วัน 3 ชม.」 — elapsed time since `sinceIso`. */
export function formatQueueWait(
	sinceIso: string | null | undefined,
	now: Date,
	language: LanguageCode = 'th'
): string {
	if (!sinceIso) return '—';
	const since = new Date(sinceIso).getTime();
	if (Number.isNaN(since)) return '—';
	const minutes = Math.max(0, Math.floor((now.getTime() - since) / 60_000));
	const en = language === 'en';
	if (minutes < 1) return en ? 'Just joined' : 'เพิ่งเข้าคิว';
	if (minutes < 60) return en ? `Waiting ${minutes} min` : `รอ ${minutes} นาที`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) {
		const rest = minutes % 60;
		if (en) return rest > 0 ? `Waiting ${hours} hr ${rest} min` : `Waiting ${hours} hr`;
		return rest > 0 ? `รอ ${hours} ชม. ${rest} นาที` : `รอ ${hours} ชม.`;
	}
	const days = Math.floor(hours / 24);
	const restHours = hours % 24;
	if (en) {
		const dayText = days === 1 ? '1 day' : `${days} days`;
		return restHours > 0 ? `Waiting ${dayText} ${restHours} hr` : `Waiting ${dayText}`;
	}
	return restHours > 0 ? `รอ ${days} วัน ${restHours} ชม.` : `รอ ${days} วัน`;
}
