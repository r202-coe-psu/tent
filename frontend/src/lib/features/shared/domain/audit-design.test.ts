import { describe, expect, it } from 'vitest';
import { AUDIT_VDU_FUNCTION, AUDIT_VIEWS } from './audit-design';

type Row = { key: unknown; value: unknown };

function run(view: keyof typeof AUDIT_VIEWS, doc: Record<string, unknown>): Row[] {
	const rows: Row[] = [];
	const emit = (key: unknown, value: unknown) => rows.push({ key, value });
	new Function('doc', 'emit', `(${AUDIT_VIEWS[view].map})(doc);`)(doc, emit);
	return rows;
}

const entry = {
	_id: 'audit:1',
	type: 'audit',
	created_by: 'staff.a',
	action: 'update',
	event: 'evacuee.updated',
	target_type: 'evacuee',
	target_id: 'evacuee:1',
	occurred_at: '2026-12-15T00:00:00.000Z'
};

const summary = {
	created_by: 'staff.a',
	action: 'update',
	event: 'evacuee.updated',
	target_type: 'evacuee',
	target_id: 'evacuee:1'
};

describe('AUDIT_VIEWS', () => {
	it('keys each view by what the reader filters on, occurred_at last', () => {
		expect(run('audit_by_occurred_at', entry)).toEqual([
			{ key: entry.occurred_at, value: summary }
		]);
		expect(run('audit_by_target', entry)).toEqual([
			{ key: ['evacuee', 'evacuee:1', entry.occurred_at], value: summary }
		]);
		expect(run('audit_by_actor', entry)).toEqual([
			{ key: ['staff.a', entry.occurred_at], value: summary }
		]);
		expect(run('audit_by_type', entry)).toEqual([
			{ key: ['evacuee', entry.occurred_at], value: summary }
		]);
		expect(run('audit_by_action', entry)).toEqual([
			{ key: ['update', entry.occurred_at], value: summary }
		]);
		expect(run('audit_by_type_action', entry)).toEqual([
			{ key: ['evacuee', 'update', entry.occurred_at], value: summary }
		]);
	});

	it('has no module view', () => {
		expect(Object.keys(AUDIT_VIEWS)).toEqual([
			'audit_by_occurred_at',
			'audit_by_target',
			'audit_by_actor',
			'audit_by_type',
			'audit_by_action',
			'audit_by_type_action'
		]);
	});

	it('also lists a medical entry under its evacuee', () => {
		const medical = {
			...entry,
			target_type: 'medical',
			target_id: 'medical:1',
			context: { evacuee_id: 'evacuee:1' }
		};
		expect(run('audit_by_target', medical).map((r) => r.key)).toEqual([
			['medical', 'medical:1', entry.occurred_at],
			['evacuee', 'evacuee:1', entry.occurred_at]
		]);
	});

	it('normalizes stored action values to the reader filter buckets in action views', () => {
		const created = { ...entry, action: 'created', event: 'evacuee.created' };
		expect(run('audit_by_action', created).map((r) => r.key)).toEqual([
			['create', entry.occurred_at]
		]);
		expect(run('audit_by_type_action', created).map((r) => r.key)).toEqual([
			['evacuee', 'create', entry.occurred_at]
		]);

		const exported = { ...entry, action: 'export', event: undefined };
		expect(run('audit_by_action', exported).map((r) => r.key)).toEqual([
			['other', entry.occurred_at]
		]);
		expect(run('audit_by_type_action', exported).map((r) => r.key)).toEqual([
			['evacuee', 'other', entry.occurred_at]
		]);

		const eventlessCreated = { ...entry, action: 'created', event: undefined };
		expect(run('audit_by_action', eventlessCreated).map((r) => r.key)).toEqual([
			['other', entry.occurred_at]
		]);
	});

	it('skips other docs and legacy zone entries that name no author', () => {
		const legacy = { ...entry, created_by: undefined };
		for (const view of Object.keys(AUDIT_VIEWS) as (keyof typeof AUDIT_VIEWS)[]) {
			expect(run(view, { ...entry, type: 'evacuee' })).toEqual([]);
			expect(run(view, legacy)).toEqual([]);
		}
	});
});

function validate(doc: Record<string, unknown>, isServer = true): string | null {
	const assertAuditEntry = new Function(`${AUDIT_VDU_FUNCTION}; return assertAuditEntry;`)();
	try {
		assertAuditEntry(doc, 'staff.a', isServer);
		return null;
	} catch (e) {
		return (e as { forbidden: string }).forbidden;
	}
}

describe('AUDIT_VDU_FUNCTION masked changes', () => {
	const valid = { ...entry, schema_v: 2 };

	it('accepts an entry that carries no module', () => {
		expect(validate(valid)).toBeNull();
	});

	it('accepts a masked change without values and rejects a malformed masked flag', () => {
		expect(validate({ ...valid, changes: [{ field: 'phone', masked: true }] })).toBeNull();
		expect(validate({ ...valid, changes: [{ field: 'phone', masked: false }] })).toBe(
			'audit masked must be true'
		);
		expect(
			validate({ ...valid, changes: [{ field: 'phone', masked: true, from: '1', to: '2' }] })
		).toBe('audit a masked change must not carry from or to');
	});
});
