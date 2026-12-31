import { beforeEach, describe, expect, it, vi } from 'vitest';

const { readSessionUserCtx, remove } = vi.hoisted(() => ({
	readSessionUserCtx: vi.fn(),
	remove: vi.fn()
}));
vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	readSessionUserCtx
}));
vi.mock('$lib/features/volunteers/server/volunteer-access-grant', () => ({
	deleteVolunteerAccount: remove
}));

import { DELETE } from './+server';

const VC = { name: 'staff03', roles: ['shelter:SH001', 'SH001:volunteer_coordinator'] };
const del = (body: Record<string, unknown>) =>
	DELETE({
		request: new Request('http://localhost/api/v1/volunteer-access/account', {
			method: 'DELETE',
			headers: { 'Content-Type': 'application/json', cookie: 'AuthSession=x' },
			body: JSON.stringify(body)
		})
	} as Parameters<typeof DELETE>[0]);

beforeEach(() => {
	vi.clearAllMocks();
	readSessionUserCtx.mockResolvedValue(VC);
	remove.mockResolvedValue({ outcome: 'deleted' });
});

describe('DELETE /api/v1/volunteer-access/account (CR-221 2026-12-23)', () => {
	it('hands the session caller and only the known fields to the service', async () => {
		const res = await del({
			shelter_code: 'SH001',
			volunteer_id: 'volunteer:V1',
			reason: 'จบภารกิจแล้ว',
			closing_profile: true,
			name: 'sa01',
			roles: ['system_admin']
		});
		expect(await res.json()).toEqual({ ok: true, outcome: 'deleted' });
		expect(remove).toHaveBeenCalledWith(VC, {
			shelter_code: 'SH001',
			volunteer_id: 'volunteer:V1',
			reason: 'จบภารกิจแล้ว',
			closing_profile: true
		});
	});

	it('answers 401 without a session', async () => {
		readSessionUserCtx.mockResolvedValue({ name: null, roles: [] });
		expect((await del({})).status).toBe(401);
		expect(remove).not.toHaveBeenCalled();
	});
});
