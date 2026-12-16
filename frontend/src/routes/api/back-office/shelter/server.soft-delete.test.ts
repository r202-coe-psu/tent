import { beforeEach, describe, expect, it, vi } from 'vitest';
import { error } from '@sveltejs/kit';

const m = vi.hoisted(() => ({
	requireSystemAdmin: vi.fn(),
	softDeleteShelter: vi.fn(),
	restoreShelter: vi.fn(),
	listDeletedShelters: vi.fn(),
	recordAuditedWrite: vi.fn()
}));

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	requireSystemAdmin: m.requireSystemAdmin
}));
vi.mock('$lib/server/shelter-soft-delete', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/shelter-soft-delete')>()),
	softDeleteShelter: m.softDeleteShelter,
	restoreShelter: m.restoreShelter,
	listDeletedShelters: m.listDeletedShelters
}));
vi.mock('$lib/server/audit-log', () => ({ recordAuditedWrite: m.recordAuditedWrite }));

import { ShelterHasOccupantsError } from '$lib/server/shelter-soft-delete';
import { POST as softDelete } from './[code]/delete/+server';
import { POST as restore } from './[code]/restore/+server';
import { GET as listDeleted } from './deleted/+server';

type Handler = (event: never) => Promise<Response>;

function call(handler: Handler, code?: string) {
	const request = new Request('http://localhost/api/back-office/shelter', {
		method: 'POST',
		headers: { cookie: 'AuthSession=x' }
	});
	return handler({ request, params: { code } } as never);
}

const endpoints = [
	['POST [code]/delete', softDelete, m.softDeleteShelter],
	['POST [code]/restore', restore, m.restoreShelter],
	['GET deleted', listDeleted, m.listDeletedShelters]
] as const;

beforeEach(() => {
	for (const fn of Object.values(m)) fn.mockReset();
	m.requireSystemAdmin.mockResolvedValue({ name: 'sa01', roles: ['system_admin'], isSA: true });
	m.recordAuditedWrite.mockResolvedValue(true);
});

describe('CR-277 FR-6 — system admin only', () => {
	it.each(endpoints)('%s answers 403 to a non-SA and does nothing', async (_l, handler, action) => {
		m.requireSystemAdmin.mockImplementation(async () =>
			error(403, 'System admin privileges required')
		);

		const res = await call(handler as Handler, 'SH009');

		expect(res.status).toBe(403);
		expect(m.requireSystemAdmin).toHaveBeenCalledWith('AuthSession=x');
		expect(action).not.toHaveBeenCalled();
		expect(m.recordAuditedWrite).not.toHaveBeenCalled();
	});

	it.each(endpoints)('%s answers 401 without a session', async (_l, handler, action) => {
		m.requireSystemAdmin.mockImplementation(async () => error(401, 'Authentication required'));
		expect((await call(handler as Handler, 'SH009')).status).toBe(401);
		expect(action).not.toHaveBeenCalled();
	});
});

describe('POST [code]/delete', () => {
	it('soft deletes the upper-cased code and records shelter.soft_deleted (FR-18)', async () => {
		m.softDeleteShelter.mockResolvedValue({
			after: { name: 'ศูนย์ทดสอบ', deleted_at: '2026-12-14T05:00:00.000Z', deleted_by: 'sa01' }
		});

		const res = await call(softDelete as Handler, 'sh009');

		expect(res.status).toBe(200);
		expect(m.softDeleteShelter).toHaveBeenCalledWith('SH009', 'sa01');
		expect(await res.json()).toEqual({
			ok: true,
			code: 'SH009',
			deleted_at: '2026-12-14T05:00:00.000Z',
			deleted_by: 'sa01'
		});
		expect(m.recordAuditedWrite).toHaveBeenCalledWith(
			expect.objectContaining({
				actor: 'sa01',
				event: 'shelter.soft_deleted',
				entityType: 'shelter',
				entityId: 'SH009',
				shelterCode: 'SH009'
			})
		);
	});

	it('409 carries the counts by status when people are still in the shelter (FR-7)', async () => {
		m.softDeleteShelter.mockRejectedValue(new ShelterHasOccupantsError(2, { active: 2 }));

		const res = await call(softDelete as Handler, 'SH009');

		expect(res.status).toBe(409);
		expect(await res.json()).toEqual({
			error: { code: 'CONFLICT', message: 'ศูนย์นี้ยังมีผู้พักพิงอยู่ กรุณาปิดศูนย์ก่อนลบ' },
			total: 2,
			by_status: { active: 2 }
		});
		expect(m.recordAuditedWrite).not.toHaveBeenCalled();
	});
});

describe('POST [code]/restore', () => {
	it('restores and records shelter.restored (FR-18)', async () => {
		m.restoreShelter.mockResolvedValue({
			after: { name: 'ศูนย์ทดสอบ', operation_status: 'active' }
		});

		const res = await call(restore as Handler, 'SH009');

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true, code: 'SH009', operation_status: 'active' });
		expect(m.recordAuditedWrite).toHaveBeenCalledWith(
			expect.objectContaining({ event: 'shelter.restored', entityId: 'SH009' })
		);
	});
});

describe('GET deleted', () => {
	it('returns the deleted list without caching', async () => {
		m.listDeletedShelters.mockResolvedValue([{ code: 'SH009' }]);
		const res = await call(listDeleted as Handler);
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('no-store');
		expect(await res.json()).toEqual([{ code: 'SH009' }]);
	});
});
