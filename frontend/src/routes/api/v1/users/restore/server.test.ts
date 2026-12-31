import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
	mockRestoreUser,
	mockReadDeletedUser,
	mockRecordAuditedWrites,
	mockAuthorize,
	mockCanGrant
} = vi.hoisted(() => ({
	mockRestoreUser: vi.fn(),
	mockReadDeletedUser: vi.fn(),
	mockRecordAuditedWrites: vi.fn(async () => undefined),
	mockAuthorize: vi.fn(),
	mockCanGrant: vi.fn()
}));

vi.mock('$lib/server/couch-admin', () => {
	class ServiceError extends Error {
		constructor(
			readonly code: string,
			message: string
		) {
			super(message);
		}
	}
	return {
		authorizeUserWrite: mockAuthorize,
		assertCanGrant: mockCanGrant,
		serviceError: (e: unknown) => {
			throw e;
		},
		ServiceError
	};
});
vi.mock('$lib/server/user-service', () => ({
	restoreUser: mockRestoreUser,
	readDeletedUser: mockReadDeletedUser
}));
vi.mock('$lib/server/audit-log', () => ({ recordAuditedWrites: mockRecordAuditedWrites }));
vi.mock('$lib/server/edge-mode', () => ({ assertUsersWritable: vi.fn() }));
vi.mock('$lib/features/volunteers/server/volunteer-access-grant', () => ({
	assertVolunteerVerifiedForAccess: vi.fn()
}));

import { GET, POST } from './+server';

const sa = { name: 'sa', roles: ['system_admin'], isSA: true, shelterCode: null };
const ROLES = ['shelter:SH001', 'SH001:kitchen_staff'];

function get(query: string) {
	const url = new URL(`http://localhost/api/v1/users/restore${query}`);
	return GET({
		request: new Request(url, { headers: { cookie: 'AuthSession=x' } }),
		url
	} as Parameters<typeof GET>[0]);
}

function post(body: Record<string, unknown>, query = '') {
	const url = new URL(`http://localhost/api/v1/users/restore${query}`);
	return POST({
		request: new Request(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', cookie: 'AuthSession=x' },
			body: JSON.stringify(body)
		}),
		url
	} as Parameters<typeof POST>[0]);
}

beforeEach(() => {
	vi.clearAllMocks();
	mockAuthorize.mockResolvedValue(sa);
});

describe('GET /api/v1/users/restore (#1681 FR-11)', () => {
	it('answers the deleted account the caller may restore, scoped to ?shelter_code=', async () => {
		mockReadDeletedUser.mockResolvedValue({ name: 'vol@example.com', deleted_reason: 'ลาออก' });
		const res = await get('?name=vol@example.com&shelter_code=SH001');
		expect(await res.json()).toEqual({
			deleted: { name: 'vol@example.com', deleted_reason: 'ลาออก' }
		});
		expect(mockAuthorize).toHaveBeenCalledWith('AuthSession=x', 'SH001');
		expect(mockReadDeletedUser).toHaveBeenCalledWith('vol@example.com', sa);
	});

	it('refuses a caller who is neither SA nor a shelter manager', async () => {
		mockAuthorize.mockRejectedValue(Object.assign(new Error('no'), { code: 'FORBIDDEN' }));
		await expect(get('?name=a')).rejects.toMatchObject({ code: 'FORBIDDEN' });
		expect(mockReadDeletedUser).not.toHaveBeenCalled();
	});
});

describe('POST /api/v1/users/restore (#1681 FR-12, FR-13)', () => {
	it('checks the roles, restores and records user.restored with the close reason', async () => {
		mockRestoreUser.mockResolvedValue({
			before: { display_name: 'สมชาย', roles: [] },
			after: { display_name: 'สมชาย', roles: ROLES },
			record: { deleted_reason: 'ลาออก' }
		});
		const res = await post({ name: 'vol@example.com', roles: ROLES, password: 'Pass-Word-123' });
		expect(await res.json()).toEqual({ ok: true });
		expect(mockCanGrant).toHaveBeenCalledWith(sa, ROLES);
		expect(mockRestoreUser).toHaveBeenCalledWith(
			'vol@example.com',
			{ roles: ROLES, password: 'Pass-Word-123' },
			sa,
			expect.objectContaining({ verifyVolunteerRoles: expect.any(Function) })
		);
		expect(mockRecordAuditedWrites).toHaveBeenCalledWith(
			expect.objectContaining({
				event: 'user.restored',
				action: 'update',
				entityType: 'user',
				entityId: 'vol@example.com',
				reason: 'ลาออก'
			}),
			['SH001']
		);
	});

	it('restores nothing when the caller may not grant the roles', async () => {
		mockCanGrant.mockImplementation(() => {
			throw Object.assign(new Error('no'), { code: 'FORBIDDEN' });
		});
		await expect(post({ name: 'a', roles: ['system_admin'], password: 'x' })).rejects.toMatchObject(
			{ code: 'FORBIDDEN' }
		);
		expect(mockRestoreUser).not.toHaveBeenCalled();
		expect(mockRecordAuditedWrites).not.toHaveBeenCalled();
	});
});
