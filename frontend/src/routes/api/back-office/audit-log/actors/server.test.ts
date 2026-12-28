import { beforeEach, describe, expect, it, vi } from 'vitest';

const sessionMock = vi.hoisted(() => vi.fn());
const actorsMock = vi.hoisted(() => vi.fn());

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	authorizeSession: sessionMock
}));
vi.mock('$lib/server/user-service', () => ({ listAuditActors: actorsMock }));
const authorsMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/audit-log-reader', () => ({ auditAuthorsIn: authorsMock }));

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
		['', undefined, undefined],
		['?shelter_code=SH002', 'SH002', expect.any(Function)],
		['?shelter_code=sh002', 'SH002', expect.any(Function)],
		['?shelter_code=_central', '_central', undefined]
	])('gives a system admin the actors of any scope (%s)', async (search, scope, acted) => {
		sessionMock.mockResolvedValue(sa);
		const res = await call(search);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual([{ name: 'a', display_name: 'ก' }]);
		expect(actorsMock).toHaveBeenCalledWith(scope, acted);
	});

	it('refuses a shelter_code that is not a plain code', async () => {
		sessionMock.mockResolvedValue(sa);
		const res = await call('?shelter_code=a/../_users');
		expect(res.status).toBe(422);
		expect(actorsMock).not.toHaveBeenCalled();
	});

	it('keeps a manager inside the shelter they manage', async () => {
		sessionMock.mockResolvedValue(sm);
		expect((await call()).status).toBe(200);
		expect(actorsMock).toHaveBeenCalledWith('SH001', expect.any(Function));
		expect((await call('?shelter_code=SH002')).status).toBe(403);
		expect((await call('?shelter_code=_central')).status).toBe(403);
		expect(actorsMock).toHaveBeenCalledTimes(1);
	});

	it('lists for a shelter only the system admins who wrote in its log', async () => {
		sessionMock.mockResolvedValue(sm);
		authorsMock.mockResolvedValue(new Set(['sa']));
		await call();
		const [, acted] = actorsMock.mock.calls[0];
		expect(await acted(['sa', 'root'])).toEqual(new Set(['sa']));
		expect(authorsMock).toHaveBeenCalledWith('SH001', ['sa', 'root']);
	});

	it('refuses other roles', async () => {
		sessionMock.mockResolvedValue({ ...sm, roles: ['shelter:SH001', 'SH001:kitchen_staff'] });
		expect((await call('?shelter_code=SH001')).status).toBe(403);
	});
});
