import { beforeEach, describe, expect, it, vi } from 'vitest';
import { error } from '@sveltejs/kit';

const m = vi.hoisted(() => ({
	requireSystemAdmin: vi.fn(),
	hardDeleteShelter: vi.fn(),
	previewShelterHardDelete: vi.fn(),
	recordAuditedWrite: vi.fn()
}));

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	requireSystemAdmin: m.requireSystemAdmin
}));
vi.mock('$lib/server/shelter-hard-delete', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/shelter-hard-delete')>()),
	hardDeleteShelter: m.hardDeleteShelter,
	previewShelterHardDelete: m.previewShelterHardDelete
}));
vi.mock('$lib/server/audit-log', () => ({ recordAuditedWrite: m.recordAuditedWrite }));

import { ShelterHardDeleteFailedError } from '$lib/server/shelter-hard-delete';
import { DELETE as hardDelete } from './[code]/+server';
import { GET as preview } from './[code]/hard-delete-preview/+server';

type Handler = (event: never) => Promise<Response>;

function call(handler: Handler, code: string, body?: unknown) {
	const request = new Request('http://localhost/api/back-office/shelter/' + code, {
		method: body === undefined ? 'GET' : 'DELETE',
		headers: { cookie: 'AuthSession=x', 'content-type': 'application/json' },
		...(body === undefined ? {} : { body: JSON.stringify(body) })
	});
	return handler({ request, params: { code } } as never);
}

const okSteps = [
	{ step: 'users', status: 'ok', count: 2 },
	{ step: 'catalog-security', status: 'ok' },
	{ step: 'shelter-db', status: 'ok' },
	{ step: 'kiosk-banners', status: 'ok', count: 1 },
	{ step: 'registry-tombstone', status: 'ok' }
];

beforeEach(() => {
	for (const fn of Object.values(m)) fn.mockReset();
	m.requireSystemAdmin.mockResolvedValue({ name: 'sa01', roles: ['system_admin'], isSA: true });
	m.recordAuditedWrite.mockResolvedValue(true);
});

describe('CR-277 FR-6 — hard delete is system admin only', () => {
	it.each([
		['DELETE [code]', hardDelete, m.hardDeleteShelter, { confirm_code: 'SH009' }],
		['GET [code]/hard-delete-preview', preview, m.previewShelterHardDelete, undefined]
	] as const)('%s answers 403 to a non-SA and does nothing', async (_l, handler, action, body) => {
		m.requireSystemAdmin.mockImplementation(async () =>
			error(403, 'System admin privileges required')
		);
		const res = await call(handler as Handler, 'SH009', body);
		expect(res.status).toBe(403);
		expect(action).not.toHaveBeenCalled();
		expect(m.recordAuditedWrite).not.toHaveBeenCalled();
	});
});

describe('DELETE [code]', () => {
	it('hard deletes with the confirm code and records shelter.hard_deleted (FR-18)', async () => {
		m.hardDeleteShelter.mockResolvedValue({
			code: 'SH009',
			name: 'ศูนย์ทดสอบ',
			steps: okSteps,
			users_stripped: 2
		});

		const res = await call(hardDelete as Handler, 'sh009', { confirm_code: 'SH009' });

		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ ok: true, code: 'SH009', steps: okSteps });
		expect(m.hardDeleteShelter).toHaveBeenCalledWith('SH009', 'sa01', 'SH009');
		expect(m.recordAuditedWrite).toHaveBeenCalledTimes(1);
		expect(m.recordAuditedWrite).toHaveBeenCalledWith(
			expect.objectContaining({
				event: 'shelter.hard_deleted',
				action: 'delete',
				actor: 'sa01',
				entityId: 'SH009',
				// `shelter_SH009` is gone by now: the entry belongs in `audit_log`.
				shelterCode: null,
				reason: expect.stringMatching(/^ลบถาวร — ถอดสิทธิ์ผู้ใช้ 2 คน/)
			})
		);
	});

	it('answers 500 with the steps so far when a step fails, and audits the failed run', async () => {
		const failedSteps = [
			{ step: 'users', status: 'ok', count: 2 },
			{ step: 'catalog-security', status: 'ok' },
			{ step: 'shelter-db', status: 'failed', error: 'HTTP 500' }
		];
		m.hardDeleteShelter.mockRejectedValue(
			new ShelterHardDeleteFailedError({
				code: 'SH009',
				name: 'x',
				steps: failedSteps as never,
				users_stripped: 2
			})
		);

		const res = await call(hardDelete as Handler, 'SH009', { confirm_code: 'SH009' });

		expect(res.status).toBe(500);
		expect((await res.json()).steps).toEqual(failedSteps);
		// Steps 1–2 already ran and cannot be undone; a retry would count 0 accounts (FR-18).
		expect(m.recordAuditedWrite).toHaveBeenCalledTimes(1);
		expect(m.recordAuditedWrite).toHaveBeenCalledWith(
			expect.objectContaining({
				event: 'shelter.hard_deleted',
				actor: 'sa01',
				entityId: 'SH009',
				shelterCode: null,
				reason: expect.stringMatching(
					/^ลบถาวรไม่สำเร็จ \(ล้มที่ขั้น shelter-db\) — ถอดสิทธิ์ผู้ใช้ 2 คน/
				)
			})
		);
	});

	it('passes the service status through (409 not deleted, 400 wrong code)', async () => {
		m.hardDeleteShelter.mockImplementationOnce(async () => error(400, 'รหัสยืนยันไม่ตรง'));
		expect((await call(hardDelete as Handler, 'SH009', { confirm_code: 'X' })).status).toBe(400);
		// Nothing ran, so nothing is audited.
		expect(m.recordAuditedWrite).not.toHaveBeenCalled();
	});
});

describe('GET [code]/hard-delete-preview', () => {
	it('returns the user count for the dialog', async () => {
		m.previewShelterHardDelete.mockResolvedValue({ code: 'SH009', name: 'x', user_count: 3 });
		const res = await call(preview as Handler, 'sh009');
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ code: 'SH009', name: 'x', user_count: 3 });
		expect(m.previewShelterHardDelete).toHaveBeenCalledWith('SH009');
	});
});
