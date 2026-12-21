import { beforeEach, describe, expect, it } from 'vitest';
import { migrateAuditLog } from './audit-log-migration';
import { FakeCouchServer } from './test-support/fake-couch-multi-db';

const entry = (id: string, over: Record<string, unknown> = {}) => ({
	_id: `audit:${id}`,
	type: 'audit',
	schema_v: 2,
	created_by: 'sa',
	action: 'created',
	target_type: 'api_key',
	target_id: '1',
	event: 'api_key.created',
	occurred_at: '2026-12-01T01:00:00.000Z',
	source: 'bff',
	...over
});

describe('migrateAuditLog', () => {
	let couch: FakeCouchServer;
	let deleted: string[];
	const run = (mode: 'dry-run' | 'write') => migrateAuditLog(couch.req, mode);

	beforeEach(() => {
		couch = new FakeCouchServer();
		deleted = [];
		couch.hook = ({ method, path }) => {
			if (method === 'DELETE') deleted.push(path);
			return undefined;
		};
		for (const db of ['registry', 'audit_log']) couch.createDb(db);
		couch.put('registry', { _id: 'shelter:01', type: 'shelter', code: 'SH001' });
		couch.put('registry', entry('01A'));
		couch.put('registry', entry('01B', { target_type: 'user' }));
		couch.put('registry', entry('01C', { shelter_code: 'SH001' }));
		couch.put('registry', entry('01D', { source: 'worker_copy' }));
		couch.put('registry', entry('01E', { created_by: undefined }));
	});

	it('counts without writing by default', async () => {
		expect(await run('dry-run')).toMatchObject({
			found: 5,
			skipped: 3,
			to_copy: 2,
			copied: 0,
			complete: false
		});
		expect(couch.docs('audit_log')).toEqual([]);
	});

	it('copies the entries of no shelter with the same _id and leaves the registry alone', async () => {
		expect(await run('write')).toMatchObject({ copied: 2, complete: true });
		expect(couch.docs('audit_log').map((d) => d._id)).toEqual(['audit:01A', 'audit:01B']);
		expect(couch.get('audit_log', 'audit:01B')).toMatchObject({ target_type: 'user' });
		expect(couch.get('audit_log', 'audit:01B')).not.toHaveProperty('shelter_code');
		expect(couch.docs('registry')).toHaveLength(6);
		expect(deleted).toEqual([]);
	});

	it('does not copy an old shelter copy', async () => {
		await run('write');
		for (const id of ['audit:01C', 'audit:01D', 'audit:01E']) {
			expect(couch.get('audit_log', id)).toBeUndefined();
		}
	});

	it('skips what audit_log already holds, so it can be run again', async () => {
		couch.put('audit_log', entry('01A', { reason: 'written there first' }));
		expect(await run('write')).toMatchObject({ to_copy: 1, copied: 1, complete: true });
		expect(couch.get('audit_log', 'audit:01A')).toMatchObject({ reason: 'written there first' });
		expect(await run('write')).toMatchObject({ to_copy: 0, copied: 0, complete: true });
	});

	it('fails with a hint when audit_log does not exist', async () => {
		couch.dbs.delete('audit_log');
		await expect(run('write')).rejects.toThrow(/audit_log/);
	});

	it('does nothing when registry holds no audit entry', async () => {
		for (const id of ['01A', '01B', '01C', '01D', '01E']) couch.remove('registry', `audit:${id}`);
		expect(await run('write')).toMatchObject({ found: 0, copied: 0, complete: true });
	});
});

const event = (id: string, over: Record<string, unknown> = {}) => ({
	_id: `audit_event:${id}`,
	type: 'audit_event',
	schema_v: 1,
	occurred_at: '2026-11-20T03:00:00.000Z',
	created_at: '2026-11-20T03:00:01.000Z',
	updated_at: '2026-11-20T03:00:01.000Z',
	created_by: 'sa',
	actor: { name: 'sa', kind: 'user' },
	action: 'update',
	event: 'api_key.updated',
	entity: { type: 'api_key', id: '7', label: 'Key 7' },
	shelter_code: null,
	changes: [{ field: 'status', from: 'active', to: 'revoked' }],
	reason: null,
	source: 'bff',
	source_ref: null,
	...over
});

describe('migrateAuditLog: audit_event documents of audit_log', () => {
	let couch: FakeCouchServer;
	let deleted: string[];
	const run = (mode: 'dry-run' | 'write') => migrateAuditLog(couch.req, mode);

	beforeEach(() => {
		couch = new FakeCouchServer();
		deleted = [];
		couch.hook = ({ method, path }) => {
			if (method === 'DELETE') deleted.push(path);
			return undefined;
		};
		for (const db of ['registry', 'audit_log', 'shelter_sh001']) couch.createDb(db);
		couch.put('audit_log', event('01A'));
		couch.put(
			'audit_log',
			event('01B', { shelter_code: 'SH001', entity: { type: 'user', id: 'u1', label: null } })
		);
		couch.put('audit_log', event('01C', { source: 'worker_copy', shelter_code: 'SH001' }));
	});

	it('counts without writing in a dry run', async () => {
		expect(await run('dry-run')).toMatchObject({
			events_found: 3,
			events_skipped: 1,
			events_to_convert: 2,
			events_converted: 0,
			complete: false
		});
		expect(couch.byType('audit_log', 'audit')).toEqual([]);
		expect(couch.byType('shelter_sh001', 'audit')).toEqual([]);
	});

	it('writes an event of no shelter to audit_log as an audit entry under the same ulid', async () => {
		expect(await run('write')).toMatchObject({ events_converted: 2, complete: true });
		expect(couch.get('audit_log', 'audit:01A')).toEqual({
			_id: 'audit:01A',
			_rev: expect.any(String),
			type: 'audit',
			schema_v: 2,
			created_at: '2026-11-20T03:00:01.000Z',
			updated_at: '2026-11-20T03:00:01.000Z',
			created_by: 'sa',
			action: 'update',
			target_type: 'api_key',
			target_id: '7',
			target_label: 'Key 7',
			occurred_at: '2026-11-20T03:00:00.000Z',
			event: 'api_key.updated',
			changes: [{ field: 'status', from: 'active', to: 'revoked' }],
			source: 'bff',
			actor_kind: 'user'
		});
	});

	it("writes an event of a shelter to that shelter's database with its shelter_code", async () => {
		await run('write');
		expect(couch.get('shelter_sh001', 'audit:01B')).toMatchObject({
			type: 'audit',
			shelter_code: 'SH001',
			target_type: 'user',
			target_id: 'u1',
			target_label: null
		});
		expect(couch.get('audit_log', 'audit:01B')).toBeUndefined();
	});

	it('leaves the audit_event documents and the worker copies where they are', async () => {
		await run('write');
		expect(couch.get('audit_log', 'audit_event:01A')).toBeDefined();
		expect(couch.get('audit_log', 'audit_event:01B')).toBeDefined();
		expect(couch.get('audit_log', 'audit:01C')).toBeUndefined();
		expect(couch.get('shelter_sh001', 'audit:01C')).toBeUndefined();
		expect(deleted).toEqual([]);
	});

	it('keeps the stored action name created and drops changes of a create, as the BFF does', async () => {
		couch.put(
			'audit_log',
			event('01D', { action: 'create', event: 'api_key.created', changes: [{ field: 'name' }] })
		);
		await run('write');
		const doc = couch.get('audit_log', 'audit:01D');
		expect(doc).toMatchObject({ action: 'created' });
		expect(doc).not.toHaveProperty('changes');
	});

	it('converts a worker_diff event without the source the new entries do not allow', async () => {
		couch.put(
			'audit_log',
			event('rev:abc', {
				shelter_code: 'SH001',
				source: 'worker_diff',
				source_ref: 'item_master:1',
				actor: { name: 'worker', kind: 'worker' },
				created_by: 'worker',
				changes_unknown: true,
				changes: undefined,
				entity: { type: 'item_master', id: 'item_master:1', label: null }
			})
		);
		await run('write');
		const doc = couch.get('shelter_sh001', 'audit:rev:abc');
		expect(doc).toMatchObject({
			created_by: 'worker',
			actor_kind: 'worker',
			source_ref: 'item_master:1',
			changes_unknown: true
		});
		expect(doc).not.toHaveProperty('source');
	});

	it('keeps a reason and leaves out a null one', async () => {
		couch.put('audit_log', event('01E', { reason: 'ขอโดยผู้บริหาร' }));
		await run('write');
		expect(couch.get('audit_log', 'audit:01E')).toMatchObject({ reason: 'ขอโดยผู้บริหาร' });
		expect(couch.get('audit_log', 'audit:01A')).not.toHaveProperty('reason');
	});

	it('skips what the target already holds, so it can be run again', async () => {
		couch.put('audit_log', { ...event('01A'), _id: 'audit:01A', type: 'audit', reason: 'first' });
		expect(await run('write')).toMatchObject({ events_to_convert: 1, events_converted: 1 });
		expect(couch.get('audit_log', 'audit:01A')).toMatchObject({ reason: 'first' });
		expect(await run('write')).toMatchObject({
			events_to_convert: 0,
			events_converted: 0,
			complete: true
		});
	});

	it('reports an event whose shelter database does not exist, and carries on with the rest', async () => {
		couch.put('audit_log', event('01F', { shelter_code: 'SH404' }));
		const report = await run('write');
		expect(report.events_converted).toBe(2);
		expect(report.failed).toEqual([expect.stringContaining('shelter_sh404')]);
		expect(report.complete).toBe(false);
	});

	it('reports an event it cannot convert instead of writing a broken entry', async () => {
		couch.put('audit_log', event('01G', { entity: undefined }));
		const report = await run('dry-run');
		expect(report.failed).toEqual([expect.stringContaining('audit_event:01G')]);
		expect(report.complete).toBe(false);
		expect(report.events_to_convert).toBe(2);
	});

	it('does nothing when audit_log holds no audit_event', async () => {
		for (const id of ['01A', '01B', '01C']) couch.remove('audit_log', `audit_event:${id}`);
		expect(await run('write')).toMatchObject({
			events_found: 0,
			events_converted: 0,
			complete: true
		});
	});
});
