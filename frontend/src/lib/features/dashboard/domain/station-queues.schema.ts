/**
 * domain/station-queues.schema.ts — dashboard station queue now (CR-192 FR-STL-23)
 *
 * Response shape of GET /dashboard/station-queues. The BFF counts the queues from the shelter's
 * evacuee and screening docs (`countStationQueues` in the people domain), so the browser gets
 * the counts only — never the evacuee roster.
 */
import { z } from 'zod';

const Count = z.number().int().nonnegative();

export const StationQueuesPayloadSchema = z.object({
	shelter_code: z.string(),
	station1: z.object({ preRegistered: Count, kioskRegistered: Count }),
	/** `null` when the shelter skips medical screening (Station 2). */
	station2: Count.nullable(),
	station3: Count
});
export type StationQueuesPayload = z.infer<typeof StationQueuesPayloadSchema>;
