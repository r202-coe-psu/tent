import { beforeEach, describe, expect, it, vi } from 'vitest';

const docs = vi.hoisted(() => ({ list: [] as Record<string, unknown>[] }));
const roles = vi.hoisted(() => ({ value: ['system_admin'] as string[] }));

vi.mock('$lib/db/repository', () => ({
	createRemoteRepository: () => ({
		allByType: async (_type: string, guard: (d: unknown) => boolean) => docs.list.filter(guard)
	})
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { roles: roles.value };
		}
	}
}));

import { SheltersRemoteRepository } from './shelters.remote';
import { shelterStore } from '$lib/stores/shelter.svelte';

const base = {
	type: 'shelter',
	schema_v: 13,
	site_kind: 'evacuation_center',
	operation_status: 'active',
	zones: [],
	created_at: '2026-01-01T00:00:00Z',
	updated_at: '2026-01-01T00:00:00Z'
};
const live = { ...base, _id: 'shelter:01', code: 'SH001', name: 'ศูนย์ A' };
const soft = {
	...base,
	_id: 'shelter:02',
	code: 'SH002',
	name: 'ศูนย์ B',
	deleted_at: '2026-12-14T00:00:00.000Z',
	deleted_by: 'sa01'
};
// A tombstone has only code / name left: it must never reach the migration.
const tombstone = {
	_id: 'shelter:03',
	type: 'shelter',
	code: 'SH003',
	name: 'ศูนย์ C',
	deleted_at: '2026-12-01T00:00:00.000Z',
	hard_deleted_at: '2026-12-10T00:00:00.000Z',
	schema_v: 13
};

describe('SheltersRemoteRepository leaves deleted shelters out (CR-277 FR-4)', () => {
	beforeEach(() => {
		docs.list = [live, soft, tombstone];
		roles.value = ['system_admin'];
	});

	it('listShelters / searchShelters show neither soft-deleted shelters nor tombstones', async () => {
		const repo = new SheltersRemoteRepository();
		expect((await repo.listShelters()).map((s) => s.code)).toEqual(['SH001']);
		expect((await repo.searchShelters()).map((s) => s.code)).toEqual(['SH001']);
	});

	it('a staff member still holding shelter:SH002 does not get it back in the switcher', async () => {
		roles.value = ['shelter:SH001', 'shelter:SH002', 'SH002:registration_staff'];
		const repo = new SheltersRemoteRepository();
		expect((await repo.listShelters()).map((s) => s.code)).toEqual(['SH001']);
	});

	it('getShelter answers a deleted shelter like a missing one', async () => {
		const repo = new SheltersRemoteRepository();
		await expect(repo.getShelter('SH002')).rejects.toThrow('ไม่พบศูนย์พักพิง SH002');
		await expect(repo.getShelter('SH003')).rejects.toThrow('ไม่พบศูนย์พักพิง SH003');
		await expect(repo.getShelter('SH001')).resolves.toMatchObject({ code: 'SH001' });
	});

	it('listDeletedShelterCodes returns soft-deleted shelters and tombstones, and records them', async () => {
		roles.value = ['shelter:SH001', 'shelter:SH002'];
		const repo = new SheltersRemoteRepository();
		expect(await repo.listDeletedShelterCodes()).toEqual(['SH002', 'SH003']);
		expect(shelterStore.deletedCodes).toEqual(['SH002', 'SH003']);
	});

	it('listShelterNamesByCode names every code, tombstones included (FR-15, D-4)', async () => {
		roles.value = ['shelter:SH001'];
		const repo = new SheltersRemoteRepository();
		expect(await repo.listShelterNamesByCode()).toEqual({
			SH001: 'ศูนย์ A',
			SH002: 'ศูนย์ B',
			SH003: 'ศูนย์ C'
		});
	});
});
