import { describe, expect, it } from 'vitest';
import { AUDIT_VIEWS } from './audit-design';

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

	it('skips other docs and legacy zone entries that name no author', () => {
		const legacy = { ...entry, created_by: undefined };
		for (const view of Object.keys(AUDIT_VIEWS) as (keyof typeof AUDIT_VIEWS)[]) {
			expect(run(view, { ...entry, type: 'evacuee' })).toEqual([]);
			expect(run(view, legacy)).toEqual([]);
		}
	});
});
