import { afterEach, describe, expect, it, vi } from 'vitest';
import { INCIDENT_CASES } from '$lib/testing/incident-cases';
import { incidentCreateSchema, type IncidentCreateData } from '../domain/incident';
import { incidentRepository } from './incident.adapter';
import { IncidentApiRepository } from './incident.api';
import { IncidentRemoteRepository } from './incident.remote';

const ID = 'shelter_incident:01K0000000000000000000000A';
const ROLES = ['shelter:SH001', 'SH001:security_officer'];
const ACTOR = { name: 'sec01', roles: ROLES, shelterCode: 'SH001' };
const data = { title: 'ก', occurred_at: '2026-09-22T08:30:00+07:00' } as IncidentCreateData;
const notFound = () =>
	Response.json({ error: { code: 'NOT_FOUND', message: 'ไม่พบ' } }, { status: 404 });

/** The adapter in front of these answers, and what it sent. */
function setup(...answers: (() => Response)[]) {
	const sent: { method?: string; url: string; body?: Record<string, unknown> }[] = [];
	const fetchFn: typeof fetch = async (url, init) => {
		const body = init?.body ? JSON.parse(String(init.body)) : undefined;
		sent.push({ method: init?.method, url: String(url), ...(body && { body }) });
		return (answers.length > 1 ? answers.shift()! : answers[0])();
	};
	return { repo: new IncidentApiRepository('SH001', fetchFn), sent };
}

// What FastAPI does with these requests is in `incident.contract.ts`, run with CONTRACT_API_URL.
describe('IncidentApiRepository', () => {
	it('names the shelter and the incident in every request', async () => {
		const { repo, sent } = setup(() => Response.json({ items: [] }));

		expect(await repo.list()).toEqual([]);
		await repo.get(ID);
		await repo.act(ID, { kind: 'status', to: 'resolved', note: 'ข' });

		const one = '/api/v1/incidents/shelter_incident%3A01K0000000000000000000000A';
		expect(sent).toEqual([
			{ method: 'GET', url: '/api/v1/incidents?shelter_code=SH001' },
			{ method: 'GET', url: `${one}?shelter_code=SH001` },
			{
				method: 'POST',
				url: `${one}/actions?shelter_code=SH001`,
				body: { action: 'status', to: 'resolved', note: 'ข' }
			}
		]);
	});

	it('creates under one id, also when the first answer is lost', async () => {
		const { repo, sent } = setup(
			() => new Response('', { status: 502 }),
			() => Response.json({ _id: ID }, { status: 201 })
		);

		await repo.create(data);
		await repo.create(data);

		const [first, second, other] = sent.map((request) => request.body!);
		expect(first).toEqual({
			title: 'ก',
			id: expect.stringMatching(/^shelter_incident:[0-9A-HJKMNP-TV-Z]{26}$/),
			occurred_at: '2026-09-22T01:30:00.000Z'
		});
		expect(second).toEqual(first);
		expect(other.id).not.toBe(first.id);
	});

	it('does not send an action twice: the first may have been stored', async () => {
		const { repo, sent } = setup(() => new Response('', { status: 502 }));

		await expect(repo.act(ID, { kind: 'note', note: 'ก' })).rejects.toThrow();
		expect(sent).toHaveLength(1);
	});

	it('has no incident where FastAPI has none', async () => {
		const { repo } = setup(notFound);

		expect(await repo.get(ID)).toBeNull();
		await expect(repo.act(ID, { kind: 'note', note: 'ก' })).rejects.toThrow(
			'ไม่พบบันทึกเหตุการณ์นี้'
		);
	});
});

describe('incidentRepository', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('is the adapter of the route', () => {
		expect(incidentRepository('fastapi', 'SH001')).toBeInstanceOf(IncidentApiRepository);
		expect(incidentRepository('legacy', 'SH001')).toBeInstanceOf(IncidentRemoteRepository);
	});

	it.each([
		['legacy', '/shelter_sh001/_all_docs'],
		['fastapi', '/api/v1/incidents']
	] as const)('writes over %s and nothing else', async (route, path) => {
		const fetchFn = vi.fn<typeof fetch>(async () => Response.json({ rows: [], ok: true }));
		vi.stubGlobal('fetch', fetchFn);

		const report = incidentCreateSchema.parse(INCIDENT_CASES.create.base);
		await incidentRepository(route, 'SH001').create(report, ACTOR);

		const urls = fetchFn.mock.calls.map(([url]) => String(url));
		expect(urls[0]).toContain(path);
		expect(urls.every((url) => url.includes('/api/v1/') === (route === 'fastapi'))).toBe(true);
	});
});
