import { beforeEach, describe, expect, it, vi } from 'vitest';

const adminRawMock = vi.hoisted(() => vi.fn());
const displayNamesMock = vi.hoisted(() => vi.fn());

vi.mock('./couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('./couch-admin')>()),
	adminRaw: adminRawMock
}));
vi.mock('./user-service', () => ({ getDisplayNames: displayNamesMock }));

import { AUDIT_VIEWS } from '$lib/features/shared/server';
import { buildAuditLogDesignDoc } from './audit-log-design';
import { parseAuditLogQuery } from '$lib/features/audit-log/server';
import { auditAuthorsIn, queryAuditLog } from './audit-log-reader';

type Doc = Record<string, unknown> & { _id: string };
type Row = { id: string; key: unknown; value: unknown; doc: Doc };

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
	// Each database runs the views of its own design doc.
	const views = name === 'audit_log' ? buildAuditLogDesignDoc().views : AUDIT_VIEWS;
	const rows: Row[] = [];
	for (const doc of db.docs) {
		new Function('doc', 'emit', `(${views[view].map})(doc);`)(doc, (key: unknown, value: unknown) =>
			rows.push({ id: doc._id, key, value, doc })
		);
	}
	rows.sort((a, b) => compare(b.key, a.key) || compare(b.id, a.id));
	const start = param('startkey');
	const end = param('endkey');
	const inRange = rows.filter((row) => compare(row.key, start) <= 0 && compare(row.key, end) >= 0);
	const startId = url.searchParams.get('startkey_docid');
	const from = startId
		? inRange.findIndex((row) => compare(row.key, start) < 0 || row.id <= startId)
		: 0;
	const skip = (from < 0 ? inRange.length : from) + (param('skip') ?? 0);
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

const idOf = (item: { shelter_code: string | null; _id: string }) =>
	`${item.shelter_code ?? '-'}:${item._id.slice(6)}`;

/** Every page in turn; also checks that the total promised by each one is what comes out. */
async function readAll(params: Record<string, string>) {
	const ids: string[] = [];
	const limit = Number(params.limit ?? 50);
	for (let page = 1; ; page++) {
		const result = await queryAuditLog(query({ ...params, page: String(page) }));
		ids.push(...result.items.map(idOf));
		if (page * limit >= result.total) {
			expect(ids).toHaveLength(result.total);
			return ids;
		}
	}
}

beforeEach(() => {
	adminRawMock
		.mockReset()
		.mockImplementation(async (path: string, _method: string, body?: { keys?: string[] }) =>
			couch(path, body)
		);
	displayNamesMock.mockReset().mockResolvedValue(new Map([['sm.user', 'สมศรี']]));
	dbs = {
		audit_log: { docs: [entry(5, { event: 'api_key.created', target_type: 'api_key' }), entry(2)] },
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
	it('merges audit_log and every shelter, newest first', async () => {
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
		expect(page).toMatchObject({ total: 7, capped: false });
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

	it('reads only the given shelter, never audit_log', async () => {
		expect(await readAll({ shelter_code: 'SH001' })).toEqual([
			'SH001:006',
			'SH001:003',
			'SH001:001'
		]);
		expect(requestedDbs()).toEqual(new Set(['shelter_sh001']));
	});

	it('returns the shelter code upper-cased whatever case was asked for', async () => {
		const page = await queryAuditLog(query({ shelter_code: 'sh001' }));
		expect(page.items.length).toBeGreaterThan(0);
		expect(new Set(page.items.map((i) => i.shelter_code))).toEqual(new Set(['SH001']));
		expect(requestedDbs()).toEqual(new Set(['shelter_sh001']));
	});

	it('reads only audit_log for the central scope', async () => {
		expect(await readAll({ shelter_code: '_central' })).toEqual(['-:005', '-:002']);
		expect(requestedDbs()).toEqual(new Set(['audit_log']));
	});

	it('skips the shelter copies the worker once wrote into audit_log', async () => {
		dbs.audit_log.docs.push(
			entry(7, { shelter_code: 'SH001' }),
			entry(8, { source: 'worker_copy' }),
			entry(9, { type: 'audit_event', shelter_code: 'SH001', source: 'worker_copy' })
		);
		expect(await readAll({ shelter_code: '_central' })).toEqual(['-:005', '-:002']);
		expect((await queryAuditLog(query())).total).toBe(7);
	});

	it('skips them too when audit_log has no design doc', async () => {
		dbs.audit_log.views = false;
		dbs.audit_log.docs.push(
			entry(7, { shelter_code: 'SH001' }),
			entry(8, { source: 'worker_copy' })
		);
		expect(await readAll({ shelter_code: '_central' })).toEqual(['-:005', '-:002']);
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
		dbs.audit_log.docs = [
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
			total: 0,
			capped: false
		});
	});

	it('fails instead of showing a partial log when one database cannot be read', async () => {
		dbs.shelter_sh002.status = 500;
		await expect(queryAuditLog(query())).rejects.toMatchObject({ code: 'INTERNAL' });
	});

	it('opens any page directly and reads only the documents shown on it', async () => {
		const page = await queryAuditLog(query({ limit: '2', page: '3' }));
		expect(page.items.map(idOf)).toEqual(['-:002', 'SH001:001']);
		expect(page.total).toBe(7);
		const keys = adminRawMock.mock.calls.flatMap(([, , body]) => body?.keys ?? []);
		expect(keys.sort()).toEqual(['audit:001', 'audit:002']);
	});

	it('answers an empty page past the last one, with the real total', async () => {
		expect(await queryAuditLog(query({ page: '9' }))).toMatchObject({ items: [], total: 7 });
	});

	it('looks through the newest 10,000 entries only and says so', async () => {
		const many = (count: number, from: number) =>
			Array.from({ length: count }, (_, i) => ({
				...entry(0),
				_id: `audit:${String(from + i).padStart(6, '0')}`,
				occurred_at: new Date(Date.UTC(2026, 0, 1) + (from + i) * 1000).toISOString()
			}));
		dbs = {
			audit_log: { docs: many(10, 0) },
			shelter_sh001: { docs: many(9_000, 1_000) },
			shelter_sh002: { docs: many(3_000, 10_000) }
		};
		const last = await queryAuditLog(query({ limit: '100', page: '100' }));
		expect(last).toMatchObject({ total: 10_000, capped: true });
		expect(last.items.at(-1)?._id).toBe('audit:003000');
	});

	const series = (count: number) =>
		Array.from({ length: count }, (_, i) => ({
			...entry(0),
			_id: `audit:${String(i).padStart(6, '0')}`,
			occurred_at: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString()
		}));

	it('counts every entry once when a new one arrives between two reads', async () => {
		dbs = { audit_log: { docs: [] }, shelter_sh001: { docs: series(2_500) } };
		let reads = 0;
		adminRawMock.mockImplementation(
			async (path: string, _m: string, body?: { keys?: string[] }) => {
				if (path.includes('/_view/audit_') && ++reads === 2) dbs.shelter_sh001.docs.push(entry(9));
				return couch(path, body);
			}
		);
		const page = await queryAuditLog(query({ shelter_code: 'SH001' }));
		expect(reads).toBeGreaterThan(1);
		expect(page.total).toBe(2_500);
	});

	it('is not capped when there are exactly 10,000 entries', async () => {
		dbs = { audit_log: { docs: [] }, shelter_sh001: { docs: series(10_000) } };
		expect(await queryAuditLog(query({ shelter_code: 'SH001' }))).toMatchObject({
			total: 10_000,
			capped: false
		});
	});

	it('finds an entity type or an action older than the newest 10,000 entries', async () => {
		const old = { occurred_at: '2025-01-01T00:00:00.000Z' };
		dbs = {
			audit_log: { docs: [] },
			shelter_sh001: {
				docs: [
					...series(10_001),
					entry(0, { ...old, _id: 'audit:medical', target_type: 'medical' }),
					entry(0, { ...old, _id: 'audit:delete', action: 'delete' }),
					entry(0, {
						...old,
						_id: 'audit:created',
						target_type: 'evacuee',
						action: 'created',
						event: 'evacuee.created'
					}),
					entry(0, {
						...old,
						_id: 'audit:export',
						target_type: 'shelter',
						action: 'export',
						event: undefined,
						reason: 'consulate_export'
					}),
					entry(0, {
						...old,
						_id: 'audit:manual',
						target_type: 'donation',
						action: 'manual_adjust',
						event: undefined,
						reason: 'approve'
					})
				]
			}
		};
		const byType = await queryAuditLog(query({ entity_type: 'medical' }));
		expect(byType).toMatchObject({ total: 1, capped: false });
		expect(byType.items.map(idOf)).toEqual(['SH001:medical']);
		const byAction = await queryAuditLog(query({ action: 'delete' }));
		expect(byAction).toMatchObject({ total: 1, capped: false });
		expect(byAction.items.map(idOf)).toEqual(['SH001:delete']);
		const byCreate = await queryAuditLog(query({ action: 'create' }));
		expect(byCreate).toMatchObject({ total: 1, capped: false });
		expect(byCreate.items.map(idOf)).toEqual(['SH001:created']);
		const byTypeCreate = await queryAuditLog(query({ entity_type: 'evacuee', action: 'create' }));
		expect(byTypeCreate).toMatchObject({ total: 1, capped: false });
		expect(byTypeCreate.items.map(idOf)).toEqual(['SH001:created']);
		const byOther = await queryAuditLog(query({ action: 'other' }));
		expect(byOther).toMatchObject({ total: 2, capped: false });
		expect(byOther.items.map(idOf).sort()).toEqual(['SH001:export', 'SH001:manual']);
		const both = await queryAuditLog(query({ entity_type: 'medical', action: 'delete' }));
		expect(both).toMatchObject({ total: 0, capped: false });
	});

	it('reads less from each database when there are many', async () => {
		dbs = Object.fromEntries(
			Array.from({ length: 200 }, (_, i) => [`shelter_sh${100 + i}`, { docs: [] }])
		);
		dbs.audit_log = { docs: [] };
		await queryAuditLog(query());
		const limits = adminRawMock.mock.calls
			.map(([path]) => new URL(String(path), 'http://couch').searchParams.get('limit'))
			.filter(Boolean)
			.map(Number);
		expect(Math.max(...limits)).toBeLessThan(200);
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
		dbs.audit_log = { docs: [] };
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
		dbs = { audit_log: { docs: [] }, shelter_sh001: { docs } };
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
			audit_log: { docs: [] },
			shelter_sh001: { docs: [about(2, 'evacuee', 'evacuee:1'), person('evacuee:1')] },
			shelter_sh002: {
				docs: [about(1, 'evacuee', 'evacuee:1'), person('evacuee:1', { first_name: 'สมหญิง' })]
			}
		};
		const page = await queryAuditLog(query());
		expect(page.items.map((i) => i.entity.label)).toEqual(['สมชาย ใจดี', 'สมหญิง ใจดี']);
	});

	it('still returns the page when the names cannot be read', async () => {
		dbs = { audit_log: { docs: [] }, shelter_sh001: { docs: [about(1, 'evacuee', 'evacuee:1')] } };
		adminRawMock.mockImplementation(
			async (path: string, _m: string, body?: { keys?: string[] }) => {
				if (body?.keys?.some((key) => !key.startsWith('audit:'))) throw new Error('timeout');
				return couch(path, body);
			}
		);
		const page = await queryAuditLog(query({ shelter_code: 'SH001' }));
		expect(page.items.map((i) => i.entity.label)).toEqual([null]);
	});
});

describe('auditAuthorsIn', () => {
	it('keeps only the names that wrote an entry in the shelter', async () => {
		dbs.shelter_sh001.docs.push(entry(7, { created_by: 'sa.one' }));
		dbs.shelter_sh002.docs.push(entry(8, { created_by: 'sa.two' }));
		const authors = await auditAuthorsIn('SH001', ['sa.one', 'sa.two', 'sm.user']);
		expect([...authors].sort()).toEqual(['sa.one', 'sm.user']);
	});

	it('reads a shelter database without views from its audit: range (external shelter)', async () => {
		dbs.shelter_sh001 = { docs: [entry(7, { created_by: 'sa.one' })], views: false };
		expect([...(await auditAuthorsIn('SH001', ['sa.one', 'sa.two']))]).toEqual(['sa.one']);
	});

	it('finds no one when the shelter database does not exist', async () => {
		expect((await auditAuthorsIn('SH009', ['sa.one'])).size).toBe(0);
	});
});
