import { describe, it, expect } from 'vitest';
import type { ModuleStatus } from '$lib/features/deploy-modules';
import { MODULE_STATUS_ANSWERS, centralWithout } from '$lib/testing/module-status-answers';
import { DOMAIN_IDS } from '$lib/tokens';
import {
	PORTAL_DEPARTMENTS,
	portalDepartmentCssVars,
	canSeePortalPublicLink,
	filterPortalMenu,
	isPortalItemVisible,
	portalPriorityDepartments,
	resolvePortalHref,
	type PortalDepartmentView,
	type PortalFeatures,
	type PortalItemState
} from './portal-menu';
import { portalDepartmentText, portalItemText } from './portal-menu-labels';

const ON: PortalFeatures = { medicalScreening: true };
const OFF: PortalFeatures = { medicalScreening: false };
const UNKNOWN: PortalFeatures = { medicalScreening: null };

const SA = ['system_admin'];
const staff = (cap: string, code = 'SH001') => [`shelter:${code}`, `${code}:${cap}`];

function menu(
	roles: string[],
	features: PortalFeatures = ON,
	shelterCode: string | null = 'SH001'
) {
	// The daily assessment is visible to everyone with a role; it has its own describe below, so the
	// role-gating expectations here look at the other departments only.
	return filterPortalMenu({ roles, shelterCode, features }).filter((v) => v.id !== 'dailysop');
}
const deptIds = (views: PortalDepartmentView[]) => views.map((v) => v.id);
const itemIds = (view: PortalDepartmentView | undefined) => view?.items.map((i) => i.item.id) ?? [];
const dept = (views: PortalDepartmentView[], id: string) => views.find((v) => v.id === id);
const stations = (views: PortalDepartmentView[]) =>
	(dept(views, 'registration')?.items ?? []).flatMap((i) =>
		i.item.station ? [i.item.station] : []
	);
const stateOf = (views: PortalDepartmentView[], id: string): PortalItemState | undefined =>
	views.flatMap((v) => v.items).find((i) => i.item.id === id)?.state;

const ORDER = [
	'registration',
	'kitchen',
	'supply',
	'volunteer',
	'security',
	'management',
	'pr',
	'central'
];

/** SA sees central, then management, then the rest in declared order. */
const SA_ORDER = [
	'central',
	'management',
	...ORDER.filter((id) => id !== 'central' && id !== 'management')
];
/** SM (own shelter) sees management first, then the rest; no central. */
const SM_ORDER = ['management', ...ORDER.filter((id) => id !== 'central' && id !== 'management')];

describe('filterPortalMenu — system admin', () => {
	it('sees every department with central and management first (flag on)', () => {
		const views = menu(SA, ON);
		expect(deptIds(views)).toEqual(SA_ORDER);
		expect(stations(views)).toEqual([1, 2, 3]);
		expect(stateOf(views, 'station-2')).toBe('ready');
	});

	it('hides Station 2 when the flag is off (even for SA)', () => {
		const views = menu(SA, OFF);
		expect(deptIds(views)).toEqual(SA_ORDER);
		expect(stations(views)).toEqual([1, 3]);
	});

	it('shows Station 2 as checking while the flag is unknown', () => {
		const views = menu(SA, UNKNOWN);
		expect(stations(views)).toEqual([1, 2, 3]);
		expect(stateOf(views, 'station-2')).toBe('checking');
	});

	it('sees the central department regardless of the selected shelter', () => {
		expect(deptIds(menu(SA, ON, null))).toContain('central');
	});
});

describe('portalPriorityDepartments', () => {
	it('puts central then management first for SA', () => {
		expect(portalPriorityDepartments(SA, 'SH001')).toEqual(['central', 'management']);
	});

	it('puts management first for SM of the selected shelter only', () => {
		const roles = [
			'shelter:SH001',
			'shelter:SH002',
			'SH001:shelter_manager',
			'SH002:kitchen_staff'
		];
		expect(portalPriorityDepartments(roles, 'SH001')).toEqual(['management']);
		expect(portalPriorityDepartments(roles, 'SH002')).toEqual([]);
	});

	it('keeps the declared order for other roles', () => {
		const roles = ['shelter:SH001', 'SH001:security_officer', 'SH001:kitchen_staff'];
		expect(portalPriorityDepartments(roles, 'SH001')).toEqual([]);
		expect(deptIds(menu(roles, ON))).toEqual(['kitchen', 'security']);
	});
});

describe('filterPortalMenu — shelter manager', () => {
	const sm = ['shelter:SH001', 'SH001:shelter_manager'];

	it('sees everything in their own shelter except central, management first', () => {
		const views = menu(sm, ON);
		expect(deptIds(views)).toEqual(SM_ORDER);
		expect(itemIds(dept(views, 'management'))).toEqual([
			'system-overview',
			'shelter-manage',
			'shelter-readiness',
			'shelter-users',
			'kiosk-devices',
			'referrals',
			'back-office'
		]);
	});

	it('opens the system overview from the first management tile', () => {
		const item = PORTAL_DEPARTMENTS.flatMap((d) => d.items).find(
			(i) => i.id === 'system-overview'
		)!;
		expect(item.label).toBe('ภาพรวมศูนย์');
		expect(resolvePortalHref(item, 'SH001')).toBe('/back-office/overview');
	});

	it('sees the PR department with the kiosk banners', () => {
		expect(itemIds(dept(menu(sm, ON), 'pr'))).toEqual(['kiosk-banners']);
	});

	it('also has Station 2 gated by the shelter flag', () => {
		expect(stations(menu(sm, OFF))).toEqual([1, 3]);
		expect(stateOf(menu(sm, UNKNOWN), 'station-2')).toBe('checking');
	});

	it('points the shelter-manage tile at the selected shelter, or the list when none', () => {
		const item = PORTAL_DEPARTMENTS.flatMap((d) => d.items).find((i) => i.id === 'shelter-manage')!;
		expect(resolvePortalHref(item, 'SH001')).toBe('/back-office/shelters/edit/SH001');
		expect(resolvePortalHref(item, null)).toBe('/back-office/shelters');
	});

	it('is only a manager in the shelter they manage', () => {
		const roles = [
			'shelter:SH001',
			'shelter:SH002',
			'SH001:shelter_manager',
			'SH002:registration_staff'
		];
		const views = menu(roles, ON, 'SH002');
		expect(deptIds(views)).toEqual(['registration']);
		expect(stations(views)).toEqual([1, 2, 3]);
		expect(dept(views, 'management')).toBeUndefined();
	});
});

describe('filterPortalMenu — registration_staff', () => {
	it('sees only registration: stations 1-3 and the three tools when the flag is on', () => {
		const views = menu(staff('registration_staff'), ON);
		expect(deptIds(views)).toEqual(['registration']);
		expect(stations(views)).toEqual([1, 2, 3]);
		expect(itemIds(dept(views, 'registration'))).toEqual([
			'station-1',
			'station-2',
			'station-3',
			'evacuee-search-edit',
			'scan-check-in-out',
			'evacuee-database'
		]);
	});

	it('sees stations 1 and 3 when the flag is off', () => {
		const views = menu(staff('registration_staff'), OFF);
		expect(stations(views)).toEqual([1, 3]);
		expect(itemIds(dept(views, 'registration'))).not.toContain('station-2');
	});

	it('sees a Station 2 skeleton (checking) while the flag is unknown', () => {
		const views = menu(staff('registration_staff'), UNKNOWN);
		expect(stateOf(views, 'station-2')).toBe('checking');
		expect(stateOf(views, 'station-1')).toBe('ready');
	});
});

describe('filterPortalMenu — flag unknown only affects Station 2 viewers', () => {
	it('shows nothing as checking for kitchen staff', () => {
		const views = menu(staff('kitchen_staff'), UNKNOWN);
		expect(views.flatMap((v) => v.items).some((i) => i.state === 'checking')).toBe(false);
	});
});

describe('filterPortalMenu — single-department roles', () => {
	it('facility_staff sees no department while the facility menu is hidden', () => {
		expect(menu(staff('facility_staff'), ON)).toEqual([]);
	});

	it('triage_staff sees only Station 2 under registration (flag on)', () => {
		const views = menu(staff('triage_staff'), ON);
		expect(deptIds(views)).toEqual(['registration']);
		expect(itemIds(dept(views, 'registration'))).toEqual(['station-2']);
	});

	it('triage_staff sees nothing when the flag is off', () => {
		expect(menu(staff('triage_staff'), OFF)).toEqual([]);
	});

	it('medical_staff sees Station 2 and the one referral tile (M5 D8, CR-274 FR-13)', () => {
		const views = menu(staff('medical_staff'), ON);
		expect(deptIds(views)).toEqual(['registration', 'management']);
		expect(itemIds(dept(views, 'registration'))).toEqual(['station-2']);
		expect(itemIds(dept(views, 'management'))).toEqual(['referrals']);
	});

	it('medical_staff keeps only referrals when the flag is off', () => {
		const views = menu(staff('medical_staff'), OFF);
		expect(deptIds(views)).toEqual(['management']);
		expect(itemIds(dept(views, 'management'))).toEqual(['referrals']);
	});

	it('kitchen_staff sees only the kitchen department', () => {
		const views = menu(staff('kitchen_staff'));
		expect(deptIds(views)).toEqual(['kitchen']);
		expect(itemIds(views[0])).toEqual(['kitchen-hub', 'kitchen-requisition']);
	});

	it('supply_coordinator sees the supply department but not the central warehouse request (M6 D2, CR-274 AC-7)', () => {
		const views = menu(staff('supply_coordinator'));
		expect(deptIds(views)).toEqual(['supply']);
		expect(itemIds(views[0])).toEqual([
			'warehouse',
			'stock-donations',
			'supply-distribution',
			'supply-kitchen-requisition'
		]);
	});

	it('warehouse_staff sees the central warehouse request inside the supply department (ready, M6 D2, CR-274 FR-7)', () => {
		const views = menu(staff('warehouse_staff'));
		expect(deptIds(views)).toEqual(['supply']);
		expect(stateOf(views, 'onedata-m6')).toBe('ready');
		expect(itemIds(views[0])).toEqual([
			'warehouse',
			'stock-donations',
			'supply-distribution',
			'supply-kitchen-requisition',
			'onedata-m6'
		]);
	});

	it('shelter_manager and system_admin see the central warehouse request; warehouse_staff of another shelter does not', () => {
		expect(itemIds(dept(menu(staff('shelter_manager')), 'supply'))).toContain('onedata-m6');
		expect(itemIds(dept(menu(SA, ON), 'supply'))).toContain('onedata-m6');
		expect(menu(staff('warehouse_staff', 'SH002'))).toEqual([]);
	});

	it('distribution_staff sees only the distribution desk', () => {
		const views = menu(staff('distribution_staff'));
		expect(deptIds(views)).toEqual(['supply']);
		expect(itemIds(views[0])).toEqual(['frontline-distribution']);
	});

	it('donation_staff sees stock and donations only, not distribution, requisitions or the desk (CR-227)', () => {
		const views = menu(staff('donation_staff'));
		expect(deptIds(views)).toEqual(['supply']);
		expect(itemIds(views[0])).toEqual(['warehouse', 'stock-donations']);
	});

	it('donation_staff of another shelter sees nothing', () => {
		expect(menu(staff('donation_staff', 'SH002'))).toEqual([]);
	});

	it('distribution_staff of another shelter does not see the desk', () => {
		expect(menu(staff('distribution_staff', 'SH002'))).toEqual([]);
	});

	it('legacy flat distribution_staff with one shelter sees the desk', () => {
		const views = menu(['shelter:SH001', 'distribution_staff']);
		expect(itemIds(dept(views, 'supply'))).toEqual(['frontline-distribution']);
	});

	it('kiosk_staff sees only the kiosk device management', () => {
		const views = menu(staff('kiosk_staff'));
		expect(deptIds(views)).toEqual(['management']);
		expect(itemIds(views[0])).toEqual(['kiosk-devices']);
	});

	it('kiosk_staff of another shelter does not see it', () => {
		expect(menu(staff('kiosk_staff', 'SH002'))).toEqual([]);
	});

	it('pr_staff sees only the kiosk banners in the PR department', () => {
		const views = menu(staff('pr_staff'));
		expect(deptIds(views)).toEqual(['pr']);
		expect(itemIds(views[0])).toEqual(['kiosk-banners']);
	});

	it('pr_staff of another shelter does not see it', () => {
		expect(menu(staff('pr_staff', 'SH002'))).toEqual([]);
	});

	it('kiosk_staff and registration_staff do not see the PR department', () => {
		expect(deptIds(menu(staff('kiosk_staff')))).not.toContain('pr');
		expect(deptIds(menu(staff('registration_staff')))).not.toContain('pr');
	});

	it('warehouse_staff is treated as supply_coordinator in the supply department, plus the M6 tile (M6 D2)', () => {
		const ws = dept(menu(staff('warehouse_staff')), 'supply');
		const sc = dept(menu(staff('supply_coordinator')), 'supply');
		expect(ws?.items.filter((i) => i.item.id !== 'onedata-m6')).toEqual(sc?.items);
	});

	it('volunteer_coordinator sees only the volunteer department', () => {
		const views = menu(staff('volunteer_coordinator'));
		expect(deptIds(views)).toEqual(['volunteer']);
		expect(itemIds(views[0])).toEqual(['volunteer-management', 'volunteer-check-in']);
	});

	it('security_officer sees only the live incident log tile', () => {
		const views = menu(staff('security_officer'));
		expect(deptIds(views)).toEqual(['security']);
		expect(stateOf(views, 'security-incidents')).toBe('ready');
	});

	it('shelter_manager sees the live incident log tile', () => {
		const views = menu(staff('shelter_manager'));
		expect(deptIds(views)).toContain('security');
		expect(stateOf(views, 'security-incidents')).toBe('ready');
	});
});

describe('filterPortalMenu — multiple capabilities and shelter scope', () => {
	it('shows each held department in the fixed order', () => {
		const roles = [
			'shelter:SH001',
			'SH001:security_officer',
			'SH001:kitchen_staff',
			'SH001:registration_staff'
		];
		expect(deptIds(menu(roles, ON))).toEqual(['registration', 'kitchen', 'security']);
	});

	it('does not show a capability held in another shelter', () => {
		const roles = [
			'shelter:SH001',
			'shelter:SH002',
			'SH001:registration_staff',
			'SH002:kitchen_staff'
		];
		expect(deptIds(menu(roles, ON, 'SH001'))).toEqual(['registration']);
		expect(deptIds(menu(roles, ON, 'SH002'))).toEqual(['kitchen']);
	});
});

describe('filterPortalMenu — no usable roles', () => {
	it.each([[[]], [['foo']], [['shelter:SH001']]])('returns nothing for %j', (roles) => {
		expect(menu(roles, ON)).toEqual([]);
	});

	it('does not let an unknown role see items for the selected shelter', () => {
		expect(isPortalItemVisible(PORTAL_DEPARTMENTS[0].items[0], ['foo'], 'SH001')).toBe(false);
	});
});

describe('daily assessment department (#845)', () => {
	const daily = (roles: string[]) =>
		filterPortalMenu({ roles, shelterCode: 'SH001', features: ON }).find(
			(v) => v.id === 'dailysop'
		);

	it('is a department of its own, so it shows as a large tab', () => {
		const department = PORTAL_DEPARTMENTS.find((d) => d.id === 'dailysop')!;
		expect(department.items.map((i) => i.id)).toEqual(['daily-sop']);
		expect(department.items[0].href).toBe('/back-office/dailysop');
	});

	it('shows only for users who can assess a role in the selected shelter', () => {
		expect(daily([])).toBeUndefined();
		expect(daily(['foo'])).toBeUndefined();
		for (const capability of ['donation_staff', 'kiosk_staff', 'pr_staff'])
			expect(daily(staff(capability))).toBeUndefined();
		expect(daily(['SH002:distribution_staff'])).toBeUndefined();
		expect(daily(staff('distribution_staff'))).toBeDefined();
		expect(daily(staff('kitchen_staff'))).toBeDefined();
		expect(daily(SA)).toBeDefined();
	});

	it('keeps the role-gated departments exactly as before', () => {
		const all = filterPortalMenu({
			roles: staff('kitchen_staff'),
			shelterCode: 'SH001',
			features: ON
		});
		expect(deptIds(all)).toEqual(['kitchen', 'dailysop']);
	});

	it('is the last tab for everyone, system admin included', () => {
		const last = (roles: string[]) =>
			filterPortalMenu({ roles, shelterCode: 'SH001', features: ON }).at(-1)?.id;
		expect(last(SA)).toBe('dailysop');
		expect(last(staff('shelter_manager'))).toBe('dailysop');
		expect(last(staff('pr_staff'))).not.toBe('dailysop');
	});
});

describe('canSeePortalPublicLink', () => {
	it('needs at least one role', () => {
		expect(canSeePortalPublicLink([])).toBe(false);
		expect(canSeePortalPublicLink(['foo'])).toBe(true);
		expect(canSeePortalPublicLink(staff('kitchen_staff'))).toBe(true);
	});
});

describe('portal data integrity', () => {
	const all = PORTAL_DEPARTMENTS.flatMap((d) => d.items.map((item) => ({ dept: d.id, item })));

	it('lists departments in the fixed order', () => {
		// The daily assessment tab is last; `ORDER` is the role-gated departments only.
		expect(PORTAL_DEPARTMENTS.map((d) => d.id)).toEqual([...ORDER, 'dailysop']);
	});

	it('has unique item ids, each in exactly one department', () => {
		const ids = all.map((a) => a.item.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('only the registration department has stations, exactly 1, 2 and 3', () => {
		const withStation = all.filter((a) => a.item.station);
		expect(new Set(withStation.map((a) => a.dept))).toEqual(new Set(['registration']));
		expect(withStation.map((a) => a.item.station).sort()).toEqual([1, 2, 3]);
	});

	it('placeholders are exactly the items without a route', () => {
		const noRoute = all.filter((a) => a.item.href === null).map((a) => a.item.id);
		const soon = menu(SA, ON)
			.flatMap((v) => v.items)
			.filter((i) => i.state === 'soon')
			.map((i) => i.item.id);
		expect(soon.sort()).toEqual(noRoute.sort());
		expect(noRoute).toEqual([]);
	});

	it('only the central item is system scope', () => {
		expect(all.filter((a) => a.item.scope === 'system').map((a) => a.item.id)).toEqual([
			'system-management'
		]);
	});

	it('only Station 2 depends on the medical flag', () => {
		expect(all.filter((a) => a.item.requires).map((a) => a.item.id)).toEqual(['station-2']);
	});
});

describe('portal department colours', () => {
	it('gives every department a valid domain colour family', () => {
		for (const department of PORTAL_DEPARTMENTS) {
			expect(DOMAIN_IDS, department.id).toContain(department.domain);
		}
	});

	it('maps departments to the approved domains', () => {
		const mapping = Object.fromEntries(PORTAL_DEPARTMENTS.map((d) => [d.id, d.domain]));
		expect(mapping).toEqual({
			registration: 'registration',
			kitchen: 'kitchen',
			supply: 'donation',
			volunteer: 'volunteer',
			security: 'security',
			management: 'admin',
			dailysop: 'admin',
			pr: 'pr',
			central: 'admin'
		});
	});

	it('keeps colour on the department only — items carry none', () => {
		for (const department of PORTAL_DEPARTMENTS) {
			for (const item of department.items) {
				expect(item, `${department.id}/${item.id}`).not.toHaveProperty('color');
			}
		}
	});

	it('uses the base step for departments, and the strong step for central', () => {
		const byId = Object.fromEntries(PORTAL_DEPARTMENTS.map((d) => [d.id, d]));
		expect(portalDepartmentCssVars(byId.management)['--c']).toBe('var(--domain-admin)');
		expect(portalDepartmentCssVars(byId.central)['--c']).toBe('var(--domain-admin-strong)');
		expect(portalDepartmentCssVars(byId.supply)).toEqual({
			'--c': 'var(--domain-donation)',
			'--c-strong': 'var(--domain-donation-strong)',
			'--c-subtle': 'var(--domain-donation-subtle)',
			'--c-border': 'var(--domain-donation-border)',
			'--c-text': 'var(--domain-donation-text)'
		});
	});
});

describe('menu names are task names, not system codes (CR-274 §5, AC-7)', () => {
	const SYSTEM_CODE = /M5|M6|OneData/i;

	it('no department or item label (Thai or English) carries M5 / M6 / OneData', () => {
		for (const department of PORTAL_DEPARTMENTS) {
			expect(department.label).not.toMatch(SYSTEM_CODE);
			expect(portalDepartmentText(department, 'en').label).not.toMatch(SYSTEM_CODE);
			for (const item of department.items) {
				expect(item.label, item.id).not.toMatch(SYSTEM_CODE);
				expect(portalItemText(item, 'en').label, item.id).not.toMatch(SYSTEM_CODE);
			}
		}
	});

	it('has no OneData department and no M5 tile; the M6 tile is in supply for warehouse_staff only (FR-7)', () => {
		expect(PORTAL_DEPARTMENTS.map((d) => d.id)).not.toContain('onedata');
		const items = PORTAL_DEPARTMENTS.flatMap((d) => d.items.map((i) => [d.id, i] as const));
		expect(items.some(([, i]) => i.id === 'onedata-m5')).toBe(false);
		const m6 = items.find(([, i]) => i.id === 'onedata-m6');
		expect(m6?.[0]).toBe('supply');
		expect(m6?.[1].roles).toEqual(['warehouse_staff']);
		expect(items.find(([, i]) => i.id === 'referrals')?.[0]).toBe('management');
	});
});

describe('filterPortalMenu — modules of this deployment', () => {
	const CAPABILITIES = [
		'shelter_manager',
		...new Set(PORTAL_DEPARTMENTS.flatMap((d) => d.items).flatMap((item) => item.roles))
	];
	const EVERY_USER = [SA, [], ...CAPABILITIES.map((capability) => staff(capability))];
	const all = (roles: string[], moduleStatus?: ModuleStatus) =>
		filterPortalMenu({ roles, shelterCode: 'SH001', features: ON, moduleStatus });
	const ids = (views: PortalDepartmentView[]) => views.flatMap((v) => itemIds(v));

	it('changes no menu of any role on central with the default flags', () => {
		for (const roles of EVERY_USER) {
			expect(all(roles, MODULE_STATUS_ANSWERS.central), roles.join()).toEqual(all(roles));
		}
	});

	it('hides only the work of central on edge', () => {
		const CENTRAL = ['onedata-m6', 'referrals', 'system-management'];
		for (const roles of EVERY_USER) {
			const expected = ids(all(roles)).filter((id) => !CENTRAL.includes(id));
			expect(ids(all(roles, MODULE_STATUS_ANSWERS.edge)), roles.join()).toEqual(expected);
		}
		expect(ids(all(staff('warehouse_staff')))).toContain('onedata-m6');
		expect(ids(all(SA))).toEqual(expect.arrayContaining(CENTRAL));
	});

	it('hides it from a system admin too when MODULES_OFF names it', () => {
		expect(ids(all(SA, centralWithout('integrations_m6')))).not.toContain('onedata-m6');
	});
});
