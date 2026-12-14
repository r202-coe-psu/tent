import { describe, it, expect, vi } from 'vitest';

vi.mock('$lib/db/shelter', () => ({
	getShelterCode: () => 'SH001'
}));

import {
	getEvacueeSelectionError,
	resolveEvacueeName,
	formatEvacueeFullName,
	EVACUEE_NAME_FALLBACK,
	getClosedSubLabel,
	buildReferralListHref,
	referralCreatePath,
	referralListTypeOptions,
	resolveReferralCreateStep,
	parseReferralListParams,
	referralBatchPath,
	referralDetailPath
} from './referral.ui-helpers';

describe('getEvacueeSelectionError', () => {
	it('returns the Thai required-selection message when no evacuee is selected', () => {
		expect(getEvacueeSelectionError([])).toBe('กรุณาเลือกผู้เข้าพักอย่างน้อย 1 คน');
	});

	it('returns undefined when at least one evacuee is selected', () => {
		expect(getEvacueeSelectionError(['evacuee:01A'])).toBeUndefined();
		expect(getEvacueeSelectionError(['evacuee:01A', 'evacuee:01B'])).toBeUndefined();
	});
});

describe('resolveEvacueeName', () => {
	const roster = { first_name: 'สมชาย', last_name: 'ใจดี' };
	const summary = { first_name: 'สมหญิง', last_name: 'รักดี' };

	it('prefers the roster name over the summary', () => {
		expect(resolveEvacueeName(roster, summary)).toBe('สมชาย ใจดี');
	});

	it('falls back to the summary when the roster has no match', () => {
		expect(resolveEvacueeName(undefined, summary)).toBe('สมหญิง รักดี');
		expect(resolveEvacueeName(null, summary)).toBe('สมหญิง รักดี');
	});

	it('returns the shared fallback text when no source has a name', () => {
		expect(resolveEvacueeName()).toBe(EVACUEE_NAME_FALLBACK);
		expect(resolveEvacueeName(undefined, undefined)).toBe('ไม่พบชื่อผู้เข้าพัก');
	});
});

describe('formatEvacueeFullName', () => {
	it('joins first and last name with one space', () => {
		expect(formatEvacueeFullName({ first_name: 'สมชาย', last_name: 'ใจดี' })).toBe('สมชาย ใจดี');
	});

	it('omits an empty, blank or missing last name (mononym) without a trailing space', () => {
		expect(formatEvacueeFullName({ first_name: 'ทดสอบ', last_name: '' })).toBe('ทดสอบ');
		expect(formatEvacueeFullName({ first_name: 'ทดสอบ', last_name: '  ' })).toBe('ทดสอบ');
		expect(formatEvacueeFullName({ first_name: 'ทดสอบ' })).toBe('ทดสอบ');
		expect(resolveEvacueeName({ first_name: 'ทดสอบ', last_name: '' })).toBe('ทดสอบ');
	});
});

describe('getClosedSubLabel (CR-167 derived labels)', () => {
	const stamp = { at: '2026-10-14T08:00:00.000Z', by: 'sm' };

	it('labels a closed referral that was sent and never answered as withdrawn', () => {
		const r = { status: 'closed', timeline: { sent: stamp, closed: stamp } } as const;
		expect(getClosedSubLabel(r)).toBe('ถอนคำขอ');
	});

	it('shows the destination the withdrawn-by-source wording', () => {
		const r = { status: 'closed', timeline: { sent: stamp, closed: stamp } } as const;
		expect(getClosedSubLabel(r, 'destination')).toBe('ถูกถอนโดยศูนย์ต้นทาง');
	});

	it('labels a closed referral that was never sent as a cancelled draft', () => {
		const r = { status: 'closed', timeline: { closed: stamp } } as const;
		expect(getClosedSubLabel(r)).toBe('ยกเลิกร่าง');
	});

	it('has no sub-label for a closed referral the destination responded to', () => {
		const r = {
			status: 'closed',
			timeline: { sent: stamp, responded: stamp, closed: stamp }
		} as const;
		expect(getClosedSubLabel(r)).toBeNull();
	});

	it('has no sub-label for a referral that is not closed', () => {
		expect(getClosedSubLabel({ status: 'sent', timeline: { sent: stamp } })).toBeNull();
	});
});

describe('referral route paths', () => {
	it('encodes ids that contain a colon and round-trips through decodeURIComponent', () => {
		const id = 'referral:01ABC';
		expect(referralDetailPath(id)).toBe('/back-office/referrals/referral%3A01ABC');
		expect(referralBatchPath(id)).toBe('/back-office/referrals/referral%3A01ABC/batch');
		expect(decodeURIComponent(referralDetailPath(id).split('/').pop()!)).toBe(id);
	});
});

describe('list URL params', () => {
	it('defaults to outgoing / all / empty', () => {
		expect(parseReferralListParams(new URLSearchParams())).toEqual({
			direction: 'outgoing',
			status: 'all',
			referralType: 'all',
			channel: 'all',
			q: '',
			page: 1
		});
	});

	it('reads dir, status and q, ignoring unknown status values', () => {
		expect(parseReferralListParams(new URLSearchParams('dir=in&status=sent&q=สม'))).toEqual({
			direction: 'incoming',
			status: 'sent',
			referralType: 'all',
			channel: 'all',
			q: 'สม',
			page: 1
		});
		expect(parseReferralListParams(new URLSearchParams('status=bogus&dir=x')).status).toBe('all');
	});

	it('builds a clean URL, omitting defaults', () => {
		expect(buildReferralListHref({})).toBe('/back-office/referrals');
		expect(buildReferralListHref({ direction: 'outgoing', status: 'all', q: '  ' })).toBe(
			'/back-office/referrals'
		);
		expect(buildReferralListHref({ direction: 'incoming', status: 'sent', q: 'a b' })).toBe(
			'/back-office/referrals?dir=in&status=sent&q=a+b'
		);
	});

	it('round-trips the type and channel filters under the BFF query names (CR-274 FR-4, FR-6)', () => {
		const parsed = parseReferralListParams(
			new URLSearchParams('referral_type=resource&dispatch_mode=m5')
		);
		expect(parsed).toMatchObject({ referralType: 'resource', channel: 'm5' });
		expect(buildReferralListHref({ referralType: 'capacity', channel: 'tracking' })).toBe(
			'/back-office/referrals?referral_type=capacity&dispatch_mode=tracking'
		);
		expect(buildReferralListHref({ referralType: 'all', channel: 'all' })).toBe(
			'/back-office/referrals'
		);
		const junk = parseReferralListParams(new URLSearchParams('referral_type=x&dispatch_mode=y'));
		expect(junk).toMatchObject({ referralType: 'all', channel: 'all' });
	});
});

describe('referralListTypeOptions (CR-274 FR-4, D-1e)', () => {
	it('gives SA / SM the legacy resource option', () => {
		expect(referralListTypeOptions(null).map((o) => o.value)).toEqual([
			'all',
			'medical-emergency',
			'capacity',
			'resource'
		]);
	});

	it('gives medical_staff no type filter at all', () => {
		expect(referralListTypeOptions(['medical-emergency'])).toEqual([]);
	});
});

describe('resolveReferralCreateStep (CR-274 §1, FR-1, FR-15, AC-2)', () => {
	const step = (qs: string, allowed: Parameters<typeof resolveReferralCreateStep>[1] = null) =>
		resolveReferralCreateStep(new URLSearchParams(qs), allowed);
	const MED = ['medical-emergency'] as const;

	it('shows the two task cards to SA / SM', () => {
		expect(step('')).toEqual({ kind: 'task', tasks: ['hospital', 'transfer'] });
	});

	it('maps each URL to its step', () => {
		expect(step('task=hospital')).toEqual({ kind: 'channel' });
		expect(step('task=hospital&dispatch_mode=m5')).toEqual({
			kind: 'form',
			task: 'hospital',
			channel: 'm5'
		});
		expect(step('task=hospital&dispatch_mode=tracking')).toEqual({
			kind: 'form',
			task: 'hospital',
			channel: 'tracking'
		});
		expect(step('task=transfer')).toEqual({ kind: 'form', task: 'transfer' });
	});

	it('sends unknown or mismatched values back to the task step', () => {
		const home = { kind: 'redirect', to: '/back-office/referrals/new' };
		expect(step('task=resource')).toEqual(home);
		expect(step('task=hospital&dispatch_mode=phone')).toEqual(home);
		expect(step('task=transfer&dispatch_mode=m5')).toEqual(home);
		expect(step('dispatch_mode=m5')).toEqual(home);
	});

	it('skips medical_staff past the single card and refuses transfer', () => {
		const hospital = { kind: 'redirect', to: '/back-office/referrals/new?task=hospital' };
		expect(step('', MED)).toEqual(hospital);
		expect(step('task=transfer', MED)).toEqual(hospital);
		expect(step('task=hospital', MED)).toEqual({ kind: 'channel' });
	});

	it('builds the step URLs of the §1 table', () => {
		expect(referralCreatePath()).toBe('/back-office/referrals/new');
		expect(referralCreatePath({ task: 'transfer' })).toBe(
			'/back-office/referrals/new?task=transfer'
		);
		expect(referralCreatePath({ task: 'hospital', channel: 'm5' })).toBe(
			'/back-office/referrals/new?task=hospital&dispatch_mode=m5'
		);
	});

	it('round-trips the page and drops page 1 or junk', () => {
		expect(parseReferralListParams(new URLSearchParams('page=3')).page).toBe(3);
		for (const bad of ['0', '-2', 'abc', '']) {
			expect(parseReferralListParams(new URLSearchParams(`page=${bad}`)).page).toBe(1);
		}
		expect(buildReferralListHref({ page: 1 })).toBe('/back-office/referrals');
		expect(buildReferralListHref({ status: 'sent', page: 2 })).toBe(
			'/back-office/referrals?status=sent&page=2'
		);
	});
});
