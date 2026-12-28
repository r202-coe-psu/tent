import type { Shelter, SubStorageItem } from './schema';
import { sumOpenZoneCapacity } from './zone-capacity';
import { sameSubStorage } from './storage-points';

export const SHELTER_TAB_IDS = [
	'general',
	'features',
	'service-points',
	'site',
	'policy',
	'history'
] as const;
export type ShelterTabId = (typeof SHELTER_TAB_IDS)[number];

export const SHELTER_TAB_LABELS: Record<ShelterTabId, string> = {
	general: 'ข้อมูลทั่วไป',
	features: 'ตั้งค่าฟีเจอร์',
	'service-points': 'จุดบริการ',
	site: 'ข้อมูลสถานที่',
	policy: 'ข้อมูลนโยบาย',
	history: 'ประวัติการแก้ไข'
};

/** For a tab row too narrow for the full labels. */
export const SHELTER_TAB_SHORT_LABELS: Record<ShelterTabId, string> = {
	general: 'ทั่วไป',
	features: 'ฟีเจอร์',
	'service-points': 'จุดบริการ',
	site: 'สถานที่',
	policy: 'นโยบาย',
	history: 'ประวัติ'
};

export const SHELTER_TAB_SAVE_LABELS: Record<ShelterTabId, string> = {
	general: 'บันทึกข้อมูลทั่วไป',
	features: 'บันทึกการตั้งค่าฟีเจอร์',
	'service-points': 'บันทึกจุดบริการ',
	site: 'บันทึกข้อมูลสถานที่',
	policy: 'บันทึกข้อมูลนโยบาย',
	history: ''
};

export const SHELTER_TAB_FIELDS: Record<ShelterTabId, readonly string[]> = {
	general: [
		'name',
		'name_short',
		'site_kind',
		'operation_status',
		'is_external',
		'external_url',
		'shelter_type',
		'floor_count',
		'project_level',
		'location',
		'contact',
		'operating_org',
		'zones',
		'capacity'
	],
	features: ['feature_flags'],
	'service-points': ['food_distribution_points', 'common_areas.sub_storage', 'parking_points'],
	site: [
		'area_m2',
		'area_type',
		'municipality_zone',
		'community',
		'address_no',
		'village_no',
		'subdistrict',
		'district',
		'province',
		'postal_code',
		'key_personnel',
		'facilities',
		'common_areas',
		'utilities',
		'risk',
		'delivery_note'
	],
	policy: ['admission_policy', 'luggage_policy', 'parking_policy'],
	history: []
};

const TABS_SAVED_TOGETHER: Partial<Record<ShelterTabId, readonly ShelterTabId[]>> = {
	features: ['features', 'policy'],
	policy: ['features', 'policy']
};

export function tabsSavedTogether(tab: ShelterTabId): readonly ShelterTabId[] {
	return TABS_SAVED_TOGETHER[tab] ?? [tab];
}

export function parseShelterTab(value: string | null | undefined): ShelterTabId {
	return (SHELTER_TAB_IDS as readonly string[]).includes(value ?? '')
		? (value as ShelterTabId)
		: 'general';
}

type FormLike = Partial<Shelter> & Record<string, unknown>;

export const EXTERNAL_GENERAL_ADDRESS_FIELDS = [
	'municipality_zone',
	'community',
	'address_no',
	'village_no',
	'subdistrict',
	'district',
	'province',
	'postal_code'
] as const;

export function shelterTabFields(isExternal: boolean): Record<ShelterTabId, readonly string[]> {
	if (!isExternal) return SHELTER_TAB_FIELDS;
	return {
		...SHELTER_TAB_FIELDS,
		general: [...SHELTER_TAB_FIELDS.general, ...EXTERNAL_GENERAL_ADDRESS_FIELDS],
		site: []
	};
}

function ownTopLevelKeys(tab: ShelterTabId, data?: FormLike): string[] {
	return shelterTabFields(data?.is_external === true)[tab].filter((f) => !f.includes('.'));
}

function withoutSubStorage(commonAreas: unknown): Record<string, unknown> {
	const rest = { ...((commonAreas ?? {}) as Record<string, unknown>) };
	delete rest.sub_storage;
	return rest;
}

export function tabSlice(data: FormLike, tab: ShelterTabId): Record<string, unknown> {
	const slice: Record<string, unknown> = {};
	for (const key of ownTopLevelKeys(tab, data)) {
		slice[key] = key === 'common_areas' ? withoutSubStorage(data[key]) : data[key];
	}
	if (tab === 'service-points') {
		slice.common_areas = { sub_storage: data.common_areas?.sub_storage ?? [] };
	}
	return slice;
}

function isBlank(entry: unknown): boolean {
	return entry === null || entry === undefined || (Array.isArray(entry) && entry.length === 0);
}

function stable(value: unknown): string {
	return JSON.stringify(value, (_key, v) => {
		if (v && typeof v === 'object' && !Array.isArray(v)) {
			return Object.fromEntries(
				Object.entries(v)
					.filter(([, entry]) => !isBlank(entry))
					.sort(([a], [b]) => (a < b ? -1 : 1))
			);
		}
		return v;
	});
}

export function isTabDirty(
	current: FormLike | null | undefined,
	baseline: FormLike | null | undefined,
	tab: ShelterTabId
): boolean {
	if (!current || !baseline) return false;
	return stable(tabSlice(current, tab)) !== stable(tabSlice(baseline, tab));
}

export function dirtyTabs(
	current: FormLike | null | undefined,
	baseline: FormLike | null | undefined
): ShelterTabId[] {
	return SHELTER_TAB_IDS.filter((tab) => isTabDirty(current, baseline, tab));
}

export function resetTab<T extends FormLike>(current: T, baseline: FormLike, tab: ShelterTabId): T {
	return tabsSavedTogether(tab).reduce(
		(next, linked) => resetOneTab(next, baseline, linked),
		current
	);
}

function resetOneTab<T extends FormLike>(current: T, baseline: FormLike, tab: ShelterTabId): T {
	const slice = tabSlice(baseline, tab);
	const next: Record<string, unknown> = { ...current, ...structuredClone(slice) };
	if (tab === 'site') {
		next.common_areas = {
			...withoutSubStorage(slice.common_areas),
			sub_storage: current.common_areas?.sub_storage ?? []
		};
	}
	if (tab === 'service-points') {
		next.common_areas = {
			...(current.common_areas ?? {}),
			sub_storage: (slice.common_areas as { sub_storage?: unknown }).sub_storage ?? []
		};
	}
	return next as T;
}

export function applySavedTab<T extends FormLike>(
	baseline: T,
	saved: FormLike,
	tab: ShelterTabId
): T {
	return tabsSavedTogether(tab).reduce(
		(next, linked) => applyOneSavedTab(next, saved, linked),
		baseline
	);
}

function applyOneSavedTab<T extends FormLike>(baseline: T, saved: FormLike, tab: ShelterTabId): T {
	const slice = structuredClone(tabSlice(saved, tab));
	const next: Record<string, unknown> = { ...baseline, ...slice };
	if (tab === 'site') {
		next.common_areas = {
			...(slice.common_areas as object),
			sub_storage: baseline.common_areas?.sub_storage ?? []
		};
	}
	if (tab === 'service-points') {
		next.common_areas = {
			...(baseline.common_areas ?? {}),
			sub_storage: (slice.common_areas as { sub_storage?: unknown }).sub_storage ?? []
		};
	}
	return next as T;
}

export function tabPatchInput(
	data: FormLike,
	tab: ShelterTabId,
	options: { loadedSubStorage?: SubStorageItem[]; baseline?: FormLike } = {}
): Partial<Shelter> {
	const slice = Object.assign(
		{},
		...tabsSavedTogether(tab).map((linked) => tabSlice(data, linked))
	) as Record<string, unknown>;
	if (tab === 'general' && data.is_external !== true) {
		slice.capacity = sumOpenZoneCapacity(data.zones);
	}
	if (tab === 'service-points') {
		delete slice.common_areas;
		const points = data.common_areas?.sub_storage ?? [];
		if (!sameSubStorage(points, options.loadedSubStorage)) {
			slice.common_areas = { ...(options.baseline?.common_areas ?? {}), sub_storage: points };
		}
	}
	return slice as Partial<Shelter>;
}
