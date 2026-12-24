import { describe, expect, it } from 'vitest';
import type { JobApplication } from './job-application.schema';
import type { SkillOption } from './skill-catalog';
import type { ShiftAssignment } from './shift-assignment.schema';
import type { VolunteerAccessStatus } from './volunteer-access-status';
import type { Volunteer } from './volunteer.schema';
import {
	parseProfileSection,
	pendingControlledSkills,
	resolveVolunteerSkills,
	sortApplications,
	sortAssignmentsForProfile,
	summarizeAccess,
	summarizeGeneral,
	summarizeWork,
	unresolvedSkillValues,
	visibleProfileSections
} from './volunteer-profile-summary';

const TODAY = '2026-12-18';

const options: SkillOption[] = [
	{ code: 'first_aid', label: 'ปฐมพยาบาล', description: '', icon: '🩹', controlled: true },
	{ code: 'cooking', label: 'ทำอาหาร', description: '', icon: '🍳', controlled: false }
];

function volunteer(overrides: Partial<Volunteer> = {}) {
	return {
		skills: [],
		identity_verified: true,
		identity_verification: { status: 'verified' },
		skill_verifications: {},
		personnel_type: 'volunteer',
		status: 'active',
		checked_in: false,
		...overrides
	} as unknown as Volunteer;
}

function assignment(overrides: Partial<ShiftAssignment>) {
	return { date: TODAY, status: 'assigned', check_in_at: null, ...overrides } as ShiftAssignment;
}

describe('profile sections', () => {
	it('hides the change log from a viewer who may not read it', () => {
		expect(visibleProfileSections({ canSeeLog: false })).toEqual([
			'general',
			'work',
			'account',
			'food'
		]);
		expect(visibleProfileSections({ canSeeLog: true })).toContain('log');
	});

	it('accepts a section the viewer can open and rejects anything else', () => {
		const sm = { canSeeLog: true };
		expect(parseProfileSection('work', sm)).toBe('work');
		expect(parseProfileSection('log', sm)).toBe('log');
		expect(parseProfileSection('log', { canSeeLog: false })).toBeNull();
		expect(parseProfileSection('nope', sm)).toBeNull();
		expect(parseProfileSection(null, sm)).toBeNull();
	});
});

describe('resolveVolunteerSkills / pendingControlledSkills', () => {
	it('resolves by code or label and drops duplicates and unknown skills', () => {
		const v = volunteer({ skills: ['first_aid', 'ปฐมพยาบาล', 'cooking', 'ghost'] });
		expect(resolveVolunteerSkills(v, options).map((s) => s.code)).toEqual(['first_aid', 'cooking']);
		expect(unresolvedSkillValues(v, options)).toEqual(['ghost']);
	});

	it('lists only controlled skills that are still pending', () => {
		const v = volunteer({ skills: ['first_aid', 'cooking'] });
		expect(pendingControlledSkills(v, options).map((s) => s.code)).toEqual(['first_aid']);
		const reviewed = volunteer({
			skills: ['first_aid'],
			skill_verifications: { first_aid: { status: 'verified' } }
		} as unknown as Partial<Volunteer>);
		expect(pendingControlledSkills(reviewed, options)).toEqual([]);
	});
});

describe('summarizeGeneral', () => {
	it('counts the identity check and unreviewed controlled skills', () => {
		const v = volunteer({
			skills: ['first_aid'],
			identity_verified: false,
			identity_verification: null
		});
		expect(summarizeGeneral(v, options).badge).toEqual({ label: 'รอตรวจสอบ 2', tone: 'warning' });
	});

	it('says nothing when everything is reviewed', () => {
		expect(summarizeGeneral(volunteer(), options).badge).toBeNull();
	});

	it('puts a closed profile and a rejected identity first', () => {
		expect(summarizeGeneral(volunteer({ status: 'inactive' }), options).badge?.tone).toBe('danger');
		const rejected = volunteer({
			identity_verified: false,
			identity_verification: { status: 'rejected' }
		} as unknown as Partial<Volunteer>);
		expect(summarizeGeneral(rejected, options).badge?.label).toBe('ไม่ผ่านยืนยันตัวตน');
	});
});

describe('summarizeWork', () => {
	it('counts live shifts from today on, not the one being worked', () => {
		const badge = summarizeWork(
			[
				assignment({ date: '2026-12-20' }),
				assignment({ date: '2026-12-17', status: 'checked_in' }),
				assignment({ date: '2026-12-17' }),
				assignment({ date: '2026-12-20', status: 'cancelled' })
			],
			TODAY
		).badge;
		expect(badge).toEqual({ label: 'กำลังจะถึง 1', tone: 'info' });
	});

	it('has no badge with nothing ahead', () => {
		expect(summarizeWork([], TODAY).badge).toBeNull();
	});
});

describe('summarizeAccess', () => {
	it.each<[VolunteerAccessStatus, string]>([
		[{ kind: 'none' }, 'ไม่มีบัญชี'],
		[{ kind: 'active', loginName: 'a', roles: null }, 'มีบัญชี'],
		[
			{
				kind: 'active',
				loginName: 'a',
				roles: [{ role: 'r', label: 'R', expiresAt: null }]
			},
			'1 ตำแหน่ง'
		],
		[{ kind: 'lapsed', loginName: 'a', lastEnded: null }, 'สิทธิ์สิ้นสุด'],
		[{ kind: 'deactivated', loginName: 'a', roles: [] }, 'ปิดบัญชี']
	])('badges %o', (status, label) => {
		expect(summarizeAccess(status).badge?.label).toBe(label);
	});
});

describe('sorting', () => {
	it('puts upcoming shifts first, soonest on top, then past ones newest first', () => {
		const sorted = sortAssignmentsForProfile(
			['2026-12-10', '2026-12-25', '2026-12-15', '2026-12-19'].map((date) => assignment({ date })),
			TODAY
		);
		expect(sorted.map((a) => a.date)).toEqual([
			'2026-12-19',
			'2026-12-25',
			'2026-12-15',
			'2026-12-10'
		]);
	});

	it('sorts applications newest first without touching the input', () => {
		const input = [{ created_at: '2026-12-01' }, { created_at: '2026-12-09' }] as JobApplication[];
		expect(sortApplications(input)[0].created_at).toBe('2026-12-09');
		expect(input[0].created_at).toBe('2026-12-01');
	});
});
