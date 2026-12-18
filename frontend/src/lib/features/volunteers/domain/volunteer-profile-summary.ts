/**
 * Summary lines + badges for the mobile volunteer profile (#1743).
 *
 * The profile is a list of topics; each row shows one subtitle and at most one badge so a
 * coordinator can see what needs attention without opening the topic. Pure: the caller passes
 * data that has already loaded — "still loading" and "failed to load" are the UI's states and
 * must never be rendered as the empty summaries below.
 */
import { formatThaiShortDate } from '$lib/utils/date';
import type { JobApplication, JobApplicationStatus } from './job-application.schema';
import { resolveSkillOption, type SkillOption } from './skill-catalog';
import type { CheckInMethod, ShiftAssignment, ShiftKind } from './shift-assignment.schema';
import { identityVerificationStatus, skillVerificationStatus } from './verification';
import type { VolunteerAccessStatus } from './volunteer-access-status';
import type { Volunteer } from './volunteer.schema';

export const PROFILE_SECTION_KEYS = [
	'general',
	'skills',
	'shifts',
	'applications',
	'checkins',
	'access'
] as const;
export type ProfileSectionKey = (typeof PROFILE_SECTION_KEYS)[number];

/** `?section=` value → section, or null for anything that is not one (opens nothing). */
export function parseProfileSection(raw: string | null | undefined): ProfileSectionKey | null {
	return PROFILE_SECTION_KEYS.find((key) => key === raw) ?? null;
}

/** What the UI knows about one query: never confuse "not loaded yet" or "failed" with "empty". */
export type LoadState<T> =
	| { kind: 'loading' }
	| { kind: 'error'; message: string; retry: () => void }
	| { kind: 'ready'; data: T };

export type BadgeTone = 'success' | 'info' | 'warning' | 'danger';
export type SectionBadge = { label: string; tone: BadgeTone };
export type SectionSummary = { subtitle: string; badge: SectionBadge | null };

export const APPLICATION_STATUS_LABEL: Record<JobApplicationStatus, string> = {
	pending_review: 'รอพิจารณา',
	confirmed: 'ยืนยันแล้ว',
	rejected: 'ไม่ผ่านการพิจารณา',
	cancelled: 'ยกเลิกแล้ว'
};

export const CHECK_METHOD_LABEL: Record<CheckInMethod, string> = {
	qr: 'สแกน QR',
	manual_override: 'เจ้าหน้าที่บันทึกให้',
	portal: 'เช็คอินผ่านพอร์ทัล'
};

export const SHIFT_KIND_LABEL: Record<ShiftKind, string> = {
	morning: 'กะเช้า',
	afternoon: 'กะบ่าย',
	night: 'กะดึก',
	flex: 'ยืดหยุ่น',
	custom: 'กะกำหนดเอง'
};

/** Assignments that still hold a place on the roster. */
const LIVE_ASSIGNMENT_STATUSES: ReadonlySet<ShiftAssignment['status']> = new Set([
	'assigned',
	'standby',
	'checked_in'
]);

/** The volunteer's skills as catalog options, de-duplicated by code, order kept. */
export function resolveVolunteerSkills(
	volunteer: Pick<Volunteer, 'skills'>,
	options: readonly SkillOption[]
): SkillOption[] {
	const seen = new Set<string>();
	const resolved: SkillOption[] = [];
	for (const value of volunteer.skills ?? []) {
		const option = resolveSkillOption(value, options);
		if (option && !seen.has(option.code)) {
			seen.add(option.code);
			resolved.push(option);
		}
	}
	return resolved;
}

/**
 * Stored skill values the catalog cannot resolve (Master Data unavailable, or a retired skill).
 * Shown as-is rather than hidden, so a profile never reads "no skills" because a lookup failed.
 */
export function unresolvedSkillValues(
	volunteer: Pick<Volunteer, 'skills'>,
	options: readonly SkillOption[]
): string[] {
	const seen = new Set<string>();
	return (volunteer.skills ?? [])
		.map((value) => value.trim())
		.filter((value) => {
			if (!value || seen.has(value) || resolveSkillOption(value, options)) return false;
			seen.add(value);
			return true;
		});
}

/** Controlled skills whose certificate nobody has reviewed yet. */
export function pendingControlledSkills(
	volunteer: Pick<Volunteer, 'skills' | 'skill_verifications'>,
	options: readonly SkillOption[]
): SkillOption[] {
	return resolveVolunteerSkills(volunteer, options).filter(
		(skill) => skill.controlled && skillVerificationStatus(volunteer, skill.code) === 'pending'
	);
}

export function summarizeGeneral(
	volunteer: Pick<Volunteer, 'status' | 'checked_in'>
): SectionSummary {
	const badge: SectionBadge | null =
		volunteer.status === 'inactive'
			? { label: 'ปิดใช้งาน', tone: 'danger' }
			: volunteer.checked_in
				? { label: 'ปฏิบัติหน้าที่อยู่', tone: 'success' }
				: null;
	return { subtitle: 'ส่วนบุคคล · การติดต่อ · สังกัด', badge };
}

export function summarizeSkills(
	volunteer: Pick<
		Volunteer,
		'skills' | 'skill_verifications' | 'identity_verified' | 'identity_verification'
	>,
	options: readonly SkillOption[]
): SectionSummary {
	const count =
		resolveVolunteerSkills(volunteer, options).length +
		unresolvedSkillValues(volunteer, options).length;
	const identity = identityVerificationStatus(volunteer);
	const identityText =
		identity === 'verified'
			? 'ยืนยันตัวตนแล้ว'
			: identity === 'rejected'
				? 'ไม่ผ่านการยืนยันตัวตน'
				: 'รอยืนยันตัวตน';
	const pending = pendingControlledSkills(volunteer, options).length;

	let badge: SectionBadge | null = null;
	if (identity === 'rejected') badge = { label: 'ไม่ผ่านยืนยันตัวตน', tone: 'danger' };
	else if (identity !== 'verified') badge = { label: 'รอยืนยันตัวตน', tone: 'warning' };
	else if (pending > 0) badge = { label: `รอรับรอง ${pending}`, tone: 'warning' };

	return {
		subtitle: `${count > 0 ? `${count} ทักษะ` : 'ยังไม่ระบุทักษะ'} · ${identityText}`,
		badge
	};
}

/** Roster rows, upcoming first, then the rest newest first. */
export function sortAssignmentsForProfile(
	assignments: readonly ShiftAssignment[],
	today: string
): ShiftAssignment[] {
	const upcoming = assignments
		.filter((a) => a.date >= today)
		.sort((a, b) => a.date.localeCompare(b.date));
	const past = assignments
		.filter((a) => a.date < today)
		.sort((a, b) => b.date.localeCompare(a.date));
	return [...upcoming, ...past];
}

export function summarizeShifts(
	assignments: readonly ShiftAssignment[],
	today: string
): SectionSummary {
	const upcoming = assignments.filter(
		(a) => a.date >= today && LIVE_ASSIGNMENT_STATUSES.has(a.status)
	);
	const todayCount = upcoming.filter((a) => a.date === today).length;
	return {
		subtitle: upcoming.length > 0 ? `กะที่จะถึง ${upcoming.length} กะ` : 'ไม่มีกะที่จะถึง',
		badge: todayCount > 0 ? { label: `วันนี้ ${todayCount} กะ`, tone: 'info' } : null
	};
}

export function summarizeApplications(applications: readonly JobApplication[]): SectionSummary {
	const pending = applications.filter((a) => a.status === 'pending_review').length;
	return {
		subtitle:
			applications.length > 0 ? `ทั้งหมด ${applications.length} ใบสมัคร` : 'ยังไม่เคยสมัครงาน',
		badge: pending > 0 ? { label: `รอพิจารณา ${pending}`, tone: 'warning' } : null
	};
}

/** Assignments that were checked in, newest check-in first. */
export function checkInHistory(assignments: readonly ShiftAssignment[]): ShiftAssignment[] {
	return assignments
		.filter((a) => Boolean(a.check_in_at))
		.sort((a, b) => (b.check_in_at ?? '').localeCompare(a.check_in_at ?? ''));
}

export function summarizeCheckIns(assignments: readonly ShiftAssignment[]): SectionSummary {
	const history = checkInHistory(assignments);
	const noShows = assignments.filter((a) => a.status === 'no_show').length;
	const latest = history[0]?.check_in_at;
	return {
		subtitle:
			history.length > 0
				? `เช็คอิน ${history.length} ครั้ง${latest ? ` · ล่าสุด ${formatThaiShortDate(latest)}` : ''}`
				: 'ยังไม่มีประวัติเช็คอิน',
		badge: noShows > 0 ? { label: `ขาด ${noShows} ครั้ง`, tone: 'danger' } : null
	};
}

export function summarizeAccess(status: VolunteerAccessStatus): SectionSummary {
	switch (status.kind) {
		case 'none':
			return { subtitle: 'ยังไม่มีบัญชีเข้าใช้งานระบบ', badge: null };
		case 'active': {
			const roles = status.roles;
			return {
				subtitle: roles ? `${roles.length} สิทธิ์ในศูนย์นี้` : `บัญชี ${status.loginName}`,
				badge: { label: 'มีบัญชี', tone: 'success' }
			};
		}
		case 'lapsed':
			return {
				subtitle: 'มีบัญชี แต่สิทธิ์ในศูนย์นี้สิ้นสุดแล้ว',
				badge: { label: 'สิทธิ์สิ้นสุด', tone: 'warning' }
			};
		case 'deactivated':
			return {
				subtitle: 'บัญชีถูกปิดใช้งาน',
				badge: { label: 'ปิดบัญชี', tone: 'danger' }
			};
	}
}
