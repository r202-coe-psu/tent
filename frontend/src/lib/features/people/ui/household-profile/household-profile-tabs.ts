import Backpack from '@lucide/svelte/icons/backpack';
import Car from '@lucide/svelte/icons/car';
import History from '@lucide/svelte/icons/history';
import MapPin from '@lucide/svelte/icons/map-pin';
import PawPrint from '@lucide/svelte/icons/paw-print';
import Users from '@lucide/svelte/icons/users';
import type { ProfileTab } from '../profile-tabs/profile-tabs';

/** The `?tab=` values of the household profile. */
export type HouseholdTabId = 'members' | 'address' | 'assets' | 'vehicles' | 'pets' | 'history';

/** DOM id of the page heading, where focus goes when no tab is showing. */
export const HOUSEHOLD_NAME_ID = 'household-profile-name';

export interface HouseholdTab extends ProfileTab<HouseholdTabId> {
	/** Heading and lead-in of the tab's panel. */
	title: string;
	desc: string;
}

const tab = (id: HouseholdTabId, rest: Omit<HouseholdTab, 'id' | 'domId' | 'panelId'>) => ({
	id,
	domId: `household-profile-tab-${id}`,
	panelId: `household-profile-panel-${id}`,
	...rest
});

/** In display order; the first is the default. */
export const HOUSEHOLD_TABS: HouseholdTab[] = [
	tab('members', {
		label: 'สมาชิก',
		short: 'สมาชิก',
		menuSub: 'ผู้ติดต่อหลัก · รายชื่อสมาชิก',
		title: 'สมาชิกในครอบครัว',
		desc: 'ผู้ติดต่อหลัก และรายชื่อสมาชิกพร้อมสถานะและโซนที่พัก',
		icon: Users,
		tone: 'teal'
	}),
	tab('address', {
		label: 'ที่อยู่',
		short: 'ที่อยู่',
		menuSub: 'ที่อยู่ · ลักษณะที่อยู่อาศัย',
		title: 'ที่อยู่',
		desc: 'ที่อยู่ตามทะเบียน เขตและชุมชน และลักษณะที่อยู่อาศัย',
		icon: MapPin,
		tone: 'sky'
	}),
	tab('assets', {
		label: 'ทรัพย์สิน',
		short: 'ทรัพย์สิน',
		menuSub: 'ของมีค่าและสัมภาระ',
		title: 'ทรัพย์สิน',
		desc: 'ของมีค่าและสัมภาระที่ครอบครัวนำมาด้วย',
		icon: Backpack,
		tone: 'amber'
	}),
	tab('vehicles', {
		label: 'ยานพาหนะ',
		short: 'ยานพาหนะ',
		menuSub: 'ประเภทรถ · เลขทะเบียน',
		title: 'ยานพาหนะ',
		desc: 'รถที่ครอบครัวนำมาที่ศูนย์ และเลขทะเบียน',
		icon: Car,
		tone: 'violet'
	}),
	tab('pets', {
		label: 'สัตว์เลี้ยง',
		short: 'สัตว์เลี้ยง',
		menuSub: 'รูป · ชนิด · ชื่อ · รายละเอียด',
		title: 'สัตว์เลี้ยง',
		desc: 'รูป ชนิด ชื่อ รายละเอียด และกรงหรือสายจูงของสัตว์เลี้ยง',
		icon: PawPrint,
		tone: 'rose'
	}),
	tab('history', {
		label: 'ประวัติ',
		short: 'ประวัติ',
		menuSub: 'การสร้างและการแก้ไขข้อมูล',
		title: 'ประวัติ',
		desc: 'การสร้างและการแก้ไขข้อมูลครอบครัว',
		icon: History,
		tone: 'slate'
	})
];

export function isHouseholdTab(raw: string | null | undefined): raw is HouseholdTabId {
	return HOUSEHOLD_TABS.some((t) => t.id === raw);
}

export function parseHouseholdTab(raw: string | null | undefined): HouseholdTabId {
	return isHouseholdTab(raw) ? raw : 'members';
}
