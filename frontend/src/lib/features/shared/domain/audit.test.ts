import { describe, expect, it } from 'vitest';
import {
	AUDIT_MAX_VALUE_JSON_CHARS,
	AUDIT_SCHEMA_V,
	auditEntryInputSchema,
	computeAuditChanges,
	createAuditEntry
} from './audit';

const ctx = { shelterCode: 'SH001', createdBy: 'staff.a' };

describe('createAuditEntry (schema v2)', () => {
	it('keeps the v1 shape for feature callers and stamps schema_v 2', () => {
		const entry = createAuditEntry(
			{ action: 'export', target_type: 'evacuee', target_id: 'evacuee:1', reason: 'consulate' },
			ctx,
			'01J'
		);
		expect(entry).toMatchObject({
			_id: 'audit:01J',
			type: 'audit',
			schema_v: AUDIT_SCHEMA_V,
			shelter_code: 'SH001',
			created_by: 'staff.a',
			action: 'export',
			reason: 'consulate'
		});
		expect(AUDIT_SCHEMA_V).toBe(2);
		for (const field of ['event', 'changes', 'changes_unknown', 'source', 'target_label']) {
			expect(entry).not.toHaveProperty(field);
		}
	});

	it('stores every v2 field that is given', () => {
		const entry = createAuditEntry(
			{
				action: 'update',
				target_type: 'evacuee',
				target_id: 'evacuee:1',
				event: 'evacuee.updated',
				changes: [{ field: 'phone', from: '1', to: '2' }],
				source: 'browser',
				source_ref: 'ref',
				target_label: null,
				actor_kind: 'user'
			},
			ctx
		);
		expect(entry).toMatchObject({
			event: 'evacuee.updated',
			changes: [{ field: 'phone', from: '1', to: '2' }],
			source: 'browser',
			source_ref: 'ref',
			target_label: null,
			actor_kind: 'user'
		});
		expect(entry).not.toHaveProperty('reason');
	});

	it.each(['created', 'delete'] as const)('drops changes for %s', (action) => {
		const entry = createAuditEntry(
			{ action, target_type: 'evacuee', target_id: 'evacuee:1', changes: [{ field: 'phone' }] },
			ctx
		);
		expect(entry).not.toHaveProperty('changes');
	});

	it('rejects an unknown source', () => {
		const result = auditEntryInputSchema.safeParse({
			action: 'update',
			target_type: 'evacuee',
			target_id: 'evacuee:1',
			source: 'worker_copy'
		});
		expect(result.success).toBe(false);
	});
});

describe('computeAuditChanges', () => {
	it('keeps from/to of every top-level field by default, nested values included', () => {
		expect(
			computeAuditChanges(
				'evacuee',
				{ phone: '081', current_stay: { status: 'active' } },
				{ phone: '089', current_stay: { status: 'checked_out' } }
			)
		).toEqual([
			{
				field: 'current_stay',
				from: { status: 'active' },
				to: { status: 'checked_out' }
			},
			{ field: 'phone', from: '081', to: '089' }
		]);
	});

	it('keeps only the field name for denylisted fields of that type', () => {
		const denylist = { evacuee: ['phone'] };
		const before = { phone: '081', gender: 'male' };
		const after = { phone: '089', gender: 'female' };
		expect(computeAuditChanges('evacuee', before, after, { denylist })).toEqual([
			{ field: 'gender', from: 'male', to: 'female' },
			{ field: 'phone' }
		]);
		expect(computeAuditChanges('medical', before, after, { denylist })[1]).toEqual({
			field: 'phone',
			from: '081',
			to: '089'
		});
	});

	it('denies every field of a type with the * wildcard', () => {
		expect(
			computeAuditChanges('medical', { a: 1 }, { a: 2 }, { denylist: { medical: ['*'] } })
		).toEqual([{ field: 'a' }]);
	});

	it('ignores envelope, CouchDB metadata and key order', () => {
		expect(
			computeAuditChanges(
				'evacuee',
				{ _rev: '1-a', _attachments: {}, updated_at: 'x', updated_by: 'a', o: { a: 1, b: 2 } },
				{ _rev: '2-b', updated_at: 'y', updated_by: 'b', schema_v: 9, o: { b: 2, a: 1 } }
			)
		).toEqual([]);
	});

	it('treats a missing field and null as the same value', () => {
		expect(computeAuditChanges('evacuee', {}, { phone: null })).toEqual([]);
	});

	it('keeps only the field name when a value is longer than the limit', () => {
		expect(
			computeAuditChanges(
				'evacuee',
				{ notes: '' },
				{ notes: 'x'.repeat(AUDIT_MAX_VALUE_JSON_CHARS) }
			)
		).toEqual([{ field: 'notes' }]);
	});
});
