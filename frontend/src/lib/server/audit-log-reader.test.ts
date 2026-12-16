import { beforeEach, describe, expect, it, vi } from 'vitest';

const adminRawMock = vi.hoisted(() => vi.fn());
const displayNamesMock = vi.hoisted(() => vi.fn());

vi.mock('./couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('./couch-admin')>()),
	adminRaw: adminRawMock
}));
vi.mock('./user-service', () => ({ getDisplayNames: displayNamesMock }));

import { AUDIT_VIEWS } from '$lib/features/shared/server';
import { parseAuditLogQuery } from '$lib/features/audit-log/server';
import { queryAuditLog } from './audit-log-reader';

type Doc = Record<string, unknown> & { _id: string };
type Row = { id: string; key: unknown; doc: Doc };

/** `views: false` mimics an external shelter, which has no `_design/app` (CR-252). */
type Db = { docs: Doc[]; views?: boolean; status?: number };
let dbs: Record<string, Db>;

const compare = (a: unknown, b: unknown): number => {
	const rank = (v: unknown) => (typeof v === 'string' ? 0 : Array.isArray(v) ? 1 : 2);
	if (rank(a) !== rank(b)) return rank(a) - rank(b);
	if (typeof a === 'string') return a < (b as string) ? -1 : a > (b as string) ? 1 : 0;
	if (Array.isArray(a)) {
		const other = b as unknown[];
		for (let i = 0; i < Math.min(a.length, other.length); i++) {
			const order = compare(a[i], other[i]);
			if (order) return order;
		}
		return a.length - other.length;
	}
	return 0;
};

/** Just enough CouchDB: runs the deployed map functions and the descending range options. */
function couch(path: string, body?: { keys?: string[] }) {
	const url = new URL(path, 'http://couch');
	const [, name, ...rest] = url.pathname.split('/');
	const param = (key: string) => {
		const raw = url.searchParams.get(key);
		return raw === null ? undefined : JSON.parse(raw);
	};
	if (name === 'registry' && rest.at(-1) === 'by_code') {
		const codes = Object.keys(dbs).filter((db) => db.startsWith('shelter_'));
		return { status: 200, data: { rows: codes.map((db) => ({ key: db.slice(8).toUpperCase() })) } };
	}
	const db = dbs[name];
	if (!db) return { status: 404, data: { error: 'not_found', reason: 'Database does not exist.' } };
	if (db.status) return { status: db.status, data: null };
	if (rest[0] === '_all_docs' && body?.keys) {
		const rows = body.keys.map((key) => {
			const doc = db.docs.find((d) => d._id === key);
			return doc ? { id: key, key, doc } : { key, error: 'not_found' };
		});
		return { status: 200, data: { rows } };
	}
	if (rest[0] === '_all_docs') {
		return {
			status: 200,
			data: { rows: db.docs.map((doc) => ({ id: doc._id, key: doc._id, doc })) }
		};
	}
	if (db.views === false) return { status: 404, data: { error: 'not_found', reason: 'missing' } };
	const view = rest.at(-1) as keyof typeof AUDIT_VIEWS;
	const rows: Row[] = [];
	for (const doc of db.docs) {
		new Function('doc', 'emit', `(${AUDIT_VIEWS[view].map})(doc);`)(doc, (key: unknown) =>
			rows.push({ id: doc._id, key, doc })
		);
	}
	rows.sort((a, b) => compare(b.key, a.key) || compare(b.id, a.id));
	const start = param('startkey');
	const end = param('endkey');
	const docid = url.searchParams.get('startkey_docid');
	const inRange = rows.filter((row) => {
		const fromStart = compare(row.key, start);
		if (fromStart > 0 || (fromStart === 0 && docid !== null && row.id > docid)) return false;
		return compare(row.key, end) >= 0;
	});
	const skip = param('skip') ?? 0;
	return { status: 200, data: { rows: inRange.slice(skip, skip + param('limit')) } };
}

const at = (minute: number) => `2026-12-15T00:${String(minute).padStart(2, '0')}:00.000Z`;

function entry(n: number, over: Record<string, unknown> = {}): Doc {
	return {
		_id: `audit:${String(n).padStart(3, '0')}`,
		_rev: '1-a',
		type: 'audit',
		schema_v: 2,
		created_by: 'sm.user',
		action: 'update',
		event: 'shelter.updated',
		target_type: 'shelter',
		target_id: 'SH001',
		target_label: 'A',
		source: 'bff',
		occurred_at: at(n),
		...over
	};
}

const query = (params: Record<string, string> = {}) =>
	parseAuditLogQuery(new URLSearchParams(params));

async function readAll(params: Record<string, string>) {
	const ids: string[] = [];
	let cursor: string | null = null;
	for (let page = 0; page < 50; page++) {
		const result = await queryAuditLog(query({ ...params, ...(cursor ? { cursor } : {}) }));
		ids.push(...result.items.map((item) => `${item.shelter_code ?? '-'}:${item._id.slice(6)}`));
		cursor = result.next_cursor;
		if (!cursor) return ids;
	}
	throw new Error('paging never ended');
}

beforeEach(() => {
	adminRawMock
		.mockReset()
		.mockImplementation(async (path: string, _method: string, body?: { keys?: string[] }) =>
			couch(path, body)
		);
	displayNamesMock.mockReset().mockResolvedValue(new Map([['sm.user', 'สมศรี']]));
	dbs = {
		registry: { docs: [entry(5, { event: 'api_key.created', target_type: 'api_key' }), entry(2)] },
		shelter_sh001: { docs: [entry(6), entry(3), entry(1)] },
		shelter_sh002: { docs: [entry(4), entry(0)] }
	};
});

const requestedDbs = () =>
	new Set(
		adminRawMock.mock.calls
			.map(([path]) => String(path))
			.filter((path) => !path.includes('by_code'))
			.map((path) => path.split('/')[1])
	);

describe('queryAuditLog', () => {
	it('merges registry and every shelter, newest first', async () => {
		const page = await queryAuditLog(query());
		expect(page.items.map((i) => [i.shelter_code, i._id])).toEqual([
			['SH001', 'audit:006'],
			[null, 'audit:005'],
			['SH002', 'audit:004'],
			['SH001', 'audit:003'],
			[null, 'audit:002'],
			['SH001', 'audit:001'],
			['SH002', 'audit:000']
		]);
		expect(page.next_cursor).toBeNull();
		expect(page.items[0].actor.display_name).toBe('สมศรี');
		expect(page.items[0]).not.toHaveProperty('_rev');
	});

	it.each(['1', '2', '3'])('pages through everything once with limit %s', async (limit) => {
		expect(await readAll({ limit })).toEqual([
			'SH001:006',
			'-:005',
			'SH002:004',
			'SH001:003',
			'-:002',
			'SH001:001',
			'SH002:000'
		]);
	});

	it.each(['1', '2', '3'])(
		'never repeats or drops same-instant events, limit %s',
		async (limit) => {
			const same = { occurred_at: at(9) };
			for (const db of Object.values(dbs)) db.docs = [entry(1, same), entry(2, same)];
			const ids = await readAll({ limit });
			expect(ids).toHaveLength(6);
			expect(new Set(ids).size).toBe(6);
		}
	);

	it('reads only the given shelter, never registry', async () => {
		expect(await readAll({ shelter_code: 'SH001' })).toEqual([
			'SH001:006',
			'SH001:003',
			'SH001:001'
		]);
		expect(requestedDbs()).toEqual(new Set(['shelter_sh001']));
	});

	it('finds one target through audit_by_target, a medical entry of the evacuee included', async () => {
		dbs.shelter_sh001.docs = [
			entry(1, { target_type: 'evacuee', target_id: 'evacuee:1' }),
			entry(2, {
				target_type: 'medical',
				target_id: 'medical:1',
				context: { evacuee_id: 'evacuee:1' }
			}),
			entry(3, { target_type: 'evacuee', target_id: 'evacuee:2' })
		];
		expect(
			await readAll({ shelter_code: 'SH001', entity_type: 'evacuee', entity_id: 'evacuee:1' })
		).toEqual(['SH001:002', 'SH001:001']);
		expect(adminRawMock.mock.calls[0][0]).toContain('/_view/audit_by_target?');
	});

	it('filters by actor, action, entity type and date', async () => {
		dbs.registry.docs = [
			entry(1, { created_by: 'sa', action: 'created' }),
			entry(2, { created_by: 'sa', action: 'update' }),
			entry(3, { created_by: 'sa', action: 'created', target_type: 'user' })
		];
		expect(await readAll({ actor: 'sa', action: 'create', entity_type: 'user' })).toEqual([
			'-:003'
		]);
		expect(await readAll({ from: at(2), to: at(3) })).toEqual(['-:003', 'SH001:003', '-:002']);
	});

	it('keeps scanning past rows the filter drops', async () => {
		dbs.shelter_sh001.docs = [
			...Array.from({ length: 40 }, (_, i) => entry(i + 10)),
			entry(1, { action: 'delete' })
		];
		expect(await readAll({ shelter_code: 'SH001', action: 'delete', limit: '2' })).toEqual([
			'SH001:001'
		]);
	});

	it('reads a shelter database without views from its audit: range (external shelter)', async () => {
		dbs.shelter_sh002.views = false;
		dbs.shelter_sh002.docs.push({ ...entry(7), created_by: undefined });
		for (const limit of ['1', '50']) {
			expect((await readAll({ limit })).filter((id) => id.startsWith('SH002'))).toEqual([
				'SH002:004',
				'SH002:000'
			]);
		}
	});

	it('answers an empty page when the shelter database does not exist', async () => {
		expect(await queryAuditLog(query({ shelter_code: 'SH999' }))).toEqual({
			items: [],
			next_cursor: null
		});
	});

	it('fails instead of showing a partial log when one database cannot be read', async () => {
		dbs.shelter_sh002.status = 500;
		await expect(queryAuditLog(query())).rejects.toMatchObject({ code: 'INTERNAL' });
	});

	it('refuses a malformed cursor, one outside the dates and one of another database', async () => {
		const cursor = (over: object) =>
			JSON.stringify({ at: at(3), db: 'shelter_sh001', id: 'audit:003', ...over });
		const bad: Record<string, string>[] = [
			{ cursor: 'nope' },
			{ cursor: cursor({ db: '../_users' }) },
			{ cursor: cursor({}), to: at(2) },
			{ cursor: cursor({ db: 'shelter_sh002' }), shelter_code: 'SH001' }
		];
		for (const params of bad) {
			await expect(queryAuditLog(query(params))).rejects.toMatchObject({ code: 'VALIDATION' });
		}
	});

	it('refuses a shelter code that is not a plain code', async () => {
		await expect(queryAuditLog(query({ shelter_code: 'a/../_users' }))).rejects.toMatchObject({
			code: 'VALIDATION'
		});
		expect(adminRawMock).not.toHaveBeenCalled();
	});

	it('never has more than eight reads in flight', async () => {
		dbs = Object.fromEntries(
			Array.from({ length: 30 }, (_, i) => [`shelter_sh${100 + i}`, { docs: [entry(i)] }])
		);
		dbs.registry = { docs: [] };
		let open = 0;
		let peak = 0;
		adminRawMock.mockImplementation(async (path: string) => {
			open += 1;
			peak = Math.max(peak, open);
			await new Promise((resolve) => setTimeout(resolve, 1));
			open -= 1;
			return couch(path);
		});
		expect((await queryAuditLog(query())).items).toHaveLength(30);
		expect(peak).toBeLessThanOrEqual(8);
	});
});

describe('queryAuditLog: names of people and households', () => {
	const person = (id: string, over: Record<string, unknown> = {}): Doc => ({
		_id: id,
		type: 'evacuee',
		first_name: 'สมชาย',
		last_name: 'ใจดี',
		...over
	});
	const about = (n: number, type: string, id: string, over: Record<string, unknown> = {}) =>
		entry(n, {
			event: `${type}.updated`,
			target_type: type,
			target_id: id,
			target_label: undefined,
			...over
		});
	const labels = async (docs: Doc[]) => {
		dbs = { registry: { docs: [] }, shelter_sh001: { docs } };
		const page = await queryAuditLog(query({ shelter_code: 'SH001' }));
		return page.items.map((item) => item.entity.label);
	};

	it('names the evacuee, the owner of a medical record and the household', async () => {
		expect(
			await labels([
				about(3, 'evacuee', 'evacuee:1'),
				about(2, 'medical', 'medical:1', { context: { evacuee_id: 'evacuee:1' } }),
				about(1, 'household', 'household:1'),
				person('evacuee:1'),
				{ _id: 'household:1', type: 'household', label: 'ครอบครัวใจดี' }
			])
		).toEqual(['สมชาย ใจดี', 'สมชาย ใจดี', 'ครอบครัวใจดี']);
	});

	it('leaves a missing or anonymized person without a name', async () => {
		expect(
			await labels([
				about(2, 'evacuee', 'evacuee:gone'),
				about(1, 'evacuee', 'evacuee:1'),
				person('evacuee:1', { anonymized: true })
			])
		).toEqual([null, null]);
	});

	it('looks a name up only in the database of its own entry', async () => {
		dbs = {
			registry: { docs: [] },
			shelter_sh001: { docs: [about(2, 'evacuee', 'evacuee:1'), person('evacuee:1')] },
			shelter_sh002: {
				docs: [about(1, 'evacuee', 'evacuee:1'), person('evacuee:1', { first_name: 'สมหญิง' })]
			}
		};
		const page = await queryAuditLog(query());
		expect(page.items.map((i) => i.entity.label)).toEqual(['สมชาย ใจดี', 'สมหญิง ใจดี']);
	});

	it('still returns the page when the names cannot be read', async () => {
		dbs = { registry: { docs: [] }, shelter_sh001: { docs: [about(1, 'evacuee', 'evacuee:1')] } };
		adminRawMock.mockImplementation(
			async (path: string, _m: string, body?: { keys?: string[] }) => {
				if (body?.keys) throw new Error('timeout');
				return couch(path);
			}
		);
		const page = await queryAuditLog(query({ shelter_code: 'SH001' }));
		expect(page.items.map((i) => i.entity.label)).toEqual([null]);
	});
});
