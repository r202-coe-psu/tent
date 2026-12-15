import { beforeEach, describe, expect, it } from 'vitest';
import { migrateAuditLog, toAuditEntry, type StoredAuditEvent } from './audit-log-migration';
import { FakeCouchServer } from './test-support/fake-couch-multi-db';

const event = (over: Partial<StoredAuditEvent> = {}): StoredAuditEvent => ({
	_id: 'audit_event:01A',
	_rev: '1-x',
	type: 'audit_event',
	schema_v: 1,
	occurred_at: '2026-12-01T01:00:00.000Z',
	created_at: '2026-12-01T01:00:01.000Z',
	updated_at: '2026-12-01T01:00:01.000Z',
	created_by: 'sm.user',
	actor: { name: 'sm.user', kind: 'user' },
	action: 'update',
	event: 'shelter.updated',
	entity: { type: 'shelter', id: 'SH001', label: 'ศูนย์ A' },
	shelter_code: 'SH001',
	changes: [{ field: 'capacity', from: 1, to: 2 }],
	reason: null,
	source: 'bff',
	...over
});

describe('toAuditEntry', () => {
	it('keeps the ULID, the actor, the times and the changes', () => {
		expect(toAuditEntry(event())).toEqual({
			_id: 'audit:01A',
			type: 'audit',
			schema_v: 2,
			shelter_code: 'SH001',
			created_at: '2026-12-01T01:00:01.000Z',
			updated_at: '2026-12-01T01:00:01.000Z',
			created_by: 'sm.user',
			action: 'update',
			target_type: 'shelter',
			target_id: 'SH001',
			target_label: 'ศูนย์ A',
			occurred_at: '2026-12-01T01:00:00.000Z',
			event: 'shelter.updated',
			changes: [{ field: 'capacity', from: 1, to: 2 }],
			source: 'bff',
			actor_kind: 'user'
		});
	});

	it('stores a create as created and leaves shelter_code out when there is none', () => {
		const entry = toAuditEntry(event({ action: 'create', shelter_code: null, changes: undefined }));
		expect(entry.action).toBe('created');
		expect(entry).not.toHaveProperty('shelter_code');
	});

	it('keeps the revision hash and the source doc of a worker_diff event', () => {
		const entry = toAuditEntry(
			event({
				_id: 'audit_event:rev:abc',
				source: 'worker_diff',
				source_ref: 'evacuee:1',
				changes: undefined,
				changes_unknown: true
			})
		);
		expect(entry).toMatchObject({
			_id: 'audit:rev:abc',
			source_ref: 'evacuee:1',
			changes_unknown: true
		});
		expect(entry).not.toHaveProperty('source');
	});
});

describe('migrateAuditLog', () => {
	let couch: FakeCouchServer;
	let dropped: boolean;
	const seedEvent = (doc: StoredAuditEvent) => couch.put('audit_log', { ...doc });
	const run = (mode: 'dry-run' | 'write' | 'drop') => migrateAuditLog(couch.req, mode);

	beforeEach(() => {
		couch = new FakeCouchServer();
		dropped = false;
		couch.hook = ({ method, path }) => {
			if (method !== 'DELETE' || path !== '/audit_log') return undefined;
			dropped = true;
			couch.dbs.delete('audit_log');
			return { status: 200, data: { ok: true } };
		};
		for (const db of ['registry', 'shelter_sh001']) couch.createDb(db);
		couch.put('audit_log', { _id: '_design/audit' });
		seedEvent(event());
		seedEvent(event({ _id: 'audit_event:01B', shelter_code: null }));
		seedEvent(event({ _id: 'audit_event:rev:abc', source: 'worker_diff' }));
		seedEvent(event({ _id: 'audit_event:01C', source: 'worker_copy' }));
		couch.put('shelter_sh001', { _id: 'audit:01C', type: 'audit' });
	});

	it('counts without writing by default', async () => {
		const report = await run('dry-run');
		expect(report).toMatchObject({
			events: 4,
			copies: 1,
			to_write: 3,
			written: 0,
			complete: false
		});
		expect(report.targets).toEqual({ registry: 1, shelter_sh001: 2 });
		expect(couch.bulkLog).toEqual([]);
	});

	it('writes each event to its own database and changes nothing on a second run', async () => {
		expect(await run('write')).toMatchObject({ written: 3, complete: true });
		expect(couch.get('registry', 'audit:01B')?.type).toBe('audit');
		expect(couch.get('shelter_sh001', 'audit:rev:abc')?.type).toBe('audit');
		const rev = couch.get('shelter_sh001', 'audit:01A')?._rev;
		expect(await run('write')).toMatchObject({ to_write: 0, written: 0, complete: true });
		expect(couch.get('shelter_sh001', 'audit:01A')?._rev).toBe(rev);
		expect(dropped).toBe(false);
	});

	it('refuses to drop until every event is in its new database', async () => {
		await expect(run('drop')).rejects.toThrow('3');
		expect(dropped).toBe(false);
		await run('write');
		expect(await run('drop')).toMatchObject({ dropped: true });
		expect(dropped).toBe(true);
	});

	it('refuses to drop when the original of a copy is gone', async () => {
		await run('write');
		couch.remove('shelter_sh001', 'audit:01C');
		await expect(run('drop')).rejects.toThrow();
		expect((await run('dry-run')).missing_originals).toEqual(['shelter_sh001/audit:01C']);
		expect(dropped).toBe(false);
	});

	it('reports events of a shelter whose database does not exist', async () => {
		seedEvent(event({ _id: 'audit_event:01Z', shelter_code: 'SH999' }));
		const report = await run('write');
		expect(report.missing_databases).toEqual({ shelter_sh999: 1 });
		expect(report.complete).toBe(false);
		await expect(run('drop')).rejects.toThrow();
	});

	it('does nothing when audit_log is already gone', async () => {
		couch.dbs.delete('audit_log');
		expect(await run('write')).toMatchObject({ events: 0, complete: true });
	});
});
