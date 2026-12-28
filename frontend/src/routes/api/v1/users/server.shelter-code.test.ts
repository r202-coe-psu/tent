import { beforeEach, describe, expect, it, vi } from 'vitest';

// CR-276 FR-9 (#1560): the per-user routes of the users page name the shelter they work in.

const { authorizeUserWrite, getSession, unlinkGoogleMfa, unlinkThaidMfa } = vi.hoisted(() => ({
	authorizeUserWrite: vi.fn(async () => ({
		name: 'sm02',
		roles: ['shelter:SH002', 'SH002:shelter_manager'],
		isSA: false,
		shelterCode: 'SH002'
	})),
	getSession: vi.fn(async () => ({ name: 'sm02', roles: [] as string[] })),
	unlinkGoogleMfa: vi.fn(async () => undefined),
	unlinkThaidMfa: vi.fn(async () => undefined)
}));

vi.mock('$lib/server/couch-admin', () => ({
	authorizeUserWrite,
	serviceError: vi.fn((e: unknown) => {
		throw e;
	}),
	ServiceError: class extends Error {
		constructor(
			readonly code: string,
			message: string
		) {
			super(message);
		}
	}
}));
vi.mock('$lib/server/user-service', () => ({
	resetUserPasswordByAdmin: vi.fn(async () => ({
		temporary_password: 'calm-river-42',
		user: { display_name: 'Staff', roles: ['shelter:SH002'] }
	})),
	readUserDocForLink: vi.fn(async () => null),
	unlinkGoogleMfa,
	unlinkThaidMfa
}));
vi.mock('$lib/server/staff-card-service', () => ({
	getStaffCardForAdmin: vi.fn(async () => ({ name: 'staff01' })),
	rotateStaffCard: vi.fn(async () => ({ name: 'staff01' }))
}));
vi.mock('$lib/server/audit-log', () => ({ recordAuditedWrites: vi.fn(async () => undefined) }));
vi.mock('$lib/db/couch', () => ({ getSession }));
vi.mock('$lib/server/google-oauth', () => ({ clearMfaOkCookie: vi.fn() }));

import { POST as resetPassword } from './reset-password/+server';
import { GET as staffCard } from './staff-card/+server';
import { POST as rotate } from './staff-card/rotate/+server';
import { POST as googleUnlink } from '../auth/oauth/google/unlink/+server';
import { POST as thaidUnlink } from '../auth/oauth/thaid/unlink/+server';

type Handler = (event: never) => Promise<Response>;

function call(handler: Handler, method: string, path: string, query: string, body?: object) {
	const url = new URL(`http://localhost${path}${query}`);
	const request = new Request(url, {
		method,
		headers: { 'Content-Type': 'application/json', cookie: 'AuthSession=x' },
		body: body ? JSON.stringify(body) : undefined
	});
	return handler({ request, url, fetch, cookies: {} } as never);
}

const routes = [
	['POST reset-password', resetPassword, 'POST', '/api/v1/users/reset-password', '', true],
	['GET staff-card', staffCard, 'GET', '/api/v1/users/staff-card', '?name=staff01', false],
	['POST staff-card/rotate', rotate, 'POST', '/api/v1/users/staff-card/rotate', '', true],
	['POST google/unlink', googleUnlink, 'POST', '/api/v1/auth/oauth/google/unlink', '', true],
	['POST thaid/unlink', thaidUnlink, 'POST', '/api/v1/auth/oauth/thaid/unlink', '', true]
] as const;

describe('per-user routes of the users page name the shelter (CR-276 FR-9)', () => {
	beforeEach(() => vi.clearAllMocks());

	it.each(routes)('%s hands ?shelter_code= to the authorization', async (...route) => {
		const [, handler, method, path, query, hasBody] = route;
		const sep = query ? '&' : '?';
		await call(
			handler as Handler,
			method,
			path,
			`${query}${sep}shelter_code=SH002`,
			hasBody ? { name: 'staff01' } : undefined
		);
		expect(authorizeUserWrite).toHaveBeenCalledWith('AuthSession=x', 'SH002');
	});

	it.each(routes)(
		'%s passes null when the request names no shelter, so a multi-shelter manager gets a 422',
		async (...route) => {
			const [, handler, method, path, query, hasBody] = route;
			await call(
				handler as Handler,
				method,
				path,
				query,
				hasBody ? { name: 'staff01' } : undefined
			);
			expect(authorizeUserWrite).toHaveBeenCalledWith('AuthSession=x', null);
		}
	);

	it.each([
		['google', googleUnlink, unlinkGoogleMfa],
		['thaid', thaidUnlink, unlinkThaidMfa]
	] as const)('a %s self-unlink skips the manager authorization', async (p, handler, unlink) => {
		await call(handler as Handler, 'POST', `/api/v1/auth/oauth/${p}/unlink`, '', {});
		expect(authorizeUserWrite).not.toHaveBeenCalled();
		expect(unlink).toHaveBeenCalledWith('sm02');
	});
});
