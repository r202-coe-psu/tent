// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
	getShelterCode,
	getShelterDb,
	resolveContextShelterCode,
	resolveManagedShelterCode,
	resolveShelterCode
} from './shelter';
import { shelterStore } from '$lib/stores/shelter.svelte';

let mockRoles: string[] = [];

vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: {
		get user() {
			return { roles: mockRoles };
		}
	}
}));

describe('shelter database config', () => {
	beforeEach(() => {
		shelterStore.selectedShelterCode = undefined;
		shelterStore.listDefaultCode = undefined;
		shelterStore.deletedCodes = [];
		mockRoles = [];
	});

	it('returns shelterStore.selectedShelterCode if it is set (e.g. SA selecting a shelter)', () => {
		shelterStore.selectedShelterCode = 'SH005';
		mockRoles = ['user', 'shelter:SH003']; // Should ignore role

		expect(getShelterCode()).toBe('SH005');
		expect(getShelterDb()).toBe('shelter_sh005');
	});

	it('falls back to the user role (e.g. shelter:SH003) when no shelter is selected', () => {
		mockRoles = ['user', 'shelter:SH003'];

		expect(getShelterCode()).toBe('SH003');
		expect(getShelterDb()).toBe('shelter_sh003');
	});

	it('falls back to SH001 when neither selection nor shelter role is present', () => {
		mockRoles = ['user', 'system_admin'];

		expect(getShelterCode()).toBe('SH001');
		expect(getShelterDb()).toBe('shelter_sh001');
	});

	it('resolveShelterCode returns null instead of SH001 when nothing scopes a shelter', () => {
		mockRoles = ['user', 'system_admin'];

		expect(resolveShelterCode()).toBeNull();
	});

	it('resolveShelterCode never falls back to a role on a deleted shelter (CR-277 FR-4)', () => {
		mockRoles = ['shelter:SH001', 'shelter:SH002', 'shelter:SH003'];
		shelterStore.deletedCodes = ['SH001', 'SH002'];
		expect(resolveShelterCode()).toBe('SH003');

		shelterStore.deletedCodes = ['SH001', 'SH002', 'SH003'];
		expect(resolveShelterCode()).toBeNull();
	});

	it('resolveShelterCode follows the same order as getShelterCode', () => {
		mockRoles = ['user', 'shelter:SH003'];
		expect(resolveShelterCode()).toBe('SH003');

		shelterStore.listDefaultCode = 'SH004';
		expect(resolveShelterCode()).toBe('SH004');

		shelterStore.selectedShelterCode = 'SH005';
		expect(resolveShelterCode()).toBe('SH005');
	});

	it('resolveContextShelterCode is null for SA without an explicit selection', () => {
		mockRoles = ['system_admin'];
		shelterStore.listDefaultCode = 'SH004'; // first shelter of some list call — must not leak

		expect(resolveContextShelterCode()).toBeNull();
	});

	it('resolveContextShelterCode honours an SA explicit selection', () => {
		mockRoles = ['system_admin'];
		shelterStore.listDefaultCode = 'SH004';
		shelterStore.selectedShelterCode = 'SH005';

		expect(resolveContextShelterCode()).toBe('SH005');
	});

	it('resolveContextShelterCode follows resolveShelterCode for shelter-scoped users', () => {
		mockRoles = ['shelter:SH003', 'shelter_manager'];
		expect(resolveContextShelterCode()).toBe('SH003');

		shelterStore.selectedShelterCode = 'SH005';
		expect(resolveContextShelterCode()).toBe('SH005');
	});
});

describe('resolveManagedShelterCode (#477)', () => {
	beforeEach(() => {
		shelterStore.selectedShelterCode = undefined;
		shelterStore.listDefaultCode = undefined;
		mockRoles = [];
	});

	it('uses the selected shelter first', () => {
		shelterStore.selectedShelterCode = 'SH001';
		mockRoles = [
			'shelter:SH001',
			'SH001:registration_staff',
			'shelter:SH002',
			'SH002:shelter_manager'
		];
		expect(resolveManagedShelterCode()).toBe('SH001');
	});

	it('defaults to a managed shelter, not the first shelter role', () => {
		mockRoles = [
			'shelter:SH001',
			'SH001:registration_staff',
			'shelter:SH002',
			'SH002:shelter_manager'
		];
		shelterStore.listDefaultCode = 'SH001';
		expect(resolveManagedShelterCode()).toBe('SH002');
	});

	it('falls back to the plain resolution when the user manages no shelter', () => {
		mockRoles = ['shelter:SH003', 'registration_staff'];
		expect(resolveManagedShelterCode()).toBe('SH003');
		mockRoles = ['system_admin'];
		expect(resolveManagedShelterCode()).toBeNull();
	});
});
