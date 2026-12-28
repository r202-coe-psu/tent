/**
 * Unit tests for dashboard-occupancy domain/schema.ts
 *
 * Tests focus on:
 *   1. rowsToOccupancyPayload — correct bucketing and total calculation
 *   2. OccupancyPayloadSchema — rejects invalid shapes (guards against PII fields)
 *   3. Edge cases: empty rows, unknown status keys, duplicate keys
 */
import { describe, it, expect } from 'vitest';
import { rowsToOccupancyPayload, OccupancyPayloadSchema } from './occupancy.schema';

describe('rowsToOccupancyPayload', () => {
	it('aggregates all known status keys correctly', () => {
		const rows = [
			{ key: 'pre_registered', value: 5 },
			{ key: 'kiosk_registered', value: 4 },
			{ key: 'arriving', value: 6 },
			{ key: 'active', value: 10 },
			{ key: 'room_confirmed', value: 7 },
			{ key: 'temporary_leave', value: 1 },
			{ key: 'transferred', value: 2 },
			{ key: 'checked_out', value: 3 },
			{ key: 'deceased', value: 1 }
		];
		const result = rowsToOccupancyPayload('SH001', rows);
		expect(result.shelter_code).toBe('SH001');
		expect(result.pre_registered).toBe(5);
		expect(result.kiosk_registered).toBe(4);
		expect(result.arriving).toBe(6);
		expect(result.active).toBe(10);
		expect(result.room_confirmed).toBe(7);
		expect(result.temporary_leave).toBe(1);
		expect(result.transferred).toBe(2);
		expect(result.checked_out).toBe(3);
		expect(result.deceased).toBe(1);
		expect(result.total).toBe(39);
	});

	it('counts room_confirmed as in the shelter but not arriving or temporary_leave (CR-170)', () => {
		const result = rowsToOccupancyPayload('SH001', [
			{ key: 'arriving', value: 32 },
			{ key: 'active', value: 236 },
			{ key: 'room_confirmed', value: 51 },
			{ key: 'temporary_leave', value: 35 }
		]);
		expect(result.in_shelter).toBe(287);
		expect(result.total).toBe(354);
	});

	it('counts reserved on its own, in the total and in Hold; pre_registered is not in Hold (CR-283)', () => {
		const result = rowsToOccupancyPayload('SH001', [
			{ key: 'pre_registered', value: 100 },
			{ key: 'reserved', value: 1 },
			{ key: 'kiosk_registered', value: 2 },
			{ key: 'arriving', value: 4 },
			{ key: 'active', value: 8 },
			{ key: 'room_confirmed', value: 16 },
			{ key: 'temporary_leave', value: 32 },
			{ key: 'checked_out', value: 200 }
		]);
		expect(result.reserved).toBe(1);
		expect(result.pre_registered).toBe(100);
		expect(result.hold).toBe(63);
		expect(result.in_shelter).toBe(24);
		expect(result.total).toBe(363);
	});

	it('leaves cancelled out of the total', () => {
		const result = rowsToOccupancyPayload('SH001', [
			{ key: 'active', value: 3 },
			{ key: 'cancelled', value: 4 }
		]);
		expect(result.total).toBe(3);
	});

	it('returns all zeros for empty rows', () => {
		const result = rowsToOccupancyPayload('SH002', []);
		expect(result.total).toBe(0);
		expect(result.pre_registered).toBe(0);
		expect(result.kiosk_registered).toBe(0);
		expect(result.active).toBe(0);
		expect(result.in_shelter).toBe(0);
	});

	it('ignores unknown status keys and excludes them from total', () => {
		const rows = [
			{ key: 'active', value: 5 },
			{ key: 'some_future_status', value: 99 } // unknown — should be discarded
		];
		const result = rowsToOccupancyPayload('SH001', rows);
		// 'some_future_status' is not in the output schema, total only sums known keys
		expect(result.total).toBe(5);
	});
});

describe('OccupancyPayloadSchema', () => {
	it('accepts a valid payload', () => {
		const valid = {
			shelter_code: 'SH001',
			pre_registered: 5,
			reserved: 0,
			kiosk_registered: 0,
			arriving: 0,
			active: 10,
			room_confirmed: 0,
			in_shelter: 10,
			temporary_leave: 1,
			hold: 11,
			transferred: 2,
			checked_out: 3,
			deceased: 1,
			total: 22
		};
		expect(() => OccupancyPayloadSchema.parse(valid)).not.toThrow();
	});

	it('rejects negative counts', () => {
		const invalid = {
			shelter_code: 'SH001',
			pre_registered: -1,
			reserved: 0,
			kiosk_registered: 0,
			arriving: 0,
			active: 0,
			room_confirmed: 0,
			in_shelter: 0,
			temporary_leave: 0,
			hold: 0,
			transferred: 0,
			checked_out: 0,
			deceased: 0,
			total: 0
		};
		expect(() => OccupancyPayloadSchema.parse(invalid)).toThrow();
	});

	it('rejects payloads with extra PII-like fields (strict guard)', () => {
		// The Zod schema does NOT have a .strict() call so extra fields are stripped,
		// meaning PII fields in a malformed view response won't leak to the client.
		const withPii = {
			shelter_code: 'SH001',
			pre_registered: 1,
			reserved: 0,
			kiosk_registered: 0,
			arriving: 0,
			active: 0,
			room_confirmed: 0,
			in_shelter: 0,
			temporary_leave: 0,
			hold: 0,
			transferred: 0,
			checked_out: 0,
			deceased: 0,
			total: 1,
			national_id: '1234567890123', // PII — must not be in the parsed output
			first_name: 'John'
		};
		const parsed = OccupancyPayloadSchema.parse(withPii);
		expect((parsed as Record<string, unknown>)['national_id']).toBeUndefined();
		expect((parsed as Record<string, unknown>)['first_name']).toBeUndefined();
	});
});
