import { describe, expect, it } from 'vitest';
import type { JobApplication } from './job-application.schema';
import type { SkillOption } from './skill-catalog';
import type { ShiftAssignment } from './shift-assignment.schema';
import type { VolunteerAccessStatus } from './volunteer-access-status';
import type { Volunteer } from './volunteer.schema';
import {
	checkInHistory,
	parseProfileSection,
	pendingControlledSkills,
	resolveVolunteerSkills,
	sortAssignmentsForProfile,
	summarizeAccess,
	summarizeApplications,
	summarizeCheckIns,
	summarizeGeneral,
	summarizeShifts,
	summarizeSkills,
	unresolvedSkillValues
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

function application(status: JobApplication['status']) {
	return { status } as JobApplication;
}

describe('parseProfileSection', () => {
	it('accepts a known section and rejects anything else', () => {
		expect(parseProfileSection('skills')).toBe('skills');
		expect(parseProfileSection('nope')).toBeNull();
		expect(parseProfileSection(null)).toBeNull();
		expect(parseProfileSection('')).toBeNull();
	});
});

describe('resolveVolunteerSkills / pendingControlledSkills', () => {
	it('resolves by code or label and drops duplicates and unknown skills', () => {
		const v = volunteer({ skills: ['first_aid', 'ปฐมพยาบาล', 'cooking', 'ghost'] });
		expect(resolveVolunteerSkills(v, options).map((s) => s.code)).toEqual(['first_aid', 'cooking']);
	});

	it('lists only controlled skills that are still pending', () => {
		const v = volunteer({ skills: ['first_aid', 'cooking'] });
		expect(pendingControlledSkills(v, options).map((s) => s.code)).toEqual(['first_aid']);
		const reviewed = volunteer({
			skills: ['first_aid'],
			skill_verifications: { first_aid: { status: 'verified' } }
		});
		expect(pendingControlledSkills(reviewed, options)).toEqual([]);
	});
});

describe('unresolvedSkillValues', () => {
	it('keeps values the catalog cannot resolve, once each', () => {
		const v = volunteer({ skills: ['cooking', 'ghost', ' ghost ', '', 'ผีสาง'] });
		expect(unresolvedSkillValues(v, options)).toEqual(['ghost', 'ผีสาง']);
	});

	it('counts them, so a failed catalog lookup never reads as "no skills"', () => {
		const v = volunteer({ skills: ['cooking', 'ghost'] });
		expect(summarizeSkills(v, []).subtitle).toBe('2 ทักษะ · ยืนยันตัวตนแล้ว');
	});
});

describe('summarizeGeneral', () => {
	it('flags a closed profile over on-duty', () => {
		const s = summarizeGeneral(volunteer({ status: 'inactive', checked_in: true }));
		expect(s.badge).toEqual({ label: 'ปิดใช้งาน', tone: 'danger' });
	});

	it('shows on-duty, and nothing when off duty', () => {
		expect(summarizeGeneral(volunteer({ checked_in: true })).badge?.label).toBe(
			'ปฏิบัติหน้าที่อยู่'
		);
		expect(summarizeGeneral(volunteer()).badge).toBeNull();
	});
});

describe('summarizeSkills', () => {
	it('asks for identity first, whatever the skills say', () => {
		const v = volunteer({
			skills: ['first_aid'],
			identity_verified: false,
			identity_verification: { status: 'pending' }
		});
		expect(summarizeSkills(v, options)).toEqual({
			subtitle: '1 ทักษะ · รอยืนยันตัวตน',
			badge: { label: 'รอยืนยันตัวตน', tone: 'warning' }
		});
	});

	it('marks a rejected identity as danger', () => {
		const v = volunteer({ identity_verification: { status: 'rejected' } });
		expect(summarizeSkills(v, options).badge).toEqual({
			label: 'ไม่ผ่านยืนยันตัวตน',
			tone: 'danger'
		});
	});

	it('counts controlled skills waiting for a certificate once identity is verified', () => {
		const v = volunteer({ skills: ['first_aid', 'cooking'] });
		expect(summarizeSkills(v, options).badge).toEqual({ label: 'รอรับรอง 1', tone: 'warning' });
	});

	it('has no badge when everything is reviewed, and says so when there are no skills', () => {
		expect(summarizeSkills(volunteer(), options)).toEqual({
			subtitle: 'ยังไม่ระบุทักษะ · ยืนยันตัวตนแล้ว',
			badge: null
		});
	});
});

describe('summarizeShifts', () => {
	it('counts upcoming live shifts and highlights today', () => {
		const s = summarizeShifts(
			[
				assignment({ date: TODAY }),
				assignment({ date: '2026-12-20', status: 'standby' }),
				assignment({ date: '2026-12-21', status: 'cancelled' }),
				assignment({ date: '2026-12-10', status: 'completed' })
			],
			TODAY
		);
		expect(s.subtitle).toBe('กะที่จะถึง 2 กะ');
		expect(s.badge).toEqual({ label: 'วันนี้ 1 กะ', tone: 'info' });
	});

	it('says there is nothing coming up, with no badge', () => {
		expect(summarizeShifts([], TODAY)).toEqual({ subtitle: 'ไม่มีกะที่จะถึง', badge: null });
	});

	it('puts upcoming shifts first (soonest), then past ones newest first', () => {
		const rows = [
			assignment({ date: '2026-12-01' }),
			assignment({ date: '2026-12-25' }),
			assignment({ date: '2026-12-10' }),
			assignment({ date: '2026-12-19' })
		];
		expect(sortAssignmentsForProfile(rows, TODAY).map((a) => a.date)).toEqual([
			'2026-12-19',
			'2026-12-25',
			'2026-12-10',
			'2026-12-01'
		]);
	});
});

describe('summarizeApplications', () => {
	it('flags applications waiting for review', () => {
		const s = summarizeApplications([
			application('pending_review'),
			application('pending_review'),
			application('confirmed')
		]);
		expect(s).toEqual({
			subtitle: 'ทั้งหมด 3 ใบสมัคร',
			badge: { label: 'รอพิจารณา 2', tone: 'warning' }
		});
	});

	it('has an empty state that is not a zero count', () => {
		expect(summarizeApplications([])).toEqual({ subtitle: 'ยังไม่เคยสมัครงาน', badge: null });
	});
});

describe('check-in history', () => {
	const rows = [
		assignment({
			date: '2026-12-10',
			check_in_at: '2026-12-10T01:00:00.000Z',
			status: 'completed'
		}),
		assignment({
			date: '2026-12-12',
			check_in_at: '2026-12-12T01:00:00.000Z',
			status: 'completed'
		}),
		assignment({ date: '2026-12-14', status: 'no_show' })
	];

	it('keeps only checked-in rows, newest first', () => {
		expect(checkInHistory(rows).map((a) => a.date)).toEqual(['2026-12-12', '2026-12-10']);
	});

	it('summarises the count, the latest day and no-shows', () => {
		const s = summarizeCheckIns(rows);
		expect(s.subtitle).toMatch(/^เช็คอิน 2 ครั้ง · ล่าสุด /);
		expect(s.badge).toEqual({ label: 'ขาด 1 ครั้ง', tone: 'danger' });
	});

	it('has an empty state', () => {
		expect(summarizeCheckIns([])).toEqual({ subtitle: 'ยังไม่มีประวัติเช็คอิน', badge: null });
	});
});

describe('summarizeAccess', () => {
	const cases: [VolunteerAccessStatus, string | undefined][] = [
		[{ kind: 'none' }, undefined],
		[{ kind: 'active', loginName: 'u', roles: null }, 'มีบัญชี'],
		[{ kind: 'lapsed', loginName: 'u', lastEnded: null }, 'สิทธิ์สิ้นสุด'],
		[{ kind: 'deactivated', loginName: 'u', roles: [] }, 'ปิดบัญชี']
	];
	it.each(cases)('%j', (status, label) => {
		expect(summarizeAccess(status).badge?.label).toBe(label);
	});

	it('counts the roles held in this shelter', () => {
		const s = summarizeAccess({
			kind: 'active',
			loginName: 'u',
			roles: [{ role: 'r', label: 'R', expiresAt: null }]
		});
		expect(s.subtitle).toBe('1 สิทธิ์ในศูนย์นี้');
	});
});
