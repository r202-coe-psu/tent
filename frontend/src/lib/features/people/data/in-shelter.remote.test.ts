import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryView = vi.fn();
vi.mock('$lib/db/couch-view', () => ({ queryView: (...args: unknown[]) => queryView(...args) }));
vi.mock('$lib/db/shelter', () => ({
	getShelterDb: (code: string) => `shelter_${code.toLowerCase()}`
}));

import { countInShelterEvacuees, listInShelterEvacueeIds } from './in-shelter.remote';

beforeEach(() => {
	queryView.mockReset();
});

describe('countInShelterEvacuees', () => {
	it('adds the in-shelter statuses of the occupancy view only', async () => {
		queryView.mockResolvedValueOnce([
			{ key: 'active', value: 3 },
			{ key: 'checked_out', value: 50 },
			{ key: 'room_confirmed', value: 4 },
			{ key: 'temporary_leave', value: 9 }
		]);
		expect(await countInShelterEvacuees('SH001')).toBe(7);
		expect(queryView).toHaveBeenCalledWith('shelter_sh001', 'occupancy', { group: true });
	});
});

describe('listInShelterEvacueeIds', () => {
	it('reads ids from the view rows and never the evacuee documents', async () => {
		queryView.mockResolvedValueOnce([
			{ id: 'evacuee:a', key: 'active', value: 1 },
			{ id: 'evacuee:b', key: 'room_confirmed', value: 1 }
		]);
		expect(await listInShelterEvacueeIds('SH001')).toEqual(['evacuee:a', 'evacuee:b']);
		expect(queryView).toHaveBeenCalledWith('shelter_sh001', 'occupancy', {
			reduce: false,
			keys: ['active', 'room_confirmed']
		});
	});
});
