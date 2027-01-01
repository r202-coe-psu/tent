import type { ResolvedPathname } from '$app/types';
import { resolve } from '$app/paths';
import type { Icon } from '@lucide/svelte';
import { isPageOffered, type ModuleStatus } from '$lib/features/deploy-modules';
import {
	canManageBanners,
	canManageScanners,
	isKioskStaffOnly,
	isShelterManager,
	isSystemAdmin,
	canAccessDonations,
	canAccessDistributionDesk,
	canAccessEvacueeRegistration,
	canAccessMedicalScreening,
	canAccessZoning,
	canAccessIncidents,
	canAccessKitchen,
	canAccessManagerPages,
	canAccessTickets,
	canAccessVolunteerBackoffice,
	canAccessVolunteerCheckIn,
	canAccessWarehouse,
	canManagePrinters,
	canViewSupply,
	hasCapabilityInShelter,
	canAccessCentralWarehouse,
	MEDICAL_STAFF,
	shelterCodeFromRoles
} from '$lib/auth/roles';
import Users from '@lucide/svelte/icons/users';
import KeyRound from '@lucide/svelte/icons/key-round';
import HeartHandshake from '@lucide/svelte/icons/heart-handshake';
import ClipboardList from '@lucide/svelte/icons/clipboard-list';
import Package from '@lucide/svelte/icons/package';
import FileCheck from '@lucide/svelte/icons/file-check';
import FileText from '@lucide/svelte/icons/file-text';
import Building from '@lucide/svelte/icons/building';
import UserCog from '@lucide/svelte/icons/user-cog';
import Database from '@lucide/svelte/icons/database';
import Warehouse from '@lucide/svelte/icons/warehouse';
import Calculator from '@lucide/svelte/icons/calculator';
import HandHeart from '@lucide/svelte/icons/hand-heart';
import MapPin from '@lucide/svelte/icons/map-pin';
import ForkSpoon from '$lib/components/icons/fork-spoon.svelte';
import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
import History from '@lucide/svelte/icons/history';
import NotebookPen from '@lucide/svelte/icons/notebook-pen';
import Cpu from '@lucide/svelte/icons/cpu';
import MonitorSmartphone from '@lucide/svelte/icons/monitor-smartphone';
import Images from '@lucide/svelte/icons/images';
import Printer from '@lucide/svelte/icons/printer';
import Boxes from '@lucide/svelte/icons/boxes';
import House from '@lucide/svelte/icons/house';
import HeartPulse from '@lucide/svelte/icons/heart-pulse';
import Search from '@lucide/svelte/icons/search';
import ScanLine from '@lucide/svelte/icons/scan-line';
import Truck from '@lucide/svelte/icons/truck';
import UserCheck from '@lucide/svelte/icons/user-check';
import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';

type Leaf = {
	label: string;
	href: ResolvedPathname | null;
	icon: typeof Icon;
	requiresAdmin?: boolean;
	requiresManager?: boolean;
	/** Fine-grained visibility (e.g. a capability of the active shelter). Wins over the boolean flags. */
	visibleTo?: (ctx: NavVisibilityContext) => boolean;
};

type Group = Leaf & {
	children: BackofficeNavbarNode[];
};

export type BackofficeNavbarNode = Leaf | Group;

const isGroup = (n: BackofficeNavbarNode): n is Group => 'children' in n;

export type NavVisibilityContext = {
	roles: readonly string[];
	/** Active shelter — scopes `requiresManager` to a manager of this shelter. */
	shelterCode?: string | null;
	/** Modules this deployment offers. Absent while unknown: nothing is hidden then. */
	moduleStatus?: ModuleStatus;
};

/**
 * Whether the signed-in user sees a nav node. A page of a module this deployment has off is hidden
 * from everyone. Otherwise `visibleTo` wins; a group also needs at least one
 * visible child (no empty parents); otherwise `requiresAdmin` / `requiresManager` apply. A
 * kiosk_staff-only or pr_staff-only user of the active shelter sees only leaves whose `visibleTo`
 * admits them (FR-SBO-29): device management admits scanner managers of the active shelter, banner
 * management admits banner managers of the active shelter (#930) — same predicates as the guards.
 */
export function canSeeNavNode(node: BackofficeNavbarNode, input: NavVisibilityContext): boolean {
	// Same shelter fallback as the route guards (`activeShelterCode` in guards/auth.ts).
	const ctx = { ...input, shelterCode: input.shelterCode ?? shelterCodeFromRoles(input.roles) };
	if (node.href && !isPageOffered(node.href, ctx.moduleStatus)) return false;
	if (node.visibleTo) return node.visibleTo(ctx);
	if (!isGroup(node) && isKioskStaffOnly(ctx.roles, ctx.shelterCode)) return false;
	const isSA = isSystemAdmin(ctx.roles);
	if (node.requiresAdmin && !isSA) return false;
	if (node.requiresManager && !isSA && !isShelterManager(ctx.roles, ctx.shelterCode)) return false;
	if (isGroup(node)) return node.children.some((child) => canSeeNavNode(child, input));
	return true;
}

export type BackofficeNavbarGroup = {
	title: string;
	items: BackofficeNavbarNode[];
};

export type BackofficeNavbarLeaf = Leaf;

/** A desk link for SA / the active shelter's SM, and only when its page guard also lets them in. */
const managerDesk =
	(canAccess: (roles: readonly string[], shelterCode?: string | null) => boolean) =>
	({ roles, shelterCode }: NavVisibilityContext): boolean =>
		canAccessManagerPages(roles, shelterCode) && canAccess(roles, shelterCode);

export const backofficeNavbarGroups: BackofficeNavbarGroup[] = [
	{
		// Centre dashboards (evacuees, food distribution) behind one button — SA + SM of the active
		// shelter, same predicate as `requireManager` on /back-office/overview. Prefix matching in
		// `activeNavHref` keeps it lit on both /overview/evacuees and /overview/food.
		title: 'ภาพรวม',
		items: [
			{
				label: 'ภาพรวมศูนย์',
				href: resolve('/back-office/overview'),
				icon: LayoutDashboard,
				visibleTo: ({ roles, shelterCode }) => canAccessManagerPages(roles, shelterCode)
			}
		]
	},
	{
		title: '1. ทะเบียนและกำลังพล',
		items: [
			{
				label: 'จัดการผู้เข้าพัก',
				href: resolve('/back-office/evacuee-management'),
				icon: Users,
				visibleTo: ({ roles, shelterCode }) => canAccessEvacueeRegistration(roles, shelterCode)
			},
			// The /portal onsite desks, mirrored here and named as on /portal and in CONTEXT.md, for SA/SM
			// only (#1517): other roles keep reaching them from /portal.
			{
				label: 'รับผู้พักพิงเข้าศูนย์',
				href: null,
				icon: House,
				children: [
					{
						label: 'จุดลงทะเบียน',
						href: resolve('/onsite/people'),
						icon: House,
						visibleTo: managerDesk(canAccessEvacueeRegistration)
					},
					{
						label: 'จุดคัดกรองสุขภาพ',
						href: resolve('/onsite/medical-screening'),
						icon: HeartPulse,
						visibleTo: managerDesk(canAccessMedicalScreening)
					},
					{
						label: 'จุดจัดโซน',
						href: resolve('/onsite/zoning'),
						icon: MapPin,
						visibleTo: managerDesk(canAccessZoning)
					}
				]
			},
			{
				label: 'ค้นหาและสแกนผู้พักพิง',
				href: null,
				icon: Search,
				children: [
					{
						label: 'ค้นหาและแก้ไขข้อมูลผู้พักพิง',
						href: resolve('/onsite/search-edit'),
						icon: Search,
						visibleTo: managerDesk(canAccessEvacueeRegistration)
					},
					{
						label: 'สแกนเข้า-ออกศูนย์',
						href: resolve('/onsite/scan-check-in-out'),
						icon: ScanLine,
						visibleTo: managerDesk(canAccessEvacueeRegistration)
					}
				]
			},
			{
				label: 'จัดการอาสาสมัคร',
				href: null,
				icon: HeartHandshake,
				children: [
					{
						label: 'งานและรายชื่ออาสาสมัคร',
						href: resolve('/back-office/volunteers'),
						icon: HeartHandshake,
						visibleTo: ({ roles, shelterCode }) => canAccessVolunteerBackoffice(roles, shelterCode)
					},
					{
						// CR-221 FR-5: same guard as the hub, so SA / SM / VC of the selected shelter.
						label: 'บัญชีอาสาสมัคร',
						href: resolve('/back-office/volunteers/accounts'),
						icon: KeyRound,
						visibleTo: ({ roles, shelterCode }) => canAccessVolunteerBackoffice(roles, shelterCode)
					},
					{
						label: 'เช็คอินอาสาสมัคร',
						href: resolve('/onsite/volunteer-check-in'),
						icon: UserCheck,
						visibleTo: managerDesk(canAccessVolunteerCheckIn)
					}
				]
			},
			{
				// CR-274: one referral list for hospital sends (M5 or tracking) and moves to another shelter.
				label: 'การส่งต่อผู้เข้าพัก',
				href: resolve('/back-office/referrals'),
				icon: ClipboardList,
				// Medical staff too, for medical-emergency referrals only (M5 draft CR D8, D16).
				visibleTo: ({ roles, shelterCode }) =>
					canAccessManagerPages(roles, shelterCode) ||
					hasCapabilityInShelter(roles, shelterCode, MEDICAL_STAFF)
			}
		]
	},
	{
		title: '2. บริหารทรัพยากร',
		items: [
			{
				label: 'การประเมินความพร้อมศูนย์',
				href: resolve('/back-office/shelters/readiness' as '/back-office/shelters'),
				icon: ClipboardCheck,
				visibleTo: ({ roles, shelterCode }) => canAccessManagerPages(roles, shelterCode)
			},
			{
				label: 'การประเมินประจำวัน',
				href: resolve('/back-office/dailysop'),
				icon: ClipboardList
			},
			{
				label: 'คลัง',
				href: resolve('/back-office/supply'),
				icon: Package,
				visibleTo: ({ roles, shelterCode }) => canViewSupply(roles, shelterCode)
			},
			{
				label: 'บริจาค',
				href: resolve('/back-office/stock-donations'),
				icon: HandHeart,
				visibleTo: ({ roles, shelterCode }) => canAccessDonations(roles, shelterCode)
			},
			{
				// CR-274 §3: the M6 page (path unchanged, D-4) sits next to the warehouse, named for the task.
				// M6 D2: SA, SM, warehouse_staff — not supply_coordinator (`canAccessWarehouse` would admit it).
				label: 'สิ่งของจากคลังกลาง',
				href: resolve('/back-office/onedata/m6'),
				icon: Boxes,
				visibleTo: ({ roles, shelterCode }) => canAccessCentralWarehouse(roles, shelterCode)
			},
			{
				label: 'จัดการคำร้องเบิกจ่าย',
				href: null,
				icon: ClipboardList,
				children: [
					{
						label: 'จัดการเบิกจ่ายพัสดุและอาหาร',
						href: resolve('/back-office/distribution'),
						icon: ClipboardList,
						visibleTo: ({ roles, shelterCode }) => canAccessWarehouse(roles, shelterCode)
					},
					{
						label: 'เบิกวัตถุดิบครัว',
						href: resolve('/back-office/tickets/kitchen'),
						icon: ClipboardCheck,
						visibleTo: ({ roles, shelterCode }) => canAccessTickets(roles, shelterCode)
					},
					{
						// Station 4 desk for SA / SM only (#1517); other roles open it from /portal.
						label: 'จุดแจกจ่ายพัสดุและอาหาร',
						href: resolve('/onsite/distribution'),
						icon: Truck,
						visibleTo: managerDesk(canAccessDistributionDesk)
					}
				]
			},
			{
				label: 'ครัวและอาหาร',
				href: resolve('/back-office/kitchen'),
				icon: ForkSpoon,
				visibleTo: ({ roles, shelterCode }) => canAccessKitchen(roles, shelterCode)
			}
		]
	},
	{
		title: '3. รายงานและการตรวจสอบ',
		items: [
			{
				label: 'บันทึกเหตุการณ์ประจำวัน',
				href: resolve('/back-office/incidents'),
				icon: NotebookPen,
				visibleTo: ({ roles, shelterCode }) => canAccessIncidents(roles, shelterCode)
			},
			{
				label: 'ประวัติการแก้ไขข้อมูล',
				href: resolve('/back-office/audit-log'),
				icon: History,
				visibleTo: ({ roles, shelterCode }) => canAccessManagerPages(roles, shelterCode)
			},
			{ label: 'รายงานความโปร่งใส', href: null, icon: FileCheck },
			{ label: 'รายงานสรุปหลังเหตุการณ์', href: null, icon: FileText }
		]
	},
	{
		title: '4. ตั้งค่าระบบ',
		items: [
			{
				label: 'จัดการศูนย์พักพิง',
				href: resolve('/back-office/shelters'),
				icon: Building,
				visibleTo: ({ roles, shelterCode }) => canAccessManagerPages(roles, shelterCode)
			},
			{
				label: 'จัดการผู้ใช้งานและสิทธิ์',
				href: resolve('/back-office/users'),
				icon: UserCog,
				visibleTo: ({ roles, shelterCode }) => canAccessManagerPages(roles, shelterCode)
			},
			{
				label: 'จัดการ Kiosk',
				href: null,
				icon: MonitorSmartphone,
				children: [
					{
						label: 'จัดการอุปกรณ์',
						href: resolve('/back-office/kiosks'),
						icon: Cpu,
						visibleTo: ({ roles, shelterCode }) =>
							isSystemAdmin(roles) || (!!shelterCode && canManageScanners(roles, shelterCode))
					},
					{
						label: 'จัดการแบนเนอร์',
						href: resolve('/back-office/kiosks/banners'),
						icon: Images,
						visibleTo: ({ roles, shelterCode }) =>
							isSystemAdmin(roles) || (!!shelterCode && canManageBanners(roles, shelterCode))
					}
				]
			},
			{
				label: 'จัดการเครื่องพิมพ์',
				href: resolve('/back-office/printers'),
				icon: Printer,
				visibleTo: ({ roles, shelterCode }) =>
					isSystemAdmin(roles) || (!!shelterCode && canManagePrinters(roles, shelterCode))
			},
			{
				label: 'จัดการข้อมูลหลัก',
				href: null,
				icon: Database,
				children: [
					{
						label: 'ข้อมูลหลัก',
						href: resolve('/back-office/master-data'),
						icon: Database,
						visibleTo: ({ roles, shelterCode }) => canAccessManagerPages(roles, shelterCode)
					},
					{
						label: 'คลังสินค้า',
						href: resolve('/back-office/supply?tab=catalog' as '/back-office/supply'),
						icon: Warehouse,
						visibleTo: ({ roles, shelterCode }) => canViewSupply(roles, shelterCode)
					},
					{
						label: 'พารามิเตอร์',
						href: resolve('/back-office/sop-parameters'),
						icon: Calculator,
						visibleTo: ({ roles, shelterCode }) => canAccessWarehouse(roles, shelterCode)
					},
					{ label: 'โลจิสติกส์ & GIS', href: null, icon: MapPin }
				]
			}
		]
	}
];

export const backofficeHomePath: ResolvedPathname = resolve('/portal');

/** Is this the portal itself, where the "back to the main menu" button is the current page (#1517)? */
export function isBackofficeHome(pathname: string): boolean {
	return pathname.replace(/\/$/, '') === String(backofficeHomePath);
}

/** Drops a trailing slash from the path part only (`/x/?tab=a` → `/x?tab=a`). */
const stripTrailingSlash = (path: string): string => {
	const q = path.indexOf('?');
	const base = q === -1 ? path : path.slice(0, q);
	const query = q === -1 ? '' : path.slice(q);
	return base.replace(/\/$/, '') + query;
};

/** Every non-null nav href in the tree (groups included), depth-first. */
export function navLeafHrefs(
	items: readonly BackofficeNavbarNode[] | readonly BackofficeNavbarGroup[]
): string[] {
	const result: string[] = [];
	const walk = (nodes: readonly (BackofficeNavbarNode | BackofficeNavbarGroup)[]): void => {
		for (const node of nodes) {
			if ('items' in node) {
				walk(node.items);
				continue;
			}
			if (node.href) result.push(String(node.href));
			if (isGroup(node)) walk(node.children);
		}
	};
	walk(items);
	return result;
}

/**
 * The single nav href that owns `path`: the LONGEST href equal to the path or a path-segment
 * prefix of it (`href + '/'`). Lets a nested page (`/kiosks/banners`) win over its parent
 * (`/kiosks`) — FR-KBR-24, draft CR kiosk-banner-design-revision. Null when no href matches.
 * Also supports query-bearing nav targets (e.g. `/back-office/supply?tab=catalog`) by prioritizing
 * an exact match against the full path including search parameters.
 */
/**
 * Maps a drill-down page onto the nav entry it belongs to, so the sidebar highlight and the
 * page header agree. Ticket detail and receive-stock are reached from the kitchen ticket queue.
 */
export function navPathFor(pathname: string): string {
	if (pathname.startsWith('/back-office/households')) return '/back-office/evacuee-management';
	if (pathname.startsWith('/back-office/kitchen/receive-stock'))
		return '/back-office/tickets/kitchen';
	if (
		pathname.startsWith('/back-office/tickets/') &&
		!pathname.startsWith('/back-office/tickets/kitchen')
	) {
		return '/back-office/tickets/kitchen';
	}
	return pathname;
}

export function activeNavHref(path: string, hrefs: readonly string[]): string | null {
	const current = stripTrailingSlash(path);
	// 1. Exact match against full URL (including query string if present)
	for (const href of hrefs) {
		if (current === stripTrailingSlash(href)) return href;
	}

	// 2. Pathname prefix match (strip query strings from both sides)
	const currentPath = current.split('?')[0];
	let best: string | null = null;
	for (const href of hrefs) {
		const target = stripTrailingSlash(href);
		const targetPath = target.split('?')[0];
		if (currentPath !== targetPath && !currentPath.startsWith(targetPath + '/')) continue;
		// If the nav target has a query string that did not match exactly, do not match it as a base path
		if (target.includes('?') && target !== current) continue;
		if (best === null || targetPath.length > stripTrailingSlash(best.split('?')[0]).length) {
			best = href;
		}
	}
	return best;
}

export { isGroup };
