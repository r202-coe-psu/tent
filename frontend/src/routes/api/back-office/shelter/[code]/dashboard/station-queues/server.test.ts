import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET } from './+server';
import { requireShelterScopeOrSA, adminRaw, ServiceError } from '$lib/server/couch-admin';
import { findMasterByCode } from '$lib/server/shelters.admin';
import type { ShelterMaster } from '$lib/features/shelters';
import type { RequestEvent } from './$types';

vi.mock('$lib/server/couch-admin', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/couch-admin')>();
	return { ...actual, requireShelterScopeOrSA: vi.fn(), adminRaw: vi.fn() };
});

vi.mock('$lib/server/shelters.admin', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/shelters.admin')>();
	return { ...actual, findMasterByCode: vi.fn() };
});

const SA = { name: 'tester', roles: [], isSA: true, shelterCode: null };

function event(code = 'SH001'): RequestEvent {
	return {
		params: { code },
		request: { headers: { get: () => 'cookie' } }
	} as unknown as RequestEvent;
}

function evacuee(id: string, status: string, zone: string | null = null) {
	return {
		_id: `evacuee:${id}`,
		type: 'evacuee',
		schema_v: 1,
		first_name: 'ก',
		last_name: 'ข',
		current_stay: { status, zone }
	};
}

function screening(evacueeId: string) {
	return { _id: `screening:${evacueeId}`, type: 'screening', evacuee_id: `evacuee:${evacueeId}` };
}

function mockDocs(evacuees: unknown[], screenings: unknown[]) {
	vi.mocked(adminRaw).mockImplementation(async (path: string) => {
		const docs = decodeURIComponent(path).includes('"evacuee:"') ? evacuees : screenings;
		return { status: 200, data: { rows: docs.map((doc) => ({ doc })) } };
	});
}

describe('GET /api/back-office/shelter/[code]/dashboard/station-queues', () => {
	beforeEach(() => {
		vi.resetAllMocks();
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(SA);
	});

	it('returns counts only, never evacuee docs', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue({
			feature_flags: { enable_medical_screening: false }
		} as unknown as ShelterMaster);
		mockDocs(
			[
				evacuee('A', 'pre_registered'),
				evacuee('B', 'kiosk_registered'),
				evacuee('C', 'arriving'),
				evacuee('D', 'active', 'Z1')
			],
			[]
		);

		const res = await GET(event());
		const body = await res.json();

		expect(res.status).toBe(200);
		expect(body).toEqual({
			shelter_code: 'SH001',
			station1: { preRegistered: 1, kioskRegistered: 1 },
			station2: null,
			station3: 1
		});
		expect(JSON.stringify(body)).not.toContain('evacuee:');
	});

	it('holds unscreened arrivals at Station 2 when medical screening is on', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue({
			feature_flags: { enable_medical_screening: true }
		} as unknown as ShelterMaster);
		mockDocs([evacuee('C', 'arriving'), evacuee('E', 'arriving')], [screening('E')]);

		const body = await (await GET(event())).json();

		expect(body.station2).toBe(1);
		expect(body.station3).toBe(1);
	});

	it('rejects a caller outside the shelter scope', async () => {
		vi.mocked(requireShelterScopeOrSA).mockRejectedValue(new ServiceError('FORBIDDEN', 'no'));

		const res = await GET(event());

		expect(res.status).toBe(403);
		expect(adminRaw).not.toHaveBeenCalled();
	});
});
