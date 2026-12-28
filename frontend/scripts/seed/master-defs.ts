/**
 * Canonical master_data definitions for platform init (prod + staging).
 *
 * CR-137: only vulnerable_group, housing_type, shelter_type, volunteer_skills;
 * chronic_disease added back by #649 (Station 2 โรคประจำตัว); allergy by #648;
 * site_kind by #836 (CR-198, global-only).
 * municipality_zone / community are free-text fields on household/shelter docs
 * (not master types). Pet species is a domain enum (dog|cat|other).
 *
 * Every item uses `key` as the persisted `code` (semantic snake_case) and
 * bilingual `label_th` / `label_en`.
 */
import { CR112_VULNERABLE_GROUP_ACTIVE } from '$lib/features/master-data/domain';
import type { MasterTypeDef } from './types';

export const MASTER_DATA_DEFS: MasterTypeDef[] = [
	{
		type: 'vulnerable_group',
		items: CR112_VULNERABLE_GROUP_ACTIVE.map((item) => ({
			key: item.code,
			label_th: item.label_th,
			label_en: item.label_en,
			...('is_default' in item && item.is_default ? { is_default: true as const } : {})
		}))
	},
	{
		type: 'housing_type',
		items: [
			{
				key: 'owned_house',
				label_th: 'บ้านตนเอง',
				label_en: 'Owned house',
				is_default: true
			},
			{ key: 'rented_house', label_th: 'บ้านเช่า', label_en: 'Rented house' },
			{ key: 'condo', label_th: 'คอนโดมิเนียม', label_en: 'Condominium' },
			{
				key: 'apartment_dorm',
				label_th: 'อะพาร์ตเมนต์/หอพัก',
				label_en: 'Apartment / dormitory'
			},
			{
				key: 'homeless',
				label_th: 'ไร้ที่อยู่อาศัยเป็นหลักแหล่ง (ไม่มีบ้านเลขที่หรือที่อยู่ที่แน่ชัด)',
				label_en: 'No fixed residence (no house number or fixed address)'
			}
		]
	},
	{
		type: 'shelter_type',
		items: [
			{ key: 'school', label_th: 'โรงเรียน', label_en: 'School', is_default: true },
			{ key: 'community_hall', label_th: 'ศาลาประชาคม', label_en: 'Community hall' },
			{ key: 'temple', label_th: 'วัด', label_en: 'Temple' },
			{
				key: 'government_building',
				label_th: 'อาคารราชการ',
				label_en: 'Government building'
			},
			{ key: 'sports_centre', label_th: 'ศูนย์กีฬา', label_en: 'Sports centre' },
			{ key: 'mosque', label_th: 'มัสยิด', label_en: 'Mosque' },
			{
				key: 'college_university',
				label_th: 'วิทยาลัย/มหาวิทยาลัย',
				label_en: 'College / university'
			},
			{ key: 'dormitory', label_th: 'หอพัก', label_en: 'Dormitory' },
			{ key: 'hotel', label_th: 'โรงแรม', label_en: 'Hotel' },
			{
				key: 'condo_apartment',
				label_th: 'คอนโด/อะพาร์ตเมนต์',
				label_en: 'Condo / apartment'
			}
		]
	},
	{
		type: 'volunteer_skills',
		items: [
			{
				key: 'cooking',
				label_th: 'ประกอบอาหาร / ครัวสนาม',
				label_en: 'Cooking / field kitchen',
				category: 'operational',
				description: 'ช่วยเตรียมวัตถุดิบ ปรุงอาหาร แจกอาหารครัวกลาง',
				is_default: true
			},
			{
				key: 'logistics',
				label_th: 'ขนย้ายสิ่งของ / พลาธิการ',
				label_en: 'Logistics / supply movement',
				category: 'operational',
				description: 'ขนย้ายกระสอบทราย ลำเลียงถุงยังชีพ ยกของหนัก'
			},
			{
				key: 'screening',
				label_th: 'คัดกรองและสแกนประวัติ',
				label_en: 'Screening and registration',
				category: 'operational',
				description: 'ต้อนรับ ลงทะเบียน คัดกรองประวัติผู้ประสบภัยเบื้องต้น'
			},
			{
				key: 'medical',
				label_th: 'การแพทย์ / ปฐมพยาบาล',
				label_en: 'Medical / first aid',
				category: 'controlled',
				description: 'ปฐมพยาบาลเบื้องต้น วัดสัญญาณชีพ (ต้องผ่านการตรวจรับรองใบประกอบวิชาชีพ)'
			},
			{
				key: 'reception',
				label_th: 'ประสานงาน / ต้อนรับ',
				label_en: 'Coordination / reception',
				category: 'operational',
				description: 'ต้อนรับผู้ประสบภัย ประสานงานระหว่างจุดบริการ'
			},
			{
				key: 'distribution',
				label_th: 'แจกจ่ายของยังชีพ',
				label_en: 'Relief distribution',
				category: 'operational',
				description: 'แจกจ่ายถุงยังชีพ น้ำดื่ม เครื่องอุปโภคบริโภค'
			},
			{
				key: 'sanitation',
				label_th: 'ทำความสะอาด / สุขอนามัย',
				label_en: 'Cleaning / sanitation',
				category: 'operational',
				description: 'ทำความสะอาดพื้นที่ส่วนกลาง ดูแลสุขอนามัยในศูนย์'
			},
			{
				key: 'childcare',
				label_th: 'สันทนาการ / ดูแลเด็ก',
				label_en: 'Recreation / childcare',
				category: 'operational',
				description: 'กิจกรรมสันทนาการ ดูแลเด็กและผู้สูงอายุ'
			},
			{
				key: 'transport',
				label_th: 'ขับขี่ยานพาหนะ / ขนส่ง',
				label_en: 'Driving / transport',
				category: 'operational',
				description: 'ขับขี่ยานพาหนะขนส่งคนและสิ่งของ'
			}
		]
	},
	{
		// #649 — Station 2 โรคประจำตัว tag autocomplete; off-list free text stays allowed.
		type: 'chronic_disease',
		items: [
			{ key: 'diabetes', label_th: 'เบาหวาน', label_en: 'Diabetes' },
			{ key: 'hypertension', label_th: 'ความดันโลหิตสูง', label_en: 'Hypertension' },
			{ key: 'heart_disease', label_th: 'โรคหัวใจ', label_en: 'Heart disease' },
			{ key: 'kidney_disease', label_th: 'โรคไต', label_en: 'Kidney disease' },
			{ key: 'asthma', label_th: 'หอบหืด', label_en: 'Asthma' },
			{ key: 'dyslipidemia', label_th: 'ไขมันในเลือดสูง', label_en: 'Dyslipidemia' },
			{ key: 'stroke', label_th: 'โรคหลอดเลือดสมอง', label_en: 'Stroke' },
			{ key: 'copd', label_th: 'ถุงลมโป่งพอง / COPD', label_en: 'COPD' },
			{ key: 'cancer', label_th: 'มะเร็ง', label_en: 'Cancer' },
			{ key: 'epilepsy', label_th: 'ลมชัก', label_en: 'Epilepsy' },
			{ key: 'hiv', label_th: 'ติดเชื้อเอชไอวี (HIV)', label_en: 'HIV infection' },
			{ key: 'psychiatric_disorder', label_th: 'โรคทางจิตเวช', label_en: 'Psychiatric disorder' }
		]
	},
	{
		// #648 — Station 2 ประวัติการแพ้; codes are matched against food allergens at
		// distribution (#607). Off-list free text (e.g. drug allergies) stays allowed.
		type: 'allergy',
		items: [
			{ key: 'seafood', label_th: 'อาหารทะเล', label_en: 'Seafood' },
			{ key: 'milk', label_th: 'นม', label_en: 'Milk' },
			{ key: 'egg', label_th: 'ไข่', label_en: 'Egg' },
			{ key: 'wheat', label_th: 'แป้งสาลี', label_en: 'Wheat' },
			{ key: 'nuts', label_th: 'ถั่ว', label_en: 'Nuts' }
		]
	},
	{
		// CR-198 — codes kept from the CR-067 enum so persisted shelters stay valid.
		type: 'site_kind',
		items: [
			{
				key: 'evacuation_center',
				label_th: 'ศูนย์พักพิง',
				label_en: 'Evacuation Center',
				is_default: true
			},
			{ key: 'host_house', label_th: 'บ้านพี่เลี้ยง', label_en: 'Host House' },
			{ key: 'test_center', label_th: 'ศูนย์ทดสอบ', label_en: 'Test Center' }
		]
	}
];

/** Sample free-text community names for volume generators (CR-137 — not master codes). */
export const SAMPLE_COMMUNITY_LABELS = [
	'ชุมชนหน้าค่ายเสนาณรงค์',
	'ชุมชนตลาดใหม่',
	'ชุมชนจันทร์ประทีป',
	'ชุมชนเกาะเลียบ',
	'ชุมชนสวนศิริ',
	'ชุมชนริมควน',
	'ชุมชนท่าไทร',
	'ชุมชนสามชัย'
] as const;

/** Sample free-text municipality zone names for volume generators. */
export const SAMPLE_ZONE_LABELS = [
	'เขตเทศบาลนครหาดใหญ่ 1',
	'เขตเทศบาลนครหาดใหญ่ 2',
	'เขตเทศบาลนครหาดใหญ่ 3',
	'เขตเทศบาลนครหาดใหญ่ 4'
] as const;

export const HOUSING_TYPE_KEYS = [
	'owned_house',
	'rented_house',
	'condo',
	'apartment_dorm',
	'homeless'
] as const;
