import { describe, expect, it } from 'vitest';
import { AUDIT_EVENTS, computeAuditChanges } from './audit-event';
import { auditEntityLabel, auditEventLabel } from './labels';

/**
 * CR-260 §AUDITED_TYPES: `requirement_group` has no value denylist, so a BFF-recorded change keeps
 * from/to for every field (arrays of objects included); a value over 2,000 JSON characters keeps
 * only the field name (FR-C17). Allowlisted BFF types (shelter, user, ...) are unchanged.
 */
const item = (id: string, share: string) => ({
	item_id: `item_master:${id}`,
	base_uom: 'kg',
	conversion_factor: '1',
	share_percent: share
});

describe('requirement_group audit changes', () => {
	it('AU1 keeps from/to for a changed array of objects', () => {
		const before = { name: 'ก', item_maps: [item('rice', '100')] };
		const after = { name: 'ก', item_maps: [item('rice', '60'), item('egg', '40')] };
		expect(computeAuditChanges('requirement_group', before, after)).toEqual([
			{ field: 'item_maps', from: before.item_maps, to: after.item_maps }
		]);
	});

	it('AU2 records name and status, and ignores stamps and unchanged fields', () => {
		const before = { name: 'ก', status: 'active', updated_at: 'a', updated_by: 'x' };
		const after = { name: 'ข', status: 'inactive', updated_at: 'b', updated_by: 'y' };
		expect(computeAuditChanges('requirement_group', before, after)).toEqual([
			{ field: 'name', from: 'ก', to: 'ข' },
			{ field: 'status', from: 'active', to: 'inactive' }
		]);
		expect(computeAuditChanges('requirement_group', before, before)).toEqual([]);
	});

	it('AU3 keeps only the field name when a value is over 2,000 JSON characters', () => {
		const big = Array.from({ length: 60 }, (_, i) => item(`sku-${i}-${'x'.repeat(20)}`, '1'));
		expect(computeAuditChanges('requirement_group', { item_maps: [] }, { item_maps: big })).toEqual(
			[{ field: 'item_maps' }]
		);
	});

	it('AU4 leaves allowlisted types on the allowlist', () => {
		const before = { name: 'ก', extra: [{ a: 1 }] };
		const after = { name: 'ข', extra: [{ a: 2 }] };
		expect(computeAuditChanges('shelter', before, after)).toEqual([
			{ field: 'extra' },
			{ field: 'name', from: 'ก', to: 'ข' }
		]);
	});
});

describe('requirement_group audit labels (FR-C23, FR-C28)', () => {
	it('AU5 shows Thai labels for the three events and the entity type', () => {
		expect(auditEventLabel(AUDIT_EVENTS.requirementGroupCreated)).toBe('สร้างกลุ่มความต้องการ');
		expect(auditEventLabel(AUDIT_EVENTS.requirementGroupUpdated)).toBe('แก้ไขกลุ่มความต้องการ');
		expect(auditEventLabel(AUDIT_EVENTS.requirementGroupStatusChanged)).toBe(
			'เปลี่ยนสถานะกลุ่มความต้องการ'
		);
		expect(auditEntityLabel('requirement_group')).toBe('กลุ่มความต้องการ');
	});
});
