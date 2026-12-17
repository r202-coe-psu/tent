import { describe, expect, it } from 'vitest';
import { filterDeletedShelters, operationStatusLabel } from './shelter-delete';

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
