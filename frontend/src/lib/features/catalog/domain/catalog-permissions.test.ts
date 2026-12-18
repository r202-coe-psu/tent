import { describe, expect, it } from 'vitest';
import {
	canManageShelterCatalog,
	canWriteShelterRecipe,
	canWriteShelterCatalog
} from './catalog-permissions';

describe('canWriteShelterCatalog', () => {
	it('allows system_admin', () => {
		expect(canWriteShelterCatalog(['system_admin'], 'SH001')).toBe(true);
	});

	it.each([['shelter_manager'], ['warehouse_staff'], ['supply_coordinator']])(
		'allows %s of the shelter',
		(role) => {
			expect(canWriteShelterCatalog(['shelter:SH001', `SH001:${role}`], 'SH001')).toBe(true);
		}
	);

	it('allows donation_staff (CR-227), flat or shelter-scoped', () => {
		expect(canWriteShelterCatalog(['shelter:SH001', 'donation_staff'], 'SH001')).toBe(true);
		expect(canWriteShelterCatalog(['shelter:SH001', 'SH001:donation_staff'], 'SH001')).toBe(true);
	});

	it.each([['registration_staff'], ['kitchen_staff'], ['volunteer']])('denies %s', (role) => {
		expect(canWriteShelterCatalog(['shelter:SH001', `SH001:${role}`], 'SH001')).toBe(false);
	});

	it('denies an empty role list', () => {
		expect(canWriteShelterCatalog([], 'SH001')).toBe(false);
	});
});

describe('canWriteShelterCatalog without a shelter', () => {
	it('allows only system_admin', () => {
		expect(canWriteShelterCatalog(['system_admin'], null)).toBe(true);
		expect(canWriteShelterCatalog(['shelter:SH001', 'SH001:shelter_manager'], null)).toBe(false);
		expect(canWriteShelterCatalog(['shelter:SH001', 'SH001:warehouse_staff'], undefined)).toBe(
			false
		);
	});
});

describe('canWriteShelterCatalog in the selected shelter (#1468)', () => {
	const managerOfSh001StaffOfSh002 = [
		'shelter:SH001',
		'shelter:SH002',
		'SH001:shelter_manager',
		'SH002:registration_staff'
	];

	it('allows the manager in the shelter they manage', () => {
		expect(canWriteShelterCatalog(managerOfSh001StaffOfSh002, 'SH001')).toBe(true);
	});

	it('denies the same user in a shelter where they are only registration staff', () => {
		expect(canWriteShelterCatalog(managerOfSh001StaffOfSh002, 'SH002')).toBe(false);
	});
});

describe('canManageShelterCatalog: write buttons in the catalog tabs (#1468)', () => {
	const managerOfSh001StaffOfSh002 = [
		'shelter:SH001',
		'shelter:SH002',
		'SH001:shelter_manager',
		'SH002:registration_staff'
	];

	it('allows the manager in the shelter they manage', () => {
		expect(canManageShelterCatalog(managerOfSh001StaffOfSh002, 'SH001')).toBe(true);
	});

	it('hides the buttons for the same user in a shelter they do not manage', () => {
		expect(canManageShelterCatalog(managerOfSh001StaffOfSh002, 'SH002')).toBe(false);
	});

	it.each([['SH001:warehouse_staff'], ['SH001:supply_coordinator']])(
		'allows %s only in their own shelter',
		(role) => {
			expect(canManageShelterCatalog(['shelter:SH001', role], 'SH001')).toBe(true);
			expect(canManageShelterCatalog(['shelter:SH001', role], 'SH002')).toBe(false);
		}
	);

	it('keeps donation_staff out of the catalog tabs', () => {
		expect(canManageShelterCatalog(['shelter:SH001', 'SH001:donation_staff'], 'SH001')).toBe(false);
	});

	it('allows system_admin, with or without a shelter', () => {
		expect(canManageShelterCatalog(['system_admin'], 'SH002')).toBe(true);
		expect(canManageShelterCatalog(['system_admin'], null)).toBe(true);
	});

	it('denies a shelter manager when no shelter is selected', () => {
		expect(canManageShelterCatalog(['shelter:SH001', 'SH001:shelter_manager'], null)).toBe(false);
	});
});

describe('canWriteShelterRecipe', () => {
	it('allows kitchen staff of the same shelter', () => {
		expect(canWriteShelterRecipe(['shelter:SH001', 'SH001:kitchen_staff'], 'SH001')).toBe(true);
	});

	it('denies kitchen staff of another shelter', () => {
		expect(canWriteShelterRecipe(['shelter:SH001', 'SH001:kitchen_staff'], 'SH002')).toBe(false);
	});

	it('denies registration staff', () => {
		expect(canWriteShelterRecipe(['shelter:SH001', 'SH001:registration_staff'], 'SH001')).toBe(
			false
		);
	});

	it('keeps allowing system_admin', () => {
		expect(canWriteShelterRecipe(['system_admin'], 'SH001')).toBe(true);
	});

	it.each([['SH001:shelter_manager'], ['SH001:warehouse_staff']])(
		'keeps allowing %s of the same shelter',
		(role) => {
			expect(canWriteShelterRecipe(['shelter:SH001', role], 'SH001')).toBe(true);
		}
	);

	it.each([['SH001:shelter_manager'], ['SH001:warehouse_staff']])(
		'denies %s writing to another shelter',
		(role) => {
			expect(canWriteShelterRecipe(['shelter:SH001', role], 'SH002')).toBe(false);
		}
	);
});

describe('canWriteShelterRecipe for donation_staff (CR-227)', () => {
	it('stays denied: donation_staff writes items, not recipes', () => {
		expect(canWriteShelterRecipe(['shelter:SH001', 'SH001:donation_staff'], 'SH001')).toBe(false);
	});
});

describe('canWriteShelterRecipe without a shelter (central catalog)', () => {
	it('allows only system_admin', () => {
		expect(canWriteShelterRecipe(['system_admin'], undefined)).toBe(true);
		expect(canWriteShelterRecipe(['system_admin'], null)).toBe(true);
	});

	it.each([['SH001:kitchen_staff'], ['SH001:shelter_manager'], ['SH001:warehouse_staff']])(
		'denies %s',
		(role) => {
			expect(canWriteShelterRecipe(['shelter:SH001', role], undefined)).toBe(false);
		}
	);
});
