import {
	occupancyLevel,
	type OccupancyPayload,
	type ZoneOccupancyLevel
} from '$lib/features/dashboard';

/** Same rule as the shelter list and the zone cards (FR-MCR-76). */
export type OccupancyLevel = ZoneOccupancyLevel | 'unknown';

export interface OccupancyCard {
	/** People with a place here: in the shelter, or on temporary leave (FR-MCR-74). */
	staying: number;
	/** `null` when the shelter has no capacity set. */
	capacity: number | null;
	/** Reported in but not staying yet; CR-283 holds a place for them (FR-MCR-75). */
	held: number;
	/** Places left after `staying` and `held`. */
	free: number | null;
	/** Registered ahead. They may not come, so CR-283 holds no place. */
	preRegistered: number;
	/** Share of the capacity taken by `staying`, in percent; `null` without a capacity. */
	percent: number | null;
	level: OccupancyLevel;
}

export function occupancyCard(
	people: Pick<
		OccupancyPayload,
		'in_shelter' | 'temporary_leave' | 'pre_registered' | 'kiosk_registered' | 'arriving'
	>,
	shelterCapacity: number | null | undefined
): OccupancyCard {
	const counts = {
		staying: people.in_shelter + people.temporary_leave,
		// Add `reserved` here once that stay status exists (CR-283).
		held: people.kiosk_registered + people.arriving,
		preRegistered: people.pre_registered
	};
	if (!shelterCapacity || shelterCapacity <= 0) {
		return { ...counts, capacity: null, free: null, percent: null, level: 'unknown' };
	}
	return {
		...counts,
		capacity: shelterCapacity,
		free: Math.max(0, shelterCapacity - counts.staying - counts.held),
		percent: (counts.staying / shelterCapacity) * 100,
		level: occupancyLevel(counts.staying, shelterCapacity)
	};
}
