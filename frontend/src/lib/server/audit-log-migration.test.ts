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
