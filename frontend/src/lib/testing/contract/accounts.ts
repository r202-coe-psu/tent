import { STAFF_CAPABILITIES, SHELTER_MANAGER } from '$lib/auth/roles';
import { INCIDENT_CASES } from '$lib/testing/incident-cases';

/**
 * Shelters and accounts the contract suites work with. `prepare.ts` makes them with the code that
 * makes them in production. Every account uses {@link CONTRACT_PASSWORD}.
 */
export const CONTRACT_PASSWORD = 'Contract-Suite-1!';

/** Where the feature cases work. */
export const HOME = { code: 'SH001', db: 'shelter_sh001' } as const;
/** Where the staff of the others must never get. */
export const OTHER = { code: 'SH002', db: 'shelter_sh002' } as const;
/** Kept for the permission matrix, whose bare documents would break the feature cases' lists. */
export const RULES = { code: 'SH003', db: 'shelter_sh003' } as const;
export const SHELTERS = [HOME, OTHER, RULES];

export interface ContractAccount {
	name: string;
	roles: readonly string[];
}

const account = (name: string, ...roles: string[]): ContractAccount => ({ name, roles });

/** Roles are granted in the compound form the app uses today. */
const staffOf = <C extends string>(code: string, capabilities: readonly C[], prefix = '') =>
	Object.fromEntries(
		capabilities.map((cap) => [
			cap,
			account(`${prefix}${cap}`, `shelter:${code}`, `${code}:${cap}`)
		])
	) as Record<C, ContractAccount>;

export const systemAdmin = account('system_admin', 'system_admin');

export const homeStaff = staffOf(
	HOME.code,
	[
		SHELTER_MANAGER,
		'registration_staff',
		'warehouse_staff',
		'donation_staff',
		'kitchen_staff',
		'security_officer'
	],
	'home_'
);
export const otherManager = account('other_manager', 'shelter:SH002', 'SH002:shelter_manager');

/** Everyone who tries every door of {@link RULES}. */
export const RULES_ACCOUNTS: readonly ContractAccount[] = [
	systemAdmin,
	...Object.values(staffOf(RULES.code, [...STAFF_CAPABILITIES, SHELTER_MANAGER])),
	// Belongs to the shelter but was granted no capability.
	account('scope_only', 'shelter:SH003'),
	// Registration desk here, manager elsewhere: the second role must not count here.
	account(
		'two_shelters',
		'shelter:SH003',
		'SH003:registration_staff',
		'shelter:SH002',
		'SH002:shelter_manager'
	),
	// Accounts from before CR-093 still carry a bare capability.
	account('legacy_warehouse', 'shelter:SH003', 'warehouse_staff'),
	account('legacy_warehouse_two_shelters', 'shelter:SH003', 'shelter:SH002', 'warehouse_staff'),
	otherManager,
	// Holds a login but no shelter.
	account('no_roles')
];

/** The accounts of the incident permission table, in {@link HOME} and {@link OTHER}. */
export const INCIDENT_ACCOUNTS: readonly ContractAccount[] =
	INCIDENT_CASES.permissions.accounts.map(({ name, roles }) => account(name, ...roles));

export const ACCOUNTS: readonly ContractAccount[] = [
	...Object.values(homeStaff),
	...INCIDENT_ACCOUNTS,
	...RULES_ACCOUNTS
];
