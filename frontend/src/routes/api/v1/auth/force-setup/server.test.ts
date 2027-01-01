import { describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from './$types';
import * as couchAdmin from '$lib/server/couch-admin';
import { POST } from './+server';

vi.mock('$lib/db/couch', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/db/couch')>()),
	getSession: vi.fn(async () => ({ name: '0812345678', roles: ['shelter:SH001'] }))
}));

describe('POST /api/v1/auth/force-setup (#1801)', () => {
	it('refuses the retired birth_province question without touching CouchDB', async () => {
		const adminRaw = vi.spyOn(couchAdmin, 'adminRaw');
		const res = await POST({
			request: new Request('http://localhost/api/v1/auth/force-setup', {
				method: 'POST',
				body: JSON.stringify({
					security_question: { question_id: 'birth_province', answer: 'สงขลา' }
				})
			}),
			fetch: vi.fn()
		} as unknown as RequestEvent);

		expect(res.status).toBe(422);
		expect((await res.json()).error.code).toBe('VALIDATION');
		expect(adminRaw).not.toHaveBeenCalled();
	});
});
