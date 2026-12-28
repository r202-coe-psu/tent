import {
	STATUS_LABELS,
	evacueeAgeYears,
	formatPersonName,
	genderLabelTh,
	zoneLabel,
	type Evacuee,
	type Household,
	type HouseholdStatus,
	type HouseholdVehicle,
	type StayStatus,
	type ZoneLabelSource,
	type ZoneMoveSkipReason
} from '../../domain/people';
import type { ChipTone } from '../profile-tabs/profile-tabs';

type Chip = { label: string; tone: ChipTone };

export const HOUSEHOLD_STATUS_CHIP: Record<HouseholdStatus, Chip> = {
	pre_registered: { label: 'ลงทะเบียนล่วงหน้า', tone: 'sky' },
	reserved: { label: 'จอง', tone: 'fuchsia' },
	arriving: { label: 'รายงานตัวแล้ว · รอจัดโซน', tone: 'amber' },
	checked_in: { label: 'อยู่ในศูนย์', tone: 'green' },
	checked_out: { label: 'ออกจากศูนย์แล้ว', tone: 'slate' },
	cancelled: { label: 'ยกเลิกแล้ว', tone: 'slate' },
	merged: { label: 'รวมเข้าครอบครัวอื่นแล้ว', tone: 'slate' }
};

const STAY_TONE: Record<StayStatus, ChipTone> = {
	pre_registered: 'sky',
	reserved: 'fuchsia',
	kiosk_registered: 'sky',
	arriving: 'amber',
	active: 'green',
	room_confirmed: 'green',
	temporary_leave: 'amber',
	transferred: 'slate',
	checked_out: 'slate',
	deceased: 'slate',
	cancelled: 'slate'
};

export function stayChip(status: StayStatus): Chip {
	return {
		label: status === 'cancelled' ? 'ยกเลิก' : STATUS_LABELS[status],
		tone: STAY_TONE[status]
	};
}

/** Statuses that will not get a zone any more, so "not assigned yet" would mislead. */
const ENDED: readonly StayStatus[] = ['transferred', 'checked_out', 'deceased', 'cancelled'];

type Zones = readonly ZoneLabelSource[] | undefined;

/** "โซน A2"; a zone whose own name already starts with the word is left alone. */
export function zoneText(zone: string, zones: Zones): string {
	const name = zoneLabel(zone, zones);
	return name.startsWith('โซน') ? name : `โซน ${name}`;
}

/** "โซน A2, B1"; text that already says "โซน" ("ยังไม่จัดโซน") stays as it is. */
export const zonesChipText = (text: string) => (text.includes('โซน') ? text : `โซน ${text}`);

export function memberZoneText({ current_stay }: Evacuee, zones: Zones): string {
	if (ENDED.includes(current_stay.status)) return 'ไม่มีโซน';
	return current_stay.zone ? zoneText(current_stay.zone, zones) : 'ยังไม่จัดโซน';
}

/** Zones the family stays in, each once. Empty when nobody is staying or due to. */
export function householdZonesText(members: readonly Evacuee[], zones: Zones): string {
	const current = members.filter((m) => !ENDED.includes(m.current_stay.status));
	if (current.length === 0) return '';
	const codes = new Set(current.map((m) => m.current_stay.zone).filter((z) => z !== null));
	return [...codes].map((code) => zoneLabel(code, zones)).join(', ') || 'ยังไม่จัดโซน';
}

/** "ชาย 52 ปี" */
export function personText(person: Evacuee): string {
	const age = evacueeAgeYears(person);
	return [genderLabelTh(person.gender), age === null ? '' : `${age} ปี`].filter(Boolean).join(' ');
}

export function householdAddressText(h: Household): string {
	return (
		[
			h.address_no,
			h.village_no && `หมู่ ${h.village_no}`,
			h.residence_landmark,
			h.subdistrict,
			h.district,
			h.province
		]
			.filter(Boolean)
			.join(' ') || 'ไม่ระบุที่อยู่'
	);
}

export const hasAddress = (h: Household) =>
	[h.address_no, h.village_no, h.subdistrict, h.district, h.province, h.postal_code].some(Boolean);

export const hasBelongings = (assets: Household['assets']) =>
	Boolean(assets?.description?.trim() || assets?.image_url?.trim());

export function skipReasonText(reason: ZoneMoveSkipReason): string {
	return reason === 'same_zone' ? 'อยู่โซนนี้แล้ว' : stayChip(reason).label;
}

/** The merge flow writes the target's document id into `notes`; staff never see household ids. */
export const withoutHouseholdIds = (text: string) => text.replace(/\s*household:\S+/g, '');

const HOUSEHOLD_LINKS = ['merged_to_household_id', 'origin_household_id'];

/** Names people and families in the change list; `null` leaves a value to the audit log's own text. */
export function auditValueNamer(people: readonly Evacuee[], households: readonly Household[]) {
	return (field: string, value: unknown): string | null => {
		if (typeof value !== 'string' || !value) return null;
		if (field === 'notes') return withoutHouseholdIds(value);
		if (field === 'head_evacuee_id') {
			const person = people.find((p) => p._id === value);
			return person ? formatPersonName(person) : null;
		}
		if (HOUSEHOLD_LINKS.includes(field)) {
			return households.find((h) => h._id === value)?.label ?? 'ครอบครัวอื่น';
		}
		return null;
	};
}

export const VEHICLE_LABEL: Record<HouseholdVehicle['type'], string> = {
	car: 'รถยนต์',
	motorcycle: 'รถจักรยานยนต์',
	other: 'ยานพาหนะอื่นๆ'
};

/** Form fields inside the household windows. */
export const FIELD_LABEL = 'text-sm font-semibold text-[#0F172A]';
export const CONTROL =
	'h-12! w-full rounded-[10px] border-[#CBD5E1] bg-white px-3.5 text-base placeholder:text-base md:text-base';
export const TEXTAREA =
	'rounded-[10px] border-[#CBD5E1] bg-white px-3.5 py-2.5 text-base leading-relaxed placeholder:text-base md:text-base';

export const BUTTON =
	'inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-[10px] border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45';
export const PRIMARY_BUTTON = `${BUTTON} border-[#0A2647] bg-[#0A2647] text-white enabled:hover:bg-[#051930]`;
export const SECONDARY_BUTTON = `${BUTTON} border-[#CBD5E1] bg-white whitespace-nowrap text-[#0F172A] enabled:hover:bg-slate-50`;
export const DANGER_BUTTON = `${BUTTON} border-[#DC2626] bg-[#DC2626] text-white enabled:hover:bg-red-700`;
export const REMOVE_ICON_BUTTON =
	'inline-flex size-[46px] shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#B91C1C] transition-colors hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-45';
export const NAME_LINK =
	'font-bold break-words text-[#124481] no-underline hover:text-[#0B2647] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]';
export const EMPTY_HINT =
	'm-0 rounded-[10px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-4 text-center text-sm text-[#64748B]';
