import { describe, expect, it } from 'vitest';
import {
	buildShelterTombstone,
	filterDeletedShelters,
	isHardDeleteConfirmed,
	shelterCodeLabel,
	operationStatusLabel
} from './shelter-delete';
import { isShelterDeleted, isShelterTombstone } from './schema';

describe('operationStatusLabel', () => {
	it('labels every status in Thai and falls back to the raw value', () => {
		expect(operationStatusLabel('active')).toBe('เปิดรับผู้พักพิง');
		expect(operationStatusLabel('closed')).toBe('ปิดศูนย์');
		expect(operationStatusLabel('unknown')).toBe('ไม่ทราบสถานะ');
		expect(operationStatusLabel(undefined)).toBe('กำลังเตรียมการ');
		expect(operationStatusLabel('made_up')).toBe('made_up');
	});
});

describe('filterDeletedShelters (CR-277 FR-20)', () => {
	const rows = [
		{ code: 'SH010', name: 'ศูนย์วัดใหม่', site_kind: 'evacuation_center' },
		{ code: 'SH011', name: 'บ้านพี่เลี้ยง ก', site_kind: 'host_house' },
		{ code: 'SH012', name: 'ศูนย์โรงเรียน', site_kind: 'evacuation_center' }
	];

	it('searches name and code, case-insensitive and trimmed, keeping the order', () => {
		expect(filterDeletedShelters(rows, { query: ' sh011 ', siteKind: 'all' })).toEqual([rows[1]]);
		expect(filterDeletedShelters(rows, { query: 'ศูนย์', siteKind: 'all' })).toEqual([
			rows[0],
			rows[2]
		]);
	});

	it('filters by site kind', () => {
		expect(filterDeletedShelters(rows, { query: '', siteKind: 'host_house' })).toEqual([rows[1]]);
		expect(filterDeletedShelters(rows, { query: '', siteKind: 'all' })).toHaveLength(3);
	});
});

describe('isHardDeleteConfirmed (CR-277 FR-10)', () => {
	it('matches the code trimmed and case-insensitive', () => {
		expect(isHardDeleteConfirmed('SH010', ' sh010 ')).toBe(true);
		expect(isHardDeleteConfirmed('SH010', 'SH010')).toBe(true);
	});

	it('rejects a different, partial or empty code', () => {
		expect(isHardDeleteConfirmed('SH010', 'SH01')).toBe(false);
		expect(isHardDeleteConfirmed('SH010', 'SH011')).toBe(false);
		expect(isHardDeleteConfirmed('SH010', '')).toBe(false);
		expect(isHardDeleteConfirmed('SH010', undefined)).toBe(false);
		expect(isHardDeleteConfirmed('', '')).toBe(false);
	});
});

describe('buildShelterTombstone (CR-277 FR-14 step 5)', () => {
	const master = {
		_id: 'shelter:01J',
		_rev: '7-abc',
		type: 'shelter',
		code: 'SH010',
		name: 'ศูนย์วัดใหม่',
		schema_v: 13,
		operation_status: 'closed',
		capacity: 120,
		zones: [{ id: 'z1' }],
		contact: { phone: '0812345678' },
		deleted_at: '2026-12-10T00:00:00.000Z',
		deleted_by: 'sa1'
	};

	it('keeps only the tombstone fields, with the same _id and _rev', () => {
		const t = buildShelterTombstone(master, 'sa2', '2026-12-18T01:02:03.000Z', 13);
		expect(Object.keys(t).sort()).toEqual(
			[
				'_id',
				'_rev',
				'type',
				'code',
				'name',
				'deleted_at',
				'deleted_by',
				'hard_deleted_at',
				'hard_deleted_by',
				'schema_v'
			].sort()
		);
		expect(t).toMatchObject({
			_id: 'shelter:01J',
			_rev: '7-abc',
			code: 'SH010',
			name: 'ศูนย์วัดใหม่',
			deleted_at: '2026-12-10T00:00:00.000Z',
			deleted_by: 'sa1',
			hard_deleted_at: '2026-12-18T01:02:03.000Z',
			hard_deleted_by: 'sa2',
			schema_v: 13
		});
	});

	it('is a tombstone and still a deleted shelter', () => {
		const t = buildShelterTombstone(master, 'sa2', '2026-12-18T01:02:03.000Z', 13);
		expect(isShelterTombstone(t)).toBe(true);
		expect(isShelterDeleted(t)).toBe(true);
	});
});

describe('shelterCodeLabel (CR-277 FR-15, D-4)', () => {
	it('names the code when the registry knows it, else shows the code', () => {
		expect(shelterCodeLabel('SH010', { SH010: 'ศูนย์วัดใหม่' })).toBe('ศูนย์วัดใหม่ (SH010)');
		expect(shelterCodeLabel('SH011', { SH010: 'ศูนย์วัดใหม่' })).toBe('SH011');
		expect(shelterCodeLabel('SH011', undefined)).toBe('SH011');
		expect(shelterCodeLabel(null, {})).toBe('');
	});
});
