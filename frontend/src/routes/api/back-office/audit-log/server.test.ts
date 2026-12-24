import { beforeEach, describe, expect, it, vi } from 'vitest';

const sessionMock = vi.hoisted(() => vi.fn());
const queryMock = vi.hoisted(() => vi.fn());
const adminRaw = vi.hoisted(() => vi.fn());

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	authorizeSession: sessionMock,
	adminRaw
}));
vi.mock('$lib/server/audit-log-reader', () => ({ queryAuditLog: queryMock }));

import { GET } from './+server';

function call(search = '') {
	const url = new URL(`http://localhost/api/back-office/audit-log${search}`);
	const request = new Request(url, { headers: { cookie: 'AuthSession=x' } });
	return GET({ request, url } as unknown as Parameters<typeof GET>[0]);
}

const sm = (codes: string[]) => ({
	name: 'sm',
	roles: codes.flatMap((c) => [`shelter:${c}`, `${c}:shelter_manager`]),
	isSA: false,
	shelterCode: codes[0]
});

beforeEach(() => {
	sessionMock.mockReset();
	queryMock.mockReset().mockResolvedValue({ items: [], total: 0, capped: false });
});

describe('GET /api/back-office/audit-log (CR-259 FR-34/FR-35)', () => {
	it('lets a system admin read every shelter', async () => {
		sessionMock.mockResolvedValue({ name: 'sa', roles: ['system_admin'], isSA: true });
		const res = await call('?entity_type=user');
		expect(res.status).toBe(200);
		expect(queryMock.mock.calls[0][0]).toMatchObject({ entity_type: 'user', limit: 50 });
		expect(queryMock.mock.calls[0][0].shelter_code).toBeUndefined();
	});

	it('scopes a shelter manager to their only shelter when none is given', async () => {
		sessionMock.mockResolvedValue(sm(['SH001']));
		expect((await call()).status).toBe(200);
		expect(queryMock.mock.calls[0][0].shelter_code).toBe('SH001');
	});

	it('refuses a shelter manager asking for another shelter', async () => {
		sessionMock.mockResolvedValue(sm(['SH001']));
		expect((await call('?shelter_code=SH002')).status).toBe(403);
		expect(queryMock).not.toHaveBeenCalled();
	});

	it('asks a manager of several shelters to pick one', async () => {
		sessionMock.mockResolvedValue(sm(['SH001', 'SH002']));
		expect((await call()).status).toBe(422);
		expect((await call('?shelter_code=SH002')).status).toBe(200);
	});

	it('refuses other roles', async () => {
		sessionMock.mockResolvedValue({
			name: 'k',
			roles: ['shelter:SH001', 'SH001:kitchen_staff'],
			isSA: false
		});
		expect((await call('?shelter_code=SH001')).status).toBe(403);
	});

	it('answers 422 for an invalid filter', async () => {
		sessionMock.mockResolvedValue({ name: 'sa', roles: ['system_admin'], isSA: true });
		expect((await call('?limit=999')).status).toBe(422);
	});
});

describe('a volunteer coordinator (CR-259, decision 2026-12-23)', () => {
	const VOLUNTEER = 'org.couchdb.user:vol@example.com';
	const STAFF = 'org.couchdb.user:staff09';
	const target = (id: string, shelter = 'SH001') =>
		`?entity_type=user&entity_id=${encodeURIComponent(id)}&shelter_code=${shelter}`;
	const caller = (...roles: string[]) => ({ name: 'vc', roles, isSA: false });
	const VC = caller('shelter:SH001', 'SH001:volunteer_coordinator');

	beforeEach(() => {
		sessionMock.mockResolvedValue(VC);
		// V1 is linked both ways; V2 only names a staff account.
		const links = [
			{ _id: 'volunteer:V1', user_name: ' vol@example.com ' },
			{ _id: 'volunteer:V2', user_name: 'staff09' }
		];
		const users = [
			{
				_id: VOLUNTEER,
				name: 'vol@example.com',
				roles: [],
				personnel_type: 'volunteer',
				volunteer_id: 'volunteer:V1'
			},
			{ _id: STAFF, name: 'staff09', roles: [], personnel_type: 'staff' }
		];
		adminRaw.mockReset().mockImplementation(async (path: string, _method: string, body) => {
			if (path === '/shelter_sh001/_find') return { status: 200, data: { docs: links } };
			if (path === '/_users/_find') {
				const ids: string[] = body.selector._id.$in;
				return { status: 200, data: { docs: users.filter((u) => ids.includes(u._id)) } };
			}
			return { status: 404, data: null };
		});
	});

	it('reads the account history of a volunteer of their shelter', async () => {
		expect((await call(target(VOLUNTEER))).status).toBe(200);
		expect(queryMock.mock.calls[0][0]).toMatchObject({
			shelter_code: 'SH001',
			entity_type: 'user',
			entity_id: VOLUNTEER
		});
	});

	it('reads it too when they manage another shelter', async () => {
		sessionMock.mockResolvedValue(caller(...VC.roles, 'shelter:SH002', 'SH002:shelter_manager'));
		expect((await call(target(VOLUNTEER))).status).toBe(200);
		expect(queryMock.mock.calls[0][0].shelter_code).toBe('SH001');
	});

	it.each([
		['the whole shelter log', '?shelter_code=SH001'],
		['every account of the shelter', '?entity_type=user&shelter_code=SH001'],
		['no shelter', `?entity_type=user&entity_id=${encodeURIComponent(VOLUNTEER)}`],
		['the central log', target(VOLUNTEER, '_central')],
		['another shelter', target(VOLUNTEER, 'SH002')],
		['another kind of entry', '?entity_type=evacuee&entity_id=evacuee:1&shelter_code=SH001'],
		['a staff account a volunteer profile names', target(STAFF)],
		['an account no volunteer profile names', target('org.couchdb.user:sm01')],
		['an empty account name', target('org.couchdb.user:')]
	])('refuses %s', async (_what, search) => {
		expect((await call(search)).status).toBe(403);
		expect(queryMock).not.toHaveBeenCalled();
	});

	it('refuses a role without the volunteer back-office, without looking the account up', async () => {
		sessionMock.mockResolvedValue(caller('shelter:SH001', 'SH001:registration_staff'));
		expect((await call(target(VOLUNTEER))).status).toBe(403);
		expect(adminRaw).not.toHaveBeenCalled();
	});
});
