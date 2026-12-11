export const SECTION_IDS = [
	'area',
	'address',
	'personnel',
	'wash',
	'utilities',
	'risk',
	'admission',
	'luggage',
	'parking-policy'
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export type SectionProgress = { filled: number; total: number };

type Slot = { path: string; when?: (data: Record<string, unknown>) => boolean };

const PERSONNEL_ROLES = ['eoc_liaison', 'medical_lead', 'kitchen_lead'];

const SECTION_SLOTS: Record<SectionId, Slot[]> = {
	area: [{ path: 'area_m2' }, { path: 'area_type' }],
	address: [
		'municipality_zone',
		'community',
		'address_no',
		'village_no',
		'subdistrict',
		'district',
		'province',
		'postal_code'
	].map((path) => ({ path })),
	personnel: PERSONNEL_ROLES.map((role) => ({ path: `key_personnel.${role}` })),
	wash: [
		'facilities.toilets_male',
		'facilities.toilets_female',
		'facilities.toilets_unisex',
		'facilities.toilets_accessible',
		'facilities.showers_male',
		'facilities.showers_female',
		'facilities.showers_unisex',
		'facilities.car_toilet_accessible',
		{
			path: 'facilities.car_toilet_supported',
			when: (data: Record<string, unknown>) =>
				read(data, 'facilities.car_toilet_accessible') === true
		},
		'common_areas.central_kitchen',
		'common_areas.helipad',
		'common_areas.parking_capacity',
		'common_areas.isolation_room',
		'common_areas.women_child_friendly_space',
		'common_areas.logistics_area_m2'
	].map((slot) => (typeof slot === 'string' ? { path: slot } : slot)),
	utilities: [
		{ path: 'utilities.power_source' },
		{ path: 'utilities.water_source' },
		{ path: 'utilities.communications' },
		{
			path: 'utilities.vhf_channel',
			when: (data) => {
				const channels = read(data, 'utilities.communications');
				return Array.isArray(channels) && channels.includes('vhf_radio');
			}
		}
	],
	risk: [
		{ path: 'risk.elevation_m' },
		{ path: 'risk.entrance_description' },
		{ path: 'risk.constraints' },
		{ path: 'risk.secondary_muster_point' },
		{ path: 'delivery_note' }
	],
	admission: [
		{ path: 'admission_policy.supported_vulnerable_groups' },
		{ path: 'admission_policy.pet_policy.policy' }
	],
	luggage: [
		{ path: 'luggage_policy.limitation' },
		{
			path: 'luggage_policy.max_per_family',
			when: (data) => read(data, 'luggage_policy.limitation') === 'limited'
		},
		{ path: 'luggage_policy.rules' },
		{ path: 'luggage_policy.rules_other' }
	],
	'parking-policy': [
		{ path: 'parking_policy.availability' },
		{
			path: 'parking_policy.supported_vehicles',
			when: (data) => read(data, 'parking_policy.availability') === 'available'
		},
		{ path: 'parking_policy.rules' },
		{ path: 'parking_policy.rules_other' }
	]
};

function read(data: Record<string, unknown>, path: string): unknown {
	let cursor: unknown = data;
	for (const key of path.split('.')) {
		if (cursor === null || typeof cursor !== 'object') return undefined;
		cursor = (cursor as Record<string, unknown>)[key];
	}
	return cursor;
}

function isFilled(value: unknown): boolean {
	if (value === null || value === undefined) return false;
	if (typeof value === 'object' && !Array.isArray(value)) {
		return Object.values(value).some((entry) => isFilled(entry));
	}
	if (typeof value === 'string') return value.trim().length > 0;
	if (Array.isArray(value)) return value.length > 0;
	if (typeof value === 'number') return Number.isFinite(value);
	return true;
}

export function sectionProgress(data: Record<string, unknown>, id: SectionId): SectionProgress {
	const slots = SECTION_SLOTS[id].filter((slot) => !slot.when || slot.when(data));
	return {
		filled: slots.filter((slot) => isFilled(read(data, slot.path))).length,
		total: slots.length
	};
}
