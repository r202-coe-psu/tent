import { describe, expect, it } from 'vitest';
import type { Evacuee } from './people';
import {
	buildZoningPath,
	classifyScreeningQueueTab,
	classifyZoningQueueTab,
	countPresentOccupantsByZone,
	countStationQueues,
	formatQueueWait,
	intakeStationsPassed,
	isInShelterStatus,
	nextQueueLabel,
	nextScreeningQueueEvacuee,
	parseZoningQrCode,
	recommendZoneKind,
	latestTriageByEvacuee,
	displayTriageLevel,
	pickRecommendedZone,
	resolvePreferredZone,
	sortByZoningQueueSince,
	zoningQueueSince
} from './intake-pipeline';

function ev(partial: {
	status: Evacuee['current_stay']['status'];
	zone?: string | null;
	special_needs?: string[];
	vulnerable_groups?: string[];
	id?: string;
}): Evacuee {
	return {
		_id: partial.id ?? 'evacuee:1',
		type: 'evacuee',
		schema_v: 10,
		first_name: 'ก',
		last_name: 'ข',
		gender: 'other',
		phone: null,
		country: 'TH',
		vulnerable_groups: partial.vulnerable_groups ?? [],
		special_needs: partial.special_needs ?? [],
		household_id: null,
		current_stay: {
			status: partial.status,
			zone: partial.zone ?? null,
			since: '2026-09-03T00:00:00.000Z'
		},
		privacy: { search_excluded: false },
		registered_via: 'web',
		created_at: '2026-09-03T00:00:00.000Z',
		updated_at: '2026-09-03T00:00:00.000Z',
		created_by: 'test',
		shelter_code: 'SH001'
	} as Evacuee;
}

describe('nextQueueLabel', () => {
	it('returns รอแพทย์ when flag on, arriving, no screening', () => {
		expect(
			nextQueueLabel(ev({ status: 'arriving' }), {
				enableMedicalScreening: true,
				hasScreening: false
			})
		).toBe('รอแพทย์');
	});

	it('returns รอโซน when flag on, arriving, has screening', () => {
		expect(
			nextQueueLabel(ev({ status: 'arriving' }), {
				enableMedicalScreening: true,
				hasScreening: true
			})
		).toBe('รอโซน');
	});

	it('returns รอโซน when flag off and arriving', () => {
		expect(
			nextQueueLabel(ev({ status: 'arriving' }), {
				enableMedicalScreening: false,
				hasScreening: false
			})
		).toBe('รอโซน');
	});

	it('returns รอยืนยันถึงโซน when active with zone', () => {
		expect(
			nextQueueLabel(ev({ status: 'active', zone: 'Z1' }), {
				enableMedicalScreening: true,
				hasScreening: true
			})
		).toBe('รอยืนยันถึงโซน');
	});

	it('returns พักแล้ว for room_confirmed', () => {
		expect(
			nextQueueLabel(ev({ status: 'room_confirmed', zone: 'Z1' }), {
				enableMedicalScreening: true,
				hasScreening: true
			})
		).toBe('พักแล้ว');
	});

	it('returns พักแล้ว for temporary_leave with zone', () => {
		expect(
			nextQueueLabel(ev({ status: 'temporary_leave', zone: 'Z1' }), {
				enableMedicalScreening: false,
				hasScreening: false
			})
		).toBe('พักแล้ว');
	});

	it('ignores a stale zone on an arriving record', () => {
		expect(
			nextQueueLabel(ev({ status: 'arriving', zone: 'Z1' }), {
				enableMedicalScreening: true,
				hasScreening: false
			})
		).toBe('รอแพทย์');
		expect(
			nextQueueLabel(ev({ status: 'arriving', zone: 'Z1' }), {
				enableMedicalScreening: true,
				hasScreening: true
			})
		).toBe('รอโซน');
	});
});

describe('isInShelterStatus', () => {
	it('includes active and room_confirmed only', () => {
		expect(isInShelterStatus(ev({ status: 'active', zone: 'Z1' }))).toBe(true);
		expect(isInShelterStatus(ev({ status: 'room_confirmed', zone: 'Z1' }))).toBe(true);
	});

	it('excludes reported-in (arriving) and pre-registered people', () => {
		expect(isInShelterStatus(ev({ status: 'arriving' }))).toBe(false);
		expect(isInShelterStatus(ev({ status: 'arriving', zone: 'Z1' }))).toBe(false);
		expect(isInShelterStatus(ev({ status: 'pre_registered' }))).toBe(false);
		expect(isInShelterStatus(ev({ status: 'reserved' }))).toBe(false);
		expect(isInShelterStatus(ev({ status: 'temporary_leave', zone: 'Z1' }))).toBe(false);
	});
});

describe('classifyZoningQueueTab', () => {
	it('pending when flag off and arriving without zone', () => {
		expect(
			classifyZoningQueueTab(ev({ status: 'arriving' }), {
				enableMedicalScreening: false,
				hasScreening: false
			})
		).toBe('pending');
	});

	it('hides arriving without screening when flag on', () => {
		expect(
			classifyZoningQueueTab(ev({ status: 'arriving' }), {
				enableMedicalScreening: true,
				hasScreening: false
			})
		).toBeNull();
	});

	it('pending when flag on, arriving, screened, no zone', () => {
		expect(
			classifyZoningQueueTab(ev({ status: 'arriving' }), {
				enableMedicalScreening: true,
				hasScreening: true
			})
		).toBe('pending');
	});

	it('awaiting_confirm when active with zone (pending Zone Arrival Confirmation)', () => {
		expect(
			classifyZoningQueueTab(ev({ status: 'active', zone: 'Z1' }), {
				enableMedicalScreening: true,
				hasScreening: true
			})
		).toBe('awaiting_confirm');
	});

	it('assigned when room_confirmed with zone', () => {
		expect(
			classifyZoningQueueTab(ev({ status: 'room_confirmed', zone: 'Z1' }), {
				enableMedicalScreening: true,
				hasScreening: true
			})
		).toBe('assigned');
	});

	it('excludes temporary_leave from assigned (confirmed) zoning tab', () => {
		expect(
			classifyZoningQueueTab(ev({ status: 'temporary_leave', zone: 'Z1' }), {
				enableMedicalScreening: false,
				hasScreening: false
			})
		).toBeNull();
	});

	it('clears checked-in evacuees from pending (Cleared for Zoning) queue', () => {
		expect(
			classifyZoningQueueTab(ev({ status: 'active', zone: 'Z1' }), {
				enableMedicalScreening: true,
				hasScreening: true
			})
		).not.toBe('pending');
	});
});

describe('classifyScreeningQueueTab', () => {
	it('pending for arriving without screening', () => {
		expect(classifyScreeningQueueTab(ev({ status: 'arriving' }), new Set())).toBe('pending');
	});

	it('screened for arriving with screening', () => {
		expect(
			classifyScreeningQueueTab(ev({ status: 'arriving', id: 'evacuee:1' }), new Set(['evacuee:1']))
		).toBe('screened');
	});

	it('clears active (checked-in) from medical queues even when screened', () => {
		expect(
			classifyScreeningQueueTab(
				ev({ status: 'active', zone: 'Z1', id: 'evacuee:1' }),
				new Set(['evacuee:1'])
			)
		).toBeNull();
	});
});

describe('countStationQueues (CR-192)', () => {
	const people = [
		ev({ status: 'pre_registered', id: 'evacuee:pre' }),
		ev({ status: 'kiosk_registered', id: 'evacuee:kiosk' }),
		ev({ status: 'arriving', id: 'evacuee:wait-s2' }),
		ev({ status: 'arriving', id: 'evacuee:screened' }),
		ev({ status: 'active', zone: 'Z1', id: 'evacuee:active' }),
		ev({ status: 'room_confirmed', zone: 'Z1', id: 'evacuee:room' }),
		ev({ status: 'cancelled', id: 'evacuee:cancelled' })
	];
	const screened = new Set(['evacuee:screened']);

	it('counts each station queue with medical screening on', () => {
		expect(countStationQueues(people, screened, { enableMedicalScreening: true })).toEqual({
			station1: { preRegistered: 1, kioskRegistered: 1 },
			station2: 1,
			station3: 1
		});
	});

	it('has no Station 2 queue and sends every arriving person to zoning when screening is off', () => {
		expect(countStationQueues(people, screened, { enableMedicalScreening: false })).toEqual({
			station1: { preRegistered: 1, kioskRegistered: 1 },
			station2: null,
			station3: 2
		});
	});

	it('is all zero for an empty shelter', () => {
		expect(countStationQueues([], new Set(), { enableMedicalScreening: true })).toEqual({
			station1: { preRegistered: 0, kioskRegistered: 0 },
			station2: 0,
			station3: 0
		});
	});
});

describe('reserved in the intake queues (CR-283)', () => {
	const reserved = ev({ status: 'reserved', id: 'evacuee:r' });

	it('waits at Station 1 and shows as pending screening, like pre_registered', () => {
		expect(classifyScreeningQueueTab(reserved, new Set())).toBe('pending');
		expect(countStationQueues([reserved], new Set(), { enableMedicalScreening: true })).toEqual({
			station1: { preRegistered: 1, kioskRegistered: 0 },
			station2: 0,
			station3: 0
		});
	});

	it('is never auto-opened at Station 2', () => {
		expect(nextScreeningQueueEvacuee([reserved], new Set())).toBeNull();
	});
});

describe('nextScreeningQueueEvacuee', () => {
	it('returns the first arriving unscreened person, skipping the one just saved', () => {
		const list = [
			ev({ status: 'pre_registered', id: 'evacuee:p' }),
			ev({ status: 'arriving', id: 'evacuee:a' }),
			ev({ status: 'arriving', id: 'evacuee:b' }),
			ev({ status: 'arriving', id: 'evacuee:c' })
		];
		expect(nextScreeningQueueEvacuee(list, new Set(['evacuee:b']), 'evacuee:a')?._id).toBe(
			'evacuee:c'
		);
		expect(nextScreeningQueueEvacuee(list, new Set())?._id).toBe('evacuee:a');
	});

	it('returns null when only pre-registered or screened people remain', () => {
		const list = [
			ev({ status: 'pre_registered', id: 'evacuee:p' }),
			ev({ status: 'arriving', id: 'evacuee:a' })
		];
		expect(nextScreeningQueueEvacuee(list, new Set(['evacuee:a']))).toBeNull();
	});
});

describe('recommendZoneKind', () => {
	const none = { vulnerable_groups: [], special_needs: [] };

	it('recommends quarantine when EWAR surveillance symptoms are present, even with VG', () => {
		expect(
			recommendZoneKind(
				{ vulnerable_groups: ['wheelchair'], special_needs: [] },
				{ symptoms: ['fever', 'cough'] }
			)
		).toBe('quarantine');
		expect(recommendZoneKind(none, { symptoms: ['watery_diarrhea'], triage: 'green' })).toBe(
			'quarantine'
		);
	});

	it('recommends quarantine for yellow or red triage with no EWAR symptoms', () => {
		expect(recommendZoneKind(none, { symptoms: [], triage: 'yellow' })).toBe('quarantine');
		expect(
			recommendZoneKind(
				{ vulnerable_groups: ['infant'], special_needs: [] },
				{ symptoms: [], triage: 'red' }
			)
		).toBe('quarantine');
	});

	it('uses vulnerable for green triage, no EWAR, and vulnerable groups', () => {
		expect(
			recommendZoneKind(
				{ vulnerable_groups: ['infant'], special_needs: [] },
				{ symptoms: [], triage: 'green' }
			)
		).toBe('vulnerable');
	});

	it('defaults to general without EWAR, triage, or vulnerable tags', () => {
		expect(recommendZoneKind(none, { symptoms: [], triage: 'green' })).toBe('general');
		expect(recommendZoneKind(none, { symptoms: [], triage: null })).toBe('general');
		expect(recommendZoneKind(none, null)).toBe('general');
	});
});

describe('latestTriageByEvacuee', () => {
	const sc = (
		evacuee_id: string,
		screened_at: string,
		triage_level?: 'green' | 'yellow' | 'red'
	) => ({
		evacuee_id,
		screened_at,
		created_at: screened_at,
		triage_level
	});

	it('takes the colour of the latest screening per evacuee, in any input order', () => {
		const map = latestTriageByEvacuee([
			sc('e1', '2026-11-17T10:00:00Z', 'red'),
			sc('e1', '2026-11-17T08:00:00Z', 'green'),
			sc('e2', '2026-11-17T09:00:00Z', 'yellow')
		]);
		expect(map.get('e1')).toBe('red');
		expect(map.get('e2')).toBe('yellow');
	});

	it('gives no colour when the latest screening has none, even if an older one did', () => {
		const map = latestTriageByEvacuee([
			sc('e1', '2026-09-01T08:00:00Z', 'red'),
			sc('e1', '2026-10-01T08:00:00Z')
		]);
		expect(map.has('e1')).toBe(false);
	});

	it('shows a screening saved without a colour as green', () => {
		expect(displayTriageLevel(undefined)).toBe('green');
		expect(displayTriageLevel(null)).toBe('green');
		expect(displayTriageLevel('red')).toBe('red');
	});
});

describe('parseZoningQrCode', () => {
	it('parses zoning and medical paths and bare ids', () => {
		expect(parseZoningQrCode('/onsite/zoning/evacuee:ABC')).toBe('evacuee:ABC');
		expect(parseZoningQrCode('/onsite/medical-screening/evacuee:XYZ')).toBe('evacuee:XYZ');
		expect(parseZoningQrCode('evacuee:BARE')).toBe('evacuee:BARE');
	});

	it('rejects bare station roots', () => {
		expect(parseZoningQrCode('/onsite/zoning')).toBeNull();
		expect(parseZoningQrCode('/onsite/medical-screening')).toBeNull();
	});
});

describe('countPresentOccupantsByZone', () => {
	it('counts Present occupancy: active, room_confirmed, and temporary_leave', () => {
		const counts = countPresentOccupantsByZone([
			ev({ status: 'active', zone: 'A', id: '1' }),
			ev({ status: 'room_confirmed', zone: 'A', id: '2' }),
			ev({ status: 'temporary_leave', zone: 'A', id: '3' }),
			ev({ status: 'arriving', zone: null, id: '4' }),
			ev({ status: 'checked_out', zone: 'A', id: '5' })
		]);
		expect(counts.get('A')).toBe(3);
	});
});

describe('buildZoningPath', () => {
	it('builds path-only deep link', () => {
		expect(buildZoningPath('evacuee:1')).toBe('/onsite/zoning/evacuee:1');
	});

	it('adds focus=zone for scan hand-off', () => {
		expect(buildZoningPath('evacuee:1', { focusZone: true })).toBe(
			'/onsite/zoning/evacuee:1?focus=zone'
		);
	});
});

describe('zoningQueueSince / sortByZoningQueueSince', () => {
	it('prefers the latest screening time over updated_at', () => {
		const e = ev({ status: 'arriving' });
		expect(zoningQueueSince(e, '2026-09-04T10:00:00.000Z')).toBe('2026-09-04T10:00:00.000Z');
		expect(zoningQueueSince(e)).toBe('2026-09-03T00:00:00.000Z');
	});

	it('orders oldest waiting first without mutating input', () => {
		const a = ev({ status: 'arriving', id: 'evacuee:a' });
		const b = ev({ status: 'arriving', id: 'evacuee:b' });
		const input = [a, b];
		const sorted = sortByZoningQueueSince(input, {
			'evacuee:a': '2026-09-04T12:00:00.000Z',
			'evacuee:b': '2026-09-04T08:00:00.000Z'
		});
		expect(sorted.map((e) => e._id)).toEqual(['evacuee:b', 'evacuee:a']);
		expect(input.map((e) => e._id)).toEqual(['evacuee:a', 'evacuee:b']);
	});
});

describe('formatQueueWait', () => {
	const now = new Date('2026-09-04T12:00:00.000Z');

	it('formats minutes, hours and days', () => {
		expect(formatQueueWait('2026-09-04T11:59:40.000Z', now)).toBe('เพิ่งเข้าคิว');
		expect(formatQueueWait('2026-09-04T11:55:00.000Z', now)).toBe('รอ 5 นาที');
		expect(formatQueueWait('2026-09-04T10:00:00.000Z', now)).toBe('รอ 2 ชม.');
		expect(formatQueueWait('2026-09-04T09:50:00.000Z', now)).toBe('รอ 2 ชม. 10 นาที');
		expect(formatQueueWait('2026-09-03T09:00:00.000Z', now)).toBe('รอ 1 วัน 3 ชม.');
	});

	it('returns — for missing or invalid input', () => {
		expect(formatQueueWait(null, now)).toBe('—');
		expect(formatQueueWait('not-a-date', now)).toBe('—');
	});
});

describe('pickRecommendedZone', () => {
	type TestZone = { code: string; type?: string; status?: string };
	const zones: TestZone[] = [
		{ code: 'A', type: 'general' },
		{ code: 'B', type: 'vulnerable', status: 'closed' },
		{ code: 'C', type: 'vulnerable' },
		{ code: 'D' }
	];

	it('returns the first open zone of the recommended kind', () => {
		expect(pickRecommendedZone(zones, 'vulnerable')?.code).toBe('C');
		expect(pickRecommendedZone(zones, 'general')?.code).toBe('A');
	});

	it('treats zones without a type as general', () => {
		expect(pickRecommendedZone<TestZone>([{ code: 'D' }], 'general')?.code).toBe('D');
	});

	it('returns null instead of an unrelated zone when no zone of that kind is open', () => {
		expect(pickRecommendedZone(zones, 'quarantine')).toBeNull();
		expect(
			pickRecommendedZone<TestZone>(
				[{ code: 'B', type: 'vulnerable', status: 'closed' }],
				'vulnerable'
			)
		).toBeNull();
	});
});

describe('resolvePreferredZone (CR-159)', () => {
	const zones = [
		{ code: 'A', status: 'active' },
		{ code: 'B', status: 'closed' }
	];

	it('pre-selects the suggested zone when it is open and there are no EWAR symptoms', () => {
		expect(resolvePreferredZone('A', zones, 'general')).toEqual({ kind: 'use', code: 'A' });
		expect(resolvePreferredZone('A', zones, 'vulnerable')).toEqual({ kind: 'use', code: 'A' });
	});

	it('never pre-selects it when the person has EWAR symptoms (quarantine always wins)', () => {
		expect(resolvePreferredZone('A', zones, 'quarantine')).toEqual({
			kind: 'quarantine_overrides',
			code: 'A'
		});
	});

	it('reports a closed or missing suggested zone instead of selecting it', () => {
		expect(resolvePreferredZone('B', zones, 'general')).toEqual({ kind: 'unavailable', code: 'B' });
		expect(resolvePreferredZone('Z', zones, 'general')).toEqual({ kind: 'unavailable', code: 'Z' });
	});

	it('does nothing when Station 1 left it empty', () => {
		expect(resolvePreferredZone(null, zones, 'general')).toEqual({ kind: 'none' });
		expect(resolvePreferredZone('  ', zones, 'general')).toEqual({ kind: 'none' });
	});
});

describe('intakeStationsPassed', () => {
	it('is 0 before reporting in', () => {
		expect(intakeStationsPassed(undefined, false)).toBe(0);
		expect(intakeStationsPassed({ status: 'pre_registered' }, false)).toBe(0);
		expect(intakeStationsPassed({ status: 'reserved' }, false)).toBe(0);
		expect(intakeStationsPassed({ status: 'kiosk_registered' }, false)).toBe(0);
		expect(intakeStationsPassed({ status: 'cancelled' }, true)).toBe(0);
	});

	it('is 1 once reported in (เช็คอิน)', () => {
		expect(intakeStationsPassed({ status: 'arriving', zone: null }, false)).toBe(1);
	});

	it('is 2 once medically screened (คัดกรอง)', () => {
		expect(intakeStationsPassed({ status: 'arriving', zone: null }, true)).toBe(2);
	});

	it('ignores a stale zone while still arriving', () => {
		expect(intakeStationsPassed({ status: 'arriving', zone: 'Z1' }, false)).toBe(1);
	});

	it('is 3 once given a zone (ที่พัก), screened or not', () => {
		expect(intakeStationsPassed({ status: 'active', zone: 'Z1' }, false)).toBe(3);
		expect(intakeStationsPassed({ status: 'active', zone: 'Z1' }, true)).toBe(3);
		expect(intakeStationsPassed({ status: 'room_confirmed', zone: 'Z1' }, false)).toBe(3);
		expect(intakeStationsPassed({ status: 'temporary_leave', zone: null }, false)).toBe(3);
	});

	it('does not count an active stay without a zone as lodged', () => {
		expect(intakeStationsPassed({ status: 'active', zone: null }, false)).toBe(1);
		expect(intakeStationsPassed({ status: 'active', zone: '' }, true)).toBe(2);
	});
});
