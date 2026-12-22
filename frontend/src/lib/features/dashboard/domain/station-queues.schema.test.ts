import { describe, expect, it } from 'vitest';
import { StationQueuesPayloadSchema } from './station-queues.schema';

const valid = {
	shelter_code: 'SH001',
	station1: { preRegistered: 2, kioskRegistered: 1 },
	station2: 3,
	station3: 0
};

describe('StationQueuesPayloadSchema', () => {
	it('parses a payload with and without Station 2', () => {
		expect(StationQueuesPayloadSchema.safeParse(valid).success).toBe(true);
		expect(StationQueuesPayloadSchema.safeParse({ ...valid, station2: null }).success).toBe(true);
	});

	it('rejects negative or fractional counts', () => {
		expect(StationQueuesPayloadSchema.safeParse({ ...valid, station3: -1 }).success).toBe(false);
		expect(StationQueuesPayloadSchema.safeParse({ ...valid, station2: 1.5 }).success).toBe(false);
		expect(
			StationQueuesPayloadSchema.safeParse({
				...valid,
				station1: { preRegistered: 0, kioskRegistered: -2 }
			}).success
		).toBe(false);
	});

	it('rejects a missing station', () => {
		expect(StationQueuesPayloadSchema.safeParse({ ...valid, station3: undefined }).success).toBe(
			false
		);
	});
});
