/**
 * Public barrel for the volunteers feature (00-foundation.md §00.5).
 *
 * The ONLY entry point other code may import (`$lib/features/volunteers`) —
 * reaching into `domain/`, `data/`, `application/`, or `ui/` from outside
 * this slice is an ESLint error. Mirrors `referrals/index.ts` /
 * `announcements/index.ts`: domain types/functions, repository factories,
 * and every application-layer hook are re-exported here; nothing internal
 * leaks through.
 */

// domain
export * from './domain/volunteer.schema';
export * from './domain/phone-errors';
export {
	isVolunteerMobile,
	volunteerMobileSchema,
	optionalVolunteerMobileSchema,
	VOLUNTEER_PHONE_MESSAGE
} from './domain/phone';
export * from './domain/job.schema';
// `makeJobApplication` is deliberately NOT re-exported: it takes a free-form
// `status`, so exposing it would let callers outside the slice mint a
// `confirmed` application directly and bypass `initialStatusForSkills` (and
// with it the controlled-skill and staff-capable guards). Create applications
// through `jobApplicationRepository().create()` / `useCreateJobApplication`.
export {
	jobApplicationStatusSchema,
	applicantSchema,
	selectedShiftSchema,
	jobApplicationSchema,
	isJobApplication,
	jobApplicationInputSchema,
	JOB_APPLICATION_TRANSITIONS,
	canTransitionJobApplication
} from './domain/job-application.schema';
export type {
	JobApplication,
	JobApplicationInput,
	JobApplicationStatus,
	Applicant,
	SelectedShift
} from './domain/job-application.schema';
export * from './domain/shift-assignment.schema';
export * from './domain/quota';
export * from './domain/capacity';
export * from './domain/duty-window';
export * from './domain/shift-closing';
export * from './domain/collision';
export * from './domain/assign-roster';
export { sanitizeCountTyping } from './domain/shift-edit';
export * from './domain/skills';
export * from './domain/skill-catalog';
export * from './domain/applicant-queue';
export * from './domain/shift-roster';
export * from './domain/volunteer-code';
export * from './domain/hub-metrics';
export { parseVolunteerScanCode, type VolunteerScanCode } from './domain/scan-code';

// data — repository interfaces/filters + remote adapter factories
export * from './data/volunteer.repository';
export {
	volunteerRepository,
	volunteerRepositoryFor,
	VolunteerRemoteRepository,
	createVolunteerRepositoryForTest,
	clearVolunteerRepositoryCache
} from './data/volunteer.remote';
export {
	jobRepository,
	JobRemoteRepository,
	createJobRepositoryForTest,
	clearJobRepositoryCache
} from './data/job.remote';
export {
	jobApplicationRepository,
	JobApplicationRemoteRepository,
	createJobApplicationRepositoryForTest
} from './data/job-application.remote';
export {
	shiftAssignmentRepository,
	ShiftAssignmentRemoteRepository,
	createShiftAssignmentRepositoryForTest
} from './data/shift-assignment.remote';

export type { VolunteerNameRecord } from './data/volunteer-names.remote';
export {
	searchVolunteerIdsByName,
	VOLUNTEER_NAME_SEARCH_LIMIT
} from './data/volunteer-people.remote';

// application — query-key factory + every hook
export * from './application/queries';

// ui — Tab 1 (Job Board & Capacity), 01-tab-job-board.md
export { default as VolunteerHubHeader } from './ui/volunteer-hub-header.svelte';
export { default as JobBoardTab } from './ui/job-board-tab.svelte';
export { default as JobCapacitySummary } from './ui/job-capacity-summary.svelte';
export { default as JobFilterChips } from './ui/job-filter-chips.svelte';
export type { JobBoardStatusFilter } from './ui/job-filter-chips.svelte';
export { default as JobCard } from './ui/job-card.svelte';
export { default as JobQuotaBar } from './ui/job-quota-bar.svelte';
export { default as JobForm } from './ui/job-form.svelte';
// ui — full-page job create / edit (#639)
export { default as JobFormPage } from './ui/job-form-page.svelte';

// ui — Job detail + shift schedule (01-tab-job-board.md §01.5)
export { default as JobDetailPage } from './ui/job-detail-page.svelte';
export { default as JobDetailHero } from './ui/job-detail-hero.svelte';
export { default as JobDetailOverviewTab } from './ui/job-detail-overview-tab.svelte';
export { default as JobLifecyclePanel } from './ui/job-lifecycle-panel.svelte';
export { default as JobShiftsTab } from './ui/job-shifts-tab.svelte';
export { default as JobShiftCard } from './ui/job-shift-card.svelte';
export { default as JobShiftEditDialog } from './ui/job-shift-edit-dialog.svelte';
export { default as JobShiftRosterDialog } from './ui/job-shift-roster-dialog.svelte';
export { default as JobApplicantsTab } from './ui/job-applicants-tab.svelte';

// ui — Tab 2 (Roster & Live Attendance / ตารางกะและเช็คอิน)
export { default as RosterAttendanceTab } from './ui/roster-attendance-tab.svelte';
export { default as RosterLiveAttendanceBar } from './ui/roster-live-attendance-bar.svelte';
export { default as RosterScanBar } from './ui/roster-scan-bar.svelte';
export { default as RosterRow } from './ui/roster-row.svelte';
export { default as RosterAuditTrailDialog } from './ui/roster-audit-trail-dialog.svelte';

// ui — On-Site (จุดเช็คอินอาสาสมัครหน้างาน, /onsite/volunteer-check-in)
export { default as VolunteerCheckIn } from './ui/volunteer-check-in.svelte';
export { default as VolunteerScannerCard } from './ui/volunteer-scanner-card.svelte';
export { default as VolunteerSearchFallback } from './ui/volunteer-search-fallback.svelte';
export { default as VolunteerResultCard } from './ui/volunteer-result-card.svelte';
export { default as VolunteerRecentFeed } from './ui/volunteer-recent-feed.svelte';
export type { FeedEvent } from './ui/volunteer-recent-feed.svelte';

// ui — Tab 3 (People / รายชื่อและการอนุมัติ)
export { default as PeopleTab } from './ui/people-tab.svelte';
export { default as VolunteerStatPills } from './ui/volunteer-stat-pills.svelte';
export type { PeopleStatFilter } from './ui/volunteer-stat-pills.svelte';
export { default as VolunteerFilterBar } from './ui/volunteer-filter-bar.svelte';
export { default as VolunteerApprovalChips } from './ui/volunteer-approval-chips.svelte';
export type { ApprovalChip } from './ui/volunteer-approval-chips.svelte';
export { default as VolunteerCard } from './ui/volunteer-card.svelte';
export { default as VolunteerManageDialog } from './ui/volunteer-manage-dialog.svelte';
export { default as VolunteerAccountsPage } from './ui/volunteer-accounts-page.svelte';
export { default as VolunteerAccessDialog } from './ui/volunteer-access-dialog.svelte';
export { default as WalkInRegistrationDialog } from './ui/walk-in-registration-dialog.svelte';
export { default as JobShiftPicker, type JobShiftSelection } from './ui/job-shift-picker.svelte';
export { default as JobAssignPage } from './ui/job-assign-page.svelte';
export { default as AssignRosterRow } from './ui/assign-roster-row.svelte';
// Fills missing `pending` review entries after a catalog save (CR-281 part E)
export { default as SkillReviewTopUp } from './ui/skill-review-top-up.svelte';
export { default as VolunteerSkillMasterPage } from './ui/volunteer-skill-master-page.svelte';
export { default as VolunteerSkillStats } from './ui/volunteer-skill-stats.svelte';
export { default as VolunteerSkillTable } from './ui/volunteer-skill-table.svelte';
export { default as VolunteerSkillEditDialog } from './ui/volunteer-skill-edit-dialog.svelte';
export { default as VolunteerSkillDeleteDialog } from './ui/volunteer-skill-delete-dialog.svelte';
export { default as VolunteerSkillToggleDialog } from './ui/volunteer-skill-toggle-dialog.svelte';
export { default as VolunteerQrScannerModal } from './ui/volunteer-qr-scanner-modal.svelte';
export { default as VolunteerPublicJobBoard } from './ui/public-job-board.svelte';
export { default as VolunteerPublicJobCard } from './ui/public-job-card.svelte';
export { default as VolunteerQuickApplyModal } from './ui/public-quick-apply-modal.svelte';
export { default as VolunteerTicketSearch } from './ui/ticket-search.svelte';
