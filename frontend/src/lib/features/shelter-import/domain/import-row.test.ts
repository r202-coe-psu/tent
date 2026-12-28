import { describe, it, expect } from 'vitest';
import { luggageRuleLabels, type SubStorageItem } from '$lib/features/shelters';
import { H, isTextColumn, PET_CONDITION_COLUMNS, SHEETS } from './columns';
import {
	buildMasterLookup,
	buildUpdatePayload,
	emptyLookups,
	IMPORT_DEFAULT_ZONE_CAPACITY,
	orphanZoneRows,
	validateRow,
	validateRows,
	validateWorkbook,
	type Lookups,
	type ParsedWorkbook,
	type RawRow,
	type RawSheetRow
} from './import-row';

function lookups(): Lookups {
	return {
		shelter_type: buildMasterLookup([
			{ code: 'school', label: 'โรงเรียน' },
			{ code: 'temple', label: 'วัด (ศาสนสถาน)' }
		]),
		site_kind: buildMasterLookup([
			{
				code: 'evacuation_center',
				label: 'ศูนย์พักพิง',
				label_en: 'Evacuation Center',
				is_default: true
			},
			{ code: 'host_house', label: 'บ้านพี่เลี้ยง', label_en: 'Host House' }
		])
	};
}

function baseRow(over: Partial<RawRow> = {}): RawRow {
	return { [H.name]: 'ศูนย์ทดสอบ', [H.capacity]: '150', ...over };
}

const NOT_A_DROP_OFF = { accepts_donations: false, lat: null, lng: null, location_note: null };

describe('validateRow — happy path', () => {
	it('maps a minimal valid row to a shelter payload', () => {
		const r = validateRow(baseRow(), 1, emptyLookups());
		expect(r.ok).toBe(true);
		expect(r.name).toBe('ศูนย์ทดสอบ');
		expect(r.shelter?.capacity).toBe(10);
		expect(r.shelter?.operation_status).toBe('standby');
		expect(r.shelter?.zones).toEqual([
			expect.objectContaining({
				code: 'Z1',
				name: 'โซนปกติ',
				type: 'general',
				status: 'active',
				capacity: IMPORT_DEFAULT_ZONE_CAPACITY,
				is_default: true
			})
		]);
	});

	it('resolves enum labels and codes to the code', () => {
		const byLabel = validateRow(
			baseRow({
				[H.operation_status]: 'เปิดรับผู้อพยพ (Active)',
				[H.area_type]: 'อาคารปิด (Indoor)'
			}),
			1,
			emptyLookups()
		);
		expect(byLabel.ok).toBe(true);
		expect(byLabel.shelter?.operation_status).toBe('active');
		expect(byLabel.shelter?.area_type).toBe('indoor');

		const byCode = validateRow(baseRow({ [H.operation_status]: 'standby' }), 1, emptyLookups());
		expect(byCode.shelter?.operation_status).toBe('standby');

		const byBase = validateRow(baseRow({ [H.project_level]: 'ระดับชุมชน' }), 1, emptyLookups());
		expect(byBase.shelter?.project_level).toBe('community');
	});

	it('resolves master-data label → code', () => {
		const byLabel = validateRow(baseRow({ [H.shelter_type]: 'โรงเรียน' }), 1, lookups());
		expect(byLabel.ok).toBe(true);
		expect(byLabel.shelter?.shelter_type).toBe('school');

		// Master-data columns match the label verbatim (or the raw code) — unlike
		// enum columns, the "…(…)" suffix is not optional here.
		const byFullLabel = validateRow(baseRow({ [H.shelter_type]: 'วัด (ศาสนสถาน)' }), 1, lookups());
		expect(byFullLabel.shelter?.shelter_type).toBe('temple');

		const byCode = validateRow(baseRow({ [H.shelter_type]: 'temple' }), 1, lookups());
		expect(byCode.shelter?.shelter_type).toBe('temple');
	});

	it.each([
		['label_th', 'บ้านพี่เลี้ยง', 'host_house'],
		['label_en', 'Host House', 'host_house'],
		['code', 'host_house', 'host_house'],
		['empty cell (is_default)', '', 'evacuation_center']
	])('resolves ประเภทศูนย์ from %s', (_name, cell, expected) => {
		const r = validateRow(baseRow({ [H.site_kind]: cell }), 1, lookups());
		expect(r.ok).toBe(true);
		expect(r.shelter?.site_kind).toBe(expected);
	});

	it('falls back to evacuation_center on an empty ประเภทศูนย์ when the list has no default', () => {
		const r = validateRow(baseRow(), 1, emptyLookups());
		expect(r.shelter?.site_kind).toBe('evacuation_center');
	});

	it('flags a ประเภทศูนย์ that is not in the lookup', () => {
		const unknown = validateRow(baseRow({ [H.site_kind]: 'โรงพยาบาลสนาม' }), 1, lookups());
		expect(unknown.ok).toBe(false);
		expect(unknown.errors.find((e) => e.column === H.site_kind)?.message).toContain('ไม่พบ');
	});

	it('resolves an inactive ประเภทศูนย์ and records it, but never defaults to it', () => {
		const withInactive: Lookups = {
			...lookups(),
			site_kind: buildMasterLookup([
				{ code: 'evacuation_center', label: 'ศูนย์พักพิง', is_default: true },
				{ code: 'field_hospital', label: 'โรงพยาบาลสนาม', status: 'inactive', is_default: true }
			])
		};
		expect(withInactive.site_kind.inactiveCodes).toEqual(new Set(['field_hospital']));
		for (const cell of ['field_hospital', 'โรงพยาบาลสนาม']) {
			const r = validateRow(baseRow({ [H.site_kind]: cell }), 1, withInactive);
			expect(r.ok).toBe(true);
			expect(r.shelter?.site_kind).toBe('field_hospital');
		}
		const empty = validateRow(baseRow(), 1, withInactive);
		expect(empty.shelter?.site_kind).toBe('evacuation_center');
	});

	it('reads site kinds written by the pre-CR-198 template ("label_th (label_en)")', () => {
		for (const [cell, code] of [
			['ศูนย์พักพิง (Evacuation Center)', 'evacuation_center'],
			['ศูนย์อพยพ (Evacuation Center)', 'evacuation_center'],
			['บ้านพี่เลี้ยง (Host House)', 'host_house']
		]) {
			const r = validateRow(baseRow({ [H.site_kind]: cell }), 1, lookups());
			expect(r.ok).toBe(true);
			expect(r.shelter?.site_kind).toBe(code);
		}
	});

	it('resolves a label shared with an inactive item to the active one, in either order', () => {
		const active = { code: 'field_hospital', label: 'โรงพยาบาลสนาม', label_en: 'Field Hospital' };
		const retired = {
			code: 'old_field_hospital',
			label: 'โรงพยาบาลสนาม',
			label_en: 'Field Hospital',
			status: 'inactive' as const
		};
		for (const items of [
			[active, retired],
			[retired, active]
		]) {
			const lookup = buildMasterLookup(items);
			expect(lookup.byLabel.get('โรงพยาบาลสนาม')).toBe('field_hospital');
			expect(lookup.byLabel.get('Field Hospital')).toBe('field_hospital');
		}
	});

	it('maps the ชุมชน column to community (trimmed); blank → null (#1432)', () => {
		const filled = validateRow({ ...baseRow(), [H.community]: ' ชุมชนคอหงส์ ' }, 1, lookups());
		expect(filled.shelter?.community).toBe('ชุมชนคอหงส์');
		expect(validateRow(baseRow(), 1, lookups()).shelter?.community).toBeNull();
	});

	it('leaves the app-only fields unset — they are not in the workbook', () => {
		const r = validateRow(baseRow(), 1, lookups());
		expect(r.ok).toBe(true);
		expect(r.shelter?.municipality_zone).toBeNull();
		expect(r.shelter?.admission_policy?.supported_vulnerable_groups).toEqual([]);
	});
});

describe('validateRow — errors', () => {
	it('flags a missing name and does not require the capacity column', () => {
		const r = validateRow({ [H.name]: '', [H.capacity]: '' }, 3, emptyLookups());
		expect(r.ok).toBe(false);
		expect(r.name).toBeNull();
		const cols = r.errors.map((e) => e.column);
		expect(cols).toContain(H.name);
		expect(cols).not.toContain(H.capacity);
	});

	it('rejects an unknown enum value', () => {
		const r = validateRow(baseRow({ [H.operation_status]: 'ไม่รู้จัก' }), 1, emptyLookups());
		expect(r.ok).toBe(false);
		expect(r.errors[0].column).toBe(H.operation_status);
	});

	it.each(['closed', 'ปิดศูนย์ (Closed)', 'ปิดศูนย์'])(
		'rejects operation_status %s with a per-row error and no payload (CR-183 FR-23)',
		(value) => {
			const r = validateRow(baseRow({ [H.operation_status]: value }), 4, emptyLookups());
			expect(r.ok).toBe(false);
			expect(r.shelter).toBeUndefined();
			expect(r.errors).toEqual([
				expect.objectContaining({
					column: H.operation_status,
					message: expect.stringContaining('ปิดศูนย์')
				})
			]);
		}
	);

	it('rejects only the closed row in a workbook', () => {
		const rows = validateRows(
			[baseRow(), baseRow({ [H.operation_status]: 'closed' })],
			emptyLookups()
		);
		expect(rows.map((r) => r.ok)).toEqual([true, false]);
	});

	it('rejects an unknown master-data label', () => {
		const r = validateRow(baseRow({ [H.shelter_type]: 'ไม่มีจริง' }), 1, lookups());
		expect(r.ok).toBe(false);
		expect(r.errors.find((e) => e.column === H.shelter_type)?.message).toContain('ไม่พบ');
	});

	it('ignores the capacity column of an internal shelter — capacity is the open-zone sum', () => {
		const r = validateRow(baseRow({ [H.capacity]: '0' }), 1, emptyLookups());
		expect(r.ok).toBe(true);
		expect(r.shelter?.capacity).toBe(IMPORT_DEFAULT_ZONE_CAPACITY);
	});

	it('rejects an internal shelter whose zones are all closed (open-zone sum is 0)', () => {
		const r = validateRow(baseRow(), 1, emptyLookups(), [
			zoneRow({
				[H.zone_code]: 'A',
				[H.zone_name]: 'โซน A',
				[H.zone_capacity]: '40',
				[H.zone_status]: 'closed'
			})
		]);
		expect(r.ok).toBe(false);
		expect(r.errors.find((e) => e.column === H.zone_capacity)?.message).toContain(
			'ผลรวมความจุโซนที่เปิด'
		);
	});

	it('rejects latitude out of range', () => {
		const r = validateRow(baseRow({ [H.lat]: '999' }), 1, emptyLookups());
		expect(r.ok).toBe(false);
		expect(r.errors.find((e) => e.column === H.lat)).toBeTruthy();
	});

	it('treats blank optional numbers as unset (not zero)', () => {
		const r = validateRow(baseRow({ [H.area_m2]: '' }), 1, emptyLookups());
		expect(r.ok).toBe(true);
		expect(r.shelter?.area_m2 ?? null).toBeNull();
	});
});

describe('validateRows', () => {
	it('numbers rows 1-based and preserves order', () => {
		const rows = validateRows([baseRow(), { [H.name]: '', [H.capacity]: '' }], emptyLookups());
		expect(rows[0].row).toBe(1);
		expect(rows[0].ok).toBe(true);
		expect(rows[1].row).toBe(2);
		expect(rows[1].ok).toBe(false);
	});
});

// ===== Extended coverage: the sheets beyond ข้อมูลศูนย์ =====

function zoneRow(cells: RawRow, line = 1, ref = '1'): RawSheetRow {
	return { ref, line, cells };
}

/** The ใช่/ไม่ใช่ column header for one pet condition. */
function petHeader(value: string): string {
	return PET_CONDITION_COLUMNS.find((c) => c.value === value)!.header;
}

describe('validateRow — booleans and gated numeric fields', () => {
	it('accepts Thai and English truthy/falsy words', () => {
		const r = validateRow(
			baseRow({ [H.car_toilet_accessible]: 'ใช่', [H.central_kitchen]: 'no' }),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		expect(r.shelter?.facilities.car_toilet_accessible).toBe(true);
		expect(r.shelter?.common_areas.central_kitchen).toBe(false);
	});

	it('rejects a boolean cell that is neither', () => {
		const r = validateRow(baseRow({ [H.helipad]: 'อาจจะ' }), 1, emptyLookups());
		expect(r.ok).toBe(false);
		expect(r.errors.find((e) => e.column === H.helipad)?.message).toContain('ใช่');
	});

	it('clears car_toilet_supported when the shelter does not accept mobile toilets', () => {
		const r = validateRow(
			baseRow({ [H.car_toilet_accessible]: 'ไม่ใช่', [H.car_toilet_supported]: '3' }),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		expect(r.shelter?.facilities.car_toilet_supported).toBeNull();
	});

	it('keeps car_toilet_supported when mobile toilets are accepted', () => {
		const r = validateRow(
			baseRow({ [H.car_toilet_accessible]: 'ใช่', [H.car_toilet_supported]: '3' }),
			1,
			emptyLookups()
		);
		expect(r.shelter?.facilities.car_toilet_supported).toBe(3);
	});
});

describe('validateRow — multi-value cells', () => {
	it('splits on | and resolves labels and codes alike', () => {
		const r = validateRow(
			baseRow({
				[H.luggage_rules]: 'no_hazardous_items | ' + luggageRuleLabels.no_large_appliances
			}),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		expect(r.shelter?.luggage_policy?.rules).toEqual(['no_hazardous_items', 'no_large_appliances']);
	});

	it('does not split on commas — Thai option labels contain them', () => {
		const r = validateRow(
			baseRow({ [H.luggage_rules]: 'no_hazardous_items,no_large_appliances' }),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(false);
		expect(r.errors.find((e) => e.column === H.luggage_rules)?.message).toContain('ไม่รู้จักค่า');
	});

	it('drops duplicate values in a multi-value cell', () => {
		const r = validateRow(
			baseRow({
				[H.parking_availability]: 'available',
				[H.parking_rules]: 'no_liability | no_liability'
			}),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		expect(r.shelter?.parking_policy?.rules).toEqual(['no_liability']);
	});

	it('surfaces the schema refine when a VHF channel is set without the VHF channel selected', () => {
		const r = validateRow(baseRow({ [H.vhf_channel]: 'CH12' }), 1, emptyLookups());
		expect(r.ok).toBe(false);
		expect(r.errors.find((e) => e.column === H.vhf_channel)).toBeTruthy();
	});
});

describe('validateRow — communications as three boolean columns', () => {
	it('reassembles the array from the ใช่/ไม่ใช่ columns, in channel order', () => {
		const r = validateRow(
			baseRow({ [H.comm_wifi]: 'ใช่', [H.comm_cellular]: 'ใช่', [H.comm_vhf]: 'ไม่ใช่' }),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		expect(r.shelter?.utilities.communications).toEqual(['cellular', 'wifi']);
	});

	it('treats blank channel columns as not available', () => {
		const r = validateRow(baseRow(), 1, emptyLookups());
		expect(r.shelter?.utilities.communications).toEqual([]);
	});

	it('accepts a VHF channel once the VHF column is ใช่', () => {
		const r = validateRow(
			baseRow({ [H.comm_vhf]: 'ใช่', [H.vhf_channel]: 'CH12' }),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		expect(r.shelter?.utilities.communications).toEqual(['vhf_radio']);
		expect(r.shelter?.utilities.vhf_channel).toBe('CH12');
	});
});

describe('validateRow — sub storage list', () => {
	it('parses ชื่อ:ประเภท:พื้นที่ items', () => {
		const r = validateRow(
			baseRow({ [H.sub_storage]: 'คลังหน้าอาคาร:อาหารแห้ง:20 | คลังยา:ยา' }),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		expect(r.shelter?.common_areas.sub_storage).toEqual([
			{
				id: expect.any(String),
				name: 'คลังหน้าอาคาร',
				types: ['food_dry'],
				area_m2: 20,
				...NOT_A_DROP_OFF
			},
			{
				id: expect.any(String),
				name: 'คลังยา',
				types: ['medical_supplies'],
				area_m2: null,
				...NOT_A_DROP_OFF
			}
		]);
	});

	it('mints a distinct id per storage point (ledger lots reference it)', () => {
		const r = validateRow(
			baseRow({ [H.sub_storage]: 'คลังหน้าอาคาร:อาหารแห้ง:20 | คลังยา:ยา' }),
			1,
			emptyLookups()
		);
		const ids = (r.shelter?.common_areas.sub_storage ?? []).map((p) => p.id);
		expect(ids.every((id) => id.length > 0)).toBe(true);
		expect(new Set(ids).size).toBe(2);
	});

	it('still accepts the retired label "เวชภัณฑ์" for medical supplies (CR-199)', () => {
		const r = validateRow(baseRow({ [H.sub_storage]: 'คลังยา:เวชภัณฑ์' }), 1, emptyLookups());
		expect(r.ok).toBe(true);
		expect(r.shelter?.common_areas.sub_storage?.[0].types).toEqual(['medical_supplies']);
	});

	it('rejects an unknown storage type', () => {
		const r = validateRow(baseRow({ [H.sub_storage]: 'คลัง:ไม่รู้จัก' }), 1, emptyLookups());
		expect(r.ok).toBe(false);
		expect(r.errors.find((e) => e.column === H.sub_storage)).toBeTruthy();
	});
});

describe('validateRow — policies', () => {
	it('drops pet category detail when pets are not allowed', () => {
		const r = validateRow(
			baseRow({
				[H.pet_policy]: 'ไม่อนุญาตให้นำสัตว์เลี้ยงเข้าศูนย์',
				[petHeader('vaccine_book')]: 'ใช่'
			}),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		expect(r.shelter?.admission_policy?.pet_policy?.policy).toBe('no_pets');
		expect(r.shelter?.admission_policy?.pet_policy?.categories).toEqual([]);
	});

	it('builds only the pet categories that have content', () => {
		const r = validateRow(
			baseRow({
				[H.pet_policy]: 'conditional',
				[petHeader('caged_or_leashed')]: 'ใช่',
				[H.pet_livestock_capacity]: '5',
				[H.pet_livestock_location]: 'ลานหลังอาคาร'
			}),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		const cats = r.shelter?.admission_policy?.pet_policy?.categories ?? [];
		expect(cats.map((c) => c.category)).toEqual(['small_general', 'livestock']);
		expect(cats[1]).toMatchObject({ max_capacity: 5, location: 'ลานหลังอาคาร' });
	});

	it('clears luggage max_per_family unless the limitation is "limited"', () => {
		const r = validateRow(
			baseRow({ [H.luggage_limitation]: 'no_limit', [H.luggage_max_per_family]: '4' }),
			1,
			emptyLookups()
		);
		expect(r.shelter?.luggage_policy?.max_per_family).toBeNull();
	});

	it('clears supported vehicles unless parking is available', () => {
		const withParking = validateRow(
			baseRow({ [H.parking_availability]: 'available', [H.park_car]: '20', [H.park_boat]: '2' }),
			1,
			emptyLookups()
		);
		expect(withParking.shelter?.parking_policy?.supported_vehicles).toEqual([
			{ type: 'car', max_capacity: 20 },
			{ type: 'boat', max_capacity: 2 }
		]);

		const withoutParking = validateRow(
			baseRow({ [H.parking_availability]: 'none', [H.park_car]: '20' }),
			1,
			emptyLookups()
		);
		expect(withoutParking.shelter?.parking_policy?.supported_vehicles).toEqual([]);
	});
});

describe('validateRow — zones sheet', () => {
	it('attaches zones to the shelter', () => {
		const r = validateRow(baseRow(), 1, emptyLookups(), [
			zoneRow({ [H.zone_code]: 'A', [H.zone_name]: 'โซนชาย', [H.zone_capacity]: '50' }, 1),
			zoneRow(
				{
					[H.zone_code]: 'B',
					[H.zone_name]: 'โซนหญิง',
					[H.zone_capacity]: '60',
					[H.zone_type]: 'หญิงล้วน'
				},
				2
			)
		]);
		expect(r.ok).toBe(true);
		expect(r.shelter?.zones).toHaveLength(2);
		expect(r.shelter?.zones[0]).toMatchObject({ code: 'A', type: 'general', status: 'active' });
		expect(r.shelter?.zones[1].type).toBe('female');
		expect(r.shelter?.zones.some((z) => z.is_default)).toBe(false);
		expect(r.shelter?.capacity).toBe(110);
	});

	it('counts only open zones toward the shelter capacity', () => {
		const r = validateRow(baseRow({ [H.capacity]: '999' }), 1, emptyLookups(), [
			zoneRow({ [H.zone_code]: 'A', [H.zone_name]: 'เปิด', [H.zone_capacity]: '50' }, 1),
			zoneRow(
				{
					[H.zone_code]: 'B',
					[H.zone_name]: 'ปิด',
					[H.zone_capacity]: '30',
					[H.zone_status]: 'closed'
				},
				2
			)
		]);
		expect(r.ok).toBe(true);
		expect(r.shelter?.capacity).toBe(50);
	});

	it('reports a zone error against the zone sheet and its row number', () => {
		const r = validateRow(baseRow(), 1, emptyLookups(), [
			zoneRow({ [H.zone_code]: 'A', [H.zone_name]: 'โซน', [H.zone_capacity]: '' }, 4)
		]);
		expect(r.ok).toBe(false);
		const err = r.errors.find((e) => e.column === H.zone_capacity);
		expect(err?.sheet).toBe('โซน');
		expect(err?.line).toBe(4);
		expect(err?.message).toBe('ต้องระบุความจุของโซน (คน)');
	});

	it('rejects a duplicate zone code within one shelter', () => {
		const r = validateRow(baseRow(), 1, emptyLookups(), [
			zoneRow({ [H.zone_code]: 'A', [H.zone_name]: 'หนึ่ง', [H.zone_capacity]: '10' }, 1),
			zoneRow({ [H.zone_code]: 'A', [H.zone_name]: 'สอง', [H.zone_capacity]: '10' }, 2)
		]);
		expect(r.ok).toBe(false);
		expect(r.errors.find((e) => e.column === H.zone_code)?.message).toContain('ซ้ำ');
	});
});

describe('validateWorkbook', () => {
	const wb: ParsedWorkbook = {
		shelters: [
			{ ref: '1', line: 1, cells: baseRow({ [H.name]: 'ศูนย์ ก' }) },
			{ ref: '2', line: 2, cells: baseRow({ [H.name]: 'ศูนย์ ข' }) }
		],
		zones: [
			zoneRow({ [H.zone_code]: 'A', [H.zone_name]: 'โซน A', [H.zone_capacity]: '10' }, 1, '2'),
			zoneRow({ [H.zone_code]: 'B', [H.zone_name]: 'โซน B', [H.zone_capacity]: '10' }, 2, '9')
		],
		foodDistributionPoints: [],
		hasFoodDistributionPointsSheet: false
	};

	it('joins zone rows to the right shelter by ลำดับที่', () => {
		const rows = validateWorkbook(wb, emptyLookups());
		expect(rows[0].shelter?.zones.map((z) => z.is_default)).toEqual([true]);
		expect(rows[1].shelter?.zones.map((z) => z.code)).toEqual(['A']);
	});

	it('falls back to position when ลำดับที่ is blank', () => {
		const rows = validateWorkbook(
			{
				shelters: [{ ref: '', line: 1, cells: baseRow() }],
				zones: [
					zoneRow({ [H.zone_code]: 'A', [H.zone_name]: 'โซน A', [H.zone_capacity]: '10' }, 1, '1')
				],
				foodDistributionPoints: [],
				hasFoodDistributionPointsSheet: false
			},
			emptyLookups()
		);
		expect(rows[0].shelter?.zones.map((z) => z.code)).toEqual(['A']);
	});

	it('reports zone rows whose ลำดับที่ matches no shelter', () => {
		expect(orphanZoneRows(wb).map((z) => z.line)).toEqual([2]);
	});

	it('flags a row that repeats an earlier row name, leaving the first row ok', () => {
		const rows = validateWorkbook(
			{
				shelters: [
					{ ref: '1', line: 1, cells: baseRow({ [H.name]: 'ศูนย์ ซ้ำ' }) },
					{ ref: '2', line: 2, cells: baseRow({ [H.name]: '  ศูนย์   ซ้ำ  ' }) }
				],
				zones: [],
				foodDistributionPoints: [],
				hasFoodDistributionPointsSheet: false
			},
			emptyLookups()
		);

		expect(rows[0].ok).toBe(true);
		expect(rows[0].shelter).toBeDefined();

		expect(rows[1].ok).toBe(false);
		expect(rows[1].shelter).toBeUndefined();
		const err = rows[1].errors.find((e) => e.column === H.name);
		expect(err?.message).toBe('ชื่อซ้ำกับแถวที่ 1 ในไฟล์เดียวกัน');
	});
});

describe('validateRow — text fields are taken verbatim', () => {
	// Leading zeros survive because the template stamps these columns as Text
	// (`isTextColumn`) — the validator itself never reformats them.
	it('keeps a phone number exactly as typed, leading zero and all', () => {
		for (const input of ['0800000000', '074-123456', '+66800000000', '1669']) {
			const r = validateRow(baseRow({ [H.contact_phone]: input }), 1, emptyLookups());
			expect(r.ok).toBe(true);
			expect(r.shelter?.contact?.phone).toBe(input);
		}
	});

	it('keeps key-personnel phones and postal codes verbatim', () => {
		const r = validateRow(
			baseRow({ [H.eoc_liaison_phone]: '074123456', [H.postal_code]: '90110' }),
			1,
			emptyLookups()
		);
		expect(r.shelter?.key_personnel?.eoc_liaison?.phone).toBe('074123456');
		expect(r.shelter?.postal_code).toBe('90110');
	});
});

describe('template column formats', () => {
	const kindOf = (header: string) =>
		SHEETS.flatMap((s) => s.columns).find((c) => c.header === header)?.kind;

	it('marks the columns Excel would mangle as Text', () => {
		// Phone numbers lose their leading zero, บ้านเลขที่ like "1/2" become dates.
		for (const header of [
			H.contact_phone,
			H.eoc_liaison_phone,
			H.medical_lead_phone,
			H.kitchen_lead_phone,
			H.postal_code,
			H.address_no,
			H.village_no,
			H.vhf_channel,
			H.zone_code
		]) {
			expect(isTextColumn(kindOf(header)!), header).toBe(true);
		}
	});

	it('leaves genuinely numeric columns numeric', () => {
		for (const header of [H.ref, H.capacity, H.area_m2, H.lat, H.lng, H.zone_capacity]) {
			expect(isTextColumn(kindOf(header)!), header).toBe(false);
		}
	});
});

describe('validateRow — pet conditions as boolean columns', () => {
	it('reassembles each category conditions array from its ใช่/ไม่ใช่ columns', () => {
		const r = validateRow(
			baseRow({
				[H.pet_policy]: 'conditional',
				[petHeader('caged_or_leashed')]: 'ใช่',
				[petHeader('vaccine_book')]: 'ใช่',
				[petHeader('owner_hygiene')]: 'ไม่ใช่',
				[petHeader('muzzle_and_leash')]: 'ใช่',
				[petHeader('owner_provides_feed')]: 'ใช่'
			}),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(true);
		const cats = r.shelter?.admission_policy?.pet_policy?.categories ?? [];
		expect(cats.map((c) => c.category)).toEqual(['small_general', 'large_dog', 'livestock']);
		expect(cats[0].conditions).toEqual(['caged_or_leashed', 'vaccine_book']);
		expect(cats[1].conditions).toEqual(['muzzle_and_leash']);
		expect(cats[2].conditions).toEqual(['owner_provides_feed']);
	});

	it('gives every condition its own column, one per category whitelist', () => {
		const headers = PET_CONDITION_COLUMNS.map((c) => c.header);
		expect(headers).toHaveLength(11);
		expect(new Set(headers).size).toBe(11);
		// Every condition column exists on the นโยบาย sheet as a boolean.
		const policySheet = SHEETS.find((s) => s.name === 'นโยบาย')!;
		for (const c of PET_CONDITION_COLUMNS) {
			expect(policySheet.columns.find((col) => col.header === c.header)?.kind, c.header).toBe(
				'boolean'
			);
		}
	});
});

describe('validateRow — every failure carries a column (no silent errors)', () => {
	it('reports a bad parking count on its own column', () => {
		const r = validateRow(
			baseRow({
				[H.parking_availability]: 'มีพื้นที่จอดรถ',
				[H.park_car]: '-5'
			}),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(false);
		expect(r.errors.length).toBeGreaterThan(0);
		expect(r.errors.map((e) => e.column)).toContain(H.park_car);
	});

	it('never returns a failed row with an empty error list', () => {
		const rows: RawRow[] = [
			baseRow({ [H.parking_availability]: 'มีพื้นที่จอดรถ', [H.park_boat]: 'abc' }),
			baseRow({ [H.sub_storage]: `คลังหน้าอาคาร:อาหารแห้ง:${'9'.repeat(400)}` }),
			baseRow({ [H.capacity]: '0' })
		];
		for (const raw of rows) {
			const r = validateRow(raw, 1, emptyLookups());
			if (!r.ok) expect(r.errors.length, JSON.stringify(raw)).toBeGreaterThan(0);
		}
	});
});

describe('column contract — headers are unique across sheets', () => {
	it('has no header text used by two different sheets', () => {
		const seen = new Map<string, string>();
		for (const sheet of SHEETS) {
			for (const col of sheet.columns) {
				// The join key is deliberately repeated on the 1:1 sheets.
				if (col.isRef) continue;
				const other = seen.get(col.header);
				expect(other, `"${col.header}" ใช้ซ้ำในชีต ${other} และ ${sheet.name}`).toBeUndefined();
				seen.set(col.header, sheet.name);
			}
		}
	});
});

describe('buildUpdatePayload — storage points already in the app (#1004 review W2)', () => {
	const fromFile = (cell: string) => {
		const r = validateRow(baseRow({ [H.sub_storage]: cell }), 1, emptyLookups());
		if (!r.shelter) throw new Error('fixture row should validate');
		return r.shelter;
	};
	const gym: SubStorageItem = {
		id: 'point-gym',
		name: 'โรงยิม',
		types: ['general'],
		area_m2: null,
		accepts_donations: true,
		lat: 7.01,
		lng: 100.41,
		location_note: 'ประตู 2'
	};

	it('keeps the id and the drop-off settings of a point of the same name', () => {
		const payload = buildUpdatePayload(fromFile('โรงยิม:อาหารแห้ง:40'), {
			common_areas: { sub_storage: [gym] }
		});
		expect(payload.common_areas.sub_storage).toEqual([
			{ ...gym, types: ['food_dry'], area_m2: 40 }
		]);
	});

	it('gives a point new to the app a new id and no drop-off settings', () => {
		const payload = buildUpdatePayload(fromFile('โรงยิม:ทั่วไป | ห้องพยาบาล:ยา'), {
			common_areas: { sub_storage: [gym] }
		});
		const [kept, added] = payload.common_areas.sub_storage ?? [];
		expect(kept.id).toBe('point-gym');
		expect(added).toMatchObject({ name: 'ห้องพยาบาล', accepts_donations: false, lat: null });
		expect(added.id).not.toBe('point-gym');
	});

	it('matches each stored point once, so two points of one name stay two', () => {
		const payload = buildUpdatePayload(fromFile('โรงยิม:ทั่วไป | โรงยิม:ทั่วไป'), {
			common_areas: { sub_storage: [gym] }
		});
		const ids = (payload.common_areas.sub_storage ?? []).map((p) => p.id);
		expect(ids[0]).toBe('point-gym');
		expect(ids[1]).not.toBe('point-gym');
	});

	it('drops a stored point the file no longer lists, as before', () => {
		const payload = buildUpdatePayload(fromFile('ห้องพยาบาล:ยา'), {
			common_areas: { sub_storage: [gym] }
		});
		expect(payload.common_areas.sub_storage?.map((p) => p.name)).toEqual(['ห้องพยาบาล']);
	});
});

describe('buildUpdatePayload — zones', () => {
	const noZoneRows = () => {
		const r = validateRow(baseRow(), 1, emptyLookups());
		if (!r.shelter) throw new Error('fixture row should validate');
		return r.shelter;
	};

	it('keeps the stored zones and capacity when the file has no zone rows', () => {
		const payload = buildUpdatePayload(noZoneRows(), {
			zones: [{ code: 'Z1', name: 'โรงยิม', capacity: 300 }]
		});
		expect('zones' in payload).toBe(false);
		expect('capacity' in payload).toBe(false);
	});

	it('writes the default zone when the stored shelter has none', () => {
		const payload = buildUpdatePayload(noZoneRows(), { zones: [] });
		expect(payload.zones?.map((z) => z.is_default)).toEqual([true]);
		expect(payload.capacity).toBe(IMPORT_DEFAULT_ZONE_CAPACITY);
	});

	it('replaces the stored zones when the file lists its own', () => {
		const r = validateRow(baseRow(), 1, emptyLookups(), [
			zoneRow({ [H.zone_code]: 'A', [H.zone_name]: 'โซน A', [H.zone_capacity]: '70' })
		]);
		if (!r.shelter) throw new Error('fixture row should validate');
		const payload = buildUpdatePayload(r.shelter, {
			zones: [{ code: 'Z1', name: 'โรงยิม', capacity: 300 }]
		});
		expect(payload.zones?.map((z) => z.code)).toEqual(['A']);
		expect(payload.capacity).toBe(70);
	});
});

describe('buildUpdatePayload — fields the workbook cannot express', () => {
	const rowPayload = () => {
		const r = validateRow(baseRow(), 1, emptyLookups());
		if (!r.shelter) throw new Error('fixture row should validate');
		return r.shelter;
	};

	it('drops municipality_zone so PATCH keeps the stored value', () => {
		const payload = buildUpdatePayload(rowPayload(), null);
		expect('municipality_zone' in payload).toBe(false);
	});

	it('sends community on update — the workbook column overwrites, blank clears (#1432)', () => {
		const r = validateRow({ ...baseRow(), [H.community]: ' ชุมชนคอหงส์ ' }, 1, emptyLookups());
		if (!r.shelter) throw new Error('fixture row should validate');
		expect(buildUpdatePayload(r.shelter, null)).toMatchObject({ community: 'ชุมชนคอหงส์' });
		const blank = validateRow(baseRow(), 1, emptyLookups());
		if (!blank.shelter) throw new Error('fixture row should validate');
		expect(buildUpdatePayload(blank.shelter, null)).toMatchObject({ community: null });
	});

	it('carries the stored supported_vulnerable_groups back into admission_policy', () => {
		const payload = buildUpdatePayload(rowPayload(), {
			admission_policy: { supported_vulnerable_groups: ['elderly', 'pregnant'] }
		});
		expect(payload.admission_policy.supported_vulnerable_groups).toEqual(['elderly', 'pregnant']);
		// the pet half still comes from the file
		expect(payload.admission_policy.pet_policy).toEqual({ policy: null, categories: [] });
	});

	it('keeps the stored site_kind when the cell was blank (CR-198 D-4)', () => {
		const blank = validateRow(baseRow(), 1, lookups());
		expect(blank.siteKindBlank).toBe(true);
		expect(blank.shelter?.site_kind).toBe('evacuation_center');
		const payload = buildUpdatePayload(blank.shelter!, null, { siteKindBlank: true });
		expect('site_kind' in payload).toBe(false);

		const filled = validateRow(baseRow({ [H.site_kind]: 'host_house' }), 1, lookups());
		expect(filled.siteKindBlank).toBeUndefined();
		expect(buildUpdatePayload(filled.shelter!, null).site_kind).toBe('host_house');
	});

	it('keeps every other field from the file', () => {
		const shelter = rowPayload();
		const payload = buildUpdatePayload(shelter, null);
		expect(payload.name).toBe(shelter.name);
		expect(payload.capacity).toBe(shelter.capacity);
		expect(payload.admission_policy.supported_vulnerable_groups).toEqual([]);
	});

	it('preserves operational flags and food points when an older workbook omits the new sheet', () => {
		const shelter = rowPayload();
		const existingPoints = [{ id: 'p-existing', name: 'จุดเดิม' }];
		const payload = buildUpdatePayload(shelter, {
			feature_flags: {
				allow_pets: true,
				allow_vehicles: true,
				allow_assets: false,
				public_donations_enabled: false,
				enable_medical_screening: true,
				accepts_pre_registration: true,
				kiosk_phone_check_in_enabled: false,
				kiosk_thaid_check_in_enabled: false,
				kiosk_walk_in_registration_enabled: false,
				public_visible: true,
				accepts_referrals: true
			},
			food_distribution_points: existingPoints
		});

		expect(payload.feature_flags).toEqual({
			allow_pets: true,
			allow_vehicles: true,
			allow_assets: false,
			public_donations_enabled: false,
			enable_medical_screening: true,
			accepts_pre_registration: true,
			kiosk_phone_check_in_enabled: false,
			kiosk_thaid_check_in_enabled: false,
			kiosk_walk_in_registration_enabled: false,
			public_visible: true,
			accepts_referrals: true
		});
		expect(payload.food_distribution_points).toEqual(existingPoints);
	});

	it('never sends parking_points, so an import cannot wipe the stored pins (#1352)', () => {
		const shelter = { ...rowPayload(), parking_points: [] };
		const payload = buildUpdatePayload(shelter, null);
		expect('parking_points' in payload).toBe(false);
	});

	it('never sends name_short / operating_org / delivery_note, so an import cannot wipe them', () => {
		expect(rowPayload()).not.toHaveProperty('name_short');
		const shelter = {
			...rowPayload(),
			name_short: 'รร.หาดใหญ่วิทยาลัย',
			operating_org: 'เทศบาลนครหาดใหญ่',
			delivery_note: null
		};
		const payload = buildUpdatePayload(shelter, null);
		expect('name_short' in payload).toBe(false);
		expect('operating_org' in payload).toBe(false);
		expect('delivery_note' in payload).toBe(false);
	});

	it('replaces food points only when the latest workbook explicitly supplies the sheet', () => {
		const shelter = rowPayload();
		const importedPoints = [{ id: 'p-imported', name: 'จุดใหม่' }];
		const payload = buildUpdatePayload(
			{ ...shelter, food_distribution_points: importedPoints },
			{ food_distribution_points: [{ id: 'p-existing', name: 'จุดเดิม' }] },
			{ foodDistributionPointsProvided: true }
		);

		expect(payload.food_distribution_points).toEqual(importedPoints);
	});
});

describe('validateRow — external shelter (CR-252)', () => {
	const ext = (over: Partial<RawRow> = {}): RawRow => ({
		[H.name]: 'ศูนย์ภายนอก',
		[H.is_external]: 'ใช่',
		...over
	});

	it('treats a blank or ไม่ใช่ column as a normal shelter (old files keep working)', () => {
		expect(validateRow(baseRow(), 1, emptyLookups()).shelter?.is_external).toBe(false);
		const no = validateRow(baseRow({ [H.is_external]: 'ไม่ใช่' }), 1, emptyLookups());
		expect(no.ok).toBe(true);
		expect(no.shelter?.is_external).toBe(false);
		expect(no.isExternal).toBe(false);
	});

	it('accepts an external row without capacity and sets status unknown', () => {
		const r = validateRow(ext({ [H.external_url]: 'https://example.org/x' }), 1, emptyLookups());
		expect(r.errors).toEqual([]);
		expect(r.ok).toBe(true);
		expect(r.isExternal).toBe(true);
		expect(r.shelter?.is_external).toBe(true);
		expect(r.shelter?.operation_status).toBe('unknown');
		expect(r.shelter?.external_url).toBe('https://example.org/x');
		expect(r.shelter?.capacity).toBeUndefined();
	});

	it('derives a normal row capacity from its zones instead of the capacity column', () => {
		const r = validateRow({ [H.name]: 'ศูนย์ปกติ' }, 1, emptyLookups());
		expect(r.ok).toBe(true);
		expect(r.shelter?.capacity).toBe(IMPORT_DEFAULT_ZONE_CAPACITY);
	});

	it('keeps the capacity column on an external row and adds no zone', () => {
		const r = validateRow(ext({ [H.capacity]: '80' }), 1, emptyLookups());
		expect(r.ok).toBe(true);
		expect(r.shelter?.capacity).toBe(80);
		expect(r.shelter?.zones).toEqual([]);
	});

	it('rejects a non-empty status cell on an external row', () => {
		const r = validateRow(
			ext({ [H.operation_status]: 'เปิดรับผู้อพยพ (Active)' }),
			1,
			emptyLookups()
		);
		expect(r.ok).toBe(false);
		expect(r.errors.map((e) => e.column)).toContain(H.operation_status);
	});

	it('rejects non-https links', () => {
		for (const url of ['http://example.org', 'javascript:alert(1)']) {
			const r = validateRow(ext({ [H.external_url]: url }), 1, emptyLookups());
			expect(r.ok).toBe(false);
			expect(r.errors.map((e) => e.column)).toContain(H.external_url);
		}
	});

	it('ignores a link on a normal row (no error, not stored)', () => {
		const r = validateRow(baseRow({ [H.external_url]: 'https://example.org' }), 1, emptyLookups());
		expect(r.errors.map((e) => e.column)).not.toContain(H.external_url);
		expect(r.shelter?.external_url ?? null).toBeNull();
	});

	it('rejects zone and food-point rows on an external shelter, with their line', () => {
		const zone: RawSheetRow = {
			ref: '1',
			line: 4,
			cells: { [H.zone_code]: 'A', [H.zone_name]: 'โซน A', [H.zone_capacity]: '10' }
		};
		const food: RawSheetRow = { ref: '1', line: 2, cells: { [H.food_point_name]: 'จุด 1' } };
		const r = validateRow(ext(), 1, emptyLookups(), [zone], [food]);
		expect(r.ok).toBe(false);
		expect(r.errors).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ column: H.zone_code, line: 4 }),
				expect.objectContaining({ column: H.food_point_name, line: 2 })
			])
		);
	});

	it.each([
		[H.toilets_male, '3'],
		[H.power_source, 'ไฟฟ้านครหลวง/ภูมิภาค (City Grid)'],
		[H.elevation_m, '12'],
		[H.pet_policy, 'ไม่อนุญาตให้นำสัตว์เลี้ยงเข้าศูนย์ (No Pets Allowed)']
	])('rejects data in the %s column of an external row', (header, value) => {
		const r = validateRow(ext({ [header]: value }), 1, emptyLookups());
		expect(r.ok).toBe(false);
		expect(r.errors.map((e) => e.column)).toContain(header);
	});
});
