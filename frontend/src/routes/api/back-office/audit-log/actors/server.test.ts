import { beforeEach, describe, expect, it, vi } from 'vitest';

const sessionMock = vi.hoisted(() => vi.fn());
const actorsMock = vi.hoisted(() => vi.fn());

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	authorizeSession: sessionMock
}));
vi.mock('$lib/server/user-service', () => ({ listAuditActors: actorsMock }));

import { GET } from './+server';

function call(search = '') {
	const url = new URL(`http://localhost/api/back-office/audit-log/actors${search}`);
	const request = new Request(url, { headers: { cookie: 'AuthSession=x' } });
	return GET({ request, url } as unknown as Parameters<typeof GET>[0]);
}

const sa = { name: 'sa', roles: ['system_admin'], isSA: true };
const sm = { name: 'sm', roles: ['shelter:SH001', 'SH001:shelter_manager'], isSA: false };

beforeEach(() => {
	sessionMock.mockReset();
	actorsMock.mockReset().mockResolvedValue([{ name: 'a', display_name: 'ก' }]);
});

describe('GET /api/back-office/audit-log/actors', () => {
	it.each([
		['', undefined],
		['?shelter_code=SH002', 'SH002'],
		['?shelter_code=_central', '_central']
	])('gives a system admin the actors of any scope (%s)', async (search, scope) => {
		sessionMock.mockResolvedValue(sa);
		const res = await call(search);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual([{ name: 'a', display_name: 'ก' }]);
		expect(actorsMock).toHaveBeenCalledWith(scope);
	});

	it('keeps a manager inside the shelter they manage', async () => {
		sessionMock.mockResolvedValue(sm);
		expect((await call()).status).toBe(200);
		expect(actorsMock).toHaveBeenCalledWith('SH001');
		expect((await call('?shelter_code=SH002')).status).toBe(403);
		expect((await call('?shelter_code=_central')).status).toBe(403);
		expect(actorsMock).toHaveBeenCalledTimes(1);
	});

	it('refuses other roles', async () => {
		sessionMock.mockResolvedValue({ ...sm, roles: ['shelter:SH001', 'SH001:kitchen_staff'] });
		expect((await call('?shelter_code=SH001')).status).toBe(403);
	});
});
