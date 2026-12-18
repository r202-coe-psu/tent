// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRemoteRepository } from '$lib/db/repository';
import { createAuditedRepository, onAuditWriteError } from './audited-repository';

vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: { user: { name: 'staff01' } } }));

/** Answers each audit PUT with the next status in `auditStatuses`; every other PUT succeeds. */
function stubCouch(auditStatuses: number[]): string[] {
	const auditPuts: string[] = [];
	vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
		const path = decodeURIComponent(String(url instanceof Request ? url.url : url));
		const id = path.slice(path.lastIndexOf('/') + 1);
		let status = 201;
		if (init?.method === 'PUT' && id.startsWith('audit:')) {
			auditPuts.push(id);
			status = auditStatuses.shift() ?? 201;
		}
		return new Response(JSON.stringify({ ok: true, id, rev: '1-a', _id: id }), { status });
	});
	return auditPuts;
}

const AUDITED = { module: 'registration', types: ['evacuee'] } as const;
const evacuee = { _id: 'evacuee:A', type: 'evacuee', shelter_code: 'SH001', created_at: 't' };

describe('createAuditedRepository over CouchDB', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('retries the entry with the same _id and counts a conflict as written', async () => {
		const auditPuts = stubCouch([500, 409]);
		const failed = vi.fn();
		onAuditWriteError(failed);
		await createAuditedRepository(createRemoteRepository('shelter_sh001'), AUDITED).put(evacuee);
		expect(auditPuts).toHaveLength(2);
		expect(new Set(auditPuts).size).toBe(1);
		expect(failed).not.toHaveBeenCalled();
	});

	it('reports the entry after three failed tries and still returns the saved doc', async () => {
		const auditPuts = stubCouch([500, 500, 500, 500]);
		const failed = vi.fn();
		onAuditWriteError(failed);
		const saved = await createAuditedRepository(
			createRemoteRepository('shelter_sh001'),
			AUDITED
		).put(evacuee);
		expect(saved).toMatchObject({ _id: 'evacuee:A', _rev: '1-a' });
		expect(auditPuts).toHaveLength(3);
		expect(failed).toHaveBeenCalledTimes(1);
	});
});
