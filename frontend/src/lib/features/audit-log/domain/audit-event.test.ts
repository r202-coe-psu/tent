import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUDIT_MAX_VALUE_JSON_CHARS } from '$lib/features/shared/domain/audit';
import {
	AUDIT_EVENTS,
	auditShelterCodesForRoleChange,
	auditShelterCodesFromRoles,
	buildBffAuditEntry,
	computeAuditChanges,
	toAuditEvent
} from './audit-event';

describe('computeAuditChanges', () => {
	it('keeps from/to for allowlisted scalar fields', () => {
		expect(computeAuditChanges('shelter', { capacity: 120 }, { capacity: 150 })).toEqual([
			{ field: 'capacity', from: 120, to: 150 }
		]);
	});

	it('keeps from/to for every shelter field, objects included', () => {
		expect(
			computeAuditChanges(
				'shelter',
				{ contact: { phone: '081' }, operating_org: 'อบต. ก' },
				{ contact: { phone: '089' }, operating_org: 'เทศบาล ข', is_external: false }
			)
		).toEqual([
			{ field: 'contact', from: { phone: '081' }, to: { phone: '089' } },
			{ field: 'is_external', from: null, to: false },
			{ field: 'operating_org', from: 'อบต. ก', to: 'เทศบาล ข' }
		]);
	});

	it('records a shelter field by name when its value is too long to keep', () => {
		expect(
			computeAuditChanges(
				'shelter',
				{ notes: '' },
				{ notes: 'x'.repeat(AUDIT_MAX_VALUE_JSON_CHARS) }
			)
		).toEqual([{ field: 'notes' }]);
	});

	it('keeps from/to of user fields and of objects, like the browser does', () => {
		expect(computeAuditChanges('user', { email: 'a@x' }, { email: 'b@x' })).toEqual([
			{ field: 'email', from: 'a@x', to: 'b@x' }
		]);
		expect(
			computeAuditChanges('user', { display_name: 'A' }, { display_name: { th: 'B' } })
		).toEqual([{ field: 'display_name', from: 'A', to: { th: 'B' } }]);
	});

	it('keeps personal data values the same way as the browser diff', () => {
		expect(computeAuditChanges('evacuee', { phone: '1' }, { phone: '2' })).toEqual([
			{ field: 'phone', from: '1', to: '2' }
		]);
		expect(computeAuditChanges('medical', { a: 1 }, { a: 2 })).toEqual([
			{ field: 'a', from: 1, to: 2 }
		]);
	});

	it('records credential-like fields as masked, never with values', () => {
		expect(
			computeAuditChanges(
				'api_key',
				{ key_hash: 'a', secret: 'a', name: 'x' },
				{ key_hash: 'b', secret: 'b', name: 'y' }
			)
		).toEqual([
			{ field: 'key_hash', masked: true },
			{ field: 'name', from: 'x', to: 'y' },
			{ field: 'secret', masked: true }
		]);
	});

	it('keeps string arrays such as user roles', () => {
		expect(computeAuditChanges('user', { roles: ['a'] }, { roles: ['a', 'b'] })).toEqual([
			{ field: 'roles', from: ['a'], to: ['a', 'b'] }
		]);
	});

	it('ignores envelope fields and masks password fields', () => {
		expect(
			computeAuditChanges(
				'user',
				{ _rev: '1-a', updated_at: 'x', derived_key: 'old', password: 'a' },
				{ _rev: '2-b', updated_at: 'y', derived_key: 'new', password: 'b' }
			)
		).toEqual([
			{ field: 'derived_key', masked: true },
			{ field: 'password', masked: true }
		]);
	});

	it('treats objects with the same content in another key order as unchanged', () => {
		expect(
			computeAuditChanges('shelter', { risk: { a: 1, b: 2 } }, { risk: { b: 2, a: 1 } })
		).toEqual([]);
	});

	it('reports added and removed fields, with null for the missing side', () => {
		expect(computeAuditChanges('shelter', {}, { province: 'สงขลา' })).toEqual([
			{ field: 'province', from: null, to: 'สงขลา' }
		]);
	});
});

describe('buildBffAuditEntry', () => {
	const now = '2026-11-17T03:00:00.000Z';
	const input = {
		actor: 'sm.user',
		module: 'facility' as const,
		action: 'update' as const,
		event: AUDIT_EVENTS.shelterUpdated,
		entity: { type: 'shelter', id: 'SH001', label: 'ศูนย์ A' },
		shelterCode: 'SH001',
		changes: [{ field: 'capacity', from: 1, to: 2 }]
	};

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(now));
	});
	afterEach(() => vi.useRealTimers());

	it('builds a v2 audit doc authored by the caller, with its module', () => {
		expect(buildBffAuditEntry(input, '01JABC')).toEqual({
			_id: 'audit:01JABC',
			type: 'audit',
			schema_v: 2,
			shelter_code: 'SH001',
			created_at: now,
			updated_at: now,
			created_by: 'sm.user',
			module: 'facility',
			actor_kind: 'user',
			action: 'update',
			event: 'shelter.updated',
			target_type: 'shelter',
			target_id: 'SH001',
			target_label: 'ศูนย์ A',
			changes: [{ field: 'capacity', from: 1, to: 2 }],
			occurred_at: now,
			source: 'bff'
		});
	});

	it('stores create as `created`, without changes', () => {
		const doc = buildBffAuditEntry({ ...input, action: 'create' }, '01JABC');
		expect(doc.action).toBe('created');
		expect(doc).not.toHaveProperty('changes');
	});

	it('diffs before and after by entity type when no changes are given', () => {
		const doc = buildBffAuditEntry(
			{
				...input,
				changes: undefined,
				entity: { type: 'evacuee', id: 'evacuee:1', label: null },
				before: { phone: '081', status: 'a' },
				after: { phone: '089', status: 'b' }
			},
			'01J'
		);
		expect(doc.changes).toEqual([
			{ field: 'phone', from: '081', to: '089' },
			{ field: 'status', from: 'a', to: 'b' }
		]);
	});

	it('leaves shelter_code out when the event belongs to no shelter', () => {
		expect(buildBffAuditEntry({ ...input, shelterCode: null }, '01J')).not.toHaveProperty(
			'shelter_code'
		);
	});
});

describe('toAuditEvent', () => {
	const stored = {
		_id: 'audit:1',
		type: 'audit' as const,
		schema_v: 2,
		shelter_code: 'SH001',
		created_at: 'x',
		updated_at: 'x',
		created_by: 'staff.a',
		action: 'created' as const,
		target_type: 'evacuee',
		target_id: 'evacuee:1',
		occurred_at: '2026-12-15T00:00:00.000Z'
	};

	it('reads a v2 entry, showing the stored `created` as create', () => {
		expect(
			toAuditEvent({ ...stored, event: 'evacuee.created', source: 'browser' }, 'SH001')
		).toEqual({
			_id: 'audit:1',
			occurred_at: stored.occurred_at,
			actor: { name: 'staff.a', kind: 'user' },
			action: 'create',
			event: 'evacuee.created',
			entity: { type: 'evacuee', id: 'evacuee:1', label: null },
			shelter_code: 'SH001',
			reason: null,
			source: 'browser'
		});
	});

	it('reads an entry a feature wrote: audit.{action}, or its reason when the action is other', () => {
		expect(toAuditEvent({ ...stored, action: 'export', reason: 'x' }, 'SH001')).toMatchObject({
			action: 'other',
			event: 'audit.export',
			reason: 'x',
			source: null
		});
		expect(
			toAuditEvent({ ...stored, action: 'other', reason: 'role_grant.revoked' }, 'SH001').event
		).toBe('role_grant.revoked');
		expect(toAuditEvent({ ...stored, created_by: 'worker' }, 'SH001').actor.kind).toBe('worker');
	});

	it('keeps the module of an entry, and leaves it out of an older one', () => {
		expect(toAuditEvent({ ...stored, module: 'registration' }, 'SH001').module).toBe(
			'registration'
		);
		expect('module' in toAuditEvent(stored, 'SH001')).toBe(false);
	});

	it('keeps changes and changes_unknown', () => {
		expect(
			toAuditEvent(
				{
					...stored,
					action: 'update',
					event: 'evacuee.updated',
					changes: [{ field: 'phone' }],
					changes_unknown: true
				},
				null
			)
		).toMatchObject({ changes: [{ field: 'phone' }], changes_unknown: true, shelter_code: null });
	});
});

describe('auditShelterCodesFromRoles', () => {
	it('collects every shelter from all role lists', () => {
		expect(
			auditShelterCodesFromRoles(
				['shelter:SH002', 'SH002:kitchen_staff'],
				['shelter:SH001', 'shelter:SH002']
			)
		).toEqual(['SH001', 'SH002']);
	});

	it('returns a single null for accounts without a shelter', () => {
		expect(auditShelterCodesFromRoles(['system_admin'], undefined)).toEqual([null]);
	});
});

describe('auditShelterCodesForRoleChange — CR-259 FR-28', () => {
	it('names only the shelter whose roles moved', () => {
		expect(
			auditShelterCodesForRoleChange(
				['shelter:SH001', 'shelter:SH002', 'SH002:kitchen_staff'],
				['shelter:SH001', 'shelter:SH002']
			)
		).toEqual(['SH002']);
	});

	it('names a shelter the account joined or left', () => {
		expect(
			auditShelterCodesForRoleChange(['shelter:SH001'], ['shelter:SH001', 'shelter:SH002'])
		).toEqual(['SH002']);
		expect(
			auditShelterCodesForRoleChange(['shelter:SH001', 'shelter:SH002'], ['shelter:SH002'])
		).toEqual(['SH001']);
	});

	it('sees a capability change on a legacy flat account', () => {
		expect(
			auditShelterCodesForRoleChange(
				['shelter:SH001', 'registration_staff'],
				['shelter:SH001', 'kitchen_staff']
			)
		).toEqual(['SH001']);
	});

	it('falls back to null when nothing about the roles moved', () => {
		expect(auditShelterCodesForRoleChange(['shelter:SH001'], ['shelter:SH001'])).toEqual([null]);
	});
});
