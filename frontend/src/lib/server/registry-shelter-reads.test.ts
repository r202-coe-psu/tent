import { beforeEach, describe, expect, it, vi } from 'vitest';

const adminRaw = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	adminRaw
}));

import { listShelterCodes } from './donation-intake';
import { registrySheltersPath } from './registry-design';
import { listShelterMasters } from './shelters.admin';
import { loadCouchBoard } from '$lib/features/volunteers/server/public-board-couch';
import { shelterRefs } from '$lib/features/volunteers/server/public-schedule-action';
import { resolveTicket } from '$lib/features/volunteers/server/public-ticket';

const DOCS = [
	{ _id: 'announcement:1', type: 'announcement' },
	{ _id: 'audit:1', type: 'audit' },
	{ _id: 'shelter:01', type: 'shelter', code: 'SH001', name: 'A', db: 'shelter_sh001' },
	{ _id: 'shelter:02', type: 'shelter', code: 'SH002', name: 'B', db: 'shelter_sh002' },
	{ _id: 'shelter_import_job:1', type: 'shelter_import_job' }
];

/** Ids of the `registry` docs each call downloaded. */
let read: string[][];

beforeEach(() => {
	read = [];
	adminRaw.mockReset().mockImplementation(async (path: string) => {
		const url = new URL(path, 'http://couch');
		if (url.pathname !== '/registry/_all_docs')
			return { status: 200, data: { rows: [], docs: [] } };
		const start = JSON.parse(url.searchParams.get('startkey') ?? '""');
		const end = JSON.parse(url.searchParams.get('endkey') ?? '"￿"');
		const docs = DOCS.filter(({ _id }) => _id >= start && _id <= end);
		read.push(docs.map(({ _id }) => _id));
		return { status: 200, data: { rows: docs.map((doc) => ({ id: doc._id, doc })) } };
	});
});

/** `registry` also holds imports, locks and other docs that listing shelters must not read. */
describe('listing shelters reads only shelter docs from registry', () => {
	it.each([
		['donation intake', listShelterCodes],
		['shelter admin', listShelterMasters],
		['volunteer board', loadCouchBoard],
		['volunteer schedule', shelterRefs],
		['volunteer ticket', () => resolveTicket('token')]
	] as [string, () => Promise<unknown>][])('%s', async (_name, run) => {
		await run();
		expect(read).toEqual([['shelter:01', 'shelter:02']]);
	});

	it('names the range in one place', () => {
		const url = new URL(registrySheltersPath(), 'http://couch');
		expect(url.searchParams.get('include_docs')).toBe('true');
		expect(JSON.parse(url.searchParams.get('startkey')!)).toBe('shelter:');
	});
});
