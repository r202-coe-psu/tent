import { describe, expect, it } from 'vitest';
import {
	AUDIT_EVENTS,
	auditShelterCodesForRoleChange,
	auditShelterCodesFromRoles,
	buildAuditEntry,
	computeAuditChanges
} from './audit-event';

describe('computeAuditChanges', () => {
	it('keeps from/to for allowlisted scalar fields', () => {
		expect(computeAuditChanges('shelter', { capacity: 120 }, { capacity: 150 })).toEqual([
			{ field: 'capacity', from: 120, to: 150 }
		]);
	});

	it('records only the field name for fields outside the allowlist', () => {
		expect(
			computeAuditChanges('shelter', { contact: { phone: '081' } }, { contact: { phone: '089' } })
		).toEqual([{ field: 'contact' }]);
	});

	it('records only the field name for allowlisted fields holding objects', () => {
		expect(computeAuditChanges('shelter', { name: 'A' }, { name: { th: 'B' } })).toEqual([
			{ field: 'name' }
		]);
	});

	it('keeps string arrays such as user roles', () => {
		expect(computeAuditChanges('user', { roles: ['a'] }, { roles: ['a', 'b'] })).toEqual([
			{ field: 'roles', from: ['a'], to: ['a', 'b'] }
		]);
	});

	it('ignores envelope and password fields', () => {
		expect(
			computeAuditChanges(
				'user',
				{ _rev: '1-a', updated_at: 'x', derived_key: 'old', password: 'a' },
				{ _rev: '2-b', updated_at: 'y', derived_key: 'new', password: 'b' }
			)
		).toEqual([]);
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

describe('buildAuditEntry', () => {
	const now = '2026-11-17T03:00:00.000Z';
	const input = {
		actor: 'sm.user',
		action: 'update' as const,
		event: AUDIT_EVENTS.shelterUpdated,
		entity: { type: 'shelter', id: 'SH001', label: 'ศูนย์ A' },
		shelterCode: 'SH001',
		changes: [{ field: 'capacity', from: 1, to: 2 }]
	};

	it('builds a v2 audit doc authored by the caller', () => {
		expect(buildAuditEntry(input, '01JABC', now)).toEqual({
			_id: 'audit:01JABC',
			type: 'audit',
			schema_v: 2,
			shelter_code: 'SH001',
			created_at: now,
			updated_at: now,
			created_by: 'sm.user',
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
		const doc = buildAuditEntry({ ...input, action: 'create' }, '01JABC', now);
		expect(doc.action).toBe('created');
		expect(doc).not.toHaveProperty('changes');
	});

	it('leaves shelter_code out when the event belongs to no shelter', () => {
		expect(buildAuditEntry({ ...input, shelterCode: null }, '01J', now)).not.toHaveProperty(
			'shelter_code'
		);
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
