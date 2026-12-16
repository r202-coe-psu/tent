import { describe, it, expect, beforeEach, vi } from 'vitest';
import { error } from '@sveltejs/kit';

// PATCH (edit one shelter) must authorize with requireShelterManagerOrSA so a
// shelter_manager can edit their OWN shelter (scope-enforced), not requireAdmin.
const caller = {
	name: 'mgr',
	roles: ['shelter:SH001', 'shelter_manager'],
	isSA: false,
	shelterCode: 'SH001'
};

vi.mock('$lib/server/couch-admin', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/couch-admin')>();
	const c = {
		name: 'mgr',
		roles: ['shelter:SH001', 'shelter_manager'],
		isSA: false,
		shelterCode: 'SH001'
	};
	return {
		...actual,
		requireShelterManagerOrSA: vi.fn().mockResolvedValue(c),
		requireShelterScopeOrSA: vi.fn().mockResolvedValue(c)
	};
});
// CR-243 FR-9: the PATCH asks the close job store whether a job is active. Never the real admin
// CouchDB — without this mock the status-changing cases below would hit a live `central_ops`.
const closeStore = vi.hoisted(() => ({ getActiveJob: vi.fn() }));
vi.mock('$lib/server/shelter-close-job-runtime', () => ({
	getShelterCloseStore: () => closeStore,
	adminCouchReq: vi.fn()
}));
vi.mock('$lib/server/master-data-server', () => ({
	readMasterDoc: vi.fn()
}));
vi.mock('$lib/server/audit-log', () => ({
	recordAuditedWrite: vi.fn(async () => true)
}));
vi.mock('$lib/server/user-service', () => ({
	getDisplayNames: vi.fn().mockResolvedValue(new Map())
}));
vi.mock('$lib/server/shelters.admin', () => ({
	updateMaster: vi.fn().mockResolvedValue({
		id: 'shelter:SH001',
		rev: '2-new',
		before: {} as ShelterMaster,
		after: {} as ShelterMaster
	}),
	findMasterByCode: vi.fn(),
	migrate: vi.fn(),
	nowIso: () => '2026-01-01T00:00:00.000Z'
}));

import { GET, PATCH } from './+server';
import { requireShelterManagerOrSA, requireShelterScopeOrSA } from '$lib/server/couch-admin';
import { updateMaster, findMasterByCode, migrate } from '$lib/server/shelters.admin';
import { readMasterDoc } from '$lib/server/master-data-server';
import { getDisplayNames } from '$lib/server/user-service';
import { recordAuditedWrite } from '$lib/server/audit-log';
import type { MasterData } from '$lib/features/master-data/domain';
import type { ShelterMaster } from '$lib/features/shelters/server';

const mgrMock = vi.mocked(requireShelterManagerOrSA);
const updateMock = vi.mocked(updateMaster);
const readMasterDocMock = vi.mocked(readMasterDoc);

const siteKindDoc = {
	items: [
		{ code: 'evacuation_center', status: 'active' },
		{ code: 'host_house', status: 'active' },
		{ code: 'field_hospital', status: 'inactive' }
	]
} as unknown as MasterData;

/** Run the mutator updateMaster is given against a stored shelter of `storedKind`. */
function useStoredKind(storedKind: string) {
	updateMock.mockImplementation(async (_code, _actor, mutator) => {
		await mutator({ site_kind: storedKind } as ShelterMaster);
		return {
			id: 'shelter:SH001',
			rev: '2-new',
			before: {} as ShelterMaster,
			after: {} as ShelterMaster
		};
	});
}

function callPATCH(code: string, body: unknown = {}) {
	const request = new Request(`http://localhost/api/back-office/shelter/${code}`, {
		method: 'PATCH',
		headers: { cookie: 'AuthSession=abc', 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return PATCH({ request, params: { code } } as unknown as Parameters<typeof PATCH>[0]);
}

beforeEach(() => {
	mgrMock.mockReset().mockResolvedValue(caller);
	updateMock.mockReset().mockResolvedValue({
		id: 'shelter:SH001',
		rev: '2-new',
		before: {} as ShelterMaster,
		after: {} as ShelterMaster
	});
	readMasterDocMock.mockReset().mockResolvedValue(siteKindDoc);
	closeStore.getActiveJob.mockReset().mockResolvedValue(null);
});

describe('PATCH /api/back-office/shelter/[code]', () => {
	it('authorizes via requireShelterManagerOrSA (SM edits own shelter) then updates', async () => {
		const res = await callPATCH('SH001', {});
		expect(mgrMock).toHaveBeenCalledWith('AuthSession=abc', 'SH001');
		expect(updateMock).toHaveBeenCalledTimes(1);
		expect(updateMock.mock.calls[0][1]).toBe('mgr');
		expect(vi.mocked(recordAuditedWrite)).toHaveBeenCalledWith(
			expect.objectContaining({
				actor: 'mgr',
				event: 'shelter.updated',
				action: 'update',
				entityType: 'shelter',
				entityId: 'SH001',
				shelterCode: 'SH001'
			})
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true, code: 'SH001', rev: '2-new' });
	});

	it('does not update when the scope guard rejects a cross-shelter edit', async () => {
		mgrMock.mockImplementationOnce(() => {
			throw error(403, 'not authorised for shelter');
		});
		expect((await callPATCH('SH999', {})).status).toBe(403);
		expect(updateMock).not.toHaveBeenCalled();
	});

	it('patches only the fields the client sent, not schema defaults', async () => {
		await callPATCH('SH001', { name: 'ศูนย์ใหม่' });
		const mutator = updateMock.mock.calls[0][2] as (c: unknown) => {
			patch: Record<string, unknown>;
		};
		const { patch } = mutator({ operation_status: 'closed' });
		expect(patch).toEqual({ name: 'ศูนย์ใหม่' });
	});

	it('leaves closed_at to updateMaster, even when the client sends one', async () => {
		await callPATCH('SH001', { operation_status: 'closed' });
		const mutator = updateMock.mock.calls[0][2] as (c: unknown) => {
			patch: Record<string, unknown>;
		};
		const { patch } = mutator({ operation_status: 'closed' });
		expect(patch.operation_status).toBe('closed');
		expect(patch).not.toHaveProperty('closed_at');
	});

	it('drops deleted_at / deleted_by sent in the body (CR-277: only the delete route sets them)', async () => {
		await callPATCH('SH001', {
			name: 'ศูนย์ใหม่',
			deleted_at: '2026-12-14T00:00:00Z',
			deleted_by: 'someone'
		});
		const mutator = updateMock.mock.calls[0][2] as (c: unknown) => {
			patch: Record<string, unknown>;
		};
		const { patch } = mutator({ operation_status: 'active' });
		expect(patch).toEqual({ name: 'ศูนย์ใหม่' });
	});
});

describe('PATCH /api/back-office/shelter/[code] — capacity is the sum of open zones', () => {
	function runMutator(stored: Partial<ShelterMaster>) {
		let patch: Record<string, unknown> | undefined;
		updateMock.mockImplementation(async (_code, _actor, mutator) => {
			patch = (await mutator({ site_kind: 'host_house', ...stored } as ShelterMaster)).patch;
			return {
				id: 'shelter:SH001',
				rev: '2-new',
				before: {} as ShelterMaster,
				after: {} as ShelterMaster
			};
		});
		return () => patch;
	}

	it('sets capacity from the open zones in the patch', async () => {
		const patchOf = runMutator({});
		const res = await callPATCH('SH001', {
			capacity: 999,
			zones: [
				{ code: 'Z1', name: 'โซนปกติ', capacity: 80, is_default: true },
				{ code: 'Z2', name: 'ลาน', capacity: 30, status: 'closed' }
			]
		});
		expect(res.status).toBe(200);
		expect(patchOf()?.capacity).toBe(80);
	});

	it('rejects zones that leave an internal shelter with none', async () => {
		runMutator({});
		const res = await callPATCH('SH001', { zones: [] });
		expect(res.status).toBe(422);
	});

	it('leaves capacity alone when the body sent no zones', async () => {
		const patchOf = runMutator({});
		await callPATCH('SH001', { name: 'ศูนย์ใหม่' });
		expect(patchOf()).not.toHaveProperty('capacity');
	});

	it('does not derive capacity for an external shelter', async () => {
		const patchOf = runMutator({ is_external: true } as Partial<ShelterMaster>);
		await callPATCH('SH001', { zones: [] });
		expect(patchOf()).not.toHaveProperty('capacity', 0);
	});

	it('drops a capacity sent without zones for an internal shelter', async () => {
		const patchOf = runMutator({});
		const res = await callPATCH('SH001', { capacity: 9999 });
		expect(res.status).toBe(200);
		expect(patchOf()).not.toHaveProperty('capacity');
	});

	it('keeps a capacity sent for an external shelter', async () => {
		const patchOf = runMutator({ is_external: true } as Partial<ShelterMaster>);
		await callPATCH('SH001', { capacity: 75 });
		expect(patchOf()?.capacity).toBe(75);
	});
});

describe('PATCH /api/back-office/shelter/[code] — closing goes through the close route (CR-219 FR-22)', () => {
	/** Run the PATCH against a stored shelter in `stored` status; returns the response status. */
	async function patchAgainst(stored: string, body: unknown): Promise<number> {
		updateMock.mockImplementation(async (_code, _actor, mutator) => {
			await mutator({ operation_status: stored } as ShelterMaster);
			return {
				id: 'shelter:SH001',
				rev: '2-new',
				before: {} as ShelterMaster,
				after: {} as ShelterMaster
			};
		});
		return (await callPATCH('SH001', body)).status;
	}

	it.each(['active', 'standby', 'full_capacity', 'cancelled'])(
		'400 when the PATCH would close a %s shelter directly',
		async (stored) => {
			expect(await patchAgainst(stored, { operation_status: 'closed' })).toBe(400);
		}
	);

	it('allows saving other fields of an already-closed shelter', async () => {
		expect(await patchAgainst('closed', { operation_status: 'closed', name: 'x' })).toBe(200);
	});

	it('allows reopening a closed shelter (FR-25)', async () => {
		expect(await patchAgainst('closed', { operation_status: 'active' })).toBe(200);
	});

	it('answers 403 (not 500) for a manager of another shelter', async () => {
		mgrMock.mockImplementationOnce(() => {
			throw error(403, 'not authorised for shelter');
		});
		const res = await callPATCH('SH999', {});
		expect(res.status).toBe(403);
		expect(await res.json()).toEqual({
			error: { code: 'FORBIDDEN', message: 'not authorised for shelter' }
		});
	});

	it('answers the close block in the contract envelope so the UI can toast it', async () => {
		updateMock.mockImplementation(async (_code, _actor, mutator) => {
			await mutator({ operation_status: 'active' } as ShelterMaster);
			return {
				id: 'shelter:SH001',
				rev: '2-new',
				before: {} as ShelterMaster,
				after: {} as ShelterMaster
			};
		});
		const res = await callPATCH('SH001', { operation_status: 'closed' });
		expect(res.status).toBe(400);
		expect(await res.json()).toEqual({
			error: {
				code: 'VALIDATION',
				message: 'ปิดศูนย์ต้องทำผ่าน POST /api/back-office/shelter/[code]/close'
			}
		});
	});
});

describe('PATCH /api/back-office/shelter/[code] — blocked while a close job is active (CR-243 FR-9)', () => {
	const activeJob = { job_ulid: 'JOB1', status: 'running' };

	/** Run the PATCH against a stored shelter in `stored` status; returns the response. */
	async function patchAgainst(stored: string, body: unknown) {
		updateMock.mockImplementation(async (_code, _actor, mutator) => {
			await mutator({ operation_status: stored } as ShelterMaster);
			return {
				id: 'shelter:SH001',
				rev: '2-new',
				before: {} as ShelterMaster,
				after: {} as ShelterMaster
			};
		});
		return callPATCH('SH001', body);
	}

	beforeEach(() => closeStore.getActiveJob.mockResolvedValue(activeJob));

	it.each([
		['active', 'standby'],
		['standby', 'full_capacity'],
		['closed', 'active']
	])('409 when %s -> %s is attempted (incl. reopening a closed shelter)', async (stored, next) => {
		const res = await patchAgainst(stored, { operation_status: next });
		expect(res.status).toBe(409);
		expect(await res.json()).toEqual({
			error: {
				code: 'CONFLICT',
				message: 'กำลังปิดศูนย์อยู่ เปลี่ยนสถานะศูนย์ไม่ได้ในขณะนี้'
			}
		});
		expect(closeStore.getActiveJob).toHaveBeenCalledWith('SH001');
	});

	it('still answers 400 (CR-219 FR-22) when the PATCH sets closed directly, job or not', async () => {
		expect((await patchAgainst('active', { operation_status: 'closed' })).status).toBe(400);
	});

	it('allows resending the unchanged status together with other fields', async () => {
		expect((await patchAgainst('standby', { operation_status: 'standby', name: 'x' })).status).toBe(
			200
		);
	});

	it('does not even look for a job when the body has no operation_status', async () => {
		expect((await patchAgainst('standby', { name: 'x' })).status).toBe(200);
		expect(closeStore.getActiveJob).not.toHaveBeenCalled();
	});

	it('allows the change once the job is gone', async () => {
		closeStore.getActiveJob.mockResolvedValue(null);
		expect((await patchAgainst('active', { operation_status: 'standby' })).status).toBe(200);
	});
});

describe('PATCH /api/back-office/shelter/[code] — site_kind (CR-198 FR-7/FR-8)', () => {
	it('does not read the master when the body carries no site_kind', async () => {
		useStoredKind('field_hospital');
		const res = await callPATCH('SH001', { name: 'ชื่อใหม่' });
		expect(res.status).toBe(200);
		expect(readMasterDocMock).not.toHaveBeenCalled();
	});

	it('accepts a change to an active kind', async () => {
		useStoredKind('evacuation_center');
		const res = await callPATCH('SH001', { site_kind: 'host_house' });
		expect(res.status).toBe(200);
		expect(readMasterDocMock).toHaveBeenCalledWith('site_kind');
	});

	it('accepts an unchanged kind whose item was deactivated (FR-8)', async () => {
		useStoredKind('field_hospital');
		const res = await callPATCH('SH001', { site_kind: 'field_hospital' });
		expect(res.status).toBe(200);
	});

	it.each(['field_hospital', 'not_in_master'])(
		'rejects a change to %s with the field named',
		async (kind) => {
			useStoredKind('evacuation_center');
			const res = await callPATCH('SH001', { site_kind: kind });
			expect(res.status).toBe(422);
			expect((await res.json()).error.message).toContain('ประเภทศูนย์');
		}
	);
});

describe('PATCH /api/back-office/shelter/[code] — optimistic concurrency + storage points (CR-230)', () => {
	const point = { id: 'p1', name: 'คลัง', types: ['general'] };

	/** Run the mutator against a stored doc at `_rev`; returns the status and what it patched. */
	async function patchAgainst(stored: Record<string, unknown>, body: unknown) {
		let patch: Record<string, unknown> | undefined;
		updateMock.mockImplementation(async (_code, _actor, mutator) => {
			patch = (await mutator(stored as unknown as ShelterMaster)).patch as Record<string, unknown>;
			return {
				id: 'shelter:SH001',
				rev: '3-new',
				before: {} as ShelterMaster,
				after: {} as ShelterMaster
			};
		});
		const res = await callPATCH('SH001', body);
		return { res, patch };
	}

	it('409 with the reload message and no patch when _rev is stale', async () => {
		const { res, patch } = await patchAgainst({ _rev: '2-b' }, { name: 'x', _rev: '1-a' });
		expect(res.status).toBe(409);
		expect((await res.json()).error.message).toContain('กรุณาโหลดใหม่');
		expect(patch).toBeUndefined();
	});

	it('200 when _rev matches, and never writes _rev into the patch', async () => {
		const { res, patch } = await patchAgainst({ _rev: '2-b' }, { name: 'x', _rev: '2-b' });
		expect(res.status).toBe(200);
		expect(patch).toEqual({ name: 'x' });
	});

	it('stays optional: a body without _rev is accepted (e2e/direct callers)', async () => {
		const { res } = await patchAgainst({ _rev: '2-b' }, { name: 'x' });
		expect(res.status).toBe(200);
	});

	it('keeps the stored sub_storage when common_areas is sent without it', async () => {
		const { res, patch } = await patchAgainst(
			{ _rev: '2-b', common_areas: { helipad: false, sub_storage: [point] } },
			{ common_areas: { helipad: true } }
		);
		expect(res.status).toBe(200);
		expect(patch?.common_areas).toEqual({ helipad: true, sub_storage: [point] });
	});

	it('replaces sub_storage when the form sends it', async () => {
		const sent = { id: 'p2', name: 'ใหม่', types: ['general'] };
		const { patch } = await patchAgainst(
			{ _rev: '2-b', common_areas: { sub_storage: [point] } },
			{ common_areas: { sub_storage: [sent] } }
		);
		expect((patch?.common_areas as { sub_storage: unknown[] }).sub_storage).toHaveLength(1);
		expect((patch?.common_areas as { sub_storage: { id: string }[] }).sub_storage[0].id).toBe('p2');
	});

	it('falls back to [] when nothing is stored and sub_storage was not sent', async () => {
		const { patch } = await patchAgainst({ _rev: '2-b' }, { common_areas: { helipad: true } });
		expect(patch?.common_areas).toEqual({ helipad: true, sub_storage: [] });
	});
});

describe('GET /api/back-office/shelter/[code]', () => {
	it('returns the master _rev', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue({ code: 'SH001' } as ShelterMaster);
		vi.mocked(migrate).mockReturnValue({
			code: 'SH001',
			name: 'ศูนย์',
			_rev: '4-abc'
		} as ShelterMaster);
		const request = new Request('http://localhost/api/back-office/shelter/SH001', {
			headers: { cookie: 'AuthSession=abc' }
		});
		const res = await GET({ request, params: { code: 'SH001' } } as unknown as Parameters<
			typeof GET
		>[0]);
		expect(res.status).toBe(200);
		expect((await res.json())._rev).toBe('4-abc');
	});
});

describe('PATCH /api/back-office/shelter/[code] — external shelter (CR-252 FR-4/5/9/10)', () => {
	const saCaller = { name: 'sa', roles: ['system_admin'], isSA: true, shelterCode: null };

	async function patchAgainst(stored: Record<string, unknown>, body: unknown, sa = false) {
		if (sa) mgrMock.mockResolvedValue(saCaller);
		let patch: Record<string, unknown> | undefined;
		updateMock.mockImplementation(async (_code, _actor, mutator) => {
			patch = (await mutator(stored as unknown as ShelterMaster)).patch as Record<string, unknown>;
			return {
				id: 'shelter:SH001',
				rev: '3-new',
				before: {} as ShelterMaster,
				after: {} as ShelterMaster
			};
		});
		const res = await callPATCH('SH001', body);
		return { res, patch };
	}

	const external = { is_external: true, operation_status: 'unknown' };
	const regular = { operation_status: 'active' };

	it.each([
		['regular to external', regular, true],
		['external to regular', external, false]
	])('403 when the PATCH switches %s (FR-9)', async (_n, stored, next) => {
		const { res } = await patchAgainst(stored, { is_external: next }, true);
		expect(res.status).toBe(403);
	});

	it('accepts resending the unchanged is_external and status (the edit form does)', async () => {
		const { res, patch } = await patchAgainst(
			external,
			{ is_external: true, operation_status: 'unknown', name: 'x' },
			false
		);
		expect(res.status).toBe(200);
		expect(patch).toMatchObject({ is_external: true, operation_status: 'unknown', name: 'x' });
	});

	it('403 when a shelter_manager changes the status of an external shelter (FR-10)', async () => {
		const { res } = await patchAgainst(external, { operation_status: 'cancelled' });
		expect(res.status).toBe(403);
	});

	it('lets a system_admin cancel an external shelter (FR-4)', async () => {
		const { res } = await patchAgainst(external, { operation_status: 'cancelled' }, true);
		expect(res.status).toBe(200);
	});

	it.each(['active', 'closed', 'standby'])(
		'422 when a system_admin sets an external shelter to %s',
		async (status) => {
			const { res } = await patchAgainst(external, { operation_status: status }, true);
			expect(res.status).toBe(422);
		}
	);

	it('422 when a regular shelter is set to unknown (FR-5)', async () => {
		const { res } = await patchAgainst(regular, { operation_status: 'unknown' });
		expect(res.status).toBe(422);
	});

	it('rejects a non-https external_url', async () => {
		const { res } = await patchAgainst(external, { external_url: 'http://x.example' }, true);
		expect(res.status).toBe(422);
	});

	it('stores a blank external_url as null', async () => {
		const { patch } = await patchAgainst(external, { external_url: '  ' }, true);
		expect(patch).toMatchObject({ external_url: null });
	});
});

describe('GET /api/back-office/shelter/[code] — parking points (#1352)', () => {
	const pin = {
		id: '01J0000000000000000000000A',
		name: 'ลานจอดหน้าอาคาร',
		note: null,
		lat: 7.0086,
		lng: 100.4747,
		vehicles: []
	};

	async function callGET(stored: Record<string, unknown>) {
		vi.mocked(findMasterByCode).mockResolvedValue({ code: 'SH001' } as ShelterMaster);
		vi.mocked(migrate).mockReturnValue({
			code: 'SH001',
			_rev: '9-old',
			...stored
		} as ShelterMaster);
		const request = new Request('http://localhost/api/back-office/shelter/SH001', {
			headers: { cookie: 'AuthSession=abc' }
		});
		return GET({ request, params: { code: 'SH001' } } as unknown as Parameters<typeof GET>[0]);
	}

	it('returns parking_points as [] for a doc stored without the field', async () => {
		const res = await callGET({ schema_v: 9 });
		expect(res.status).toBe(200);
		expect((await res.json()).parking_points).toEqual([]);
	});

	it('returns the stored parking_points', async () => {
		const res = await callGET({ schema_v: 11, parking_points: [pin] });
		expect((await res.json()).parking_points).toEqual([pin]);
	});
});

describe('GET /api/back-office/shelter/[code] — creator and last editor (CR-259 FR-9)', () => {
	async function callGET(stored: Record<string, unknown>) {
		vi.mocked(findMasterByCode).mockResolvedValue({ code: 'SH001' } as ShelterMaster);
		vi.mocked(migrate).mockReturnValue({ code: 'SH001', _rev: '3-c', ...stored } as ShelterMaster);
		const request = new Request('http://localhost/api/back-office/shelter/SH001', {
			headers: { cookie: 'AuthSession=abc' }
		});
		const res = await GET({ request, params: { code: 'SH001' } } as unknown as Parameters<
			typeof GET
		>[0]);
		return res.json();
	}

	it('returns the usernames with their display names, falling back to the username', async () => {
		vi.mocked(getDisplayNames).mockResolvedValueOnce(new Map([['sa.admin', 'สมชาย ใจดี']]));
		const body = await callGET({ created_by: 'sa.admin', updated_by: 'sm.user' });
		expect(body).toMatchObject({
			created_by: 'sa.admin',
			updated_by: 'sm.user',
			created_by_name: 'สมชาย ใจดี',
			updated_by_name: 'sm.user'
		});
		expect(vi.mocked(getDisplayNames)).toHaveBeenCalledWith(['sa.admin', 'sm.user']);
	});

	it('returns null for a shelter saved before actors were recorded', async () => {
		const body = await callGET({});
		expect(body).toMatchObject({
			created_by: null,
			updated_by: null,
			created_by_name: null,
			updated_by_name: null
		});
	});

	it('still answers with usernames when display names cannot be read', async () => {
		vi.mocked(getDisplayNames).mockRejectedValueOnce(new Error('_users down'));
		const body = await callGET({ created_by: 'sa.admin', updated_by: 'sa.admin' });
		expect(body.created_by_name).toBe('sa.admin');
	});
});

describe('PATCH /api/back-office/shelter/[code] — parking points (#1352)', () => {
	const pin = {
		id: '01J0000000000000000000000A',
		name: 'ลานจอดหน้าอาคาร',
		note: null,
		lat: 7.0086,
		lng: 100.4747,
		vehicles: []
	};

	/** Run the mutator against a stored doc; returns the patch it produced. */
	async function patchFor(body: unknown, stored: Record<string, unknown> = {}) {
		let patch: Record<string, unknown> | undefined;
		updateMock.mockImplementation(async (_code, _actor, mutator) => {
			patch = (await mutator(stored as unknown as ShelterMaster)).patch as Record<string, unknown>;
			return {
				id: 'shelter:SH001',
				rev: '3-new',
				before: {} as ShelterMaster,
				after: {} as ShelterMaster
			};
		});
		const res = await callPATCH('SH001', body);
		return { res, patch };
	}

	it('saves the parking points the form sends', async () => {
		const { res, patch } = await patchFor({ parking_points: [pin] });
		expect(res.status).toBe(200);
		expect(patch?.parking_points).toEqual([pin]);
	});

	it('leaves the stored pins alone when the body omits parking_points (no schema default sent)', async () => {
		const { res, patch } = await patchFor({ name: 'ชื่อใหม่' }, { parking_points: [pin] });
		expect(res.status).toBe(200);
		expect(patch).not.toHaveProperty('parking_points');
	});

	it('writes nothing when a parking point has an empty name', async () => {
		const { res, patch } = await patchFor({ parking_points: [{ ...pin, name: '' }] });
		expect(res.status).not.toBe(200);
		expect(patch).toBeUndefined();
	});

	// Known bug: a zod parse failure in PATCH is not a ServiceError/HTTP error, so serviceOrHttpError
	// answers 500 INTERNAL instead of 400 VALIDATION. Flip to `it` once the route maps ZodError.
	it.fails('answers 400 VALIDATION for an empty parking point name', async () => {
		const { res } = await patchFor({ parking_points: [{ ...pin, name: '' }] });
		expect(res.status).toBe(400);
	});
});

describe('/api/back-office/shelter/[code] — name_short / operating_org / delivery_note (schema_v 12)', () => {
	const values = {
		name_short: 'รร.หาดใหญ่วิทยาลัย',
		operating_org: 'เทศบาลนครหาดใหญ่',
		delivery_note: 'รถบรรทุกเกิน 6 ล้อเข้าไม่ได้'
	};

	async function callGET(stored: Record<string, unknown>) {
		vi.mocked(findMasterByCode).mockResolvedValue({ code: 'SH001' } as ShelterMaster);
		vi.mocked(migrate).mockReturnValue({ code: 'SH001', _rev: '4-d', ...stored } as ShelterMaster);
		const request = new Request('http://localhost/api/back-office/shelter/SH001', {
			headers: { cookie: 'AuthSession=abc' }
		});
		const res = await GET({ request, params: { code: 'SH001' } } as unknown as Parameters<
			typeof GET
		>[0]);
		return res.json();
	}

	/** Run the mutator against a stored doc; returns the patch it produced. */
	async function patchFor(body: unknown, stored: Record<string, unknown> = {}) {
		let patch: Record<string, unknown> | undefined;
		updateMock.mockImplementation(async (_code, _actor, mutator) => {
			patch = (await mutator(stored as unknown as ShelterMaster)).patch as Record<string, unknown>;
			return {
				id: 'shelter:SH001',
				rev: '5-new',
				before: {} as ShelterMaster,
				after: {} as ShelterMaster
			};
		});
		const res = await callPATCH('SH001', body);
		return { res, patch };
	}

	it('GET returns the stored values', async () => {
		expect(await callGET({ schema_v: 12, ...values })).toMatchObject(values);
	});

	it('GET returns null for a doc stored without the fields', async () => {
		expect(await callGET({ schema_v: 11 })).toMatchObject({
			name_short: null,
			operating_org: null,
			delivery_note: null
		});
	});

	it('PATCH saves the values the form sends, trimmed', async () => {
		const { res, patch } = await patchFor({
			name_short: ` ${values.name_short} `,
			operating_org: values.operating_org,
			delivery_note: values.delivery_note
		});
		expect(res.status).toBe(200);
		expect(patch).toMatchObject(values);
	});

	it('PATCH clears a value sent as null or blank', async () => {
		const { res, patch } = await patchFor(
			{ name_short: null, operating_org: '  ', delivery_note: '' },
			values
		);
		expect(res.status).toBe(200);
		expect(patch).toMatchObject({ name_short: null, operating_org: null, delivery_note: null });
	});

	it('PATCH leaves the stored values alone when the body omits them', async () => {
		const { res, patch } = await patchFor({ name: 'ชื่อใหม่' }, values);
		expect(res.status).toBe(200);
		expect(patch).not.toHaveProperty('name_short');
		expect(patch).not.toHaveProperty('operating_org');
		expect(patch).not.toHaveProperty('delivery_note');
	});

	it('PATCH answers 422 and writes nothing for a name_short over 64 characters', async () => {
		const { res, patch } = await patchFor({ name_short: 'ก'.repeat(65) });
		expect(res.status).toBe(422);
		expect(patch).toBeUndefined();
	});
});

describe('GET a deleted shelter (CR-277 FR-11, FR-21)', () => {
	const scopeMock = vi.mocked(requireShelterScopeOrSA);

	async function get(query: string) {
		const request = new Request(`http://localhost/api/back-office/shelter/SH001${query}`, {
			headers: { cookie: 'AuthSession=abc' }
		});
		return GET({ request, params: { code: 'SH001' } } as unknown as Parameters<typeof GET>[0]);
	}

	beforeEach(() => {
		vi.mocked(findMasterByCode).mockReset();
		vi.mocked(findMasterByCode).mockImplementation(async (_code, options) =>
			options?.includeDeleted === 'soft'
				? ({ code: 'SH001', deleted_at: '2026-12-14T00:00:00.000Z' } as ShelterMaster)
				: null
		);
		vi.mocked(migrate).mockImplementation((doc) => doc as ShelterMaster);
	});

	it('answers 404 by default, even to a system admin', async () => {
		scopeMock.mockResolvedValueOnce({
			name: 'sa',
			roles: ['system_admin'],
			isSA: true,
			shelterCode: null
		});
		expect((await get('')).status).toBe(404);
		expect(findMasterByCode).toHaveBeenCalledWith('SH001', { includeDeleted: false });
	});

	it('lets a system admin read it with ?include_deleted=1, deleted_at included', async () => {
		scopeMock.mockResolvedValueOnce({
			name: 'sa',
			roles: ['system_admin'],
			isSA: true,
			shelterCode: null
		});
		const res = await get('?include_deleted=1');
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			code: 'SH001',
			deleted_at: '2026-12-14T00:00:00.000Z'
		});
	});

	it('ignores ?include_deleted=1 from a non-SA', async () => {
		expect((await get('?include_deleted=1')).status).toBe(404);
		expect(findMasterByCode).toHaveBeenCalledWith('SH001', { includeDeleted: false });
	});
});
