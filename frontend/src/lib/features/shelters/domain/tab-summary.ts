import { DEFAULT_SHELTER_FEATURE_FLAGS, type Shelter } from './schema';
import { sectionProgress, type SectionId } from './section-progress';
import type { ShelterTabId } from './shelter-tabs';
import { sumOpenZoneCapacity } from './zone-capacity';

type SummaryInput = Partial<Shelter> & Record<string, unknown>;

const TAB_SECTIONS: Partial<Record<ShelterTabId, readonly SectionId[]>> = {
	site: ['area', 'address', 'personnel', 'wash', 'utilities', 'risk'],
	policy: ['admission', 'luggage', 'parking-policy']
};

const FEATURE_KEYS = Object.keys(DEFAULT_SHELTER_FEATURE_FLAGS);

export function enabledFeatureCount(data: SummaryInput): { on: number; total: number } {
	const flags = (data.feature_flags ?? {}) as Record<string, unknown>;
	return {
		on: FEATURE_KEYS.filter((key) => flags[key] === true).length,
		total: FEATURE_KEYS.length
	};
}

export function tabSummary(data: SummaryInput, tab: ShelterTabId): string {
	switch (tab) {
		case 'general':
			return data.is_external === true
				? 'ชื่อ · สถานะ · ที่ตั้ง'
				: `ชื่อ · สถานะ · ที่ตั้ง · ${(data.zones ?? []).length} โซน`;
		case 'features': {
			const { on, total } = enabledFeatureCount(data);
			return `เปิดอยู่ ${on} จาก ${total} ฟีเจอร์`;
		}
		case 'service-points':
			return [
				`อาหาร ${(data.food_distribution_points ?? []).length}`,
				`เก็บของ ${(data.common_areas?.sub_storage ?? []).length}`,
				`จอดรถ ${(data.parking_points ?? []).length}`
			].join(' · ');
		case 'site':
			return 'พื้นที่ · ที่อยู่ · บุคลากร · ห้องน้ำ · ความเสี่ยง';
		case 'policy':
			return 'ผู้พักพิง · สัตว์เลี้ยง · สัมภาระ · จอดรถ';
		case 'history':
			return 'ใคร แก้อะไร เมื่อไร';
	}
}

export function isTabIncomplete(data: SummaryInput, tab: ShelterTabId): boolean {
	if (tab === 'general') {
		if (data.is_external === true) return false;
		const zones = data.zones ?? [];
		return (
			zones.length === 0 ||
			zones.some((zone) => !(Number(zone.capacity) > 0)) ||
			sumOpenZoneCapacity(zones) === 0
		);
	}
	const sections = TAB_SECTIONS[tab];
	if (!sections) return false;
	return sections.some((id) => {
		const { filled, total } = sectionProgress(data, id);
		return filled < total;
	});
}
