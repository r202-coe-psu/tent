import { describe, expect, it } from 'vitest';
import {
	AUDIT_EXCLUDED_FIELDS,
	AUDIT_MASKED_FIELDS,
	AUDIT_MAX_VALUE_JSON_CHARS,
	AUDIT_SCHEMA_V,
	buildAuditEntry,
	computeAuditChanges
} from './audit';

describe('buildAuditEntry', () => {
	const base = {
		entityType: 'evacuee',
		entityId: 'evacuee:1',
		action: 'update',
		actor: 'staff.a',
		shelterCode: 'SH001'
	} as const;

	it('stamps the v2 envelope and the actor on a shelter entry', () => {
		const entry = buildAuditEntry({ ...base, id: '01J', reason: 'consulate' });
		expect(entry).toMatchObject({
			_id: 'audit:01J',
			type: 'audit',
			schema_v: AUDIT_SCHEMA_V,
			shelter_code: 'SH001',
			created_by: 'staff.a',
			action: 'update',
			target_type: 'evacuee',
			target_id: 'evacuee:1',
			reason: 'consulate'
		});
		expect(AUDIT_SCHEMA_V).toBe(2);
		for (const field of ['event', 'changes', 'changes_unknown', 'source', 'target_label']) {
			expect(entry).not.toHaveProperty(field);
		}
	});

	it('computes the changes from before and after, masking only credentials', () => {
		const entry = buildAuditEntry({
			...base,
			before: { phone: '081', password: 'a', updated_at: 'x' },
			after: { phone: '089', password: 'b', updated_at: 'y' }
		});
		expect(entry.changes).toEqual([
			{ field: 'password', masked: true },
			{ field: 'phone', from: '081', to: '089' }
		]);
	});

	it('keeps an empty changes list when nothing changed, so a caller can skip the write', () => {
		expect(buildAuditEntry({ ...base, before: { a: 1 }, after: { a: 1 } }).changes).toEqual([]);
	});

	it('uses the changes it is given instead of diffing', () => {
		const entry = buildAuditEntry({ ...base, changes: [{ field: 'phone', masked: true }] });
		expect(entry.changes).toEqual([{ field: 'phone', masked: true }]);
	});

	it.each(['created', 'delete'] as const)('drops changes for %s', (action) => {
		const entry = buildAuditEntry({
			...base,
			action,
			before: { a: 1 },
			after: { a: 2 }
		});
		expect(entry).not.toHaveProperty('changes');
	});

	it('stores every optional v2 field that is given', () => {
		const entry = buildAuditEntry({
			...base,
			event: 'evacuee.updated',
			changesUnknown: true,
			source: 'browser',
			sourceRef: 'ref',
			label: null,
			actorKind: 'user',
			occurredAt: '2026-12-01T00:00:00.000Z',
			context: { evacuee_id: 'evacuee:1' }
		});
		expect(entry).toMatchObject({
			event: 'evacuee.updated',
			changes_unknown: true,
			source: 'browser',
			source_ref: 'ref',
			target_label: null,
			actor_kind: 'user',
			occurred_at: '2026-12-01T00:00:00.000Z',
			context: { evacuee_id: 'evacuee:1' }
		});
	});

	it('leaves shelter_code out when the entry belongs to no shelter', () => {
		expect(buildAuditEntry({ ...base, shelterCode: null })).not.toHaveProperty('shelter_code');
	});

	it('mints a unique _id when none is pinned', () => {
		const a = buildAuditEntry(base);
		expect(a._id).toMatch(/^audit:[0-9A-Z]{26}$/);
		expect(buildAuditEntry(base)._id).not.toBe(a._id);
	});

	it('rejects an unknown source', () => {
		expect(() =>
			buildAuditEntry({ ...base, source: 'worker_copy' } as unknown as Parameters<
				typeof buildAuditEntry
			>[0])
		).toThrow();
	});
});

describe('computeAuditChanges', () => {
	it('keeps from/to of every top-level field by default, nested values included', () => {
		expect(
			computeAuditChanges(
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

	it('ignores envelope, CouchDB metadata and key order', () => {
		expect(
			computeAuditChanges(
				{ _rev: '1-a', _attachments: {}, updated_at: 'x', updated_by: 'a', o: { a: 1, b: 2 } },
				{ _rev: '2-b', updated_at: 'y', updated_by: 'b', schema_v: 9, o: { b: 2, a: 1 } }
			)
		).toEqual([]);
	});

	it('treats a missing field and null as the same value', () => {
		expect(computeAuditChanges({}, { phone: null })).toEqual([]);
	});

	it('keeps only the field name when a value is longer than the limit', () => {
		expect(
			computeAuditChanges({ notes: '' }, { notes: 'x'.repeat(AUDIT_MAX_VALUE_JSON_CHARS) })
		).toEqual([{ field: 'notes' }]);
	});
});

describe('computeAuditChanges exclusions', () => {
	it('exposes the excluded field names', () => {
		expect(AUDIT_EXCLUDED_FIELDS.has('updated_at')).toBe(true);
		expect(AUDIT_EXCLUDED_FIELDS.has('salt')).toBe(true);
		expect(AUDIT_EXCLUDED_FIELDS.has('password')).toBe(false);
		expect(AUDIT_EXCLUDED_FIELDS.has('phone')).toBe(false);
	});

	it.each(['salt', 'derived_key', 'iterations', 'pbkdf2_prf', 'password_scheme', 'password_sha'])(
		'never records %s, which CouchDB derives from the password',
		(field) => {
			expect(computeAuditChanges({ [field]: 'a' }, { [field]: 'b' }, 'user')).toEqual([]);
		}
	);

	it('records a password change as one masked password line', () => {
		expect(
			computeAuditChanges(
				{ derived_key: 'k1', salt: 's1', iterations: 10, password_scheme: 'pbkdf2' },
				{
					password: 'new',
					derived_key: 'k2',
					salt: 's2',
					iterations: 10,
					password_scheme: 'pbkdf2'
				},
				'user'
			)
		).toEqual([{ field: 'password', masked: true }]);
	});

	it.each([
		'password',
		'password_new',
		'login_hash',
		'client_secret',
		'client_secret_hash',
		'access_token'
	])('records a change of credential %s as masked, for any record type', (field) => {
		expect(computeAuditChanges({ [field]: 'a' }, { [field]: 'b' })).toEqual([
			{ field, masked: true }
		]);
		expect(computeAuditChanges({}, { [field]: 'b' }, 'user')).toEqual([{ field, masked: true }]);
	});

	it('still records a field whose name only resembles a pattern', () => {
		expect(computeAuditChanges({ hashtag: 'a' }, { hashtag: 'b' })).toEqual([
			{ field: 'hashtag', from: 'a', to: 'b' }
		]);
	});
});

describe('computeAuditChanges personal data', () => {
	it.each(['evacuee', 'medical', 'household'])('keeps the values of a %s record', (type) => {
		expect(
			computeAuditChanges(
				{ first_name: 'A', phone: '081' },
				{ first_name: 'B', phone: '089' },
				type
			)
		).toEqual([
			{ field: 'first_name', from: 'A', to: 'B' },
			{ field: 'phone', from: '081', to: '089' }
		]);
	});

	it('masks a credential even when its value is too long to keep', () => {
		expect(
			computeAuditChanges({ token: '' }, { token: 'x'.repeat(AUDIT_MAX_VALUE_JSON_CHARS) })
		).toEqual([{ field: 'token', masked: true }]);
	});

	it('names every changed field as masked when maskValues is set, excluded fields still left out', () => {
		expect(
			computeAuditChanges(
				{ conditions: ['a'], notes: 'x', updated_at: '1' },
				{ conditions: ['b'], notes: 'x', updated_at: '2' },
				'medical',
				{ maskValues: true }
			)
		).toEqual([{ field: 'conditions', masked: true }]);
	});

	it('masks even a value too long to keep when maskValues is set', () => {
		expect(
			computeAuditChanges(
				{ notes: '' },
				{ notes: 'x'.repeat(AUDIT_MAX_VALUE_JSON_CHARS) },
				'medical',
				{
					maskValues: true
				}
			)
		).toEqual([{ field: 'notes', masked: true }]);
	});

	it('buildAuditEntry passes maskValues to the diff', () => {
		const entry = buildAuditEntry({
			entityType: 'medical',
			entityId: 'medical:1',
			action: 'update',
			actor: 'staff01',
			shelterCode: 'SH001',
			before: { conditions: ['a'] },
			after: { conditions: ['b'] },
			maskValues: true
		});
		expect(entry.changes).toEqual([{ field: 'conditions', masked: true }]);
	});

	it('masks only the identity card, its snapshot and the photo of an evacuee (CR-260 A1)', () => {
		expect(AUDIT_MASKED_FIELDS.evacuee).toEqual(['person_id', 'card_snapshot', 'photo']);
	});

	it.each(['person_id', 'card_snapshot', 'photo'])(
		'records a change of evacuee %s as masked',
		(field) => {
			expect(computeAuditChanges({ [field]: 'a' }, { [field]: 'b' }, 'evacuee')).toEqual([
				{ field, masked: true }
			]);
		}
	);

	it.each(['security_question', 'mfa'])('records a change of user %s as masked', (field) => {
		expect(
			computeAuditChanges(
				{ [field]: { answer_hash: 'a' } },
				{ [field]: { answer_hash: 'b' } },
				'user'
			)
		).toEqual([{ field, masked: true }]);
	});

	it('keeps the values of the same field names on another record type', () => {
		expect(computeAuditChanges({ photo: 'a' }, { photo: 'b' }, 'household')).toEqual([
			{ field: 'photo', from: 'a', to: 'b' }
		]);
	});

	it('masks no household field by record type', () => {
		expect(Object.hasOwn(AUDIT_MASKED_FIELDS, 'household')).toBe(false);
	});
});
