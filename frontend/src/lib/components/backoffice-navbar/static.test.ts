import { describe, expect, it, vi } from 'vitest';
import Users from '@lucide/svelte/icons/users';
import type { ModuleStatus } from '$lib/features/deploy-modules';
import { MODULE_STATUS_ANSWERS, centralWithout } from '$lib/testing/module-status-answers';
import {
	navPathFor,
	activeNavHref,
	isBackofficeHome,
	backofficeNavbarGroups,
	canSeeNavNode,
	isGroup,
	navLeafHrefs,
	type BackofficeNavbarNode,
	type NavVisibilityContext
} from './static';

vi.mock('$app/paths', () => ({
	resolve: (path: string) => path
}));

const ctx = (roles: string[], shelterCode: string | null = 'SH001') => ({ roles, shelterCode });

const leaf = (extra: Partial<BackofficeNavbarNode> = {}): BackofficeNavbarNode => ({
	label: 'ทดสอบ',
	href: null,
	icon: Users,
	...extra
});

describe('canSeeNavNode — visibleTo', () => {
	it('lets visibleTo grant a leaf that the flags would hide', () => {
		const node = leaf({ requiresAdmin: true, visibleTo: () => true });
		expect(canSeeNavNode(node, ctx(['registration_staff']))).toBe(true);
	});

	it('lets visibleTo hide a leaf that the flags would show, even for system_admin', () => {
		const node = leaf({ visibleTo: () => false });
		expect(canSeeNavNode(node, ctx(['system_admin']))).toBe(false);
	});

	it('decides from the roles and shelter it is given', () => {
		const node = leaf({ visibleTo: ({ roles }) => roles.includes('SH001:shelter_manager') });
		expect(canSeeNavNode(node, ctx(['SH001:shelter_manager']))).toBe(true);
		expect(canSeeNavNode(node, ctx(['SH001:registration_staff']))).toBe(false);
	});
});

describe('canSeeNavNode — requiresAdmin', () => {
	const node = leaf({ requiresAdmin: true });

	it('shows an admin-only leaf to system_admin', () => {
		expect(canSeeNavNode(node, ctx(['system_admin']))).toBe(true);
	});

	it('hides an admin-only leaf from everyone else', () => {
		expect(canSeeNavNode(node, ctx(['SH001:shelter_manager']))).toBe(false);
		expect(canSeeNavNode(node, ctx(['registration_staff']))).toBe(false);
	});
});

describe('canSeeNavNode — requiresManager', () => {
	const node = leaf({ requiresManager: true });

	it('shows a manager-only leaf to the manager of the active shelter', () => {
		expect(canSeeNavNode(node, ctx(['shelter:SH001', 'SH001:shelter_manager'], 'SH001'))).toBe(
			true
		);
	});

	it('hides it from a manager of a different shelter', () => {
		expect(canSeeNavNode(node, ctx(['shelter:SH002', 'SH002:shelter_manager'], 'SH001'))).toBe(
			false
		);
	});

	it('hides it from non-managers', () => {
		expect(canSeeNavNode(node, ctx(['shelter:SH001', 'SH001:registration_staff'], 'SH001'))).toBe(
			false
		);
	});

	it('shows it to system_admin regardless of the active shelter', () => {
		expect(canSeeNavNode(node, ctx(['system_admin'], 'SH001'))).toBe(true);
		expect(canSeeNavNode(node, ctx(['system_admin'], null))).toBe(true);
	});
});

describe('canSeeNavNode — groups', () => {
	const group = (children: BackofficeNavbarNode[], extra: Partial<BackofficeNavbarNode> = {}) =>
		({ ...leaf(extra), children }) as BackofficeNavbarNode;

	it('hides a group whose children are all hidden', () => {
		const node = group([leaf({ requiresAdmin: true }), leaf({ visibleTo: () => false })]);
		expect(canSeeNavNode(node, ctx(['registration_staff']))).toBe(false);
	});

	it('shows a group when at least one child is visible', () => {
		const node = group([leaf({ requiresAdmin: true }), leaf()]);
		expect(canSeeNavNode(node, ctx(['registration_staff']))).toBe(true);
	});

	it('counts a nested group as visible only through its own visible children', () => {
		const hiddenInner = group([leaf({ requiresAdmin: true })]);
		const visibleInner = group([leaf()]);
		expect(canSeeNavNode(group([hiddenInner]), ctx(['registration_staff']))).toBe(false);
		expect(canSeeNavNode(group([hiddenInner, visibleInner]), ctx(['registration_staff']))).toBe(
			true
		);
	});

	it('still applies the group’s own flags on top of its children', () => {
		const node = group([leaf()], { requiresAdmin: true });
		expect(canSeeNavNode(node, ctx(['registration_staff']))).toBe(false);
		expect(canSeeNavNode(node, ctx(['system_admin']))).toBe(true);
	});

	it('lets a group’s visibleTo win over its children', () => {
		const node = group([leaf({ visibleTo: () => false })], { visibleTo: () => true });
		expect(canSeeNavNode(node, ctx(['registration_staff']))).toBe(true);
	});
});

describe('real backofficeNavbarGroups — visible leaves per role (regression guard)', () => {
	const allLeafLabels = (): string[] => {
		const walk = (nodes: BackofficeNavbarNode[]): string[] =>
			nodes.flatMap((n) => (isGroup(n) ? walk(n.children) : [n.label]));
		return backofficeNavbarGroups.flatMap((g) => walk(g.items));
	};
	const visibleLeafLabels = (c: NavVisibilityContext): string[] => {
		const walk = (nodes: BackofficeNavbarNode[]): string[] =>
			nodes
				.filter((n) => canSeeNavNode(n, c))
				.flatMap((n) => (isGroup(n) ? walk(n.children) : [n.label]));
		return backofficeNavbarGroups.flatMap((g) => walk(g.items));
	};

	/** R2 (#842): no guard on the page, or no page yet — shown to every role as before. */
	const ungated = [
		'การประเมินประจำวัน',
		'รายงานความโปร่งใส',
		'รายงานสรุปหลังเหตุการณ์',
		'โลจิสติกส์ & GIS'
	];
	const registry = 'จัดการผู้เข้าพัก';
	/** The /portal onsite desks mirrored into the sidebar for SA/SM only (#1517). */
	const screeningDesk = 'จุดคัดกรองสุขภาพ';
	const registrationDesks = [
		'จุดลงทะเบียน',
		screeningDesk,
		'จุดจัดโซน',
		'ค้นหาและแก้ไขข้อมูลผู้พักพิง',
		'สแกนเข้า-ออกศูนย์'
	];
	const volunteers = ['งานและรายชื่ออาสาสมัคร', 'บัญชีอาสาสมัคร'];
	const distributionDesk = 'จุดแจกจ่ายพัสดุและอาหาร';
	const volunteerCheckIn = 'เช็คอินอาสาสมัคร';
	const referrals = 'การส่งต่อผู้เข้าพัก';
	/** CR-274 §3: the M6 page next to the warehouse — SA, SM, warehouse_staff (not supply_coordinator). */
	const centralWarehouse = 'สิ่งของจากคลังกลาง';
	/** `พารามิเตอร์` (#845) opens for the same set as the warehouse pages: SA, SM, warehouse_staff, supply_coordinator. */
	const warehouse = ['คลัง', 'บริจาค', 'จัดการเบิกจ่ายพัสดุและอาหาร', 'คลังสินค้า', 'พารามิเตอร์'];
	const kitchenTickets = 'เบิกวัตถุดิบครัว';
	const kitchen = 'ครัวและอาหาร';
	const managerOnly = [
		'การประเมินความพร้อมศูนย์',
		'จัดการศูนย์พักพิง',
		'จัดการผู้ใช้งานและสิทธิ์',
		'ข้อมูลหลัก'
	];
	const incidentLog = 'บันทึกเหตุการณ์ประจำวัน';
	const auditLog = 'ประวัติการแก้ไขข้อมูล';
	/** Tree-ordered ungated leaves plus the gated ones the role may open. */
	const labelsFor = (...gated: (string | string[])[]): string[] => {
		const allowed = new Set([...ungated, ...gated.flat()]);
		return allLeafLabels().filter((l) => allowed.has(l));
	};
	const overview = 'ภาพรวมศูนย์';
	const managerLabels = [
		overview,
		registry,
		...registrationDesks,
		distributionDesk,
		...volunteers,
		volunteerCheckIn,
		referrals,
		...warehouse,
		centralWarehouse,
		kitchenTickets,
		kitchen,
		...managerOnly
	];
	const withIncidents = (labels: string[]): string[] => {
		const at = labels.indexOf('ครัวและอาหาร') + 1;
		return [...labels.slice(0, at), incidentLog, auditLog, ...labels.slice(at)];
	};
	const scannerDevices = 'จัดการอุปกรณ์';
	const bannerManagement = 'จัดการแบนเนอร์';
	const printerManagement = 'จัดการเครื่องพิมพ์';
	const withScanners = labelsFor(
		managerLabels,
		scannerDevices,
		bannerManagement,
		printerManagement
	);
	const withScannersAndIncidents = withIncidents(withScanners);
	const sh = (cap: string) => ['shelter:SH001', `SH001:${cap}`];

	it('distribution_staff sees none of warehouse / kitchen / users / referrals / shelters (#842)', () => {
		expect(visibleLeafLabels(ctx(sh('distribution_staff')))).toEqual(labelsFor());
	});

	it('donation_staff sees the stock and donation menus only, not distribution or kitchen requisitions (CR-227)', () => {
		expect(visibleLeafLabels(ctx(sh('donation_staff')))).toEqual(
			labelsFor('คลัง', 'บริจาค', 'คลังสินค้า')
		);
	});

	it('kitchen_staff sees kitchen and kitchen requisitions, not the warehouse menus (#842)', () => {
		expect(visibleLeafLabels(ctx(sh('kitchen_staff')))).toEqual(labelsFor(kitchenTickets, kitchen));
	});

	it('medical_staff sees the referral list only — one way in for hospital sends (CR-274 FR-13)', () => {
		expect(visibleLeafLabels(ctx(sh('medical_staff')))).toEqual(labelsFor(referrals));
	});

	it('supply_coordinator sees warehouse menus and kitchen requisitions, not the central kitchen or the central warehouse request (M6 D2) (#842)', () => {
		expect(visibleLeafLabels(ctx(sh('supply_coordinator')))).toEqual(
			labelsFor(warehouse, kitchenTickets)
		);
	});

	it('warehouse_staff sees warehouse menus, kitchen requisitions and the central warehouse request, not the central kitchen (M6 D2, CR-274 AC-5) (#842)', () => {
		expect(visibleLeafLabels(ctx(sh('warehouse_staff')))).toEqual(
			labelsFor(warehouse, centralWarehouse, kitchenTickets)
		);
	});

	it('puts the volunteer accounts page under the volunteer menu (CR-221 FR-5)', () => {
		const group = backofficeNavbarGroups
			.flatMap((g) => g.items)
			.find((n) => n.label === 'จัดการอาสาสมัคร');
		expect(group && isGroup(group)).toBe(true);
		const children = group && isGroup(group) ? group.children : [];
		expect(children.map((c) => [c.label, String(c.href)])).toEqual([
			['งานและรายชื่ออาสาสมัคร', '/back-office/volunteers'],
			['บัญชีอาสาสมัคร', '/back-office/volunteers/accounts'],
			['เช็คอินอาสาสมัคร', '/onsite/volunteer-check-in']
		]);
	});

	it('volunteer_coordinator sees volunteers only, not the SA/SM check-in link (#842, #1517)', () => {
		expect(visibleLeafLabels(ctx(sh('volunteer_coordinator')))).toEqual(labelsFor(volunteers));
	});

	it('puts the system overview button first, for SA and the active shelter SM only', () => {
		const first = backofficeNavbarGroups[0].items[0];
		expect(first.label).toBe('ภาพรวมศูนย์');
		expect(isGroup(first)).toBe(false);
		expect(String(first.href)).toBe('/back-office/overview');
		expect(canSeeNavNode(first, ctx(['system_admin']))).toBe(true);
		expect(canSeeNavNode(first, ctx(['shelter:SH001', 'SH001:shelter_manager'], 'SH001'))).toBe(
			true
		);
		expect(canSeeNavNode(first, ctx(['shelter:SH002', 'SH002:shelter_manager'], 'SH001'))).toBe(
			false
		);
		expect(canSeeNavNode(first, ctx(sh('registration_staff')))).toBe(false);
	});

	it('lights the system overview button on both overview tabs', () => {
		const hrefs = navLeafHrefs(backofficeNavbarGroups);
		expect(activeNavHref('/back-office/overview/evacuees', hrefs)).toBe('/back-office/overview');
		expect(activeNavHref('/back-office/overview/food', hrefs)).toBe('/back-office/overview');
	});

	it('registration_staff sees the evacuee registry only, not the SA/SM desk links (#842, #1517)', () => {
		expect(visibleLeafLabels(ctx(sh('registration_staff')))).toEqual(labelsFor(registry));
	});

	it('scopes to the active shelter: roles held in another shelter open nothing', () => {
		const roles = ['shelter:SH002', 'SH002:kitchen_staff'];
		expect(visibleLeafLabels(ctx(roles, 'SH001'))).toEqual(labelsFor());
	});

	it('falls back to the shelter in the roles when none is selected, like the guards', () => {
		expect(visibleLeafLabels(ctx(sh('kitchen_staff'), null))).toEqual(
			labelsFor(kitchenTickets, kitchen)
		);
	});

	it('hides group headings that have no visible leaf', () => {
		const visibleGroups = (c: NavVisibilityContext) =>
			backofficeNavbarGroups
				.filter((g) => g.items.some((n) => canSeeNavNode(n, c)))
				.map((g) => g.title);
		expect(visibleGroups(ctx(sh('kiosk_staff')))).toEqual(['4. ตั้งค่าระบบ']);
		expect(visibleGroups(ctx(sh('distribution_staff')))).not.toContain('1. ทะเบียนและกำลังพล');
	});

	it('system_admin sees every leaf', () => {
		expect(visibleLeafLabels(ctx(['system_admin']))).toEqual(withScannersAndIncidents);
	});

	it('the shelter_manager of the active shelter sees every leaf', () => {
		const roles = ['shelter:SH001', 'SH001:shelter_manager'];
		expect(visibleLeafLabels(ctx(roles, 'SH001'))).toEqual(withScannersAndIncidents);
	});

	it('registration_staff does not see the kiosk device management', () => {
		const roles = ['shelter:SH001', 'SH001:registration_staff'];
		const labels = visibleLeafLabels(ctx(roles, 'SH001'));
		expect(labels).toEqual(labelsFor(registry));
		expect(labels).not.toContain(scannerDevices);
		expect(labels).not.toContain(bannerManagement);
		expect(labels).not.toContain('จัดการ Kiosk');
	});

	it('a manager of another shelter sees no kiosk menus (guards are shelter-scoped)', () => {
		const roles = ['shelter:SH002', 'SH002:shelter_manager'];
		expect(visibleLeafLabels(ctx(roles, 'SH001'))).toEqual(labelsFor());
	});

	it('kiosk_staff / pr_staff of another shelter see no kiosk menus', () => {
		for (const cap of ['kiosk_staff', 'pr_staff']) {
			const roles = ['shelter:SH002', `SH002:${cap}`];
			expect(visibleLeafLabels(ctx(roles, 'SH001')), cap).toEqual(labelsFor());
		}
	});

	it('incident log is visible to system_admin, security_officer and shelter_manager only', () => {
		const sees = (roles: string[]) => visibleLeafLabels(ctx(roles, 'SH001')).includes(incidentLog);
		expect(sees(['system_admin'])).toBe(true);
		expect(sees(['shelter:SH001', 'SH001:security_officer'])).toBe(true);
		expect(sees(['shelter:SH001', 'SH001:shelter_manager'])).toBe(true);
		expect(sees(['shelter:SH001', 'SH001:kitchen_staff'])).toBe(false);
		expect(sees(['shelter:SH001', 'SH001:registration_staff'])).toBe(false);
	});

	it('kiosk_staff-only sees the kiosk device and banner management, nothing else (AC-SBO-21, FR-KBR-22)', () => {
		const roles = ['shelter:SH001', 'SH001:kiosk_staff'];
		expect(visibleLeafLabels(ctx(roles, 'SH001'))).toEqual([scannerDevices, bannerManagement]);
		const kioskGroup = backofficeNavbarGroups
			.flatMap((g) => g.items)
			.find((n) => n.label === 'จัดการ Kiosk');
		expect(kioskGroup && canSeeNavNode(kioskGroup, ctx(roles, 'SH001'))).toBe(true);
	});

	it('pr_staff-only sees only the banner management and its Kiosk group (#930)', () => {
		const roles = ['shelter:SH001', 'SH001:pr_staff'];
		expect(visibleLeafLabels(ctx(roles, 'SH001'))).toEqual([bannerManagement]);
		const kioskGroup = backofficeNavbarGroups
			.flatMap((g) => g.items)
			.find((n) => n.label === 'จัดการ Kiosk');
		expect(kioskGroup && canSeeNavNode(kioskGroup, ctx(roles, 'SH001'))).toBe(true);
	});

	it('kiosk_staff together with pr_staff sees both kiosk leaves (#930)', () => {
		const roles = ['shelter:SH001', 'SH001:kiosk_staff', 'SH001:pr_staff'];
		expect(visibleLeafLabels(ctx(roles, 'SH001'))).toEqual([scannerDevices, bannerManagement]);
	});

	it('kiosk_staff with another capability in the shelter keeps the other menus too', () => {
		const roles = ['shelter:SH001', 'SH001:kiosk_staff', 'SH001:registration_staff'];
		expect(visibleLeafLabels(ctx(roles, 'SH001'))).toEqual(
			labelsFor(registry, scannerDevices, bannerManagement)
		);
	});

	it('printer management is for system_admin and shelter_manager only, not kiosk_staff (O-3)', () => {
		const sees = (roles: string[]) =>
			visibleLeafLabels(ctx(roles, 'SH001')).includes(printerManagement);
		expect(sees(['system_admin'])).toBe(true);
		expect(sees(['shelter:SH001', 'SH001:shelter_manager'])).toBe(true);
		expect(sees(['shelter:SH001', 'SH001:kiosk_staff'])).toBe(false);
		expect(sees(['shelter:SH001', 'SH001:registration_staff'])).toBe(false);
	});
});

describe('activeNavHref — longest path-segment match (FR-KBR-24, draft CR kiosk-banner-design-revision)', () => {
	const hrefs = ['/back-office/kiosks', '/back-office/kiosks/banners', '/back-office/users'];

	it('picks the nested item on its own page and sub-pages', () => {
		expect(activeNavHref('/back-office/kiosks/banners', hrefs)).toBe('/back-office/kiosks/banners');
		expect(activeNavHref('/back-office/kiosks/banners/new', hrefs)).toBe(
			'/back-office/kiosks/banners'
		);
		expect(activeNavHref('/back-office/kiosks/banners/compact', hrefs)).toBe(
			'/back-office/kiosks/banners'
		);
	});

	it('picks the parent item when the path is not under the nested one', () => {
		expect(activeNavHref('/back-office/kiosks', hrefs)).toBe('/back-office/kiosks');
		expect(activeNavHref('/back-office/kiosks/KSK-001', hrefs)).toBe('/back-office/kiosks');
	});

	it('is order independent', () => {
		expect(activeNavHref('/back-office/kiosks/banners', [...hrefs].reverse())).toBe(
			'/back-office/kiosks/banners'
		);
	});

	it('matches whole path segments only', () => {
		expect(activeNavHref('/back-office/kiosks-x', hrefs)).toBeNull();
		expect(activeNavHref('/back-office/kiosks/bannersX', hrefs)).toBe('/back-office/kiosks');
	});

	it('ignores a trailing slash on the path', () => {
		expect(activeNavHref('/back-office/kiosks/banners/', hrefs)).toBe(
			'/back-office/kiosks/banners'
		);
	});

	it('matches query-bearing nav targets when the full URL matches', () => {
		const navWithQuery = [
			'/back-office/supply',
			'/back-office/supply?tab=catalog',
			'/back-office/master-data'
		];
		expect(activeNavHref('/back-office/supply?tab=catalog', navWithQuery)).toBe(
			'/back-office/supply?tab=catalog'
		);
		expect(activeNavHref('/back-office/supply?tab=inventory', navWithQuery)).toBe(
			'/back-office/supply'
		);
		expect(activeNavHref('/back-office/supply', navWithQuery)).toBe('/back-office/supply');
	});

	it('returns null when nothing matches', () => {
		expect(activeNavHref('/portal', hrefs)).toBeNull();
		expect(activeNavHref('/back-office/kiosks', [])).toBeNull();
	});
});

describe('kiosk banner management nav child (FR-KBR-22)', () => {
	const kioskChildren = () => {
		const group = backofficeNavbarGroups
			.flatMap((g) => g.items)
			.find((n) => n.label === 'จัดการ Kiosk');
		return group && isGroup(group) ? group.children : [];
	};

	it('sits right after the device management and links to the banner list', () => {
		const children = kioskChildren();
		expect(children.map((c) => c.label)).toEqual(['จัดการอุปกรณ์', 'จัดการแบนเนอร์']);
		expect(children[1].href).toBe('/back-office/kiosks/banners');
	});
});

describe('printer management nav item', () => {
	it('is its own settings item right after the kiosk group, not a kiosk child', () => {
		const settings = backofficeNavbarGroups.find((g) => g.title === '4. ตั้งค่าระบบ');
		const labels = settings?.items.map((n) => n.label) ?? [];
		const printer = settings?.items.find((n) => n.label === 'จัดการเครื่องพิมพ์');

		expect(labels.indexOf('จัดการเครื่องพิมพ์')).toBe(labels.indexOf('จัดการ Kiosk') + 1);
		expect(printer && !isGroup(printer) && printer.href).toBe('/back-office/printers');
	});
});

describe('navLeafHrefs', () => {
	it('collects every leaf href of the real nav, skipping null hrefs and group parents', () => {
		const hrefs = navLeafHrefs(backofficeNavbarGroups);
		expect(hrefs).toContain('/back-office/kiosks');
		expect(hrefs).toContain('/back-office/distribution');
		expect(hrefs).not.toContain(null);
		expect(hrefs.every((h) => typeof h === 'string')).toBe(true);
	});
});

describe('activeNavHref — trailing slash before the query string', () => {
	it('matches a tab link when the current URL has a slash before ?', () => {
		const hrefs = ['/back-office/supply?tab=catalog', '/back-office/supply'];
		expect(activeNavHref('/back-office/supply/?tab=catalog', hrefs)).toBe(
			'/back-office/supply?tab=catalog'
		);
	});
});

describe('isBackofficeHome (#1517)', () => {
	it('is true on /portal only, with or without a trailing slash', () => {
		expect(isBackofficeHome('/portal')).toBe(true);
		expect(isBackofficeHome('/portal/')).toBe(true);
		expect(isBackofficeHome('/portals')).toBe(false);
		expect(isBackofficeHome('/me')).toBe(false);
		expect(isBackofficeHome('/back-office/kitchen')).toBe(false);
	});
});

describe('navPathFor', () => {
	it('maps kitchen ticket drill-downs onto the kitchen ticket queue', () => {
		expect(navPathFor('/back-office/tickets/requisition_ticket%3A01ABC')).toBe(
			'/back-office/tickets/kitchen'
		);
		expect(navPathFor('/back-office/kitchen/receive-stock/s1')).toBe(
			'/back-office/tickets/kitchen'
		);
	});

	it('leaves the queue itself and other pages untouched', () => {
		expect(navPathFor('/back-office/tickets/kitchen')).toBe('/back-office/tickets/kitchen');
		expect(navPathFor('/back-office/supply')).toBe('/back-office/supply');
	});
});

describe('menu names are task names, not system codes (CR-274 §5, AC-7)', () => {
	const SYSTEM_CODE = /M5|M6|OneData/i;
	const allNodes = (nodes: readonly BackofficeNavbarNode[]): BackofficeNavbarNode[] =>
		nodes.flatMap((n) => [n, ...(isGroup(n) ? allNodes(n.children) : [])]);

	it('no group title or item label carries M5 / M6 / OneData', () => {
		for (const group of backofficeNavbarGroups) {
			expect(group.title).not.toMatch(SYSTEM_CODE);
			for (const node of allNodes(group.items)) expect(node.label).not.toMatch(SYSTEM_CODE);
		}
	});

	it('has no OneData group; the central warehouse request sits next to the warehouse (FR-7)', () => {
		const titles = backofficeNavbarGroups.map((g) => g.title);
		expect(titles.some((t) => /OneData/.test(t))).toBe(false);
		const resources = backofficeNavbarGroups.find((g) => g.title === '2. บริหารทรัพยากร');
		const labels = resources?.items.map((n) => n.label) ?? [];
		expect(labels.indexOf('สิ่งของจากคลังกลาง')).toBe(labels.indexOf('บริจาค') + 1);
		const hrefs = navLeafHrefs(backofficeNavbarGroups);
		expect(hrefs).toContain('/back-office/onedata/m6');
		expect(hrefs.some((h) => h.startsWith('/back-office/onedata/m5'))).toBe(false);
	});
});

describe('canSeeNavNode — modules of this deployment', () => {
	const STAFF = ['shelter_manager', 'registration_staff', 'triage_staff', 'medical_staff'].concat(
		['kitchen_staff', 'supply_coordinator', 'warehouse_staff', 'volunteer_coordinator'],
		['security_officer', 'facility_staff', 'distribution_staff', 'donation_staff'],
		['kiosk_staff', 'pr_staff']
	);
	const EVERY_USER = [
		['system_admin'],
		...STAFF.map((capability) => ['shelter:SH001', `SH001:${capability}`])
	];
	const M6 = 'สิ่งของจากคลังกลาง';

	function labels(roles: string[], moduleStatus?: ModuleStatus): string[] {
		const visible = (nodes: BackofficeNavbarNode[]): string[] =>
			nodes
				.filter((node) => canSeeNavNode(node, { ...ctx(roles), moduleStatus }))
				.flatMap((node) => [node.label, ...(isGroup(node) ? visible(node.children) : [])]);
		return visible(backofficeNavbarGroups.flatMap((group) => group.items));
	}

	it('changes no menu of any role on central with the default flags', () => {
		for (const roles of EVERY_USER) {
			expect(labels(roles, MODULE_STATUS_ANSWERS.central), roles.join()).toEqual(labels(roles));
		}
	});

	it('hides only the work of central on edge', () => {
		const CENTRAL = [M6, 'การส่งต่อผู้เข้าพัก', 'จัดการเครื่องพิมพ์'];
		for (const roles of EVERY_USER) {
			const expected = labels(roles).filter((label) => !CENTRAL.includes(label));
			expect(labels(roles, MODULE_STATUS_ANSWERS.edge), roles.join()).toEqual(expected);
		}
		expect(labels(['system_admin'])).toEqual(expect.arrayContaining(CENTRAL));
	});

	it('hides a group when the pages of all its children are off', () => {
		const child = leaf({ href: '/back-office/onedata/m6' as never });
		const group: BackofficeNavbarNode = {
			label: 'กลุ่ม',
			href: null,
			icon: Users,
			children: [child]
		};

		expect(canSeeNavNode(group, ctx(['system_admin']))).toBe(true);
		expect(
			canSeeNavNode(group, {
				...ctx(['system_admin']),
				moduleStatus: centralWithout('integrations_m6')
			})
		).toBe(false);
	});
});
