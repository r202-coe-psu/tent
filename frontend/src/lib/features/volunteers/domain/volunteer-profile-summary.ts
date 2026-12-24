/**
 * Summary badges for the volunteer profile (#1743).
 *
 * The profile is a short list of topics, the same way the evacuee profile is; each row shows one
 * subtitle and at most one badge so a coordinator can see what needs attention without opening
 * the topic. Pure: the caller passes data that has already loaded — "still loading" and "failed
 * to load" are the UI's states and must never be rendered as the empty summaries below.
 */
import type { JobApplication, JobApplicationStatus } from './job-application.schema';
import { resolveSkillOption, type SkillOption } from './skill-catalog';
import type { CheckInMethod, ShiftAssignment, ShiftKind } from './shift-assignment.schema';
import { identityVerificationStatus, skillVerificationStatus } from './verification';
import type { VolunteerAccessStatus } from './volunteer-access-status';
import type { Volunteer } from './volunteer.schema';

export const PROFILE_SECTION_KEYS = ['general', 'work', 'account', 'food', 'log'] as const;
export type ProfileSectionKey = (typeof PROFILE_SECTION_KEYS)[number];

export type ProfileSectionVisibility = {
	/** The change log is the account's, read by SA / SM / coordinator of the shelter. */
	canSeeLog: boolean;
};

export function visibleProfileSections({
	canSeeLog
}: ProfileSectionVisibility): ProfileSectionKey[] {
	return PROFILE_SECTION_KEYS.filter((key) => key !== 'log' || canSeeLog);
}

/** `?section=` value → section, or null for anything this viewer cannot open. */
export function parseProfileSection(
	raw: string | null | undefined,
	visibility: ProfileSectionVisibility
): ProfileSectionKey | null {
	return visibleProfileSections(visibility).find((key) => key === raw) ?? null;
}

/** What the UI knows about one query: never confuse "not loaded yet" or "failed" with "empty". */
export type LoadState<T> =
	| { kind: 'loading' }
	| { kind: 'error'; message: string; retry: () => void }
	| { kind: 'ready'; data: T };

export type BadgeTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral';
export type SectionBadge = { label: string; tone: BadgeTone };
export type SectionSummary = { badge: SectionBadge | null };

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

/** What still waits for a reviewer: the identity check and each unreviewed controlled skill. */
export function summarizeGeneral(
	volunteer: Pick<
		Volunteer,
		'status' | 'skills' | 'skill_verifications' | 'identity_verified' | 'identity_verification'
	>,
	options: readonly SkillOption[]
): SectionSummary {
	if (volunteer.status === 'inactive') {
		return { badge: { label: 'ปิดใช้งาน', tone: 'danger' } };
	}
	const identity = identityVerificationStatus(volunteer);
	if (identity === 'rejected') {
		return { badge: { label: 'ไม่ผ่านยืนยันตัวตน', tone: 'danger' } };
	}
	const waiting =
		pendingControlledSkills(volunteer, options).length + (identity === 'verified' ? 0 : 1);
	return { badge: waiting > 0 ? { label: `รอตรวจสอบ ${waiting}`, tone: 'warning' } : null };
}

/** Assignments that still hold a place on the roster, from today on. */
export function isUpcomingAssignment(
	assignment: Pick<ShiftAssignment, 'date' | 'status'>,
	today: string
): boolean {
	return (
		assignment.status === 'checked_in' ||
		(assignment.date >= today && LIVE_ASSIGNMENT_STATUSES.has(assignment.status))
	);
}

/** Roster rows, upcoming first (soonest on top), then the rest newest first. */
export function sortAssignmentsForProfile(
	assignments: readonly ShiftAssignment[],
	today: string
): ShiftAssignment[] {
	const start = (a: ShiftAssignment) => `${a.date} ${a.duty_window?.start_ts ?? ''}`;
	const upcoming = assignments
		.filter((a) => a.date >= today)
		.sort((a, b) => start(a).localeCompare(start(b)));
	const past = assignments
		.filter((a) => a.date < today)
		.sort((a, b) => start(b).localeCompare(start(a)));
	return [...upcoming, ...past];
}

export function summarizeWork(
	assignments: readonly ShiftAssignment[],
	today: string
): SectionSummary {
	// The shift being worked now is not one "coming up".
	const upcoming = assignments.filter(
		(a) => a.status !== 'checked_in' && isUpcomingAssignment(a, today)
	).length;
	return { badge: upcoming > 0 ? { label: `กำลังจะถึง ${upcoming}`, tone: 'info' } : null };
}

export function summarizeAccess(status: VolunteerAccessStatus): SectionSummary {
	switch (status.kind) {
		case 'none':
			return { badge: { label: 'ไม่มีบัญชี', tone: 'neutral' } };
		case 'active':
			return {
				badge: {
					label: status.roles ? `${status.roles.length} ตำแหน่ง` : 'มีบัญชี',
					tone: 'success'
				}
			};
		case 'lapsed':
			return { badge: { label: 'สิทธิ์สิ้นสุด', tone: 'warning' } };
		case 'deactivated':
			return { badge: { label: 'ปิดบัญชี', tone: 'danger' } };
	}
}

/** Newest application first. */
export function sortApplications(applications: readonly JobApplication[]): JobApplication[] {
	return applications.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
}
