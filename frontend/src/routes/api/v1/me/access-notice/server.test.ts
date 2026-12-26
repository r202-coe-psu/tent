import { describe, it, expect, vi, afterEach } from 'vitest';
import type { RequestEvent } from './$types';

const readMyAccessNotice = vi.hoisted(() => vi.fn());
vi.mock('$lib/features/volunteers/server/my-access-notice', () => ({ readMyAccessNotice }));

import { GET } from './+server';

afterEach(() => {
	vi.restoreAllMocks();
	readMyAccessNotice.mockReset();
});

function sessionAnswers(name: string | null) {
	return vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValue(Response.json({ userCtx: { name, roles: [] } }));
}

function get(cookie?: string) {
	return GET({
		request: new Request('http://localhost/api/v1/me/access-notice', {
			headers: cookie ? { cookie } : {}
		})
	} as unknown as RequestEvent);
}

describe('/api/v1/me/access-notice +server (#1077)', () => {
	it.each([
		['no cookie', undefined],
		['a cookie CouchDB does not accept', 'AuthSession=expired']
	])('answers 401 with %s and reads no audit', async (_label, cookie) => {
		sessionAnswers(null);

		const res = await get(cookie);

		expect(res.status).toBe(401);
		expect(await res.json()).toEqual({ error: 'UNAUTHENTICATED' });
		expect(readMyAccessNotice).not.toHaveBeenCalled();
	});

	it('answers only about the signed-in account', async () => {
		const fetchSpy = sessionAnswers('vol@example.com');
		const notice = {
			kind: 'ended',
			shelter_code: 'SH001',
			shelter_name: 'ศูนย์หนึ่ง',
			role: 'SH001:kitchen_staff',
			reason: 'expired',
			ended_at: '2026-11-20T00:00:00.000Z'
		};
		readMyAccessNotice.mockResolvedValue(notice);

		const res = await get('AuthSession=ok');

		expect(res.status).toBe(200);
		expect(res.headers.get('Cache-Control')).toBe('no-store');
		expect(await res.json()).toEqual(notice);
		expect(readMyAccessNotice).toHaveBeenCalledExactlyOnceWith('vol@example.com');
		// The name comes from CouchDB's `_session` for this cookie, not from the request.
		const [, init] = fetchSpy.mock.calls[0];
		expect(new Headers(init?.headers).get('Cookie')).toBe('AuthSession=ok');
	});

	it('answers 500, never "no access yet", when the notice cannot be read (A3-4)', async () => {
		sessionAnswers('vol@example.com');
		readMyAccessNotice.mockRejectedValue(new Error('registry down'));

		const res = await get('AuthSession=ok');

		expect(res.status).toBe(500);
		expect(await res.json()).toMatchObject({ error: { code: 'INTERNAL' } });
	});
});
