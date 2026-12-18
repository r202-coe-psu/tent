import { z } from 'zod';
import { createShelterSchema, DEFAULT_SITE_KIND } from '$lib/features/shelters/server';
import {
	foodDistributionPointSchema,
	makeDefaultZone,
	petPolicySchema,
	sumOpenZoneCapacity,
	zoneSchema
} from '$lib/features/shelters';
import { ulid } from '$lib/db/ulid';
import {
	FIELD_SEPARATOR,
	EXTERNAL_FORBIDDEN_HEADERS,
	H,
	HEADER_TO_SHEET,
	MASTER_COLUMNS,
	PATH_TO_HEADER,
	SUB_STORAGE_TYPE_CHOICES,
	SUB_STORAGE_TYPE_LEGACY_LABELS,
	ZONE_PATH_TO_HEADER,
	AREA_TYPE_CHOICES,
	COMMUNICATION_COLUMNS,
	LUGGAGE_LIMITATION_CHOICES,
	LUGGAGE_RULE_CHOICES,
	OPERATION_STATUS_CHOICES,
	PARKING_AVAILABILITY_CHOICES,
	PARKING_RULE_CHOICES,
	PET_CONDITION_COLUMNS,
	PET_POLICY_CHOICES,
	POWER_SOURCE_CHOICES,
	PROJECT_LEVEL_CHOICES,
	WATER_SOURCE_CHOICES,
	FOOD_DISTRIBUTION_PATH_TO_HEADER,
	ZONE_STATUS_CHOICES,
	ZONE_TYPE_CHOICES
} from './columns';
import type { EnumChoice, MasterColumn } from './columns';
import type { PetCategory, SubStorageItem, VehicleType } from '$lib/features/shelters';
import { findInFileDuplicates } from './duplicates';

/**
 * Pure mapping + validation for one workbook entry → a shelter create payload
 * (CR-039, extended to full `shelterSchema` coverage). No I/O, no Svelte:
 * master-data lookups are injected so the whole module stays isomorphic and
 * unit-testable.
 *
 * The parser hands us one merged {@link RawRow} per shelter (the four 1:1
 * sheets flattened on `ลำดับที่`) plus that shelter's zone rows. `validateRow`
 * resolves enum/master-data labels to codes, coerces numbers and booleans,
 * assembles the nested sub-objects (facilities / common_areas / utilities /
 * risk / zones / the three policy blocks), applies the same gating the form
 * applies, then runs `createShelterSchema` as the final gate. Errors carry the
 * Thai column header + sheet name so the UI can point at the cell.
 */

/** A parsed spreadsheet row: header text → trimmed cell string. */
export type RawRow = Record<string, string>;

/** One physical sheet row, tagged with its join key and 1-based data-row number. */
export interface RawSheetRow {
	/** Value of the sheet's join-key column ('' when the user left it blank). */
	ref: string;
	/** 1-based data row number within its sheet (excludes the header row). */
	line: number;
	cells: RawRow;
}

/** What {@link parseShelterWorkbook} produces. */
export interface ParsedWorkbook {
	/** One entry per shelter — the 1:1 sheets already merged. */
	shelters: RawSheetRow[];
	/** Zone rows, still one entry per zone. */
	zones: RawSheetRow[];
	/** Food distribution point rows, still one entry per point. */
	foodDistributionPoints: RawSheetRow[];
	/** True when the uploaded workbook includes the current food-point sheet. */
	hasFoodDistributionPointsSheet: boolean;
}

export interface RowFieldError {
	column: string;
	message: string;
	/** Worksheet the column lives on — omitted when it is the main sheet. */
	sheet?: string;
	/** Row number within `sheet`, for the N:1 zone sheet. */
	line?: number;
}

export type RowStatus =
	'created' | 'updated' | 'skipped_duplicate' | 'validation_error' | 'server_error';

/** Shelter create payload — inferred from the shared schema (no duplicate type). */
export type ShelterInput = z.infer<typeof createShelterSchema>;

export interface RowValidation {
	/** 1-based data row number on the main sheet (excludes the header row). */
	row: number;
	name: string | null;
	ok: boolean;
	/** present when `ok` — the parsed, ready-to-POST payload. */
	shelter?: ShelterInput;
	errors: RowFieldError[];
	/** Whether the current workbook explicitly supplied food points for this row. */
	foodDistributionPointsProvided?: boolean;
	/** `ประเภทศูนย์` was left empty: a create takes the default, an update keeps the stored kind (CR-198 D-4). */
	siteKindBlank?: boolean;
	/** CR-252 FR-27: the row's `ศูนย์จากระบบภายนอก` = ใช่ (blank = ไม่ใช่). Set whenever the cell resolved. */
	isExternal?: boolean;
}

/** The stored shelter, as far as {@link buildUpdatePayload} needs to read it. */
export interface ExistingShelterPolicy {
	admission_policy?: { supported_vulnerable_groups?: string[] } | null;
	zones?: readonly unknown[] | null;
	food_distribution_points?: ShelterInput['food_distribution_points'];
	feature_flags?: ShelterInput['feature_flags'];
	common_areas?: { sub_storage?: readonly Partial<SubStorageItem>[] } | null;
}

/**
 * Storage points from the workbook, matched by name to the stored ones. A match keeps
 * its `id` (stock lots and donation bookings reference it) and the drop-off settings
 * staff made in the app (CR-205 — the workbook has no columns for them); its name,
 * types and area come from the file. Each stored point matches once, in order, so two
 * points of one name stay two. Names not stored yet get a new point as on create.
 */
function keepStoredStoragePoints(
	fromFile: readonly SubStorageItem[],
	stored: readonly Partial<SubStorageItem>[]
): SubStorageItem[] {
	const unmatched = [...stored];
	return fromFile.map((point) => {
		const at = unmatched.findIndex((old) => old.name?.trim() === point.name);
		if (at === -1) return point;
		const [old] = unmatched.splice(at, 1);
		return {
			...point,
			id: old.id || point.id,
			accepts_donations: old.accepts_donations ?? false,
			lat: old.lat ?? null,
			lng: old.lng ?? null,
			location_note: old.location_note ?? null
		};
	});
}

/**
 * PATCH body for a row that updates an existing shelter.
 *
 * The workbook has no columns for `municipality_zone` or
 * `admission_policy.supported_vulnerable_groups` (`APP_ONLY_FIELDS`) —
 * {@link validateRow} only fills them with null/`[]` to satisfy the create
 * schema. The endpoint shallow-merges, so sending them would erase what an
 * admin configured in the app: `municipality_zone` is dropped from the
 * body, and `admission_policy` (replaced wholesale, not merged) carries the
 * stored groups back so only its pet-policy half comes from the file.
 */
export function buildUpdatePayload(
	shelter: ShelterInput,
	existing: ExistingShelterPolicy | null,
	options: { foodDistributionPointsProvided?: boolean; siteKindBlank?: boolean } = {}
): Omit<ShelterInput, 'municipality_zone'> {
	const rest: Partial<ShelterInput> = { ...shelter };
	delete rest.municipality_zone;
	// Operational fields are deliberately not workbook-owned. Preserve them
	// from the stored document instead of replacing them with schema defaults.
	delete rest.feature_flags;
	if (options.foodDistributionPointsProvided !== true) delete rest.food_distribution_points;
	// #1352: the workbook has no parking sheet, so never send the schema default `[]`.
	delete rest.parking_points;
	// No workbook columns (APP_ONLY_FIELDS): never send them, so the stored values stay.
	delete rest.name_short;
	delete rest.operating_org;
	delete rest.delivery_note;
	if (options.siteKindBlank === true) delete rest.site_kind;
	if (isOnlyImportDefaultZone(shelter.zones) && (existing?.zones?.length ?? 0) > 0) {
		delete rest.zones;
		delete rest.capacity;
	}
	return {
		...(rest as Omit<ShelterInput, 'municipality_zone'>),
		...(existing?.feature_flags !== undefined ? { feature_flags: existing.feature_flags } : {}),
		...(options.foodDistributionPointsProvided === true
			? { food_distribution_points: shelter.food_distribution_points }
			: existing?.food_distribution_points !== undefined
				? { food_distribution_points: existing.food_distribution_points }
				: {}),
		...(shelter.common_areas?.sub_storage && existing?.common_areas?.sub_storage
			? {
					common_areas: {
						...shelter.common_areas,
						sub_storage: keepStoredStoragePoints(
							shelter.common_areas.sub_storage,
							existing.common_areas.sub_storage
						)
					}
				}
			: {}),
		admission_policy: {
			...shelter.admission_policy,
			supported_vulnerable_groups: existing?.admission_policy?.supported_vulnerable_groups ?? []
		}
	};
}

/** label → code map + the set of valid codes, for one master_data list. */
export interface MasterLookup {
	byLabel: Map<string, string>;
	/** `label_en` → code map, used as fallback for legacy `"<old label_th> (<label_en>)"` cells. */
	byLabelEn: Map<string, string>;
	codes: Set<string>;
	/** Codes in `codes` whose item is `inactive` — resolvable, but not freely assignable. */
	inactiveCodes: Set<string>;
	/** The list's active `is_default` item, used when the cell is left empty. */
	defaultCode: string | null;
}

export type Lookups = Record<MasterColumn, MasterLookup>;

/** Build a {@link MasterLookup} from a master_data items array. Pure. */
export function buildMasterLookup(
	items: readonly {
		code: string;
		label: string;
		label_en?: string;
		is_default?: boolean;
		status?: 'active' | 'inactive';
	}[]
): MasterLookup {
	const byLabel = new Map<string, string>();
	const byLabelEn = new Map<string, string>();
	const codes = new Set<string>();
	const inactiveCodes = new Set<string>();
	let defaultCode: string | null = null;
	for (const it of items) {
		codes.add(it.code);
		if (it.status === 'inactive') inactiveCodes.add(it.code);
		else if (it.is_default) defaultCode = it.code;
	}
	for (const it of items) {
		const inactive = inactiveCodes.has(it.code);
		// Workbooks from the CR-067 template carry "label_th (label_en)", e.g. "ศูนย์พักพิง (Evacuation Center)".
		const combined = it.label_en?.trim() ? `${it.label.trim()} (${it.label_en.trim()})` : undefined;
		for (const label of [it.label, it.label_en, combined]) {
			const key = label?.trim();
			if (!key) continue;
			// An active item keeps a label it shares with an inactive one, whatever the list order.
			const holder = byLabel.get(key);
			if (inactive && holder !== undefined && !inactiveCodes.has(holder)) continue;
			byLabel.set(key, it.code);
		}
		const enKey = it.label_en?.trim();
		if (enKey) {
			const holder = byLabelEn.get(enKey);
			if (!(inactive && holder !== undefined && !inactiveCodes.has(holder))) {
				byLabelEn.set(enKey, it.code);
			}
		}
	}
	return { byLabel, byLabelEn, codes, inactiveCodes, defaultCode };
}

function emptyLookup(): MasterLookup {
	return {
		byLabel: new Map(),
		byLabelEn: new Map(),
		codes: new Set(),
		inactiveCodes: new Set(),
		defaultCode: null
	};
}

/** An empty lookup set — for tests / when master data is unavailable. */
export function emptyLookups(): Lookups {
	return Object.fromEntries(MASTER_COLUMNS.map((t) => [t, emptyLookup()])) as Lookups;
}

// ===== cell readers =====

function cell(raw: RawRow, header: string): string {
	return (raw[header] ?? '').trim();
}

/** '' → null, else the trimmed string. */
function strOrNull(v: string): string | null {
	return v === '' ? null : v;
}

/** '' → undefined (so a nullish numeric field stays unset instead of coercing to 0). */
function numOrUndef(v: string): string | undefined {
	return v === '' ? undefined : v;
}

/** Split a multi-value cell. Not comma-separated — Thai labels contain commas. */
function splitMulti(v: string): string[] {
	return v
		.split(/[|\r\n]+/)
		.map((s) => s.trim())
		.filter((s) => s !== '');
}

/** The Thai part before " (" — so "กำลังเตรียมการ (Preparing)" also matches "กำลังเตรียมการ". */
function labelBase(label: string): string {
	const i = label.indexOf(' (');
	return (i === -1 ? label : label.slice(0, i)).trim();
}

function matchChoice<T extends string>(
	value: string,
	choices: readonly EnumChoice<T>[]
): EnumChoice<T> | undefined {
	return choices.find(
		(c) => c.value === value || c.label === value || labelBase(c.label) === value
	);
}

/** Options list for an error message — labels, shortened so the toast stays readable. */
function optionList(choices: readonly EnumChoice[]): string {
	return choices.map((c) => labelBase(c.label)).join(', ');
}

// ===== error collector =====

interface ErrorSink {
	push(column: string, message: string, line?: number): void;
	readonly errors: RowFieldError[];
}

function createSink(): ErrorSink {
	const errors: RowFieldError[] = [];
	const seen = new Set<string>();
	return {
		errors,
		push(column, message, line) {
			const key = `${column}#${line ?? ''}`;
			if (seen.has(key)) return;
			seen.add(key);
			const sheet = HEADER_TO_SHEET[column];
			errors.push({
				column,
				message,
				...(sheet ? { sheet } : {}),
				...(line === undefined ? {} : { line })
			});
		}
	};
}

// ===== resolvers =====

function resolveEnum<T extends string>(
	raw: RawRow,
	header: string,
	choices: readonly EnumChoice<T>[],
	sink: ErrorSink
): T | undefined {
	const value = cell(raw, header);
	if (value === '') return undefined;
	const match = matchChoice(value, choices);
	if (match) return match.value;
	sink.push(header, `ค่าต้องเป็นหนึ่งใน: ${optionList(choices)}`);
	return undefined;
}

function resolveMultiEnum<T extends string>(
	raw: RawRow,
	header: string,
	choices: readonly EnumChoice<T>[],
	sink: ErrorSink
): T[] {
	const out: T[] = [];
	for (const part of splitMulti(cell(raw, header))) {
		const match = matchChoice(part, choices);
		if (!match) {
			sink.push(header, `ไม่รู้จักค่า "${part}" — ต้องเป็นหนึ่งใน: ${optionList(choices)}`);
			continue;
		}
		if (!out.includes(match.value)) out.push(match.value);
	}
	return out;
}

function resolveMaster(
	raw: RawRow,
	header: string,
	lookup: MasterLookup,
	sink: ErrorSink
): string | null {
	const value = cell(raw, header);
	if (value === '') return null;
	if (lookup.codes.has(value)) return value;
	const code = lookup.byLabel.get(value);
	if (code) return code;
	const parenEn = /^.+\s\(([^()]+)\)$/.exec(value)?.[1]?.trim();
	const codeByEn = parenEn ? lookup.byLabelEn.get(parenEn) : undefined;
	if (codeByEn) return codeByEn;
	sink.push(header, `ไม่พบ "${value}" ในรายการ${header}`);
	return null;
}

const TRUE_WORDS = new Set(['ใช่', 'มี', 'true', 'yes', 'y', '1', '✓']);
const FALSE_WORDS = new Set(['ไม่ใช่', 'ไม่มี', 'false', 'no', 'n', '0', '-']);

function resolveBoolean(raw: RawRow, header: string, sink: ErrorSink): boolean | null {
	const value = cell(raw, header);
	if (value === '') return null;
	const key = value.toLowerCase();
	if (TRUE_WORDS.has(key)) return true;
	if (FALSE_WORDS.has(key)) return false;
	sink.push(header, 'ค่าต้องเป็น "ใช่" หรือ "ไม่ใช่"');
	return null;
}

/** Plain integer parse for the few fields whose schema has no `z.coerce`. */
function resolveInt(raw: RawRow, header: string, sink: ErrorSink): number | null {
	const value = cell(raw, header);
	if (value === '') return null;
	const n = Number(value);
	if (!Number.isInteger(n) || n < 0) {
		sink.push(header, 'ค่าต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป');
		return null;
	}
	return n;
}

/** `ชื่อ:ประเภท:ตร.ม.` items separated by `|` → sub_storage entries. */
function resolveSubStorage(raw: RawRow, sink: ErrorSink) {
	// CR-199: schema takes `types[]` — import format stays
	// single-type-per-cell (no requirement yet to express multiple types per row in the
	// workbook).
	const out: SubStorageItem[] = [];
	for (const item of splitMulti(cell(raw, H.sub_storage))) {
		const [rawName = '', rawType = '', rawArea = ''] = item
			.split(FIELD_SEPARATOR)
			.map((s) => s.trim());
		if (rawName === '') {
			sink.push(H.sub_storage, `รายการ "${item}" ไม่มีชื่อคลัง`);
			continue;
		}
		const type =
			rawType === ''
				? 'general'
				: (matchChoice(rawType, SUB_STORAGE_TYPE_CHOICES)?.value ??
					SUB_STORAGE_TYPE_LEGACY_LABELS.get(rawType));
		if (!type) {
			sink.push(
				H.sub_storage,
				`ประเภทคลัง "${rawType}" ไม่ถูกต้อง — ต้องเป็นหนึ่งใน: ${optionList(SUB_STORAGE_TYPE_CHOICES)}`
			);
			continue;
		}
		let area: number | null = null;
		if (rawArea !== '') {
			const n = Number(rawArea);
			if (!Number.isFinite(n) || n < 0) {
				sink.push(H.sub_storage, `พื้นที่ของ "${rawName}" ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
				continue;
			}
			area = n;
		}
		// Stock ledger lots reference storage points by id (shelter schema_v 7).
		// CR-205 FR-DP-10: imported points never accept donations; staff pin them in the form.
		out.push({
			id: ulid(),
			name: rawName,
			types: [type],
			area_m2: area,
			accepts_donations: false,
			lat: null,
			lng: null,
			location_note: null
		});
	}
	return out;
}

// ===== zones (N:1 sheet) =====

export const IMPORT_DEFAULT_ZONE_CAPACITY = 10;

function importDefaultZone(): ParsedZone {
	return { ...makeDefaultZone(), capacity: IMPORT_DEFAULT_ZONE_CAPACITY };
}

function isOnlyImportDefaultZone(zones: readonly { is_default?: boolean | null }[] | undefined) {
	return (zones?.length ?? 0) > 0 && zones!.every((zone) => zone.is_default === true);
}

type ParsedZone = z.infer<typeof zoneSchema>;

function buildZones(zoneRows: readonly RawSheetRow[], sink: ErrorSink): ParsedZone[] {
	const zones: ParsedZone[] = [];
	const seenCodes = new Set<string>();

	for (const { cells, line } of zoneRows) {
		const type = resolveEnumOnSheet(cells, H.zone_type, ZONE_TYPE_CHOICES, sink, line);
		const status = resolveEnumOnSheet(cells, H.zone_status, ZONE_STATUS_CHOICES, sink, line);

		const parsed = zoneSchema.safeParse({
			code: cell(cells, H.zone_code),
			name: cell(cells, H.zone_name),
			capacity: numOrUndef(cell(cells, H.zone_capacity)),
			type: type ?? 'general',
			status: status ?? 'active',
			area_m2: numOrUndef(cell(cells, H.zone_area_m2)),
			specifics: strOrNull(cell(cells, H.zone_specifics))
		});

		if (!parsed.success) {
			for (const issue of parsed.error.issues) {
				const header = ZONE_PATH_TO_HEADER[issue.path.join('.')] ?? H.zone_code;
				const message =
					header === H.zone_capacity && cell(cells, H.zone_capacity) === ''
						? 'ต้องระบุความจุของโซน (คน)'
						: issue.message;
				sink.push(header, message, line);
			}
			continue;
		}

		if (seenCodes.has(parsed.data.code)) {
			sink.push(H.zone_code, `รหัสโซน "${parsed.data.code}" ซ้ำภายในศูนย์เดียวกัน`, line);
			continue;
		}
		seenCodes.add(parsed.data.code);
		zones.push(parsed.data);
	}
	return zones;
}

type ParsedFoodDistributionPoint = z.infer<typeof foodDistributionPointSchema>;

function buildFoodDistributionPoints(
	pointRows: readonly RawSheetRow[],
	sink: ErrorSink
): ParsedFoodDistributionPoint[] {
	const points: ParsedFoodDistributionPoint[] = [];
	for (const { cells, line } of pointRows) {
		const parsed = foodDistributionPointSchema.safeParse({
			// IDs are optional in the workbook for usability; the persisted schema
			// still gets the same ULID shape used by the form.
			id: cell(cells, H.food_point_id) || ulid(),
			name: cell(cells, H.food_point_name),
			note: strOrNull(cell(cells, H.food_point_note)),
			lat: numOrUndef(cell(cells, H.food_point_lat)),
			lng: numOrUndef(cell(cells, H.food_point_lng))
		});

		if (!parsed.success) {
			for (const issue of parsed.error.issues) {
				const header = FOOD_DISTRIBUTION_PATH_TO_HEADER[issue.path.join('.')] ?? H.food_point_name;
				sink.push(header, issue.message, line);
			}
			continue;
		}
		points.push(parsed.data);
	}
	return points;
}

/** {@link resolveEnum} but tagging the error with a zone-sheet row number. */
function resolveEnumOnSheet<T extends string>(
	raw: RawRow,
	header: string,
	choices: readonly EnumChoice<T>[],
	sink: ErrorSink,
	line: number
): T | undefined {
	const value = cell(raw, header);
	if (value === '') return undefined;
	const match = matchChoice(value, choices);
	if (match) return match.value;
	sink.push(header, `ค่าต้องเป็นหนึ่งใน: ${optionList(choices)}`, line);
	return undefined;
}

// ===== pet policy (flattened across fixed columns) =====

/**
 * One `admission_policy.pet_policy.categories[]` entry, before Zod validates it —
 * taken from the shared schema so the shapes cannot drift.
 */
type PetCategoryInput = NonNullable<z.input<typeof petPolicySchema>['categories']>[number];

/** Fallback column for a Zod issue on `categories[i]` — one per category. */
const PET_CATEGORY_HEADER: Record<PetCategory, string> = {
	small_general: H.pet_small_other,
	large_dog: H.pet_large_other,
	livestock: H.pet_livestock_capacity
};

/** Vehicle-count columns, in the order `supported_vehicles[]` is assembled. */
const PARKING_VEHICLE_COLUMNS: readonly (readonly [string, VehicleType])[] = [
	[H.park_motorcycle, 'motorcycle'],
	[H.park_car, 'car'],
	[H.park_truck, 'truck'],
	[H.park_boat, 'boat']
];

function buildPetCategories(raw: RawRow, sink: ErrorSink): PetCategoryInput[] {
	const categories: PetCategoryInput[] = [];

	/**
	 * One ใช่/ไม่ใช่ column per condition, reassembled per category.
	 *
	 * The schema types `conditions` per category (discriminated union), while
	 * `PET_CONDITION_COLUMNS` carries the flat `PetCondition` union. The filter
	 * on `c.category` is exactly the pairing `petCategoryConditions` defines, so
	 * the narrowing is cast here rather than re-encoded.
	 */
	const conditionsOf = <C extends PetCategory>(category: C) =>
		PET_CONDITION_COLUMNS.filter(
			(c) => c.category === category && resolveBoolean(raw, c.header, sink) === true
		).map((c) => c.value) as NonNullable<Extract<PetCategoryInput, { category: C }>['conditions']>;

	const small = conditionsOf('small_general');
	const smallOther = strOrNull(cell(raw, H.pet_small_other));
	if (small.length > 0 || smallOther)
		categories.push({ category: 'small_general', conditions: small, other: smallOther });

	const large = conditionsOf('large_dog');
	const largeOther = strOrNull(cell(raw, H.pet_large_other));
	if (large.length > 0 || largeOther)
		categories.push({ category: 'large_dog', conditions: large, other: largeOther });

	const live = conditionsOf('livestock');
	const liveOther = strOrNull(cell(raw, H.pet_livestock_other));
	const liveCapacity = resolveInt(raw, H.pet_livestock_capacity, sink);
	const liveLocation = strOrNull(cell(raw, H.pet_livestock_location));
	if (live.length > 0 || liveOther || liveCapacity !== null || liveLocation)
		categories.push({
			category: 'livestock',
			conditions: live,
			other: liveOther,
			max_capacity: liveCapacity,
			location: liveLocation
		});

	return categories;
}

/**
 * Column for a Zod issue inside an array this validator assembled — matched by
 * the longest registered prefix, so `…supported_vehicles.1.max_capacity` lands
 * on the column that supplied entry 1.
 */
function assembledHeader(path: string, assembled: ReadonlyMap<string, string>): string | undefined {
	let best: string | undefined;
	let bestLength = -1;
	for (const [prefix, header] of assembled) {
		if ((path === prefix || path.startsWith(`${prefix}.`)) && prefix.length > bestLength) {
			best = header;
			bestLength = prefix.length;
		}
	}
	return best;
}

// ===== main entry point =====

/**
 * Validate + map a single shelter entry.
 *
 * @param raw   merged cells from the four 1:1 sheets
 * @param row   1-based data row number on the main sheet
 * @param zoneRows this shelter's rows from the `โซน` sheet
 */
export function validateRow(
	raw: RawRow,
	row: number,
	lookups: Lookups,
	zoneRows: readonly RawSheetRow[] = [],
	foodPointRows: readonly RawSheetRow[] = [],
	foodDistributionPointsProvided = foodPointRows.length > 0
): RowValidation {
	const sink = createSink();
	const nameCell = cell(raw, H.name);
	const name = nameCell === '' ? null : nameCell;

	// -- sheet 1: identity, address, people --
	const isExternal = resolveBoolean(raw, H.is_external, sink) === true;
	const statusCell = resolveEnum(raw, H.operation_status, OPERATION_STATUS_CHOICES, sink);
	// CR-252 FR-29: an external row has no status of its own — the cell must be empty, the system sets `unknown`.
	if (isExternal && cell(raw, H.operation_status) !== '') {
		sink.push(H.operation_status, 'ศูนย์จากระบบภายนอกต้องเว้นสถานะว่าง (ระบบใส่ "ไม่ทราบสถานะ")');
	}
	const status = isExternal ? 'unknown' : statusCell;
	const externalUrlCell = cell(raw, H.external_url);
	// CR-252 FR-30: an external shelter carries basic info only — no zones, food points,
	// facilities, utilities, risk or policy data.
	if (isExternal) {
		const externalOnly = 'ศูนย์จากระบบภายนอกห้ามมีข้อมูลในส่วนนี้';
		for (const header of EXTERNAL_FORBIDDEN_HEADERS) {
			if (cell(raw, header) !== '') sink.push(header, externalOnly);
		}
		for (const { line } of zoneRows) sink.push(H.zone_code, externalOnly, line);
		for (const { line } of foodPointRows) sink.push(H.food_point_name, externalOnly, line);
	}
	// CR-183 FR-23: closing goes through the staff PATCH so `closed_at` has one writer.
	if (status === 'closed') {
		sink.push(
			H.operation_status,
			'นำเข้าศูนย์สถานะ "ปิดศูนย์" ไม่ได้ — ปิดศูนย์จากหน้าจัดการศูนย์'
		);
	}
	const siteKindBlank = cell(raw, H.site_kind) === '';
	const siteKind =
		resolveMaster(raw, H.site_kind, lookups.site_kind, sink) ??
		lookups.site_kind.defaultCode ??
		DEFAULT_SITE_KIND;
	const level = resolveEnum(raw, H.project_level, PROJECT_LEVEL_CHOICES, sink);
	const areaType = resolveEnum(raw, H.area_type, AREA_TYPE_CHOICES, sink);
	const shelterType = resolveMaster(raw, H.shelter_type, lookups.shelter_type, sink);

	// -- sheet 2: facilities + common areas --
	const carToiletAccessible = resolveBoolean(raw, H.car_toilet_accessible, sink);
	const subStorage = resolveSubStorage(raw, sink);

	// -- sheet 3: utilities + risk --
	// One ใช่/ไม่ใช่ column per channel, reassembled into the schema's array.
	const communications = COMMUNICATION_COLUMNS.filter(
		({ header }) => resolveBoolean(raw, header, sink) === true
	).map(({ value }) => value);

	// -- sheet 4: policies --
	const petPolicy = resolveEnum(raw, H.pet_policy, PET_POLICY_CHOICES, sink);
	const luggageLimitation = resolveEnum(
		raw,
		H.luggage_limitation,
		LUGGAGE_LIMITATION_CHOICES,
		sink
	);
	const luggageRules = resolveMultiEnum(raw, H.luggage_rules, LUGGAGE_RULE_CHOICES, sink);
	const parkingAvailability = resolveEnum(
		raw,
		H.parking_availability,
		PARKING_AVAILABILITY_CHOICES,
		sink
	);
	const parkingRules = resolveMultiEnum(raw, H.parking_rules, PARKING_RULE_CHOICES, sink);

	// Gated fields — mirror what the form clears, so an import can't persist a
	// combination the UI would never produce (FR-23-6/26/30, D-A5).
	const parkingEntries =
		parkingAvailability === 'available'
			? PARKING_VEHICLE_COLUMNS.map(([header, type]) => ({
					header,
					type,
					max_capacity: numOrUndef(cell(raw, header))
				})).filter((v) => v.max_capacity !== undefined)
			: [];
	const supportedVehicles = parkingEntries.map(({ type, max_capacity }) => ({
		type,
		max_capacity
	}));

	const petCategories = petPolicy === 'conditional' ? buildPetCategories(raw, sink) : [];

	const parsedZones = buildZones(zoneRows, sink);
	const zones = !isExternal && zoneRows.length === 0 ? [importDefaultZone()] : parsedZones;
	const foodDistributionPoints = buildFoodDistributionPoints(foodPointRows, sink);

	const capacityCell = cell(raw, H.capacity);

	const input = {
		name: nameCell,
		site_kind: siteKind,
		operation_status: status,
		is_external: isExternal,
		external_url: isExternal ? strOrNull(externalUrlCell) : null,
		shelter_type: shelterType,
		project_level: level ?? null,
		area_type: areaType ?? null,
		// Configured per shelter in the app, never in the workbook (APP_ONLY_FIELDS).
		municipality_zone: null,
		address_no: strOrNull(cell(raw, H.address_no)),
		village_no: strOrNull(cell(raw, H.village_no)),
		community: strOrNull(cell(raw, H.community)),
		province: strOrNull(cell(raw, H.province)),
		district: strOrNull(cell(raw, H.district)),
		subdistrict: strOrNull(cell(raw, H.subdistrict)),
		postal_code: strOrNull(cell(raw, H.postal_code)),
		location: {
			address: strOrNull(cell(raw, H.address)),
			lat: numOrUndef(cell(raw, H.lat)),
			lng: numOrUndef(cell(raw, H.lng))
		},
		contact: {
			name: strOrNull(cell(raw, H.contact_name)),
			phone: strOrNull(cell(raw, H.contact_phone))
		},
		key_personnel: {
			eoc_liaison: {
				name: strOrNull(cell(raw, H.eoc_liaison_name)),
				phone: strOrNull(cell(raw, H.eoc_liaison_phone))
			},
			medical_lead: {
				name: strOrNull(cell(raw, H.medical_lead_name)),
				phone: strOrNull(cell(raw, H.medical_lead_phone))
			},
			kitchen_lead: {
				name: strOrNull(cell(raw, H.kitchen_lead_name)),
				phone: strOrNull(cell(raw, H.kitchen_lead_phone))
			}
		},
		capacity: isExternal ? numOrUndef(capacityCell) : sumOpenZoneCapacity(zones),
		area_m2: numOrUndef(cell(raw, H.area_m2)),
		facilities: {
			toilets_male: numOrUndef(cell(raw, H.toilets_male)),
			toilets_female: numOrUndef(cell(raw, H.toilets_female)),
			toilets_accessible: numOrUndef(cell(raw, H.toilets_accessible)),
			showers: numOrUndef(cell(raw, H.showers)),
			water_points: numOrUndef(cell(raw, H.water_points)),
			handwashing_stations: numOrUndef(cell(raw, H.handwashing_stations)),
			car_toilet_accessible: carToiletAccessible,
			car_toilet_supported:
				carToiletAccessible === true ? numOrUndef(cell(raw, H.car_toilet_supported)) : null
		},
		common_areas: {
			central_kitchen: resolveBoolean(raw, H.central_kitchen, sink),
			helipad: resolveBoolean(raw, H.helipad, sink),
			isolation_room: resolveBoolean(raw, H.isolation_room, sink),
			women_child_friendly_space: resolveBoolean(raw, H.women_child_friendly_space, sink),
			parking_capacity: numOrUndef(cell(raw, H.parking_capacity)),
			logistics_area_m2: numOrUndef(cell(raw, H.logistics_area_m2)),
			sub_storage: subStorage
		},
		utilities: {
			power_source: resolveEnum(raw, H.power_source, POWER_SOURCE_CHOICES, sink) ?? null,
			water_source: resolveEnum(raw, H.water_source, WATER_SOURCE_CHOICES, sink) ?? null,
			communications,
			vhf_channel: strOrNull(cell(raw, H.vhf_channel))
		},
		risk: {
			elevation_m: numOrUndef(cell(raw, H.elevation_m)),
			entrance_description: strOrNull(cell(raw, H.entrance_description)),
			constraints: strOrNull(cell(raw, H.constraints)),
			secondary_muster_point: strOrNull(cell(raw, H.secondary_muster_point))
		},
		zones,
		food_distribution_points: foodDistributionPoints,
		admission_policy: {
			supported_vulnerable_groups: [],
			pet_policy: { policy: petPolicy ?? null, categories: petCategories }
		},
		luggage_policy: {
			limitation: luggageLimitation ?? null,
			max_per_family:
				luggageLimitation === 'limited' ? numOrUndef(cell(raw, H.luggage_max_per_family)) : null,
			rules: luggageRules,
			rules_other: strOrNull(cell(raw, H.luggage_rules_other))
		},
		parking_policy: {
			availability: parkingAvailability ?? null,
			supported_vehicles: supportedVehicles,
			rules: parkingRules,
			rules_other: strOrNull(cell(raw, H.parking_rules_other))
		}
		// Typo-guard: the schema's own input type, so a misspelled field name is a
		// compile error instead of a silently ignored cell.
	} satisfies z.input<typeof createShelterSchema>;

	// Arrays this validator assembles by hand have no `ColumnDef.path`, so their
	// Zod issues would map to nothing. Point each assembled index back at the
	// column that fed it — see {@link assembledHeader}.
	const assembled = new Map<string, string>([['common_areas.sub_storage', H.sub_storage]]);
	parkingEntries.forEach(({ header }, i) =>
		assembled.set(`parking_policy.supported_vehicles.${i}`, header)
	);
	petCategories.forEach((c, i) =>
		assembled.set(`admission_policy.pet_policy.categories.${i}`, PET_CATEGORY_HEADER[c.category])
	);

	const parsed = createShelterSchema.safeParse(input);
	if (!parsed.success) {
		for (const issue of parsed.error.issues) {
			const path = issue.path.join('.');
			// Zone issues are already reported per zone-sheet row above.
			if (path.startsWith('zones')) continue;
			// Never drop an issue: a row that fails with an empty error list shows up
			// in the preview as "ผิดพลาด" with no reason, and the user cannot fix it.
			const header = PATH_TO_HEADER[path] ?? assembledHeader(path, assembled);
			if (!header) {
				sink.push(path, issue.message);
				continue;
			}
			if (header === H.capacity && !isExternal) {
				if (parsedZones.length < zoneRows.length) continue;
				sink.push(
					H.zone_capacity,
					'ความจุศูนย์คำนวณจากผลรวมความจุโซนที่เปิด — ต้องมีโซนที่เปิดและมีความจุรวมมากกว่า 0'
				);
				continue;
			}
			sink.push(header, issue.message);
		}
	}

	if (sink.errors.length === 0 && parsed.success) {
		return {
			row,
			name,
			ok: true,
			shelter: parsed.data,
			errors: [],
			foodDistributionPointsProvided,
			isExternal,
			...(siteKindBlank ? { siteKindBlank } : {})
		};
	}
	return { row, name, ok: false, errors: sink.errors, foodDistributionPointsProvided, isExternal };
}

/** Group zone rows by their `รหัสศูนย์พักพิง` value. */
function groupZonesByRef(zones: readonly RawSheetRow[]): Map<string, RawSheetRow[]> {
	const byRef = new Map<string, RawSheetRow[]>();
	for (const z of zones) {
		const list = byRef.get(z.ref);
		if (list) list.push(z);
		else byRef.set(z.ref, [z]);
	}
	return byRef;
}

/**
 * Validate a whole parsed workbook. Shelter rows keep their sheet order; each
 * one picks up the zone rows whose `รหัสศูนย์พักพิง` matches its `ลำดับที่`. A
 * shelter row with a blank `ลำดับที่` falls back to its position, so a
 * single-sheet file still works.
 */
export function validateWorkbook(wb: ParsedWorkbook, lookups: Lookups): RowValidation[] {
	const byRef = groupZonesByRef(wb.zones);
	const byFoodDistributionRef = groupZonesByRef(wb.foodDistributionPoints ?? []);
	const rows = wb.shelters.map((s, i) => {
		const ref = s.ref === '' ? String(i + 1) : s.ref;
		return validateRow(
			s.cells,
			i + 1,
			lookups,
			byRef.get(ref) ?? [],
			byFoodDistributionRef.get(ref) ?? [],
			wb.hasFoodDistributionPointsSheet === true
		);
	});

	const inFileDuplicates = findInFileDuplicates(rows);
	if (inFileDuplicates.size === 0) return rows;

	return rows.map((r) => {
		const firstRow = inFileDuplicates.get(r.row);
		if (firstRow === undefined) return r;
		const sheet = HEADER_TO_SHEET[H.name];
		return {
			...r,
			ok: false,
			shelter: undefined,
			errors: [
				...r.errors,
				{
					column: H.name,
					message: `ชื่อซ้ำกับแถวที่ ${firstRow} ในไฟล์เดียวกัน`,
					...(sheet ? { sheet } : {})
				}
			]
		};
	});
}

/**
 * Zone-sheet rows whose `รหัสศูนย์พักพิง` matches no shelter — surfaced as a warning
 * so a typo in the join key doesn't silently drop zones.
 */
export function orphanZoneRows(wb: ParsedWorkbook): RawSheetRow[] {
	const refs = new Set(wb.shelters.map((s, i) => (s.ref === '' ? String(i + 1) : s.ref)));
	return wb.zones.filter((z) => !refs.has(z.ref));
}

/** Food-point rows whose `รหัสศูนย์พักพิง` matches no shelter. */
export function orphanFoodDistributionRows(wb: ParsedWorkbook): RawSheetRow[] {
	const refs = new Set(wb.shelters.map((s, i) => (s.ref === '' ? String(i + 1) : s.ref)));
	return (wb.foodDistributionPoints ?? []).filter((point) => !refs.has(point.ref));
}

/** Validate shelter rows without zone data — kept for callers with a flat row list. */
export function validateRows(rows: readonly RawRow[], lookups: Lookups): RowValidation[] {
	return rows.map((raw, i) => validateRow(raw, i + 1, lookups));
}
