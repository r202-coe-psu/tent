import { describe, it, expect, afterEach, vi } from 'vitest';
import { render } from 'svelte/server';
import {
	PersonalInfoFields,
	SpecialNeedsFields,
	VulnerableGroupsFields,
	EmergencyContactFields,
	EwarSymptomsFields,
	HouseholdAddressFields,
	PetAssetVehicleFields,
	HealthMedicalFields,
	ZoneSelectionFields
} from './index.js';
import { languageStore } from '$lib/stores/language.svelte';
import { MasterTagInput } from '$lib/features/master-data';

const MOCK_MASTER_ITEMS: Record<string, { code: string; label_th: string; label_en: string }[]> = {
	chronic_disease: [{ code: 'diabetes', label_th: 'เบาหวาน', label_en: 'Diabetes' }],
	allergy: [{ code: 'egg', label_th: 'ไข่', label_en: 'Egg' }]
};

vi.mock('$lib/features/master-data', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/master-data')>()),
	useMasterData: (type: () => string) => ({
		data: {
			items: (MOCK_MASTER_ITEMS[type()] ?? []).map((i) => ({
				...i,
				is_default: false,
				status: 'active'
			}))
		}
	})
}));

describe('Shared Form Sub-components for Evacuee Intake and Profile (Issue #205)', () => {
	afterEach(() => {
		languageStore.setLanguage('th');
	});

	describe('Personal Info Fields (personal-info-fields.svelte)', () => {
		it('profile variant lays the fields out as a two-column grid in the edit-modal order', () => {
			const { body } = render(PersonalInfoFields, {
				props: { first_name: 'มาลี', variant: 'profile' }
			});
			expect(body).toContain('data-variant="profile"');
			expect(body).toContain('md:grid-cols-2');
			const order = [
				'id="first-name"',
				'id="last-name"',
				'id="nickname"',
				'id="gender-select"',
				'id="birth-year"',
				'id="age"',
				'id="card-number"',
				'id="phone"',
				'id="country"'
			].map((marker) => body.indexOf(marker));
			expect(order.every((i) => i >= 0)).toBe(true);
			expect([...order].sort((a, b) => a - b)).toEqual(order);
			// Gender is a select here, not the registration radio group.
			expect(body).not.toContain('value="male" id="gender-male"');
			expect(body).not.toContain('role="radiogroup"');
		});

		it('binds every label to a control: card type and religion included', () => {
			for (const variant of ['profile', 'default'] as const) {
				const { body } = render(PersonalInfoFields, { props: { first_name: 'มาลี', variant } });
				const targets = [...body.matchAll(/<label[^>]*\sfor="([^"]+)"/g)].map((m) => m[1]!);
				expect(targets).toContain('card-type');
				expect(targets).toContain('religion');
				for (const target of targets) {
					expect(body, `${variant}: no control with id="${target}"`).toContain(`id="${target}"`);
				}
			}
		});

		it('default variant keeps the stacked registration layout with the gender radios', () => {
			const { body } = render(PersonalInfoFields, { props: { first_name: 'มาลี' } });
			expect(body).not.toContain('data-variant');
			expect(body).toContain('role="radiogroup"');
		});

		it('instantiates and renders cleanly with default and bound props', () => {
			const result = render(PersonalInfoFields, {
				props: {
					first_name: 'สมศรี',
					last_name: 'มีสุข',
					phone: '0812345678',
					birth_year: '2530',
					age: '39',
					gender: 'female',
					religion: 'buddhist',
					country: 'THAILAND'
				}
			});
			expect(result.body).toContain('ชื่อ');
			expect(result.body).toContain('นามสกุล');
			expect(result.body).toContain('สมศรี');
			expect(result.body).toContain('มีสุข');
			expect(result.body).toContain('ชาย');
			expect(result.body).toContain('หญิง');
			expect(result.body).toContain('value="male"');
			expect(result.body).toContain('value="female"');
			// Gender radios only — no third "อื่น" option in the radio group.
			expect(result.body).not.toContain('value="other"');
		});

		it('preselects ไม่ระบุ for null and legacy other gender without offering other', () => {
			for (const gender of [null, 'other'] as const) {
				const result = render(PersonalInfoFields, {
					props: {
						first_name: 'สมชาย',
						last_name: 'ใจดี',
						phone: '0812345678',
						gender,
						religion: 'buddhist',
						country: 'THAILAND',
						person_id: { cardType: 'national_id', number: '' }
					}
				});
				expect(result.body).toContain('ไม่ระบุ');
				expect(result.body).toContain('value="unspecified"');
				expect(result.body).not.toContain('value="other"');
				// Only the ไม่ระบุ radio is checked (male/female are not).
				const checked = result.body.match(/<button[^>]*role="radio"[^>]*>/g) ?? [];
				const checkedValues = checked
					.filter((b) => b.includes('aria-checked="true"'))
					.map((b) => /value="([^"]*)"/.exec(b)?.[1]);
				expect(checkedValues).toEqual(['unspecified']);
			}
		});

		it('renders English placeholders and options when locale is en', () => {
			languageStore.setLanguage('en');
			const result = render(PersonalInfoFields, {
				props: {
					first_name: 'Somchai',
					last_name: 'Meesuk',
					phone: '0812345678',
					birth_year: '2535',
					age: '35',
					gender: 'male',
					religion: 'buddhist',
					country: 'THAILAND',
					person_id: { cardType: 'national_id', number: '' }
				}
			});
			expect(result.body).toContain('First Name');
			expect(result.body).toContain('Last Name');
			expect(result.body).toContain('Given name');
			expect(result.body).toContain('e.g. Meesuk');
			expect(result.body).toContain('Nickname (optional)');
			expect(result.body).toContain('Male');
			expect(result.body).toContain('Female');
			expect(result.body).toContain('Thai National ID');
			expect(result.body).toContain('13 digits');
			expect(result.body).toContain('Buddhist');
			expect(result.body).toContain('C.E.');
			expect(result.body).toContain('B.E.');
			expect(result.body).toContain('No phone number');
			expect(result.body).toContain('Thailand');
			expect(result.body).toContain('Nationality');
			expect(result.body).not.toContain('ชื่อจริง');
			expect(result.body).not.toContain('เช่น มีสุข');
			expect(result.body).not.toContain('ไม่มีเบอร์โทรศัพท์');
			expect(result.body).not.toContain('เลข 13 หลัก');
			expect(result.body).not.toContain('>ไทย<');
		});

		it('shows religion label defaulting to ไม่ระบุ (options live in Select portal)', () => {
			const result = render(PersonalInfoFields, {
				props: {
					religion: 'unknown',
					phone: '0812345678'
				}
			});
			expect(result.body).toContain('ศาสนา');
			expect(result.body).toContain('ไม่ระบุ');
			// Closed Select SSR only renders the trigger — no portal items / no「อื่นๆ」trigger.
			expect(result.body).not.toMatch(/ศาสนา[\s\S]{0,400}อื่น\s*ๆ/);
		});

		it('shows religion other as「อื่นๆ (ระบุ)」with a free-text field (CR-148)', () => {
			const result = render(PersonalInfoFields, {
				props: {
					religion: 'other',
					religion_other: 'ซิกข์',
					phone: '0812345678'
				}
			});
			expect(result.body).toContain('อื่นๆ (ระบุ)');
			expect(result.body).toContain('ซิกข์');
		});

		it('labels the birth-year input with a 4-digit limit (CR-148)', () => {
			const result = render(PersonalInfoFields, {
				props: { birth_year: 2535, phone: '0812345678' }
			});
			expect(result.body).toMatch(/maxlength="4"/);
		});

		it('shows BE/CE calendar toggle labels', () => {
			const result = render(PersonalInfoFields, {
				props: {
					birth_year: 2535,
					phone: '0812345678'
				}
			});
			expect(result.body).toMatch(/พ\.ศ\.|ค\.ศ\./);
		});

		it('hides no-phone checkbox when hideNoPhone is set', () => {
			const result = render(PersonalInfoFields, {
				props: {
					hideNoPhone: true,
					phone: '0812345678'
				}
			});
			expect(result.body).not.toContain('ไม่มีเบอร์โทรศัพท์');
		});

		it('shows no-phone checkbox by default (onsite / non-head)', () => {
			const result = render(PersonalInfoFields, {
				props: {
					hideNoPhone: false,
					phone: ''
				}
			});
			expect(result.body).toContain('ไม่มีเบอร์โทรศัพท์');
		});

		it('marks phone optional and shows helper when joining a household', () => {
			const result = render(PersonalInfoFields, {
				props: {
					hideNoPhone: false,
					phoneOptional: true,
					phoneHelperText: 'บ้านนี้มีผู้ติดต่อหลักอยู่แล้ว — กรอกเบอร์ได้ถ้าต้องการ',
					phone: ''
				}
			});
			expect(result.body).toContain('(ทางเลือก)');
			expect(result.body).toContain('บ้านนี้มีผู้ติดต่อหลักอยู่แล้ว');
			expect(result.body).toContain('ไม่มีเบอร์โทรศัพท์');
		});

		it('sets card-number maxlength from selected card type', () => {
			const national = render(PersonalInfoFields, {
				props: {
					person_id: { cardType: 'national_id', number: '' }
				}
			});
			expect(national.body).toMatch(/id="card-number"[^>]*maxlength="13"/);

			const passport = render(PersonalInfoFields, {
				props: {
					person_id: { cardType: 'passport', number: '' }
				}
			});
			expect(passport.body).toMatch(/id="card-number"[^>]*maxlength="9"/);

			const other = render(PersonalInfoFields, {
				props: {
					person_id: { cardType: 'other', number: '' }
				}
			});
			expect(other.body).toMatch(/id="card-number"/);
			expect(other.body).not.toMatch(/id="card-number"[^>]*maxlength=/);
		});

		it('renders checking indicator when checkingCardNumber is true', () => {
			const result = render(PersonalInfoFields, {
				props: {
					checkingCardNumber: true
				}
			});
			expect(result.body).toContain('กำลังตรวจสอบ...');
		});

		it('renders checking indicator when checkingPhone is true', () => {
			const result = render(PersonalInfoFields, {
				props: {
					checkingPhone: true
				}
			});
			expect(result.body).toContain('กำลังตรวจสอบ...');
		});
	});

	describe('Special Needs Fields (special-needs-fields.svelte)', () => {
		it('renders common tags and custom tags correctly', () => {
			const result = render(SpecialNeedsFields, {
				props: {
					special_needs: ['ใช้วีลแชร์', 'ต้องการอาหารเฉพาะ']
				}
			});
			expect(result.body).toContain('ใช้วีลแชร์');
			expect(result.body).toContain('ผู้ป่วยติดเตียง');
			expect(result.body).toContain('ใช้ออกซิเจน');
			expect(result.body).toContain('หญิงตั้งครรภ์');
			expect(result.body).toContain('ทารก/เด็กเล็ก');
			expect(result.body).toContain('ผู้พิการทางการมองเห็น');
			expect(result.body).toContain('ผู้พิการทางการได้ยิน');
			expect(result.body).toContain('มีภาวะพึ่งพิงสูง');
			expect(result.body).toContain('ต้องการอาหารเฉพาะ');
		});
	});

	describe('Vulnerable Groups Fields (vulnerable-groups-fields.svelte)', () => {
		it('renders CR112 checkbox grid with selected codes', () => {
			const result = render(VulnerableGroupsFields, {
				props: {
					vulnerable_groups: ['wheelchair', 'pregnant'],
					idPrefix: 'test-vg'
				}
			});
			expect(result.body).toContain('id="test-vg-wheelchair"');
			expect(result.body).toContain('id="test-vg-pregnant"');
			expect(result.body).toContain('id="test-vg-bedridden"');
			expect(result.body).toContain('ผู้ใช้วีลแชร์');
			expect(result.body).toContain('สตรีมีครรภ์');
			expect(result.body).toContain('ผู้ป่วยติดเตียง');
			expect(result.body).not.toContain('rounded-full');
		});

		it('renders optional label when provided', () => {
			const result = render(VulnerableGroupsFields, {
				props: {
					vulnerable_groups: [],
					label: 'กลุ่มเปราะบาง'
				}
			});
			expect(result.body).toContain('กลุ่มเปราะบาง');
		});
	});

	describe('Emergency Contact Fields (emergency-contact-fields.svelte)', () => {
		it('renders name, phone, and relation inputs cleanly', () => {
			const result = render(EmergencyContactFields, {
				props: {
					name: 'สมหมาย มีสุข',
					phone: '0899999999',
					relation: 'บิดา'
				}
			});
			expect(result.body).toContain('ชื่อผู้ติดต่อ');
			expect(result.body).toContain('เบอร์โทรศัพท์');
			expect(result.body).toContain('ความสัมพันธ์');
			expect(result.body).toContain('สมหมาย มีสุข');
		});

		it('shows required asterisks when required is true', () => {
			const result = render(EmergencyContactFields, {
				props: {
					name: '',
					phone: '',
					relation: '',
					required: true
				}
			});
			expect(result.body).toContain('aria-required="true"');
			expect(result.body).toContain('<span class="text-destructive">*</span>');
		});
	});

	describe('EWAR Symptoms Fields (ewar-symptoms-fields.svelte)', () => {
		it('renders symptoms checklist and temperature_c input', () => {
			const result = render(EwarSymptomsFields, {
				props: {
					symptoms: ['fever', 'cough'],
					temperature_c: 37.5
				}
			});
			expect(result.body).toContain('อาการเฝ้าระวัง');
			expect(result.body).toContain('37.5');
		});
	});

	describe('Household Address Fields (household-address-fields.svelte)', () => {
		it('renders housing type, landmark, and address fields', () => {
			const result = render(HouseholdAddressFields, {
				props: {
					housing_type: 'owned_house',
					residence_landmark: 'ใกล้สะพาน',
					address_no: '99/1',
					village_no: 'หมู่ 5',
					province: 'สงขลา',
					district: 'หาดใหญ่',
					subdistrict: 'คอหงส์',
					postal_code: '90110'
				}
			});
			expect(result.body).toContain('ประเภทที่อยู่อาศัย');
			expect(result.body).toContain('จุดสังเกตที่อยู่');
			expect(result.body).toContain('บ้านเลขที่');
			expect(result.body).toContain('for="address-no"');
			expect(result.body).toContain('หมู่ที่ / ตรอก / ซอย / ถนน');
			expect(result.body).toContain('99/1');
			expect(result.body).toContain('ใกล้สะพาน');
		});

		it('hides address_no when housing_type is homeless', () => {
			const result = render(HouseholdAddressFields, {
				props: {
					housing_type: 'homeless',
					residence_landmark: 'ใต้สะพาน',
					address_no: '99/1',
					village_no: 'หมู่ 5',
					province: 'สงขลา',
					district: 'หาดใหญ่',
					subdistrict: 'คอหงส์',
					postal_code: '90110'
				}
			});
			expect(result.body).toContain('จุดสังเกตที่อยู่');
			expect(result.body).not.toContain('id="address-no"');
			// The homeless option label itself mentions "บ้านเลขที่" (#1161), so check the field label only.
			expect(result.body).not.toContain('for="address-no"');
		});

		it('uses DEFAULT_HOUSING_TYPES when loadMasterHousingTypes is false', () => {
			// SSR Select is closed — assert selected labels from DEFAULT_HOUSING_TYPES
			// (i18n), proving the public path does not need master-data to render.
			const owned = render(HouseholdAddressFields, {
				props: {
					housing_type: 'owned_house',
					loadMasterHousingTypes: false
				}
			});
			expect(owned.body).toContain('ประเภทที่อยู่อาศัย');
			expect(owned.body).toContain('บ้านตนเอง');

			const rented = render(HouseholdAddressFields, {
				props: {
					housing_type: 'rented_house',
					loadMasterHousingTypes: false
				}
			});
			expect(rented.body).toContain('บ้านเช่า');

			const homeless = render(HouseholdAddressFields, {
				props: {
					housing_type: 'homeless',
					loadMasterHousingTypes: false
				}
			});
			expect(homeless.body).toContain(
				'ไร้ที่อยู่อาศัยเป็นหลักแหล่ง (ไม่มีบ้านเลขที่หรือที่อยู่ที่แน่ชัด)'
			);
		});

		it('shows the full housing label in the trigger without a hover-only title', () => {
			const result = render(HouseholdAddressFields, {
				props: { housing_type: 'homeless', loadMasterHousingTypes: false }
			});
			const trigger =
				result.body.match(/<button[^>]*id="housing-type"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? '';
			expect(trigger).toContain(
				'ไร้ที่อยู่อาศัยเป็นหลักแหล่ง (ไม่มีบ้านเลขที่หรือที่อยู่ที่แน่ชัด)'
			);
			expect(trigger).toContain('whitespace-normal');
			expect(trigger).not.toContain('truncate');
			expect(trigger).not.toContain('title=');
		});

		it('shows pre-reg semantic housing_type label even without master data', () => {
			// Regression: claim → onsite must keep CR-112 code display when master
			// is unavailable or ULID-only (see housing-type-ui.test.ts for master mismatch).
			const result = render(HouseholdAddressFields, {
				props: {
					housing_type: 'condo',
					loadMasterHousingTypes: false
				}
			});
			expect(result.body).toContain('คอนโด');
			expect(result.body).not.toContain('— เลือกประเภทที่อยู่อาศัย —');
		});
	});

	describe('Pet Asset Vehicle Fields (pet-asset-vehicle-fields.svelte)', () => {
		it('renders vehicles, valuables, and pets lists', () => {
			const result = render(PetAssetVehicleFields, {
				props: {
					vehicles: [{ type: 'car', license_plate: 'กก 1234' }],
					valuables: 'กระเป๋าเดินทาง 2 ใบ',
					pets: [{ species: 'dog', count: 1, notes: 'เจ้าด่าง', has_cage: true }]
				}
			});
			expect(result.body).toContain('ยานพาหนะ');
			expect(result.body).toContain('สัมภาระและสิ่งของมีค่า');
			expect(result.body).toContain('สัตว์เลี้ยงที่นำมาด้วย');
			expect(result.body).toContain('กระเป๋าเดินทาง 2 ใบ');
			expect(result.body).toContain('รูปสัตว์เลี้ยง');
			expect(result.body).toContain('ถ่าย / แนบรูปภาพ');
		});

		it('renders pet photo change and remove buttons when image_url exists', () => {
			const result = render(PetAssetVehicleFields, {
				props: {
					pets: [
						{ species: 'cat', count: 1, notes: 'เหมียว', has_cage: false, image_url: 'img_pet_123' }
					]
				}
			});
			expect(result.body).toContain('รูปสัตว์เลี้ยง');
			expect(result.body).toContain('เปลี่ยนภาพ');
			expect(result.body).toContain('ลบรูป');
		});
	});

	describe('Master Tag Input (master-tag-input.svelte, #649)', () => {
		const items = [
			{
				code: 'asthma',
				label_th: 'หอบหืด',
				label_en: 'Asthma',
				is_default: false,
				status: 'active' as const
			}
		];

		it('shows master codes by label and free text as-is', () => {
			const result = render(MasterTagInput, {
				props: { id: 'tags', value: ['asthma', 'โรคเกาต์'], items }
			});
			expect(result.body).toContain('หอบหืด');
			expect(result.body).toContain('ลบ หอบหืด');
			expect(result.body).toContain('ลบ โรคเกาต์');
			expect(result.body).not.toContain('>asthma<');
		});

		it('renders no tag list when empty', () => {
			const result = render(MasterTagInput, { props: { id: 'tags', value: [], items } });
			expect(result.body).not.toContain('รายการที่เลือก');
			expect(result.body).toContain('id="tags"');
		});
	});

	describe('Health Medical Fields (health-medical-fields.svelte)', () => {
		it('renders care-track radios, medical history, and general symptoms without triage or blood group (CR-106)', () => {
			const result = render(HealthMedicalFields, {
				props: {
					conditions: 'เบาหวาน',
					medications: 'Metformin',
					allergies: 'ไม่มี',
					general_symptoms: 'ปวดศีรษะ',
					care_track: 'normal',
					idPrefix: 'med'
				}
			});
			expect(result.body).toContain('แนวทางดูแล');
			expect(result.body).toContain('ดูแลตามปกติ (Normal)');
			expect(result.body).toContain('Fast track');
			expect(result.body).toContain('id="med-care-track-normal"');
			expect(result.body).toContain('id="med-care-track-fast_track"');
			expect(result.body).toContain('โรคประจำตัว');
			expect(result.body).toContain('ยาที่ใช้ประจำ');
			expect(result.body).toContain('ประวัติการแพ้');
			expect(result.body).toContain('เบาหวาน');
			expect(result.body).toContain('อาการและข้อสังเกต');
			expect(result.body).toContain('ปวดศีรษะ');
			expect(result.body).not.toContain('หมู่เลือด');
			expect(result.body).not.toContain('Triage');
			expect(result.body).not.toContain('สถานะการส่งต่อ');
		});

		it('renders โรคประจำตัว as master tags: legacy labels resolve, free text stays (#649)', () => {
			const result = render(HealthMedicalFields, {
				props: { conditions: 'เบาหวาน, โรคเกาต์', idPrefix: 'med' }
			});
			expect(result.body).toContain('id="med-conditions"');
			expect(result.body).toContain('ลบ เบาหวาน');
			expect(result.body).toContain('ลบ โรคเกาต์');
		});

		it('renders ประวัติการแพ้ as allergy master tags: legacy labels resolve, free text stays (#648)', () => {
			const result = render(HealthMedicalFields, {
				props: { allergies: 'ไข่, เพนิซิลลิน', idPrefix: 'med' }
			});
			expect(result.body).toContain('id="med-allergies"');
			expect(result.body).toContain('ลบ ไข่');
			expect(result.body).toContain('ลบ เพนิซิลลิน');
			expect(result.body).not.toContain('ลบ egg');
		});

		it('hides general symptoms when showGeneralSymptoms is false', () => {
			const result = render(HealthMedicalFields, {
				props: {
					showGeneralSymptoms: false,
					general_symptoms: 'hidden-symptom',
					idPrefix: 'med'
				}
			});
			expect(result.body).toContain('แนวทางดูแล');
			expect(result.body).not.toContain('อาการและข้อสังเกต');
			expect(result.body).not.toContain('hidden-symptom');
		});
	});

	describe('Zone Selection Fields (zone-selection-fields.svelte)', () => {
		it('renders zone options with recommended zone indication', () => {
			const result = render(ZoneSelectionFields, {
				props: {
					selected_zone: 'Z-01',
					shelter_zones: [
						{ code: 'Z-01', name: 'โซน A - ทั่วไป', type: 'general' },
						{ code: 'Z-02', name: 'โซน B - เปราะบาง', type: 'vulnerable' }
					]
				}
			});
			expect(result.body).toContain('โซน A - ทั่วไป');
			expect(result.body).toContain('โซน B - เปราะบาง');
		});

		it('shows the quarantine recommendation for EWAR surveillance symptoms', () => {
			const result = render(ZoneSelectionFields, {
				props: {
					selected_zone: '',
					ewar_symptoms: ['acute_respiratory', 'fever'],
					shelter_zones: [
						{ code: 'Z-01', name: 'โซน A - ทั่วไป', type: 'general' },
						{ code: 'Z-Q', name: 'โซนกักตัว', type: 'quarantine' }
					]
				}
			});
			expect(result.body).toContain(
				'แนะนำสำหรับผู้มีอาการเฝ้าระวังหรือ triage เหลือง/แดง (กักตัว)'
			);
		});

		it('says no matching zone is open instead of recommending a zone of another type', () => {
			const result = render(ZoneSelectionFields, {
				props: {
					selected_zone: '',
					ewar_symptoms: ['fever'],
					shelter_zones: [{ code: 'Z-01', name: 'โซน A - ทั่วไป', type: 'general' }]
				}
			});
			expect(result.body).toContain(
				'ไม่มีโซนกักตัว (มีอาการเฝ้าระวัง / triage เหลือง-แดง) ที่เปิดอยู่'
			);
			expect(result.body).not.toContain('โซนแนะนำ:');
		});

		it('labels each zone with its Thai type and marks quarantine zones', () => {
			const result = render(ZoneSelectionFields, {
				props: {
					selected_zone: '',
					shelter_zones: [
						{ code: 'Z-01', name: 'โซน A', type: 'general' },
						{ code: 'Z-Q', name: 'โซน Q', type: 'quarantine' }
					]
				}
			});
			expect(result.body).toContain('ทั่วไป');
			expect(result.body).toContain('โซนกักโรค');
			expect(result.body).not.toContain('quarantine ·');
		});

		it('says when the zone Station 1 suggested is pre-selected (CR-159)', () => {
			const result = render(ZoneSelectionFields, {
				props: {
					selected_zone: 'Z-01',
					preferred_zone: { kind: 'use', code: 'Z-01' },
					shelter_zones: [{ code: 'Z-01', name: 'โซน A', type: 'general' }]
				}
			});
			expect(result.body).toContain('โซนที่จุดลงทะเบียนระบุไว้');
			expect(result.body).toContain('เลือกไว้ให้แล้ว');
		});

		it('explains that EWAR symptoms override the zone Station 1 suggested (CR-159)', () => {
			const result = render(ZoneSelectionFields, {
				props: {
					selected_zone: '',
					ewar_symptoms: ['fever'],
					preferred_zone: { kind: 'quarantine_overrides', code: 'Z-01' },
					shelter_zones: [{ code: 'Z-01', name: 'โซน A', type: 'general' }]
				}
			});
			expect(result.body).toContain('ไม่ได้เลือกให้');
			expect(result.body).toContain('ต้องแยกไปโซนกักโรค');
		});

		it('shows no per-person recommendation when no evacuee is given (bulk assign)', () => {
			const result = render(ZoneSelectionFields, {
				props: {
					selected_zone: '',
					evacuee: null,
					shelter_zones: [{ code: 'Z-01', name: 'โซน A - ทั่วไป', type: 'general' }]
				}
			});
			expect(result.body).not.toContain('โซนแนะนำ:');
			expect(result.body).not.toContain('ที่เปิดอยู่');
		});
	});
});
