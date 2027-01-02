import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
vi.mock('$env/dynamic/private', () => ({ env }));

import { CENTRAL_ONLY_ROUTES, READ_ONLY_ROUTES, refuseAtEdge } from './central-only';

const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];
const ROUTES_DIR = fileURLToPath(new URL('../../../routes', import.meta.url));

/** The error code of the refusal, or null when the request may go on. */
async function refusal(method: string, id: string | null): Promise<string | null> {
	const body = WRITES.includes(method) ? '{}' : undefined;
	const request = new Request('http://localhost/', { method, body });
	const response = refuseAtEdge({ request, route: { id } } as never);
	if (!response) return null;
	expect(response.status).toBe(403);
	const { error } = await response.json();
	expect(error.message).toContain('เฉพาะที่ระบบกลาง');
	return error.code;
}

beforeEach(() => {
	env.DEPLOY_PROFILE = 'edge';
	env.EDGE_MODE = undefined;
});

it.each([...CENTRAL_ONLY_ROUTES, ...READ_ONLY_ROUTES])('%s is a folder of routes', (route) => {
	expect(existsSync(`${ROUTES_DIR}${route}`)).toBe(true);
});

describe('at an edge', () => {
	it.each(CENTRAL_ONLY_ROUTES)('%s is not offered', async (route) => {
		for (const method of ['GET', ...WRITES]) {
			expect(await refusal(method, route), method).toBe('MODULE_DISABLED');
			expect(await refusal(method, `${route}/[id]`), method).toBe('MODULE_DISABLED');
		}
	});

	it.each(READ_ONLY_ROUTES)('%s can only be read', async (route) => {
		for (const id of [route, `${route}/[id]/more`]) {
			expect(await refusal('GET', id)).toBeNull();
			expect(await refusal('HEAD', id)).toBeNull();
			for (const method of WRITES) {
				expect(await refusal(method, id), method).toBe('MODULE_READ_ONLY');
			}
		}
	});

	it.each([
		'/api/back-office/donations',
		'/api/back-office/donations/[query]/approve',
		'/api/v1/kiosk/check-in',
		'/api/v1/kiosk/bootstrap',
		'/api/v1/users/[name]',
		'/api/couch/[...path]',
		'/api/v1/incidents/[id]/actions',
		'/api/back-office/shelters',
		null
	])('%s goes on', async (id) => {
		for (const method of ['GET', ...WRITES]) expect(await refusal(method, id)).toBeNull();
	});

	it('also when only EDGE_MODE says so', async () => {
		env.DEPLOY_PROFILE = undefined;
		env.EDGE_MODE = 'true';
		expect(await refusal('GET', '/api/back-office/referral')).toBe('MODULE_DISABLED');
	});
});

it('refuses nothing at central', async () => {
	env.DEPLOY_PROFILE = 'central';
	for (const route of [...CENTRAL_ONLY_ROUTES, ...READ_ONLY_ROUTES]) {
		expect(await refusal('POST', route)).toBeNull();
	}
});
