import { describe, expect, it } from 'vitest';
import type { CouchReq } from './ensure-public-writer';
import {
	AUDIT_LOG_DB,
	AUDIT_LOG_DESIGN_ID,
	buildAuditLogDesignDoc,
	buildAuditLogValidateDocUpdate,
	ensureAuditLogDatabase
} from './audit-log-design';

type Vdu = (
	newDoc: Record<string, unknown>,
	oldDoc: Record<string, unknown> | null,
	userCtx: { name?: string; roles: string[] },
	secObj: Record<string, unknown>
) => void;
const vdu = new Function(`return ${buildAuditLogValidateDocUpdate()}`)() as Vdu;
const BFF = { name: 'admin', roles: ['_admin'] };

const audit = (over: Record<string, unknown> = {}) => ({
	_id: 'audit:01J',
	type: 'audit',
	schema_v: 2,
	created_at: '2026-12-15T00:00:00.000Z',
	updated_at: '2026-12-15T00:00:00.000Z',
	created_by: 'sa',
	action: 'created',
	target_type: 'api_key',
	target_id: '1',
	occurred_at: '2026-12-15T00:00:00.000Z',
	event: 'api_key.created',
	source: 'bff',
	...over
});

const reject = (run: () => void) => {
	try {
		run();
	} catch (e) {
		return (e as { forbidden?: string }).forbidden;
	}
	return null;
};

describe('audit_log validate_doc_update', () => {
	it('lets the BFF append an entry that belongs to no shelter', () => {
		expect(reject(() => vdu(audit(), null, BFF, {}))).toBeNull();
	});

	it('never updates or deletes an entry, even for admins', () => {
		expect(reject(() => vdu(audit({ reason: 'x' }), audit(), BFF, {}))).toMatch(/append-only/);
		expect(reject(() => vdu({ _id: 'audit:01J', _deleted: true }, audit(), BFF, {}))).toMatch(
			/append-only/
		);
	});

	it('binds a system_admin session to its own name and refuses source bff', () => {
		const SA = { name: 'sa', roles: ['system_admin'] };
		expect(reject(() => vdu(audit(), null, SA, {}))).toMatch(/source bff/);
		expect(reject(() => vdu(audit({ source: undefined, created_by: 'x' }), null, SA, {}))).toMatch(
			/created_by/
		);
	});

	it('accepts nothing but audit entries, and design docs only from an admin', () => {
		expect(reject(() => vdu(audit({ type: 'note' }), null, BFF, {}))).toMatch(/only audit/);
		expect(reject(() => vdu({ _id: '_design/app' }, null, BFF, {}))).toBeNull();
		expect(
			reject(() => vdu({ _id: '_design/app' }, null, { name: 'sa', roles: ['system_admin'] }, {}))
		).toMatch(/design/);
	});
});

describe('audit_log views', () => {
	const rowsOf = (view: string, doc: Record<string, unknown>) => {
		const rows: unknown[] = [];
		const { map } = buildAuditLogDesignDoc().views[view];
		new Function('doc', 'emit', `(${map})(doc);`)(doc, (key: unknown) => rows.push(key));
		return rows;
	};

	it('lists an entry without a shelter by time', () => {
		expect(rowsOf('audit_by_occurred_at', audit())).toEqual(['2026-12-15T00:00:00.000Z']);
	});

	it('leaves out the shelter copies the worker once wrote here', () => {
		expect(rowsOf('audit_by_occurred_at', audit({ shelter_code: 'SH001' }))).toEqual([]);
		expect(rowsOf('audit_by_actor', audit({ source: 'worker_copy' }))).toEqual([]);
	});
});

/** An in-memory CouchDB that holds one database: enough for the ensure helper. */
function fakeCouch(initial: { exists: boolean; security?: object } = { exists: false }) {
	const state = {
		exists: initial.exists,
		security: initial.security ?? {},
		design: null as Record<string, unknown> | null,
		calls: [] as string[]
	};
	const couchReq: CouchReq = async (method, path, body) => {
		state.calls.push(`${method} ${path}`);
		if (path === `/${AUDIT_LOG_DB}`) {
			if (method === 'GET') return { status: state.exists ? 200 : 404, data: null };
			state.exists = true;
			return { status: 201, data: { ok: true } };
		}
		if (!state.exists) return { status: 404, data: { error: 'not_found' } };
		if (path === `/${AUDIT_LOG_DB}/_security`) {
			if (method === 'PUT') state.security = body as object;
			return { status: 200, data: state.security };
		}
		if (path === `/${AUDIT_LOG_DB}/${AUDIT_LOG_DESIGN_ID}`) {
			if (method === 'PUT') {
				state.design = { ...(body as object), _rev: '1-a' };
				return { status: 201, data: { ok: true } };
			}
			return state.design
				? { status: 200, data: state.design }
				: { status: 404, data: { error: 'not_found' } };
		}
		throw new Error(`unexpected ${method} ${path}`);
	};
	return { state, couchReq };
}

describe('ensureAuditLogDatabase', () => {
	it('creates the database, its design doc and _security for admins only', async () => {
		const { state, couchReq } = fakeCouch();
		const report = await ensureAuditLogDatabase(couchReq, false);
		expect(report).toEqual({ database: 'created', design: 'deployed', security: 'updated' });
		expect(state.security).toEqual({
			admins: { names: [], roles: ['_admin'] },
			members: { names: [], roles: ['_admin', 'system_admin'] }
		});
		expect(state.design?.validate_doc_update).toBe(buildAuditLogValidateDocUpdate());
	});

	it('changes nothing the second time', async () => {
		const { state, couchReq } = fakeCouch();
		await ensureAuditLogDatabase(couchReq, false);
		state.calls.length = 0;
		const report = await ensureAuditLogDatabase(couchReq, false);
		expect(report).toEqual({
			database: 'existing',
			design: 'current',
			security: 'already_current'
		});
		expect(state.calls.filter((call) => !call.startsWith('GET'))).toEqual([]);
	});

	it('redeploys a design doc written before the module and masked checks (version 1)', async () => {
		const { state, couchReq } = fakeCouch();
		await ensureAuditLogDatabase(couchReq, false);
		state.design = { ...state.design, version: 1 };
		const report = await ensureAuditLogDatabase(couchReq, false);
		expect(report.design).toBe('deployed');
		expect(state.design?.version).toBe(3);
	});

	it('redeploys a design doc that has no audit_by_module view yet (version 2)', async () => {
		const { state, couchReq } = fakeCouch();
		await ensureAuditLogDatabase(couchReq, false);
		const views = { ...(state.design!.views as Record<string, unknown>) };
		delete views.audit_by_module;
		state.design = { ...state.design!, version: 2, views };
		const report = await ensureAuditLogDatabase(couchReq, false);
		expect(report.design).toBe('deployed');
		expect(Object.keys(state.design?.views ?? {})).toContain('audit_by_module');
	});

	it('writes nothing on a dry run', async () => {
		const { state, couchReq } = fakeCouch();
		const report = await ensureAuditLogDatabase(couchReq, true);
		expect(report).toEqual({ database: 'created', design: 'deployed', security: 'updated' });
		expect(state.calls.filter((call) => !call.startsWith('GET'))).toEqual([]);
	});
});
