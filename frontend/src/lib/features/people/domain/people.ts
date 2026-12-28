import { z } from 'zod';
import {
	type AuthorContext,
	type BaseDoc,
	type Timestamp,
	makeDoc,
	now,
	isThaiMobilePhone,
	normalizeThaiPhone,
	phoneSchema,
	registeredViaSchema
} from '$lib/db/model';
import { ulid } from '$lib/db/ulid';
import { isValidThaiNationalId } from '$lib/utils/thai-id';
import { ConflictError } from '$lib/utils/errors';
import type { LanguageCode } from '$lib/utils/language';
// Deep import on purpose: the `$lib/features/shared` barrel re-exports `.svelte` files, which
// plain `tsx` cannot load — and `scripts/migrate-closed-shelter-checkout.ts` imports this domain.
import { buildAuditEntry, type AuditEntry } from '$lib/features/shared/domain/audit';
import {
	EVACUEE_SCHEMA_V,
	type EvacueeConsent,
	type MemberConsentWrite
} from '$lib/features/consent/server';

/**
 * People domain — the registration baseline (FR-4..13).
 *
 * Pure: no PouchDB. Doc interfaces are the persisted shape (envelope +
 * type-specific fields, docs/data/schema.md §1); input schemas are what the UI
 * captures; factories stamp the envelope and apply spec defaults.
 *
 * `movement` and `screening` are append-only — never update or delete an
 * existing one (schema.md §7 rule 2).
 */

// ---------------------------------------------------------------- enums
export const cardTypeSchema = z.enum([
	'national_id',
	'passport',
	'pink_card',
	'other',
	'anonymous'
]);
export type CardType = z.infer<typeof cardTypeSchema>;

/**
 * Max length for `person_id.number` by card type (UI `maxlength` + Zod).
 * Matches household pre-register forms: Thai national ID 13 digits, passport 9 chars;
 * pink_card / other / anonymous have no fixed max (Anonymous ID is system-minted).
 */
export const CARD_NUMBER_MAX_LENGTH: Readonly<Record<CardType, number | undefined>> = {
	national_id: 13,
	passport: 9,
	pink_card: undefined,
	other: undefined,
	anonymous: undefined
};

const ANON_ID_RE = /^ANON-[0-9A-HJKMNP-TV-Z]{26}$/i;

/** Mint a unique Anonymous ID handle (`ANON-{ulid}`). */
export function mintAnonymousId(): string {
	return `ANON-${ulid()}`;
}

/** True when `value` is a syntactically valid Anonymous ID. */
export function isAnonymousId(value: string): boolean {
	return ANON_ID_RE.test(value);
}

export function cardNumberMaxLength(cardType: CardType): number | undefined {
	return CARD_NUMBER_MAX_LENGTH[cardType];
}

/** Length used for max checks: digits-only for national_id, raw otherwise. */
export function cardNumberEffectiveLength(cardType: CardType, number: string): number {
	return cardType === 'national_id' ? number.replace(/\D/g, '').length : number.length;
}

/** Normalize + clamp a card number for the selected type (digits-only for national_id). */
export function clampCardNumber(cardType: CardType, value: string): string {
	const normalized = cardType === 'national_id' ? value.replace(/\D/g, '') : value;
	const max = cardNumberMaxLength(cardType);
	return max != null ? normalized.slice(0, max) : normalized;
}

/**
 * CR-148 FR-01: a Thai national ID must be exactly 13 digits and pass the mod-11 checksum.
 * Returns the Thai error message, or null when valid.
 */
export function nationalIdIssue(number: string): string | null {
	const digits = number.replace(/\D/g, '');
	if (digits.length !== 13) return 'เลขประจำตัวประชาชนต้องมี 13 หลัก';
	if (!isValidThaiNationalId(digits))
		return 'เลขบัตรประชาชนไม่ถูกต้อง (ตรวจสอบหลักสุดท้ายอีกครั้ง)';
	return null;
}

/**
 * CR-148 FR-03: check the checksum only for a new number — a new person, or an edit that changed
 * the digits. Legacy docs keep saving other fields even if their stored ID fails the checksum.
 */
export function shouldCheckNationalId(
	cardType: CardType | undefined,
	number: string | null | undefined,
	originalNumber?: string | null
): boolean {
	if ((cardType ?? 'national_id') !== 'national_id') return false;
	const digits = (number ?? '').replace(/\D/g, '');
	if (!digits) return false;
	return originalNumber == null || digits !== originalNumber.replace(/\D/g, '');
}

function refineCardNumberMax(
	cardType: CardType,
	number: string | undefined,
	ctx: z.RefinementCtx,
	path: (string | number)[]
) {
	if (!number) return;
	const max = cardNumberMaxLength(cardType);
	if (max == null) return;
	if (cardNumberEffectiveLength(cardType, number) <= max) return;
	ctx.addIssue({
		code: 'custom',
		path,
		message:
			cardType === 'national_id'
				? 'เลขประจำตัวประชาชนต้องมี 13 หลัก'
				: cardType === 'passport'
					? 'เลขที่พาสปอร์ตต้องไม่เกิน 9 ตัวอักษร'
					: `เลขที่บัตรต้องไม่เกิน ${max} ตัวอักษร`
	});
}

export const personIdSchema = z
	.object({
		cardType: cardTypeSchema.default('national_id'),
		number: z.string().trim().optional()
	})
	.superRefine((data, ctx) => {
		refineCardNumberMax(data.cardType, data.number, ctx, ['number']);
	});
export type PersonId = z.infer<typeof personIdSchema>;

export const genderSchema = z.enum(['male', 'female', 'other'], { error: 'เพศไม่ถูกต้อง' });
export type Gender = z.infer<typeof genderSchema>;

/**
 * Thai display label. `null` (ไม่ระบุ, valid on every channel) and legacy `'other'` both display as
 * "ไม่ระบุ" and are counted as `gender_unspecified` in occupancy (decision sync 2026-10-09).
 */
export function genderLabelTh(gender: Gender | null | undefined): string {
	if (gender === 'male') return 'ชาย';
	if (gender === 'female') return 'หญิง';
	return 'ไม่ระบุ';
}

/** `genderLabelTh` with an English mirror — same `null` / legacy `'other'` → "unspecified" rule. */
export function genderLabel(
	gender: Gender | null | undefined,
	language: LanguageCode = 'th'
): string {
	if (language === 'th') return genderLabelTh(gender);
	return peopleLabelsByLanguage.en.gender[
		gender === 'male' || gender === 'female' ? gender : 'unspecified'
	];
}

export const religionSchema = z.enum(['buddhist', 'muslim', 'christian', 'other', 'unknown']);
export type Religion = z.infer<typeof religionSchema>;

export const stayStatusSchema = z.enum([
	'pre_registered',
	'reserved',
	'kiosk_registered',
	'arriving',
	'active',
	'room_confirmed',
	'temporary_leave',
	'transferred',
	'checked_out',
	'deceased',
	'cancelled'
]);
export type StayStatus = z.infer<typeof stayStatusSchema>;

export const STATUS_LABELS: Record<StayStatus, string> = {
	pre_registered: 'ลงทะเบียนล่วงหน้า',
	reserved: 'จอง',
	kiosk_registered: 'ลงทะเบียนที่ตู้ (รอยืนยัน)',
	arriving: 'รายงานตัวแล้ว · รอจัดโซน',
	active: 'เข้าพักแล้ว',
	room_confirmed: 'ยืนยันถึงโซนแล้ว',
	temporary_leave: 'ออกชั่วคราว',
	transferred: 'ย้ายศูนย์',
	checked_out: 'ออกจากศูนย์แล้ว',
	deceased: 'เสียชีวิต',
	cancelled: 'ยกเลิกการลงทะเบียนล่วงหน้า'
};

/**
 * Booked ahead and not yet at the shelter: `pre_registered` (public) or `reserved` (partner
 * booking, EXT-008; holds a real place — CR-283).
 */
export const BOOKED_STAY_STATUSES = [
	'pre_registered',
	'reserved'
] as const satisfies readonly StayStatus[];

export function isBookedStayStatus(status: string | null | undefined): boolean {
	return (BOOKED_STAY_STATUSES as readonly string[]).includes(status ?? '');
}

/** Station 1 report-in queue: booked ahead, or registered at a kiosk and not confirmed yet. */
export function isAwaitingReportIn(status: string | null | undefined): boolean {
	return isBookedStayStatus(status) || status === 'kiosk_registered';
}

export const householdStatusSchema = z.enum([
	'pre_registered',
	'reserved',
	'arriving',
	'checked_in',
	'checked_out',
	'cancelled',
	'merged'
]);
export type HouseholdStatus = z.infer<typeof householdStatusSchema>;

export const HOUSEHOLD_STATUS_LABELS: Record<HouseholdStatus, string> = {
	pre_registered: 'ลงทะเบียนล่วงหน้า',
	reserved: 'จอง',
	arriving: 'รายงานตัวแล้ว · รอจัดโซน',
	checked_in: 'เช็คอินแล้ว',
	checked_out: 'ออกจากศูนย์แล้ว',
	cancelled: 'ยกเลิก',
	merged: 'รวมแล้ว'
};

export const ACTIVE_HOUSEHOLD_STATUSES: readonly HouseholdStatus[] = [
	'pre_registered',
	'reserved',
	'arriving',
	'checked_in'
];

export const HOUSEHOLD_STATUS_TRANSITIONS: Readonly<
	Record<HouseholdStatus, readonly HouseholdStatus[]>
> = {
	pre_registered: ['arriving', 'checked_in', 'cancelled', 'merged'],
	reserved: ['arriving', 'checked_in', 'cancelled', 'merged'],
	arriving: ['checked_in', 'merged'],
	checked_in: ['checked_out', 'merged'],
	checked_out: [],
	cancelled: [],
	merged: []
};

/**
 * `shelter_closed` (CR-219 FR-1) is written only by the shelter-close flow — a manual checkout
 * destination picker must not offer it.
 */
export const checkoutDestinationTypeSchema = z.enum([
	'returned_home',
	'transferred_shelter',
	'referred_facility',
	'other',
	'shelter_closed'
]);
export type CheckoutDestinationType = z.infer<typeof checkoutDestinationTypeSchema>;

/** Movement `reason` / audit `reason` / `checkout_destination.type` of the shelter-close flow (CR-219 D-4). */
export const SHELTER_CLOSED_REASON = 'shelter_closed';

/**
 * Movement `reason` of the `check_out` the people-import Backfill Import writes for a person who
 * already left (#1399). A fixed code, like `shelter_closed` — never typed by staff.
 */
export const BACKFILL_IMPORT_REASON = 'backfill_import';

/** Display copy for the `backfill_import` reason. */
export const BACKFILL_IMPORT_REASON_LABEL = 'นำเข้าย้อนหลัง';

/** English mirror of `BACKFILL_IMPORT_REASON_LABEL`. */
export const BACKFILL_IMPORT_REASON_LABEL_EN = 'Backfill import';

/** Display copy for the `shelter_closed` reason (CR-219 FR-21). */
export const SHELTER_CLOSED_REASON_LABEL = 'ศูนย์ปิด';

/** English mirror of `SHELTER_CLOSED_REASON_LABEL`. */
export const SHELTER_CLOSED_REASON_LABEL_EN = 'Shelter closed';

/**
 * Display a movement reason: the shelter-close code maps to its label (Thai by default), free text
 * passes through as entered.
 */
export function movementReasonLabel(
	reason: string | null | undefined,
	language: LanguageCode = 'th'
): string {
	if (!reason) return '';
	if (reason === BACKFILL_IMPORT_REASON) {
		return language === 'en' ? BACKFILL_IMPORT_REASON_LABEL_EN : BACKFILL_IMPORT_REASON_LABEL;
	}
	if (reason !== SHELTER_CLOSED_REASON) return reason;
	return language === 'en' ? SHELTER_CLOSED_REASON_LABEL_EN : SHELTER_CLOSED_REASON_LABEL;
}

export const checkoutDestinationSchema = z.object({
	type: checkoutDestinationTypeSchema,
	destination_name: z.string().trim().optional(),
	notes: z.string().trim().optional()
});
export type CheckoutDestination = z.infer<typeof checkoutDestinationSchema>;

export const movementActionSchema = z.enum([
	'check_in',
	'check_out',
	'confirm_room',
	'transfer_out',
	'transfer_in',
	'leave_temporary',
	'return_from_leave',
	'mark_deceased',
	'zone_change',
	'revert_status'
]);
export type MovementAction = z.infer<typeof movementActionSchema>;

export const careTrackSchema = z.enum(['normal', 'fast_track']);
export type CareTrack = z.infer<typeof careTrackSchema>;

export const triageLevelSchema = z.enum(['green', 'yellow', 'red']);
export type TriageLevel = z.infer<typeof triageLevelSchema>;

export const bloodGroupSchema = z.enum(['A', 'B', 'AB', 'O', 'unknown']);
export type BloodGroup = z.infer<typeof bloodGroupSchema>;

// ---------------------------------------------------------------- documents

export interface CurrentStay {
	status: StayStatus;
	zone: string | null;
	since: Timestamp;
}

export interface EmergencyContact {
	name: string;
	phone: string;
	relation: string;
}

export const cardSnapshotSchema = z.object({
	citizen_id: z.string(),
	title_th: z.string().optional(),
	first_name_th: z.string().optional(),
	last_name_th: z.string().optional(),
	gender: z.enum(['male', 'female', 'other']).optional(),
	birth_date: z.string().optional(),
	birth_year_ce: z.number().optional(),
	age: z.number().optional(),
	address_no: z.string().optional(),
	village_no: z.string().optional(),
	lane: z.string().optional(),
	road: z.string().optional(),
	subdistrict: z.string().optional(),
	district: z.string().optional(),
	province: z.string().optional(),
	postal_code: z.string().optional(),
	photo_base64: z.string().optional(),
	scanned_at: z.string(),
	consented_at: z.string().optional(),
	device_id: z.string(),
	station_name: z.string().optional(),
	expires_at: z.string().optional()
});
export type CardSnapshot = z.infer<typeof cardSnapshotSchema>;

export interface Evacuee extends BaseDoc {
	type: 'evacuee';
	first_name: string;
	last_name: string;
	/** `null` = ไม่ระบุ (registration default on every channel + partner booking; 'other' = legacy). */
	gender: Gender | null;
	phone: string | null;
	nickname?: string;
	birth_year?: number;
	age?: number;
	person_id?: PersonId;
	country: string;
	religion?: Religion;
	/** Free text when `religion = other` (schema_v 11, CR-148). */
	religion_other?: string | null;
	vulnerable_groups: string[];
	/** Free text when `vulnerable_groups` has `disability_other` (schema_v 11, CR-148). */
	disability_other_detail?: string | null;
	special_needs: string[];
	emergency_contact?: EmergencyContact;
	photo?: string | null;
	card_snapshot?: CardSnapshot | null;
	household_id: string | null;
	current_stay: CurrentStay;
	/**
	 * Zone code Station 1 suggested for this person (schema_v 13, CR-159). Non-binding: it
	 * never zones — Station 3 only uses it as the default pick when there are no EWAR symptoms.
	 */
	preferred_zone?: string | null;
	/**
	 * Partner booking group id `BK-{ulid}` = `external_bookings.booking_id` (schema_v 14, CR-169).
	 * Written only by the sync worker for partner bookings (`registered_via: 'api'`). Input paths
	 * never set it (FR-61): the public BFF and kiosk strip it via `unifiedMemberInputSchema` /
	 * `station1EvacueeInputSchema`, and the staff forms omit it by schema and `withoutBookingRef`.
	 * Staff edit and merge paths preserve an existing value by spreading the stored doc (FR-62).
	 * Opaque, not PII, never projected to `public_*`. Unrelated to `donation.booking_ref`.
	 */
	booking_ref?: string | null;
	privacy: { search_excluded: boolean };
	consent?: EvacueeConsent;
	registered_via: z.infer<typeof registeredViaSchema>;
	anonymized?: boolean; // set by the purge job
}

export interface Medical extends BaseDoc {
	type: 'medical';
	evacuee_id: string;
	blood_group?: BloodGroup;
	conditions: string[];
	medications: string[];
	allergies: string[];
	track: CareTrack;
	notes?: string;
}

export interface HouseholdAsset {
	description: string;
	image_url: string | null;
}

export interface HouseholdVehicle {
	type: 'car' | 'motorcycle' | 'other';
	license_plate: string | null;
}

/** Pre-v4 stored shape; may carry singular `vehicle` instead of `vehicles[]`. */
type LegacyHouseholdDoc = Omit<Partial<Household>, 'vehicles'> & {
	_id: string;
	type: 'household';
	schema_v?: number;
	vehicle?: HouseholdVehicle;
	vehicles?: HouseholdVehicle[];
};

export const housingTypeSchema = z.enum([
	'owned_house',
	'rented_house',
	'condo',
	'apartment_dorm',
	'homeless'
]);
export type HousingType = z.infer<typeof housingTypeSchema>;

export interface PetGroup {
	species: 'dog' | 'cat' | 'other';
	count: number;
	notes?: string;
	has_cage?: boolean;
	image_url?: string | null;
}

/** Legacy pet shape that may still carry `bird` from pre-CR-112 docs. */
export type LegacyPetGroup = Omit<PetGroup, 'species'> & {
	species: 'dog' | 'cat' | 'bird' | 'other';
};

/**
 * Chip/UI label 「อื่นๆ」 alone is not a real animal description (#249 Q7.3).
 * Photo upload must not invent this as a notes placeholder.
 */
export function isMeaningfulOtherPetNotes(notes: string | undefined | null): boolean {
	const trimmed = notes?.trim() ?? '';
	return trimmed.length > 0 && trimmed !== 'อื่นๆ';
}

/**
 * Migrate a legacy Pet group: `bird` → `other` with notes `นก` (CR-112).
 */
export function migratePetGroup(pet: LegacyPetGroup | PetGroup): PetGroup {
	if (pet.species === 'bird') {
		return {
			...pet,
			species: 'other',
			notes: pet.notes?.trim() ? pet.notes : 'นก'
		};
	}
	const { species, ...rest } = pet;
	return { ...rest, species: species as PetGroup['species'] };
}

export function migratePetGroups(pets: readonly (LegacyPetGroup | PetGroup)[]): PetGroup[] {
	return pets.map(migratePetGroup);
}

const PET_SPECIES_LABELS: Record<PetGroup['species'], string> = {
	dog: 'สุนัข',
	cat: 'แมว',
	other: 'อื่นๆ'
};

export function petSpeciesLabel(
	species: PetGroup['species'],
	language: LanguageCode = 'th'
): string {
	return peopleLabelsByLanguage[language].petSpecies[species];
}

/** Display label maps used by staff stations (registration, screening, zoning). */
export type PeopleLabelSet = {
	/** `unspecified` covers `null` and the legacy `'other'` value. */
	gender: Record<Gender | 'unspecified', string>;
	stayStatus: Record<StayStatus, string>;
	petSpecies: Record<PetGroup['species'], string>;
	shelterClosedReason: string;
};

/**
 * English mirror of the Thai label maps in this file, for staff surfaces with a language toggle.
 * The Thai maps stay the source of truth (imports and back-office match on them) — never reword
 * them to fit a translation. Typed with the same key types so TS forces full coverage.
 */
const peopleLabelsEn: PeopleLabelSet = {
	gender: { male: 'Male', female: 'Female', other: 'Not specified', unspecified: 'Not specified' },
	stayStatus: {
		pre_registered: 'Pre-registered',
		reserved: 'Reserved',
		kiosk_registered: 'Registered at kiosk (awaiting confirmation)',
		arriving: 'Awaiting check-in',
		active: 'Checked in',
		room_confirmed: 'Arrival at zone confirmed',
		temporary_leave: 'On temporary leave',
		transferred: 'Transferred to another shelter',
		checked_out: 'Checked out',
		deceased: 'Deceased',
		cancelled: 'Cancelled'
	},
	petSpecies: { dog: 'Dog', cat: 'Cat', other: 'Other' },
	shelterClosedReason: SHELTER_CLOSED_REASON_LABEL_EN
};

export const peopleLabelsByLanguage: Record<LanguageCode, PeopleLabelSet> = {
	th: {
		gender: {
			male: genderLabelTh('male'),
			female: genderLabelTh('female'),
			other: genderLabelTh('other'),
			unspecified: genderLabelTh(null)
		},
		stayStatus: STATUS_LABELS,
		petSpecies: PET_SPECIES_LABELS,
		shelterClosedReason: SHELTER_CLOSED_REASON_LABEL
	},
	en: peopleLabelsEn
};

export function peopleLabels(language: LanguageCode = 'th'): PeopleLabelSet {
	return peopleLabelsByLanguage[language];
}

/**
 * Groups pet entries by species and sums their counts, so duplicate
 * same-species entries (e.g. two `cat` rows) render as one "แมว 2" instead
 * of two separate "แมว 1" chips.
 */
export function groupPetsBySpecies(
	pets: readonly PetGroup[]
): { species: PetGroup['species']; count: number; hasCage: boolean }[] {
	const order: PetGroup['species'][] = ['dog', 'cat', 'other'];
	const totals = new Map<
		PetGroup['species'],
		{ species: PetGroup['species']; count: number; hasCage: boolean }
	>();
	for (const pet of pets) {
		const existing = totals.get(pet.species);
		if (existing) {
			existing.count += pet.count;
			existing.hasCage = existing.hasCage || Boolean(pet.has_cage);
		} else {
			totals.set(pet.species, {
				species: pet.species,
				count: pet.count,
				hasCage: Boolean(pet.has_cage)
			});
		}
	}
	return order.filter((species) => totals.has(species)).map((species) => totals.get(species)!);
}

export interface Household extends BaseDoc {
	type: 'household';
	label: string;
	head_evacuee_id: string | null;
	status: HouseholdStatus;
	checkout_destination: CheckoutDestination | null;
	municipality_zone: string | null;
	community: string | null;
	pets: PetGroup[];
	assets?: HouseholdAsset | null;
	vehicles: HouseholdVehicle[];
	notes?: string;
	housing_type?: HousingType | null;
	residence_landmark?: string | null;
	/** Dormitory residence parts — only when `housing_type = apartment_dorm` (schema_v 6, CR-148). */
	dorm_name?: string | null;
	dorm_building?: string | null;
	dorm_floor?: string | null;
	dorm_room?: string | null;
	address_no: string | null;
	village_no: string | null;
	subdistrict: string | null;
	district: string | null;
	province: string | null;
	postal_code: string | null;
	linked_shelter_code?: string | null;
	origin_household_id?: string | null;
	merged_to_household_id?: string | null;
}

export type EvacueeHouseholdConflict = {
	conflicted: boolean;
	householdId?: string;
	label?: string;
};

/** Household still booked, nobody reported in yet: the statuses hold-cancel accepts. */
export function isBookedHouseholdStatus(status: HouseholdStatus): boolean {
	return status === 'pre_registered' || status === 'reserved';
}

export function isActiveHouseholdStatus(status: HouseholdStatus): boolean {
	return ACTIVE_HOUSEHOLD_STATUSES.includes(status);
}

/** Closed families are read-only: `merged` is final, `cancelled` reopens only via its members (CR-112 A1). */
export function isHouseholdReadOnly(status: HouseholdStatus): boolean {
	return status === 'merged' || status === 'cancelled';
}

export function assertHouseholdEditable(household: Pick<Household, 'status'>): void {
	if (!isHouseholdReadOnly(household.status)) return;
	throw new Error(
		household.status === 'merged'
			? 'ครอบครัวนี้ถูกรวมเข้าครอบครัวอื่นแล้ว จึงเปิดดูได้อย่างเดียว'
			: 'ครอบครัวนี้ถูกยกเลิกแล้ว จึงเปิดดูได้อย่างเดียว'
	);
}

/**
 * Returns a conflict only when assigning an evacuee away from an active household
 * that still has other members. A solo membership can be moved and the repository
 * will cancel the old empty household after the assignment succeeds.
 */
export function checkEvacueeHouseholdConflict(
	evacuee: Evacuee,
	targetHouseholdId: string | null,
	households: readonly Household[],
	evacuees: readonly Evacuee[]
): EvacueeHouseholdConflict {
	if (!evacuee.household_id || evacuee.household_id === targetHouseholdId) {
		return { conflicted: false };
	}

	const currentHousehold = households.find((household) => household._id === evacuee.household_id);
	if (!currentHousehold || !isActiveHouseholdStatus(currentHousehold.status)) {
		return { conflicted: false };
	}

	const hasOtherMembers = evacuees.some(
		(member) => member.household_id === currentHousehold._id && member._id !== evacuee._id
	);
	// CR-106: non-head may leave while others remain; head must transfer first (resolveHouseholdLeave).
	if (!hasOtherMembers) return { conflicted: false };
	if (currentHousehold.head_evacuee_id !== evacuee._id) return { conflicted: false };
	return {
		conflicted: true,
		householdId: currentHousehold._id,
		label: currentHousehold.label
	};
}

export function assertEvacueeHouseholdAssignment(
	evacuee: Evacuee,
	targetHouseholdId: string | null,
	households: readonly Household[],
	evacuees: readonly Evacuee[]
): void {
	if (targetHouseholdId === evacuee.household_id) return;

	if (targetHouseholdId) {
		const targetHousehold = households.find((household) => household._id === targetHouseholdId);
		if (!targetHousehold) throw new Error('ไม่พบครอบครัวปลายทาง');
		if (!isActiveHouseholdStatus(targetHousehold.status)) {
			throw new Error('ไม่สามารถเพิ่มสมาชิกเข้าครอบครัวที่ยกเลิกหรือเช็คเอาต์แล้ว');
		}
	}

	const conflict = checkEvacueeHouseholdConflict(evacuee, targetHouseholdId, households, evacuees);
	if (conflict.conflicted) {
		throw new Error(
			`${formatPersonName(evacuee)} สังกัดครอบครัว "${conflict.label ?? 'อื่น'}" ที่ยังมีสมาชิกอื่นอยู่`
		);
	}
}

export function assertHouseholdStatusTransition(
	currentStatus: HouseholdStatus,
	nextStatus: HouseholdStatus
): void {
	if (currentStatus === nextStatus) return;
	if (!HOUSEHOLD_STATUS_TRANSITIONS[currentStatus].includes(nextStatus)) {
		throw new Error(`ไม่สามารถเปลี่ยนสถานะครอบครัวจาก ${currentStatus} เป็น ${nextStatus} ได้`);
	}
}

/**
 * Derive compatibility `household.status` from member Evacuee stay statuses
 * (CR-112 appendix A2). Stay truth remains on Evacuees / movements.
 */
export function deriveHouseholdStatus(memberStayStatuses: readonly StayStatus[]): HouseholdStatus {
	if (memberStayStatuses.length === 0) return 'cancelled';
	if (memberStayStatuses.every((status) => status === 'cancelled')) return 'cancelled';

	const present = new Set<StayStatus>(['active', 'room_confirmed', 'temporary_leave']);
	if (memberStayStatuses.some((status) => present.has(status))) return 'checked_in';
	if (memberStayStatuses.some((status) => status === 'arriving')) return 'arriving';
	if (memberStayStatuses.some((status) => status === 'reserved')) return 'reserved';
	if (
		memberStayStatuses.some(
			(status) => status === 'pre_registered' || status === 'kiosk_registered'
		)
	)
		return 'pre_registered';
	if (
		memberStayStatuses.some(
			(status) => status === 'checked_out' || status === 'transferred' || status === 'deceased'
		)
	) {
		return 'checked_out';
	}
	return 'cancelled';
}

/**
 * Whether a family is cancelled, and so read-only, once this person leaves it (CR-112 A1): nobody
 * else is in it, or everyone else is cancelled.
 */
export function householdClosesWithout(
	members: readonly Pick<Evacuee, '_id' | 'current_stay'>[],
	evacueeId: string
): boolean {
	const others = members.filter((m) => m._id !== evacueeId);
	return deriveHouseholdStatus(others.map((m) => m.current_stay.status)) === 'cancelled';
}

/**
 * Enforce R-29-8: checking a household out always requires a destination,
 * with additional required fields depending on `type` — `destination_name`
 * for `transferred_shelter`/`referred_facility`, `notes` for `other`.
 */
export function assertCheckoutDestination(
	destination: CheckoutDestination | null | undefined
): void {
	if (!destination) {
		throw new Error('ต้องระบุปลายทางเมื่อเช็คเอาต์ครอบครัว');
	}
	if (
		(destination.type === 'transferred_shelter' || destination.type === 'referred_facility') &&
		!destination.destination_name?.trim()
	) {
		throw new Error('กรุณาระบุชื่อ/รหัสสถานที่ปลายทาง');
	}
	if (destination.type === 'other' && !destination.notes?.trim()) {
		throw new Error('กรุณาระบุหมายเหตุเมื่อเลือกปลายทางเป็นอื่นๆ');
	}
}

export interface MovementDestination {
	kind: 'home' | 'shelter' | 'hospital' | 'other';
	shelter_code?: string;
	detail?: string;
}

export interface Movement extends BaseDoc {
	type: 'movement';
	evacuee_id: string;
	action: MovementAction;
	zone: string | null;
	destination?: MovementDestination;
	reason?: string;
	/** `revert_status` only: the stay status before / after the revert (CR-262). */
	from_status?: StayStatus;
	to_status?: StayStatus;
	occurred_at: Timestamp;
}

export interface Screening extends BaseDoc {
	type: 'screening';
	evacuee_id: string;
	symptoms: string[];
	track: CareTrack;
	notes?: string;
	screened_at: Timestamp;
	/** @deprecated CR-106 2026-09-07 — legacy-read only, never set by new writes. */
	temperature_c?: number | null;
	/** @deprecated CR-106 2026-09-07 — legacy-read only, never set by new writes. */
	needs_referral?: boolean;
	/** Station 2 urgency colour (CR-258). Absent on 2026-09-07..11-17 docs. */
	triage_level?: TriageLevel | null;
	/** @deprecated CR-106 2026-09-07 — legacy-read only, never set by new writes. */
	vital_signs?: {
		blood_pressure_sys?: number | null;
		blood_pressure_dia?: number | null;
		heart_rate?: number | null;
		spo2_percent?: number | null;
	};
}

export type PeopleDoc = Evacuee | Medical | Household | Movement | Screening;

// ---------------------------------------------------------------- input schemas

export const MAX_AGE_YEARS = 150;

/** Current Buddhist Era year, computed at validation time (not schema-build time). */
export function currentBEYear(): number {
	return new Date().getFullYear() + 543;
}

/** Oldest acceptable birth year (พ.ศ.) — implies an age of {@link MAX_AGE_YEARS} (inclusive, CR-148). */
export function minBirthYearBE(): number {
	return currentBEYear() - MAX_AGE_YEARS;
}

/** CR-148 FR-04/FR-05: 4-digit พ.ศ. within `[minBirthYearBE(), currentBEYear()]`. */
export function isBirthYearBEValid(year: number): boolean {
	return (
		Number.isInteger(year) &&
		String(year).length === 4 &&
		year >= minBirthYearBE() &&
		year <= currentBEYear()
	);
}

/** CR-148 FR-06: allowed gap between entered age and the age implied by birth year. */
export const AGE_BIRTH_YEAR_TOLERANCE = 1;

/** True when age and birth year (พ.ศ.) agree within {@link AGE_BIRTH_YEAR_TOLERANCE}. */
export function ageMatchesBirthYear(age: number, birthYearBE: number): boolean {
	return Math.abs(currentBEYear() - birthYearBE - age) <= AGE_BIRTH_YEAR_TOLERANCE;
}

function toOptionalInt(value: unknown): number | undefined {
	if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
	if (typeof value === 'string' && value.trim() !== '') {
		const n = Number(value);
		return Number.isFinite(n) ? n : undefined;
	}
	return undefined;
}

export const RELIGION_OTHER_MAX = 60;
export const DISABILITY_OTHER_DETAIL_MAX = 120;

/**
 * Cross-field member rules (CR-148) shared by every registration schema:
 * age ↔ birth year (FR-06), religion「อื่นๆ」needs text (FR-13), national ID checksum for new
 * numbers (FR-01/FR-03).
 */
export function refineMemberRules(
	member: {
		birth_year?: unknown;
		age?: unknown;
		religion?: string | null;
		religion_other?: string | null;
		person_id?: { cardType?: CardType; number?: string | null } | null;
		/** Stored number of an existing evacuee (report-in) — unchanged numbers skip the checksum. */
		original_person_number?: string | null;
	},
	ctx: Pick<z.RefinementCtx, 'addIssue'>,
	path: (string | number)[] = []
): void {
	const birthYear = toOptionalInt(member.birth_year);
	const age = toOptionalInt(member.age);
	if (
		birthYear !== undefined &&
		age !== undefined &&
		isBirthYearBEValid(birthYear) &&
		!ageMatchesBirthYear(age, birthYear)
	) {
		ctx.addIssue({ code: 'custom', path: [...path, 'age'], message: 'อายุไม่ตรงกับปีเกิด' });
	}
	if (member.religion === 'other' && !member.religion_other?.trim()) {
		ctx.addIssue({
			code: 'custom',
			path: [...path, 'religion_other'],
			message: 'กรุณาระบุศาสนา'
		});
	}
	const personId = member.person_id;
	if (
		personId &&
		shouldCheckNationalId(personId.cardType, personId.number, member.original_person_number)
	) {
		const issue = nationalIdIssue(personId.number ?? '');
		if (issue)
			ctx.addIssue({ code: 'custom', path: [...path, 'person_id', 'number'], message: issue });
	}
}

export type MemberRuleIssue = { path: (string | number)[]; message: string };

/**
 * Runs {@link refineMemberRules} for every member and returns the issues instead of adding them to
 * a Zod context. Zod 4 skips `superRefine` once the base schema has an aborting issue (e.g. gender
 * not picked), so forms call this to report the cross-field errors in the same pass.
 * Paths are `['members', index, ...]`.
 */
export function collectMemberRuleIssues(
	members: Parameters<typeof refineMemberRules>[0][]
): MemberRuleIssue[] {
	const issues: MemberRuleIssue[] = [];
	const collector: Pick<z.RefinementCtx, 'addIssue'> = {
		addIssue(issue) {
			if (typeof issue === 'string') {
				issues.push({ path: [], message: issue });
				return;
			}
			issues.push({
				path: (issue.path ?? []) as (string | number)[],
				message: issue.message ?? ''
			});
		}
	};
	members.forEach((member, index) => refineMemberRules(member, collector, ['members', index]));
	return issues;
}

/** Required emergency contact — household pre-register (and when any field is filled). */
export const emergencyContactRequiredSchema = z.object(
	{
		name: z
			.string({ error: 'กรุณากรอกชื่อ-นามสกุลผู้ติดต่อฉุกเฉิน' })
			.trim()
			.min(1, 'กรุณากรอกชื่อ-นามสกุลผู้ติดต่อฉุกเฉิน'),
		phone: z
			.string({ error: 'กรุณากรอกเบอร์ติดต่อฉุกเฉิน' })
			.transform(normalizeThaiPhone)
			.pipe(z.string().regex(/^0\d{9}$/, 'กรุณากรอกเบอร์ติดต่อฉุกเฉินให้ครบ 10 หลัก')),
		relation: z
			.string({ error: 'กรุณาระบุความสัมพันธ์ของผู้ติดต่อฉุกเฉิน' })
			.trim()
			.min(1, 'กรุณาระบุความสัมพันธ์ของผู้ติดต่อฉุกเฉิน')
			.default('contact')
	},
	{ error: 'กรุณากรอกข้อมูลผู้ติดต่อฉุกเฉิน' }
);

/** True when contact is absent or all fields are blank (UI shell / omit on save). */
export function isBlankEmergencyContact(value: unknown): boolean {
	if (value == null || typeof value !== 'object') return true;
	const c = value as { name?: unknown; phone?: unknown; relation?: unknown };
	const name = typeof c.name === 'string' ? c.name.trim() : '';
	const phone = typeof c.phone === 'string' ? c.phone.trim() : '';
	const relation = typeof c.relation === 'string' ? c.relation.trim() : '';
	return !name && !phone && !relation;
}

/**
 * Optional emergency contact: blank/missing → undefined; partial fill still validates
 * field-by-field via {@link emergencyContactRequiredSchema}.
 *
 * Prefer `.optional().transform()` over `z.preprocess` so Superforms / `z.input`
 * keep `.name` / `.phone` / `.relation` (preprocess collapses input to `{}`).
 */
export const emergencyContactOptionalSchema = z
	.object({
		name: z.string().trim().default(''),
		phone: z.string().trim().default(''),
		relation: z.string().trim().default('')
	})
	.optional()
	.transform((val, ctx) => {
		if (val === undefined || isBlankEmergencyContact(val)) return undefined;
		const parsed = emergencyContactRequiredSchema.safeParse(val);
		if (!parsed.success) {
			for (const issue of parsed.error.issues) {
				ctx.addIssue({
					code: 'custom',
					message: issue.message,
					path: issue.path
				});
			}
			return z.NEVER;
		}
		return parsed.data;
	});

export const evacueeInputSchema = z.object({
	first_name: z.string({ error: 'กรุณากรอกชื่อ' }).trim().min(1, 'กรุณากรอกชื่อ'),
	// Empty allowed for mononyms / foreign nationals without family names (CR-106 FR-18).
	last_name: z.string().trim().default(''),
	/** `null` = ไม่ระบุเพศ (default on registration forms). */
	// 'other' = legacy (read/preserve only — forms never offer it); null = ไม่ระบุ, never required.
	gender: genderSchema.nullable(),
	phone: phoneSchema, // UI requires a value; "ไม่มี" → null
	nickname: z.string().trim().optional(),
	birth_year: z.coerce
		.number()
		.int()
		.refine((y) => String(y).length === 4, 'กรุณากรอกปีเกิด 4 หลัก')
		.refine((y) => y >= minBirthYearBE() && y <= currentBEYear(), {
			error: () => `ปีเกิด (พ.ศ.) ต้องอยู่ระหว่าง ${minBirthYearBE()}–${currentBEYear()}`
		})
		.optional(),
	age: z
		.number()
		.int()
		.min(0, 'อายุต้องไม่ติดลบ')
		.max(MAX_AGE_YEARS, `อายุต้องไม่เกิน ${MAX_AGE_YEARS} ปี`)
		.optional(),
	person_id: personIdSchema.default({ cardType: 'national_id', number: '' }),
	country: z
		.string({ error: 'กรุณาเลือกประเทศ' })
		.trim()
		.min(1, 'กรุณาเลือกประเทศ')
		.default('THAILAND'),
	religion: religionSchema.default('buddhist'),
	religion_other: z.string().trim().max(RELIGION_OTHER_MAX).nullable().optional().default(null),
	disability_other_detail: z
		.string()
		.trim()
		.max(DISABILITY_OTHER_DETAIL_MAX)
		.nullable()
		.optional()
		.default(null),
	medical_conditions: z.array(z.string().trim().min(1)).default([]),
	medical_allergies: z.array(z.string().trim().min(1)).default([]),
	medical_medications: z.array(z.string().trim().min(1)).default([]),
	medical_note: z.string().trim().optional(),
	track: careTrackSchema.optional(),
	vulnerable_groups: z.array(z.string().trim().min(1)).default([]),
	special_needs: z.array(z.string().trim().min(1)).default([]),
	// Optional on Station 1 / kiosk / import — blank UI shell strips to undefined.
	emergency_contact: emergencyContactOptionalSchema,
	household_id: z.string().nullable().default(null),
	photo: z.string().nullable().optional().default(null),
	card_snapshot: cardSnapshotSchema.nullable().optional().default(null),
	status: stayStatusSchema.optional().default('pre_registered'),
	zone: z.string().trim().nullable().optional().default(null),
	/** CR-159: Station 1's optional, non-binding zone suggestion ('' → null). */
	preferred_zone: z
		.string()
		.trim()
		.nullable()
		.optional()
		.default(null)
		.transform((v) => v || null),
	/**
	 * CR-169: partner booking group id (schema_v 14). Worker-owned: kept on the base schema so
	 * `createEvacuee` can persist it, but the derived public / kiosk / staff-form schemas omit it
	 * (FR-61); form payloads are also passed through `withoutBookingRef`.
	 */
	booking_ref: z.string().trim().nullable().optional(),
	registered_via: registeredViaSchema.default('staff')
});
export type EvacueeInput = z.input<typeof evacueeInputSchema>;

/**
 * Drop `booking_ref` (CR-169 FR-61) from a form / request payload. The key is worker-owned, so
 * no staff, kiosk or public form payload may forward it, even when seeded from a stored doc.
 */
export function withoutBookingRef<T extends object>(input: T): Omit<T, 'booking_ref'> {
	const rest = { ...input } as T & { booking_ref?: unknown };
	delete rest.booking_ref;
	return rest as Omit<T, 'booking_ref'>;
}

/** Station 1 walk-in + Report-in: same as base — emergency contact optional. */
export const station1EvacueeInputSchema = evacueeInputSchema.omit({ booking_ref: true });
export type Station1EvacueeInput = z.input<typeof station1EvacueeInputSchema>;

/** Required identity/contact fields used by the household pre-registration wizard. */
export const householdPreRegisterEvacueeSchema = evacueeInputSchema
	.omit({ booking_ref: true })
	.extend({
		person_id: z
			.object({
				cardType: cardTypeSchema.default('national_id'),
				number: z.string().trim().optional().default('')
			})
			.superRefine((data, ctx) => {
				if (data.cardType === 'anonymous') return;
				if (!data.number?.trim()) {
					ctx.addIssue({
						code: 'custom',
						path: ['number'],
						message: 'กรุณากรอกเลขประจำตัวหรือเลขที่เอกสาร'
					});
					return;
				}
				refineCardNumberMax(data.cardType, data.number, ctx, ['number']);
			})
			.default({ cardType: 'national_id', number: '' }),
		religion: z
			.enum(['buddhist', 'muslim', 'christian', 'other', 'unknown'], {
				error: 'กรุณาเลือกศาสนา'
			})
			.default('buddhist'),
		emergency_contact: emergencyContactRequiredSchema
	});

export const medicalInputSchema = z.object({
	evacuee_id: z.string().min(1),
	conditions: z.array(z.string().trim().min(1)).default([]),
	medications: z.array(z.string().trim().min(1)).default([]),
	allergies: z.array(z.string().trim().min(1)).default([]),
	track: careTrackSchema.default('normal'),
	notes: z.string().trim().optional()
});
export type MedicalInput = z.input<typeof medicalInputSchema>;

interface RegistrationMedicalFields {
	medical_conditions?: readonly string[];
	medical_allergies?: readonly string[];
	medical_medications?: readonly string[];
	medical_note?: string | null;
}

export function hasMedicalInput(member: RegistrationMedicalFields): boolean {
	return Boolean(
		member.medical_conditions?.length ||
		member.medical_allergies?.length ||
		member.medical_medications?.length ||
		member.medical_note?.length
	);
}

/**
 * The `medical` doc a registration save may create for one member, or null. FR-32: a member
 * whose consent forbids health data gets none; `null` consent (a channel without the block)
 * keeps the pre-consent behaviour.
 */
export function registrationMedicalInput(
	member: RegistrationMedicalFields,
	evacueeId: string,
	consent: Pick<MemberConsentWrite, 'medicalAllowed'> | null,
	track: CareTrack
): MedicalInput | null {
	if (consent && !consent.medicalAllowed) return null;
	if (!hasMedicalInput(member)) return null;
	return {
		evacuee_id: evacueeId,
		conditions: [...(member.medical_conditions ?? [])],
		allergies: [...(member.medical_allergies ?? [])],
		medications: [...(member.medical_medications ?? [])],
		notes: member.medical_note || '',
		track
	};
}

function hasCompleteResidenceGeo(data: {
	subdistrict?: string | null;
	district?: string | null;
	province?: string | null;
}): boolean {
	return Boolean(data.subdistrict?.trim() && data.district?.trim() && data.province?.trim());
}

const householdInputFieldsSchema = z.object({
	label: z.string().trim().min(1, 'Label is required'),
	head_evacuee_id: z.string().nullable().default(null),
	status: householdStatusSchema.default('arriving'),
	checkout_destination: checkoutDestinationSchema.nullable().default(null),
	municipality_zone: z.string().trim().nullable().default(null),
	community: z.string().trim().nullable().default(null),
	pets: z
		.array(
			z
				.object({
					species: z.enum(['dog', 'cat', 'other']),
					count: z.coerce.number().int().positive(),
					notes: z.string().trim().optional(),
					has_cage: z.boolean().optional(),
					image_url: z.string().trim().nullable().optional()
				})
				.superRefine((pet, ctx) => {
					if (pet.species === 'other' && !isMeaningfulOtherPetNotes(pet.notes)) {
						ctx.addIssue({
							code: 'custom',
							path: ['notes'],
							message: 'กรุณาระบุชนิดสัตว์เมื่อเลือกอื่นๆ'
						});
					}
				})
		)
		.default([]),
	assets: z
		.object({
			description: z.string().trim(),
			image_url: z.string().trim().nullable().default(null)
		})
		.nullable()
		.optional(),
	vehicles: z
		.array(
			z.object({
				type: z.enum(['car', 'motorcycle', 'other']),
				license_plate: z.string().trim().nullable().default(null)
			})
		)
		.default([]),
	notes: z.string().trim().optional(),
	housing_type: housingTypeSchema.nullable().optional().default(null),
	residence_landmark: z.string().trim().nullable().optional().default(null),
	dorm_name: z.string().trim().nullable().optional().default(null),
	dorm_building: z.string().trim().nullable().optional().default(null),
	dorm_floor: z.string().trim().nullable().optional().default(null),
	dorm_room: z.string().trim().nullable().optional().default(null),
	address_no: z.string().trim().nullable().default(null),
	village_no: z.string().trim().nullable().default(null),
	subdistrict: z.string().trim().nullable().default(null),
	district: z.string().trim().nullable().default(null),
	province: z.string().trim().nullable().default(null),
	postal_code: z.string().trim().nullable().default(null),
	linked_shelter_code: z.string().trim().nullable().optional().default(null),
	origin_household_id: z.string().trim().nullable().optional().default(null),
	merged_to_household_id: z.string().trim().nullable().optional().default(null)
});

export const householdInputSchema = householdInputFieldsSchema.superRefine((data, ctx) => {
	if (data.housing_type !== 'homeless') return;
	const hasAddress = Boolean(data.address_no?.trim());
	const hasLandmark = Boolean(data.residence_landmark?.trim());
	if (hasAddress || hasLandmark || hasCompleteResidenceGeo(data)) return;
	ctx.addIssue({
		code: 'custom',
		path: ['address_no'],
		message: 'ครอบครัวไร้บ้านต้องมีบ้านเลขที่ หรือจุดสังเกต หรือที่อยู่ภูมิศาสตร์ครบ'
	});
});
export type HouseholdInput = z.input<typeof householdInputSchema>;
export type HouseholdFormData = z.output<typeof householdInputSchema>;

const householdAddressFieldsSchema = z.object({
	housingType: housingTypeSchema.nullable().default(null),
	residenceLandmark: z.string().trim().default(''),
	addressNo: z.string().trim().default(''),
	villageNo: z.string().trim().default(''),
	subdistrict: z.string().trim().min(1, 'กรุณาเลือกตำบล/แขวง'),
	district: z.string().trim().min(1, 'กรุณาเลือกอำเภอ/เขต'),
	province: z.string().trim().min(1, 'กรุณาเลือกจังหวัด'),
	postalCode: z.string().trim().default(''),
	municipalityZone: z.string().trim().default(''),
	community: z.string().trim().default('')
});

/** Household wizard step schema — original domicile address + in-shelter zone/community. */
export const householdAddressFormSchema = householdAddressFieldsSchema.superRefine((data, ctx) => {
	const hasAddress = Boolean(data.addressNo.trim());
	if (data.housingType === 'homeless') {
		const hasLandmark = Boolean(data.residenceLandmark.trim());
		const hasGeo = Boolean(data.subdistrict.trim() && data.district.trim() && data.province.trim());
		if (!hasAddress && !hasLandmark && !hasGeo) {
			ctx.addIssue({
				code: 'custom',
				path: ['addressNo'],
				message: 'ครอบครัวไร้บ้านต้องมีบ้านเลขที่ หรือจุดสังเกต หรือที่อยู่ภูมิศาสตร์ครบ'
			});
		}
		return;
	}
	if (!hasAddress) {
		ctx.addIssue({
			code: 'custom',
			path: ['addressNo'],
			message: 'กรุณากรอกบ้านเลขที่'
		});
	}
});

/** All address selectors/inputs shown as required in household pre-registration. */
export const householdPreRegisterAddressFormSchema = householdAddressFieldsSchema
	.extend({
		villageNo: z
			.string({ error: 'กรุณากรอกหมู่ที่ ตรอก ซอย หรือถนน' })
			.trim()
			.min(1, 'กรุณากรอกหมู่ที่ ตรอก ซอย หรือถนน'),
		subdistrict: z.string({ error: 'กรุณาเลือกตำบล/แขวง' }).trim().min(1, 'กรุณาเลือกตำบล/แขวง'),
		district: z.string({ error: 'กรุณาเลือกอำเภอ/เขต' }).trim().min(1, 'กรุณาเลือกอำเภอ/เขต'),
		province: z.string({ error: 'กรุณาเลือกจังหวัด' }).trim().min(1, 'กรุณาเลือกจังหวัด'),
		postalCode: z
			.string({ error: 'กรุณากรอกรหัสไปรษณีย์' })
			.trim()
			.regex(/^\d{5}$/, 'กรุณากรอกรหัสไปรษณีย์ 5 หลัก'),
		municipalityZone: z
			.string({ error: 'กรุณาระบุเขตการปกครอง' })
			.trim()
			.min(1, 'กรุณาระบุเขตการปกครอง'),
		community: z.string({ error: 'กรุณาระบุชุมชน' }).trim().min(1, 'กรุณาระบุชุมชน')
	})
	.superRefine((data, ctx) => {
		const hasAddress = Boolean(data.addressNo.trim());
		if (data.housingType === 'homeless') {
			const hasLandmark = Boolean(data.residenceLandmark.trim());
			if (!hasAddress && !hasLandmark) {
				ctx.addIssue({
					code: 'custom',
					path: ['addressNo'],
					message: 'ครอบครัวไร้บ้านต้องมีบ้านเลขที่ หรือจุดสังเกต (ภูมิศาสตร์ครบจากฟอร์มนี้แล้ว)'
				});
			}
			return;
		}
		if (!hasAddress) {
			ctx.addIssue({
				code: 'custom',
				path: ['addressNo'],
				message: 'กรุณากรอกบ้านเลขที่'
			});
		}
	});
export type HouseholdAddressForm = z.infer<typeof householdPreRegisterAddressFormSchema>;

/** Path-C (post-arrival grouping) adds a free-text notes field to the same address step. */
export const householdPostArrivalAddressFormSchema = householdAddressFieldsSchema
	.extend({
		notes: z.string().trim().default('')
	})
	.superRefine((data, ctx) => {
		const hasAddress = Boolean(data.addressNo.trim());
		if (data.housingType === 'homeless') {
			const hasLandmark = Boolean(data.residenceLandmark.trim());
			const hasGeo = Boolean(
				data.subdistrict.trim() && data.district.trim() && data.province.trim()
			);
			if (!hasAddress && !hasLandmark && !hasGeo) {
				ctx.addIssue({
					code: 'custom',
					path: ['addressNo'],
					message: 'ครอบครัวไร้บ้านต้องมีบ้านเลขที่ หรือจุดสังเกต หรือที่อยู่ภูมิศาสตร์ครบ'
				});
			}
			return;
		}
		if (!hasAddress) {
			ctx.addIssue({
				code: 'custom',
				path: ['addressNo'],
				message: 'กรุณากรอกบ้านเลขที่'
			});
		}
	});
export type HouseholdPostArrivalAddressForm = z.infer<typeof householdPostArrivalAddressFormSchema>;

/** Household basic-info edit modal — a subset of householdInputSchema's fields. */
export const householdBasicInfoFormSchema = householdInputFieldsSchema.pick({
	label: true,
	notes: true,
	municipality_zone: true,
	community: true
});
export type HouseholdBasicInfoForm = z.infer<typeof householdBasicInfoFormSchema>;

const digitsOnly = (value: string) => value.replace(/\D/g, '');

/** Field-level schema used by the evacuee profile's personal edit modal. */
export const evacueePersonalEditFormSchema = z
	.object({
		firstName: z.string({ error: 'กรุณากรอกชื่อ' }).trim().min(1, 'กรุณากรอกชื่อ'),
		// Empty allowed for mononyms / foreign nationals without family names (CR-106 FR-18).
		lastName: z.string().trim().default(''),
		nickname: z.string().trim(),
		birthYear: z.string().trim(),
		age: z.string().trim(),
		gender: genderSchema.nullable(),
		phone: z.string().trim(),
		noPhone: z.boolean().default(false),
		cardType: cardTypeSchema,
		cardNumber: z.string().trim(),
		/** Stored number when the modal opened — unchanged numbers skip the checksum (CR-148 FR-03). */
		originalCardNumber: z.string().trim().default(''),
		country: z.string({ error: 'กรุณาเลือกสัญชาติ' }).trim().min(1, 'กรุณาเลือกสัญชาติ'),
		religion: religionSchema,
		religionOther: z.string().trim().max(RELIGION_OTHER_MAX).default('')
	})
	.superRefine((data, ctx) => {
		if (!data.noPhone && !isThaiMobilePhone(data.phone)) {
			ctx.addIssue({
				code: 'custom',
				path: ['phone'],
				message: 'กรุณากรอกเบอร์โทรศัพท์ 10 หลัก หรือเลือกไม่มีเบอร์โทร'
			});
		}

		if (shouldCheckNationalId(data.cardType, data.cardNumber, data.originalCardNumber || null)) {
			const issue = nationalIdIssue(data.cardNumber);
			if (issue) ctx.addIssue({ code: 'custom', path: ['cardNumber'], message: issue });
		} else if (
			data.cardType === 'national_id' &&
			data.cardNumber &&
			digitsOnly(data.cardNumber).length !== 13
		) {
			ctx.addIssue({
				code: 'custom',
				path: ['cardNumber'],
				message: 'เลขประจำตัวประชาชนต้องมี 13 หลัก'
			});
		} else {
			refineCardNumberMax(data.cardType, data.cardNumber, ctx, ['cardNumber']);
		}

		if (data.religion === 'other' && !data.religionOther) {
			ctx.addIssue({ code: 'custom', path: ['religionOther'], message: 'กรุณาระบุศาสนา' });
		}

		const parsedAge = data.age.trim() !== '' ? Number.parseInt(data.age, 10) : undefined;
		const parsedBirthYear = data.birthYear ? Number.parseInt(data.birthYear, 10) : undefined;
		if (
			data.age &&
			(!Number.isInteger(parsedAge) ||
				(parsedAge ?? -1) < 0 ||
				(parsedAge ?? MAX_AGE_YEARS + 1) > MAX_AGE_YEARS)
		) {
			ctx.addIssue({
				code: 'custom',
				path: ['age'],
				message: `อายุต้องอยู่ระหว่าง 0 ถึง ${MAX_AGE_YEARS} ปี`
			});
		}
		if (data.birthYear && !isBirthYearBEValid(parsedBirthYear ?? Number.NaN)) {
			ctx.addIssue({
				code: 'custom',
				path: ['birthYear'],
				message: `ปีเกิด (พ.ศ.) ต้องเป็น 4 หลัก ระหว่าง ${minBirthYearBE()}–${currentBEYear()}`
			});
		}
		if (
			parsedBirthYear !== undefined &&
			parsedAge !== undefined &&
			isBirthYearBEValid(parsedBirthYear) &&
			Number.isInteger(parsedAge) &&
			!ageMatchesBirthYear(parsedAge, parsedBirthYear)
		) {
			ctx.addIssue({ code: 'custom', path: ['age'], message: 'ปีเกิดและอายุไม่สัมพันธ์กัน' });
		}
	});

export const evacueeEmergencyEditFormSchema = z
	.object({
		name: z.string().trim(),
		phone: z.string().trim(),
		relation: z.string().trim()
	})
	.superRefine((data, ctx) => {
		const hasContact = Boolean(data.name || data.phone || data.relation);
		if (!hasContact) return;
		if (!data.name)
			ctx.addIssue({ code: 'custom', path: ['name'], message: 'กรุณากรอกชื่อผู้ติดต่อ' });
		if (!isThaiMobilePhone(data.phone)) {
			ctx.addIssue({ code: 'custom', path: ['phone'], message: 'กรุณากรอกเบอร์โทร 10 หลัก' });
		}
		if (!data.relation)
			ctx.addIssue({ code: 'custom', path: ['relation'], message: 'กรุณาระบุความสัมพันธ์' });
	});

export const evacueeAddressEditFormSchema = z
	.object({
		addressNo: z.string().trim(),
		villageNo: z.string().trim(),
		province: z.string().trim(),
		district: z.string().trim(),
		subdistrict: z.string().trim(),
		postalCode: z.string().trim(),
		municipalityZone: z.string().trim().default(''),
		community: z.string().trim().default('')
	})
	.superRefine((data, ctx) => {
		const hasLocation = Boolean(
			data.province || data.district || data.subdistrict || data.postalCode
		);
		if (!hasLocation) return;
		if (!data.province)
			ctx.addIssue({ code: 'custom', path: ['province'], message: 'กรุณาเลือกจังหวัด' });
		if (!data.district)
			ctx.addIssue({ code: 'custom', path: ['district'], message: 'กรุณาเลือกอำเภอ / เขต' });
		if (!data.subdistrict)
			ctx.addIssue({ code: 'custom', path: ['subdistrict'], message: 'กรุณาเลือกตำบล / แขวง' });
		if (!/^\d{5}$/.test(data.postalCode)) {
			ctx.addIssue({
				code: 'custom',
				path: ['postalCode'],
				message: 'ไม่พบรหัสไปรษณีย์ของตำบลที่เลือก'
			});
		}
	});

export const evacueeHealthEditFormSchema = z
	.object({
		careTrack: careTrackSchema.default('normal'),
		conditions: z.string().trim().default(''),
		medications: z.string().trim().default(''),
		allergies: z.string().trim().default(''),
		generalSymptoms: z.string().trim().default(''),
		vulnerableGroups: z.array(z.string().trim().min(1)).default([]),
		specialNeeds: z.array(z.string().trim().min(1)).default([]),
		selectedSymptoms: z.array(z.string().trim().min(1)).default([]),
		// Legacy fields retained as optional for backwards compatibility
		bloodGroup: bloodGroupSchema.optional().default('unknown'),
		medicalNotes: z.string().trim().optional().default(''),
		screeningNotes: z.string().trim().optional().default(''),
		temperature: z.number().nullable().optional().default(null),
		referral: z.boolean().optional().default(false)
	})
	.superRefine((data, ctx) => {
		if (data.temperature == null) return;
		if (!Number.isFinite(data.temperature) || data.temperature < 30 || data.temperature > 45) {
			ctx.addIssue({
				code: 'custom',
				path: ['temperature'],
				message: 'อุณหภูมิต้องอยู่ระหว่าง 30 ถึง 45 °C'
			});
		}
	});

export const evacueeHouseholdEditFormSchema = z.object({
	householdId: z.string(),
	setAsHead: z.boolean()
});

export const evacueeAssetsEditFormSchema = z.object({
	vehicles: z.array(
		z.object({
			type: z.enum(['car', 'motorcycle', 'other']),
			license_plate: z.string().trim().nullable()
		})
	),
	valuables: z.string().trim(),
	pets: z.array(
		z
			.object({
				species: z.enum(['dog', 'cat', 'other']),
				count: z.coerce.number().int().positive('จำนวนต้องมากกว่า 0'),
				notes: z.string().trim().optional(),
				has_cage: z.boolean().optional(),
				image_url: z.string().trim().nullable().optional()
			})
			.superRefine((pet, ctx) => {
				if (pet.species === 'other' && !isMeaningfulOtherPetNotes(pet.notes)) {
					ctx.addIssue({
						code: 'custom',
						path: ['notes'],
						message: 'กรุณาระบุชนิดสัตว์เมื่อเลือกอื่นๆ'
					});
				}
			})
	)
});

export const movementInputSchema = z.object({
	evacuee_id: z.string().min(1),
	action: movementActionSchema,
	zone: z.string().trim().nullable().default(null),
	destination: z
		.object({
			kind: z.enum(['home', 'shelter', 'hospital', 'other']),
			shelter_code: z.string().optional(),
			detail: z.string().trim().optional()
		})
		.optional(),
	reason: z.string().trim().optional(),
	from_status: stayStatusSchema.optional(),
	to_status: stayStatusSchema.optional(),
	occurred_at: z.string().optional() // defaults to now() in the factory
});
export type MovementInput = z.input<typeof movementInputSchema>;

/**
 * CR-106 2026-09-07 amendment: vital_signs / temperature_c / needs_referral are
 * deprecated — a NEW screening write must never set them (old docs stay
 * legacy-readable via `Screening`). `triage_level` is back (CR-258);
 * optional so non-Station-2 writers can omit it.
 */
export const screeningInputSchema = z.object({
	evacuee_id: z.string().min(1),
	symptoms: z.array(z.string().trim().min(1)).default([]),
	track: careTrackSchema,
	triage_level: triageLevelSchema.nullish(),
	notes: z.string().trim().optional(),
	screened_at: z.string().optional()
});
export type ScreeningInput = z.input<typeof screeningInputSchema>;

// ---------------------------------------------------------------- factories

/**
 * Hard-migrate legacy Vulnerable Group codes (CR-112).
 * `elderly` → `elderly_dependent`; `disabled` → `disability_other`.
 */
export function migrateVulnerableGroupCode(code: string): string {
	if (code === 'elderly') return 'elderly_dependent';
	if (code === 'disabled') return 'disability_other';
	return code;
}

export function migrateVulnerableGroupCodes(codes: readonly string[]): string[] {
	return codes.map(migrateVulnerableGroupCode);
}

/**
 * True when admission_policy.supported_vulnerable_groups includes any of `codes`,
 * after CR-112 hard-migrate on both the stored list and the query codes.
 */
export function admissionSupportsVulnerableGroup(
	supported: readonly string[] | null | undefined,
	...codes: string[]
): boolean {
	const migrated = new Set(migrateVulnerableGroupCodes(supported ?? []));
	return codes.some((code) => migrated.has(migrateVulnerableGroupCode(code)));
}

/**
 * Merge Station 1 / screening intake so coded Vulnerable Groups stay
 * separate from free-form Special Needs (CR-112).
 */
export function mergeVulnerableGroupsAndSpecialNeeds(
	a: { vulnerable_groups?: readonly string[]; special_needs?: readonly string[] },
	b: { vulnerable_groups?: readonly string[]; special_needs?: readonly string[] }
): { vulnerable_groups: string[]; special_needs: string[] } {
	return {
		vulnerable_groups: migrateVulnerableGroupCodes([
			...new Set([...(a.vulnerable_groups ?? []), ...(b.vulnerable_groups ?? [])])
		]),
		special_needs: [...new Set([...(a.special_needs ?? []), ...(b.special_needs ?? [])])]
	};
}

function resolvePersonIdOnCreate(personId: PersonId | undefined): PersonId | undefined {
	if (!personId) return undefined;
	if (personId.cardType !== 'anonymous') return personId;
	const existing = personId.number?.trim();
	return {
		cardType: 'anonymous',
		number: existing && isAnonymousId(existing) ? existing : mintAnonymousId()
	};
}

/**
 * Replace an Evacuee's `person_id` (e.g. Anonymous ID → real card) in place on
 * the same Evacuee document — no separate Person entity.
 */
export function replacePersonId(evacuee: Evacuee, personId: PersonId): Evacuee {
	const parsed = personIdSchema.parse(personId);
	if (parsed.cardType === 'anonymous') {
		return {
			...evacuee,
			person_id: resolvePersonIdOnCreate(parsed),
			updated_at: now()
		};
	}
	return {
		...evacuee,
		person_id: {
			cardType: parsed.cardType,
			...(parsed.number ? { number: parsed.number } : {})
		},
		updated_at: now()
	};
}

/** CR-148: persisted `religion_other` / `disability_other_detail`, cleared when not applicable. */
export function memberExtrasFor(member: {
	religion?: string | null;
	religion_other?: string | null;
	vulnerable_groups?: readonly string[] | null;
	disability_other_detail?: string | null;
}): { religion_other: string | null; disability_other_detail: string | null } {
	const religionOther = member.religion === 'other' ? member.religion_other?.trim() || null : null;
	const disabilityDetail = (member.vulnerable_groups ?? []).includes('disability_other')
		? member.disability_other_detail?.trim() || null
		: null;
	return { religion_other: religionOther, disability_other_detail: disabilityDetail };
}

type DormFields = Pick<Household, 'dorm_name' | 'dorm_building' | 'dorm_floor' | 'dorm_room'>;

/**
 * CR-148 FR-16: readable one-line dorm address for `address_no`, e.g.
 * 「305 หอสุขใจ อาคาร B ชั้น 3」. Empty parts are skipped.
 */
export function composeDormAddress(d: DormFields): string | null {
	const parts = [
		d.dorm_room?.trim(),
		d.dorm_name?.trim(),
		d.dorm_building?.trim() ? `อาคาร ${d.dorm_building.trim()}` : '',
		d.dorm_floor?.trim() ? `ชั้น ${d.dorm_floor.trim()}` : ''
	].filter(Boolean);
	return parts.length > 0 ? parts.join(' ') : null;
}

/**
 * CR-148 FR-16/FR-17: dorm fields + `address_no` as persisted. Dorm → `dorm_*` kept and
 * `address_no` = composed summary; any other housing type → `dorm_*` cleared; homeless → no number.
 */
export function dormFieldsFor(h: {
	housing_type?: HousingType | null;
	address_no?: string | null;
	dorm_name?: string | null;
	dorm_building?: string | null;
	dorm_floor?: string | null;
	dorm_room?: string | null;
}): DormFields & { address_no: string | null } {
	if (h.housing_type === 'apartment_dorm') {
		const dorm: DormFields = {
			dorm_name: h.dorm_name?.trim() || null,
			dorm_building: h.dorm_building?.trim() || null,
			dorm_floor: h.dorm_floor?.trim() || null,
			dorm_room: h.dorm_room?.trim() || null
		};
		return { ...dorm, address_no: composeDormAddress(dorm) ?? (h.address_no?.trim() || null) };
	}
	return {
		dorm_name: null,
		dorm_building: null,
		dorm_floor: null,
		dorm_room: null,
		address_no: h.housing_type === 'homeless' ? null : h.address_no?.trim() || null
	};
}

/** CR-148 FR-15: dorm residences need a dorm name and room number. */
export function refineDormFields(
	h: { housing_type?: HousingType | null; dorm_name?: string | null; dorm_room?: string | null },
	ctx: z.RefinementCtx,
	path: (string | number)[] = []
): void {
	if (h.housing_type !== 'apartment_dorm') return;
	if (!h.dorm_name?.trim()) {
		ctx.addIssue({ code: 'custom', path: [...path, 'dorm_name'], message: 'กรุณากรอกชื่อหอพัก' });
	}
	if (!h.dorm_room?.trim()) {
		ctx.addIssue({ code: 'custom', path: [...path, 'dorm_room'], message: 'กรุณากรอกเลขห้อง' });
	}
}

/** CR-148 FR-08: at most this many animals per household (sum of `count`). */
export const PETS_MAX_COUNT = 5;

export function totalPetCount(pets: readonly { count?: number | string | null }[]): number {
	return pets.reduce((sum, p) => sum + (Number(p.count) || 0), 0);
}

export type EvacueeConsentWrite = Pick<MemberConsentWrite, 'consent' | 'searchExcluded'>;

/**
 * `consent` is required so a new writer cannot forget it: pass `null` on channels without the
 * consent block (back-office, import, paper, seed), which keep `search_excluded: false` (FR-44).
 */
export function createEvacuee(
	input: EvacueeInput,
	ctx: AuthorContext,
	consent: EvacueeConsentWrite | null,
	id?: string
): Evacuee {
	const d = evacueeInputSchema.parse(input);
	const person_id = resolvePersonIdOnCreate(d.person_id);
	return makeDoc(
		'evacuee',
		EVACUEE_SCHEMA_V, // 16: stay status `reserved` (CR-283); 15: consent (PDPA block); 14: booking_ref (CR-169); 13: preferred_zone (CR-159); 12: gender nullable + registered_via `api` (CR-154); 11: religion_other + disability_other_detail (CR-148); 10: anonymous cardType + ANON mint (CR-112); 9: arriving (CR-106); 8: draft/card_snapshot (CR-084); 7 = registered_via `web` (CR-070); 6 = stay cancelled (CR-070); 5 = age (CR-057)
		{
			first_name: d.first_name,
			last_name: d.last_name,
			gender: d.gender,
			phone: d.phone,
			...(d.nickname ? { nickname: d.nickname } : {}),
			...(d.birth_year !== undefined ? { birth_year: d.birth_year } : {}),
			...(d.age !== undefined ? { age: d.age } : {}),
			...(person_id ? { person_id } : {}),
			...(d.religion ? { religion: d.religion } : {}),
			...memberExtrasFor(d),
			country: d.country,
			vulnerable_groups: migrateVulnerableGroupCodes(d.vulnerable_groups),
			special_needs: d.special_needs,
			...(d.emergency_contact ? { emergency_contact: d.emergency_contact } : {}),
			...(d.photo ? { photo: d.photo } : {}),
			...(d.card_snapshot ? { card_snapshot: d.card_snapshot } : {}),
			household_id: d.household_id,
			current_stay: { status: d.zone ? 'active' : d.status, zone: d.zone ?? null, since: now() },
			...(d.preferred_zone ? { preferred_zone: d.preferred_zone } : {}),
			// Worker-owned (CR-169): only reachable via EvacueeInput; public/form schemas omit it.
			...(d.booking_ref ? { booking_ref: d.booking_ref } : {}),
			privacy: { search_excluded: consent?.searchExcluded ?? false },
			...(consent ? { consent: consent.consent } : {}),
			registered_via: d.registered_via
		},
		ctx,
		id
	);
}

/**
 * A kiosk walk-in is created `arriving`, like a web pre-registration that reported in: the visitor
 * is physically at the shelter, so their QR (the evacuee id) is valid at once.
 * `phone` is the canonical number the visitor typed at the kiosk (`null` = none given).
 */
export function createKioskEvacueeFromCard(
	cardSnapshot: CardSnapshot,
	ctx: AuthorContext,
	consent: EvacueeConsentWrite,
	photoId?: string,
	phone: string | null = null,
	id?: string
): Evacuee & { consent: EvacueeConsent } {
	const firstName = cardSnapshot.first_name_th || 'ไม่ระบุชื่อ';
	const lastName = cardSnapshot.last_name_th || '';
	// Card chip carries no gender → ไม่ระบุ (`null`); never fabricate legacy 'other'.
	const gender = cardSnapshot.gender ?? null;
	const birthYearBE = cardSnapshot.birth_year_ce ? cardSnapshot.birth_year_ce + 543 : undefined;
	const age =
		cardSnapshot.age !== undefined
			? cardSnapshot.age
			: birthYearBE !== undefined
				? Math.max(0, currentBEYear() - birthYearBE)
				: undefined;
	const persistedCardSnapshot = { ...cardSnapshot };
	delete persistedCardSnapshot.photo_base64;

	return makeDoc(
		'evacuee',
		EVACUEE_SCHEMA_V,
		{
			first_name: firstName,
			last_name: lastName,
			gender,
			phone,
			...(birthYearBE ? { birth_year: birthYearBE } : {}),
			...(age !== undefined ? { age } : {}),
			person_id: {
				cardType: 'national_id',
				number: cardSnapshot.citizen_id
			},
			country: 'THAILAND',
			vulnerable_groups: [],
			special_needs: [],
			household_id: null,
			card_snapshot: persistedCardSnapshot,
			photo: photoId ?? null,
			current_stay: { status: 'arriving', zone: null, since: now() },
			privacy: { search_excluded: consent.searchExcluded },
			consent: consent.consent,
			registered_via: 'kiosk'
		},
		ctx,
		id
	);
}

export const createDraftEvacueeFromCard = createKioskEvacueeFromCard;

/** Auto Household label — UI never shows a label field (FR-03b-H). */
export function autoHouseholdLabel(personName: string): string {
	return `ครอบครัว${personName.trim()}`;
}

/**
 * The household a kiosk walk-in gets on registering (`arriving`, like its head): theirs alone,
 * headed by them, with the address read from the card or ThaiD as its starting Residence.
 * Station 1 corrects or merges it when confirming. Lane and road stay in `card_snapshot`: a
 * Residence has no field for them.
 */
export function createKioskWalkInHousehold(
	head: Evacuee,
	cardSnapshot: CardSnapshot,
	ctx: AuthorContext,
	id?: string
): Household {
	return createHousehold(
		{
			label: autoHouseholdLabel(formatPersonName(head)),
			head_evacuee_id: head._id,
			status: 'arriving',
			address_no: cardSnapshot.address_no ?? null,
			village_no: cardSnapshot.village_no ?? null,
			subdistrict: cardSnapshot.subdistrict ?? null,
			district: cardSnapshot.district ?? null,
			province: cardSnapshot.province ?? null,
			postal_code: cardSnapshot.postal_code ?? null
		},
		ctx,
		id
	);
}

export function createMedical(input: MedicalInput, ctx: AuthorContext, id?: string): Medical {
	const d = medicalInputSchema.parse(input);
	return makeDoc(
		'medical',
		1,
		{
			evacuee_id: d.evacuee_id,
			conditions: d.conditions,
			medications: d.medications,
			allergies: d.allergies,
			track: d.track,
			...(d.notes ? { notes: d.notes } : {})
		},
		ctx,
		id
	);
}

export function createHousehold(input: HouseholdInput, ctx: AuthorContext, id?: string): Household {
	const d = householdInputSchema.parse(input);
	return makeDoc(
		'household',
		7, // schema_v 7: status `reserved` (CR-283); 6: dorm_* (CR-148); 5: housing_type + residence_landmark (CR-112); 4: status, checkout_destination
		{
			label: d.label,
			head_evacuee_id: d.head_evacuee_id,
			status: d.status,
			checkout_destination: d.checkout_destination,
			municipality_zone: d.municipality_zone,
			community: d.community,
			pets: migratePetGroups(d.pets),
			assets: d.assets || null,
			vehicles: d.vehicles,
			...(d.notes ? { notes: d.notes } : {}),
			housing_type: d.housing_type ?? null,
			residence_landmark: d.residence_landmark || null,
			...dormFieldsFor(d),
			village_no: d.village_no || null,
			subdistrict: d.subdistrict || null,
			district: d.district || null,
			province: d.province || null,
			postal_code: d.postal_code || null
		},
		ctx,
		id
	);
}

export function migrateHouseholdV3ToV4(doc: unknown): Household {
	const candidate = doc as Household | LegacyHouseholdDoc;
	if (
		candidate &&
		candidate.type === 'household' &&
		(!candidate.schema_v || candidate.schema_v < 4)
	) {
		const legacy = candidate as LegacyHouseholdDoc;
		const { vehicle, ...rest } = legacy;
		let vehicles: HouseholdVehicle[];
		if (legacy.vehicles) {
			vehicles = legacy.vehicles;
		} else if (vehicle) {
			vehicles = [vehicle];
		} else {
			vehicles = [];
		}
		return migrateHouseholdToV5({
			...rest,
			schema_v: 4,
			status: legacy.status ?? 'checked_in',
			checkout_destination: legacy.checkout_destination ?? null,
			vehicles
		} as Household);
	}
	return migrateHouseholdToV5(candidate as Household);
}

/** Additive CR-112 fields for Household schema_v 5. */
export function migrateHouseholdToV5(doc: Household): Household {
	if (!doc || doc.type !== 'household') return doc;
	const pets = migratePetGroups((doc.pets ?? []) as LegacyPetGroup[]);
	if (doc.schema_v != null && doc.schema_v >= 5) {
		return {
			...doc,
			housing_type: doc.housing_type ?? null,
			residence_landmark: doc.residence_landmark ?? null,
			pets
		};
	}
	return {
		...doc,
		schema_v: 5,
		housing_type: doc.housing_type ?? null,
		residence_landmark: doc.residence_landmark ?? null,
		pets
	};
}

export function createMovement(input: MovementInput, ctx: AuthorContext, id?: string): Movement {
	const d = movementInputSchema.parse(input);
	return makeDoc(
		'movement',
		1,
		{
			evacuee_id: d.evacuee_id,
			action: d.action,
			zone: d.zone,
			...(d.destination ? { destination: d.destination } : {}),
			...(d.reason ? { reason: d.reason } : {}),
			...(d.from_status ? { from_status: d.from_status } : {}),
			...(d.to_status ? { to_status: d.to_status } : {}),
			occurred_at: d.occurred_at ?? now()
		},
		ctx,
		id
	);
}

export function createScreening(input: ScreeningInput, ctx: AuthorContext): Screening {
	const d = screeningInputSchema.parse(input);

	// CR-106 2026-09-07: never stamp temperature_c / needs_referral / vital_signs on a
	// new doc — those fields are legacy-read only now.
	return makeDoc(
		'screening',
		2,
		{
			evacuee_id: d.evacuee_id,
			symptoms: d.symptoms,
			track: d.track,
			...(d.triage_level ? { triage_level: d.triage_level } : {}),
			...(d.notes ? { notes: d.notes } : {}),
			screened_at: d.screened_at ?? now()
		},
		ctx
	);
}

// ---------------------------------------------------------------- transitions

/** Stay statuses that may receive a scan/check-in (`check_in`) action. */
export const CHECK_IN_ELIGIBLE_STATUSES = [
	...BOOKED_STAY_STATUSES,
	'arriving',
	'temporary_leave',
	'checked_out',
	'transferred'
] as const satisfies readonly StayStatus[];

/** Stay statuses that may receive Zone Arrival Confirmation (`confirm_room`). */
export const CONFIRM_ROOM_ELIGIBLE_STATUSES = ['active'] as const satisfies readonly StayStatus[];

/** Stay statuses that may receive check-out / transfer / leave / deceased. */
export const CHECK_OUT_ELIGIBLE_STATUSES = [
	'active',
	'room_confirmed'
] as const satisfies readonly StayStatus[];

/**
 * Stays the shelter-close flow checks out (CR-219 FR-2). Wider than
 * {@link CHECK_OUT_ELIGIBLE_STATUSES}: `temporary_leave` / `arriving` / `kiosk_registered`
 * are allowed only for the system close (FR-3).
 */
export const SHELTER_CLOSE_CHECKOUT_STATUSES = [
	'active',
	'room_confirmed',
	'temporary_leave',
	'arriving',
	'kiosk_registered'
] as const satisfies readonly StayStatus[];

/** Stays the shelter-close flow cancels with hold-cancel semantics (CR-219 FR-2, FR-6). */
export const SHELTER_CLOSE_CANCEL_STATUSES = BOOKED_STAY_STATUSES satisfies readonly StayStatus[];

/** Every stay a shelter close changes; anything else is left alone (CR-219 FR-12). */
export const SHELTER_CLOSE_AFFECTED_STATUSES = [
	...SHELTER_CLOSE_CHECKOUT_STATUSES,
	...SHELTER_CLOSE_CANCEL_STATUSES
] as const satisfies readonly StayStatus[];

export function isShelterCloseCheckoutStatus(status: StayStatus): boolean {
	return (SHELTER_CLOSE_CHECKOUT_STATUSES as readonly StayStatus[]).includes(status);
}

export function isShelterCloseCancelStatus(status: StayStatus): boolean {
	return (SHELTER_CLOSE_CANCEL_STATUSES as readonly StayStatus[]).includes(status);
}

export function isShelterCloseAffectedStatus(status: StayStatus): boolean {
	return isShelterCloseCheckoutStatus(status) || isShelterCloseCancelStatus(status);
}

/** CR-219 FR-3: the system-close check-out guard — never used by staff check-out. */
export function assertShelterCloseCheckoutAllowed(
	evacuee: Pick<Evacuee, 'current_stay'>,
	reason: string | null | undefined
): void {
	if (reason !== SHELTER_CLOSED_REASON) {
		throw new Error('การเช็คเอาต์จากการปิดศูนย์ต้องใช้เหตุผล shelter_closed');
	}
	const status = evacuee.current_stay.status;
	if (!isShelterCloseCheckoutStatus(status)) {
		throw new Error(`ไม่สามารถเช็คเอาต์จากการปิดศูนย์จากสถานะ ${status} ได้`);
	}
}

/** Stay statuses that may receive a `zone_change` (rezone while staying). */
export const ZONE_CHANGE_ELIGIBLE_STATUSES = [
	'active',
	'room_confirmed'
] as const satisfies readonly StayStatus[];

/**
 * Every status a `revert_status` (manual status override by shelter manager / system admin,
 * CR-262 A1) may land on — any stay status except the current one. Mirrored by the CouchDB
 * validator (`shelter-access-design.ts` rule 2c).
 */
export const REVERT_TARGET_STATUSES: readonly StayStatus[] = stayStatusSchema.options;

/** Targets of a `revert_status` that put the person in the shelter and therefore need a zone. */
const REVERT_ZONE_REQUIRED_STATUSES: readonly StayStatus[] = ['active', 'room_confirmed'];

/** Targets of a `revert_status` that take the person out of any zone. */
const REVERT_ZONE_CLEARED_STATUSES: readonly StayStatus[] = [
	...BOOKED_STAY_STATUSES,
	'kiosk_registered',
	'arriving',
	'cancelled'
];

/** True when `current` → `target` is a permitted manual override: any status to any other. */
export function canRevertStatusTo(current: StayStatus, target: StayStatus): boolean {
	return current !== target && REVERT_TARGET_STATUSES.includes(target);
}

/** Statuses `current` may be overridden to, in schema order. */
export function listRevertTargets(current: StayStatus): StayStatus[] {
	return REVERT_TARGET_STATUSES.filter((target) => canRevertStatusTo(current, target));
}

/** True when a `revert_status` to `toStatus` needs the caller to pick a zone (stay has none). */
export function revertNeedsZone(
	current: Pick<Evacuee['current_stay'], 'zone'>,
	toStatus: StayStatus
): boolean {
	return REVERT_ZONE_REQUIRED_STATUSES.includes(toStatus) && !current.zone?.trim();
}

/**
 * The zone a `revert_status` leaves the evacuee in. `pre_registered` / `reserved` /
 * `kiosk_registered` / `arriving` / `cancelled` clear it; `active` / `room_confirmed` keep the current zone (or the
 * `zone` the caller picked) and throw when there is none — an in-shelter stay never has no zone;
 * the other targets keep the current zone, like their normal actions do (`applyMovementToStay`).
 */
export function resolveRevertZone(
	current: Pick<Evacuee['current_stay'], 'zone'>,
	toStatus: StayStatus,
	zone?: string | null
): string | null {
	if (REVERT_ZONE_CLEARED_STATUSES.includes(toStatus)) return null;
	const resolved = zone?.trim() || current.zone?.trim() || null;
	if (REVERT_ZONE_REQUIRED_STATUSES.includes(toStatus) && !resolved) {
		throw new Error('การเปลี่ยนสถานะเป็นเข้าพักต้องระบุโซน');
	}
	return resolved;
}

/** Stay statuses that may receive a `transfer_out` action — must be checked in first. */
export const TRANSFER_OUT_ELIGIBLE_STATUSES = [
	'active',
	'room_confirmed'
] as const satisfies readonly StayStatus[];

/** Stay statuses that may receive a `leave_temporary` action — must be checked in first. */
export const LEAVE_TEMPORARY_ELIGIBLE_STATUSES = [
	'active',
	'room_confirmed'
] as const satisfies readonly StayStatus[];

/** Stay statuses that may receive `mark_deceased`. */
export const MARK_DECEASED_ELIGIBLE_STATUSES = [
	'active',
	'room_confirmed'
] as const satisfies readonly StayStatus[];

export function canCheckInEvacuee(evacuee: Evacuee): boolean {
	return (CHECK_IN_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(
		evacuee.current_stay.status
	);
}

/**
 * Scan-page check-in is for people coming *back* — they already went through Station 1–3.
 * Booked / `arriving` people have not been screened (Station 2) or zoned (Station 3) yet,
 * so a scan must never check them in — not even alongside a family member who has a zone.
 */
export const SCAN_RETURN_STATUSES = [
	'temporary_leave',
	'checked_out',
	'transferred'
] as const satisfies readonly StayStatus[];

export function canScanCheckIn(evacuee: Pick<Evacuee, 'current_stay'>): boolean {
	return (SCAN_RETURN_STATUSES as readonly StayStatus[]).includes(evacuee.current_stay.status);
}

/** Not through intake yet: must go Station 1 → 2 → 3 before staying in a zone. */
export function needsIntakeBeforeStay(evacuee: Pick<Evacuee, 'current_stay'>): boolean {
	return (
		isBookedStayStatus(evacuee.current_stay.status) || evacuee.current_stay.status === 'arriving'
	);
}

export function canConfirmRoom(evacuee: Evacuee): boolean {
	return (CONFIRM_ROOM_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(
		evacuee.current_stay.status
	);
}

export function canCheckOutEvacuee(evacuee: Evacuee): boolean {
	return (CHECK_OUT_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(
		evacuee.current_stay.status
	);
}

export function canChangeEvacueeZone(evacuee: Evacuee): boolean {
	return (ZONE_CHANGE_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(
		evacuee.current_stay.status
	);
}

/** Why a member stays put in a family zone move: their stay status, or already being there. */
export type ZoneMoveSkipReason = StayStatus | 'same_zone';

export type HouseholdZoneMovePlan = {
	movers: Evacuee[];
	skipped: { evacuee: Evacuee; reason: ZoneMoveSkipReason }[];
};

/** Who a family zone move takes along. Without `zone` yet, only the stay status decides. */
export function planHouseholdZoneMove(
	members: readonly Evacuee[],
	zone?: string
): HouseholdZoneMovePlan {
	const plan: HouseholdZoneMovePlan = { movers: [], skipped: [] };
	for (const evacuee of members) {
		if (!canChangeEvacueeZone(evacuee)) {
			plan.skipped.push({ evacuee, reason: evacuee.current_stay.status });
		} else if (zone && evacuee.current_stay.zone === zone) {
			plan.skipped.push({ evacuee, reason: 'same_zone' });
		} else {
			plan.movers.push(evacuee);
		}
	}
	return plan;
}

export function canTransferOutEvacuee(evacuee: Evacuee): boolean {
	return (TRANSFER_OUT_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(
		evacuee.current_stay.status
	);
}

export function canLeaveTemporarily(evacuee: Evacuee): boolean {
	return (LEAVE_TEMPORARY_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(
		evacuee.current_stay.status
	);
}

export function canMarkDeceased(evacuee: Evacuee): boolean {
	return (MARK_DECEASED_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(
		evacuee.current_stay.status
	);
}

/** Evacuees awaiting Zone Arrival Confirmation (active with a zone; no auto-timeout). */
export function isPendingZoneArrivalConfirmation(evacuee: Evacuee): boolean {
	return evacuee.current_stay.status === 'active' && Boolean(evacuee.current_stay.zone?.trim());
}

export function listPendingZoneArrivalConfirmations(evacuees: readonly Evacuee[]): Evacuee[] {
	return evacuees.filter(isPendingZoneArrivalConfirmation);
}

/**
 * Guard movement transitions against impossible / terminal stay states.
 * `deceased` and `cancelled` are terminal — no reverse action except staying put. The one
 * exception is `revert_status`, the shelter manager / system admin manual override (CR-262 A1),
 * which may leave and enter any status; its role gate lives in the UI and the CouchDB validator.
 */
export function assertMovementAllowed(
	evacuee: Evacuee,
	action: MovementAction,
	opts: {
		reason?: string | null;
		notes?: string | null;
		systemClose?: boolean;
		/** Required for `revert_status`: the status to override the stay to. */
		toStatus?: StayStatus | null;
		/** `revert_status` only: the zone picked for an in-shelter target when the stay has none. */
		zone?: string | null;
	} = {}
): void {
	const status = evacuee.current_stay.status;
	if (opts.systemClose) {
		// CR-219 FR-3: only the shelter-close flow passes `systemClose`, and only for check-out.
		if (action !== 'check_out') {
			throw new Error('การปิดศูนย์ใช้ได้กับการเช็คเอาต์เท่านั้น');
		}
		assertShelterCloseCheckoutAllowed(evacuee, opts.reason);
		return;
	}
	if (status === 'deceased' && action !== 'mark_deceased' && action !== 'revert_status') {
		throw new Error('สถานะเสียชีวิตเป็นสถานะสุดท้าย — ไม่สามารถเปลี่ยนสถานะได้อีก');
	}
	if (status === 'cancelled' && action !== 'revert_status') {
		throw new Error(
			'สถานะยกเลิกการลงทะเบียนล่วงหน้าเป็นสถานะสุดท้าย — ไม่สามารถเปลี่ยนสถานะได้อีก'
		);
	}
	if (action === 'check_in' && !canCheckInEvacuee(evacuee)) {
		throw new Error(`ไม่สามารถเช็คอินจากสถานะ ${status} ได้`);
	}
	if (action === 'confirm_room' && !canConfirmRoom(evacuee)) {
		throw new Error(`ไม่สามารถยืนยันถึงโซนจากสถานะ ${status} ได้ — ต้องเช็คอินก่อน`);
	}
	if (action === 'return_from_leave') {
		// CR-112 A1: leave return / re-entry is Check-in → active (zone required), then confirm again.
		throw new Error('การกลับจากลาชั่วคราวต้องเช็คอินใหม่ (ระบุโซน) — ไม่ใช้การกลับจากลาแบบเดิม');
	}
	if (action === 'check_out' && !canCheckOutEvacuee(evacuee)) {
		throw new Error(`ไม่สามารถเช็คเอาต์จากสถานะ ${status} ได้`);
	}
	if (action === 'check_out') {
		const remark = (opts.reason ?? opts.notes ?? '').trim();
		if (!remark) {
			throw new Error('การเช็คเอาต์ต้องระบุเหตุผลหรือหมายเหตุ');
		}
	}
	if (action === 'revert_status') {
		if (!opts.toStatus || !canRevertStatusTo(status, opts.toStatus)) {
			throw new Error(`ไม่สามารถเปลี่ยนสถานะจาก ${status} เป็น ${opts.toStatus ?? '-'} ได้`);
		}
		if (!(opts.reason ?? '').trim()) {
			throw new Error('การเปลี่ยนสถานะด้วยตนเองต้องระบุเหตุผล');
		}
		resolveRevertZone(evacuee.current_stay, opts.toStatus, opts.zone);
	}
	if (action === 'zone_change' && !canChangeEvacueeZone(evacuee)) {
		throw new Error(`ไม่สามารถเปลี่ยนโซนจากสถานะ ${status} ได้`);
	}
	if (action === 'transfer_out' && !canTransferOutEvacuee(evacuee)) {
		throw new Error(`ไม่สามารถย้ายออกจากสถานะ ${status} ได้ — ต้องเช็คอินก่อน`);
	}
	if (action === 'leave_temporary' && !canLeaveTemporarily(evacuee)) {
		throw new Error(`ไม่สามารถลาชั่วคราวจากสถานะ ${status} ได้ — ต้องเช็คอินก่อน`);
	}
	if (action === 'mark_deceased' && !canMarkDeceased(evacuee) && status !== 'deceased') {
		throw new Error(`ไม่สามารถบันทึกเสียชีวิตจากสถานะ ${status} ได้`);
	}
}

/**
 * Friendly Thai copy for a movement/zone-assignment write conflict — the
 * checkIn/checkOut/confirmRoom/changeZone/recordMovement repo methods now
 * fetch the latest document before writing (people.remote.ts), so a genuine
 * concurrent write surfaces as a real CouchDB 409 (`ConflictError`) instead
 * of being silently overwritten.
 */
export function movementConflictMessage(err: unknown, language: LanguageCode = 'th'): string {
	const en = language === 'en';
	if (err instanceof ConflictError) {
		return en
			? 'This record was changed elsewhere. Reload and try again.'
			: 'ข้อมูลถูกแก้ไขจากที่อื่นแล้ว กรุณาโหลดข้อมูลใหม่แล้วลองอีกครั้ง';
	}
	return err instanceof Error ? err.message : en ? 'Could not save' : 'บันทึกไม่สำเร็จ';
}

/** True when an evacuee stay may be cancelled via the hold-cancel path (D-HOLD-CANCEL). */
export function canCancelEvacueePreRegistration(evacuee: Evacuee): boolean {
	return isAwaitingReportIn(evacuee.current_stay.status);
}

/** True when a household may be cancelled via the hold-cancel path (D-HOLD-CANCEL). */
export function canCancelHouseholdPreRegistration(household: Household): boolean {
	return isBookedHouseholdStatus(household.status);
}

/**
 * Apply a movement to an evacuee's denormalized `current_stay` snapshot. The
 * authoritative history is the append-only movement stream; this just keeps the
 * UI snapshot in step (movement events win on conflict — data-model.md §5).
 */
export function applyMovementToStay(
	evacuee: Evacuee,
	movement: Movement,
	opts: { systemClose?: boolean } = {}
): Evacuee {
	assertMovementAllowed(evacuee, movement.action, {
		reason: movement.reason,
		notes: undefined,
		systemClose: opts.systemClose,
		toStatus: movement.to_status,
		zone: movement.zone
	});
	if (movement.action === 'revert_status') {
		// assertMovementAllowed guarantees `to_status` is a valid, different status and that an
		// in-shelter target has a zone (resolveRevertZone — also what the movement was written with).
		const target = movement.to_status as StayStatus;
		return {
			...evacuee,
			updated_at: now(),
			current_stay: {
				status: target,
				zone: resolveRevertZone(evacuee.current_stay, target, movement.zone),
				since: movement.occurred_at
			}
		};
	}
	if (movement.action === 'zone_change') {
		const nextZone = movement.zone?.trim() || null;
		if (!nextZone) {
			throw new Error('การเปลี่ยนโซนต้องระบุโซนปลายทาง');
		}
		return {
			...evacuee,
			updated_at: now(),
			current_stay: {
				status: evacuee.current_stay.status,
				zone: nextZone,
				since: movement.occurred_at
			}
		};
	}
	if (movement.action === 'check_in') {
		const zone = movement.zone?.trim() || null;
		if (!zone) {
			throw new Error('การเช็คอินต้องระบุโซน');
		}
		return {
			...evacuee,
			updated_at: now(),
			current_stay: {
				status: 'active',
				zone,
				since: movement.occurred_at
			}
		};
	}
	if (movement.action === 'return_from_leave') {
		throw new Error('การกลับจากลาชั่วคราวต้องเช็คอินใหม่ (ระบุโซน) — ไม่ใช้การกลับจากลาแบบเดิม');
	}
	const statusByAction: Record<
		Exclude<MovementAction, 'zone_change' | 'check_in' | 'return_from_leave' | 'revert_status'>,
		StayStatus
	> = {
		check_out: 'checked_out',
		confirm_room: 'room_confirmed',
		transfer_out: 'transferred',
		transfer_in: 'active',
		leave_temporary: 'temporary_leave',
		mark_deceased: 'deceased'
	};
	return {
		...evacuee,
		updated_at: now(),
		current_stay: {
			status: statusByAction[movement.action],
			zone: movement.zone ?? evacuee.current_stay.zone,
			since: movement.occurred_at
		}
	};
}

/**
 * Map a manual "set stay status to X" pick (evacuee-status-modal) to the movement
 * action that actually produces that status — `current_stay` is a snapshot only,
 * the movement stream is the source of truth (schema.md §1.1). Returns `null` only when
 * the status is unchanged. When a normal action fits (`check_in`, `check_out`, `confirm_room`,
 * `transfer_out`, `leave_temporary`, `mark_deceased`) it wins, so zone pickers and
 * normalizations keep working; every other pick resolves to `revert_status`, the manual
 * override of shelter manager / system admin (CR-262 A1) — callers must gate that action by
 * role and require a reason.
 */
export function resolveStatusChangeAction(
	current: StayStatus,
	target: StayStatus
): MovementAction | null {
	if (current === target) return null;
	return resolveNormalStatusChangeAction(current, target) ?? 'revert_status';
}

function resolveNormalStatusChangeAction(
	current: StayStatus,
	target: StayStatus
): MovementAction | null {
	switch (target) {
		case 'active':
			// CR-112 A1: temporary_leave return is Check-in → active (zone required),
			// not a separate return_from_leave status-change path.
			return (CHECK_IN_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(current)
				? 'check_in'
				: null;
		case 'room_confirmed':
			return current === 'active' ? 'confirm_room' : null;
		case 'checked_out':
			return (CHECK_OUT_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(current)
				? 'check_out'
				: null;
		case 'transferred':
			return (TRANSFER_OUT_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(current)
				? 'transfer_out'
				: null;
		case 'temporary_leave':
			return (LEAVE_TEMPORARY_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(current)
				? 'leave_temporary'
				: null;
		case 'deceased':
			return (MARK_DECEASED_ELIGIBLE_STATUSES as readonly StayStatus[]).includes(current)
				? 'mark_deceased'
				: null;
		default:
			return null;
	}
}

/** #1493: common checkout reasons staff pick from; the movement `reason` stays free text (stored in Thai). */
export const CHECKOUT_REASON_PRESETS = [
	'กลับบ้าน',
	'ไปพักกับญาติ/คนรู้จัก',
	'ย้ายไปศูนย์พักพิงอื่น',
	'ส่งโรงพยาบาล'
] as const;
export type CheckoutReasonPreset = (typeof CHECKOUT_REASON_PRESETS)[number];
/** A preset, or `other` when staff describe the reason themselves. */
export type CheckoutReasonChoice = CheckoutReasonPreset | 'other';

export type ComposedCheckoutReason =
	{ ok: true; reason: string } | { ok: false; error: 'choice_required' | 'detail_required' };

/**
 * #1493: the checkout remark from the picked reason + optional detail —
 * `preset`, `preset — detail`, or the detail alone for `other` (which then needs it).
 */
export function composeCheckoutReason(
	choice: CheckoutReasonChoice | null,
	detail: string
): ComposedCheckoutReason {
	const note = detail.trim();
	if (!choice) return { ok: false, error: 'choice_required' };
	if (choice === 'other') {
		return note ? { ok: true, reason: note } : { ok: false, error: 'detail_required' };
	}
	return { ok: true, reason: note ? `${choice} — ${note}` : choice };
}

/** Trim and validate a checkout remark (CR-112 nonempty reason/notes). */
export function normalizeCheckoutRemark(reason: string | null | undefined): string {
	const remark = (reason ?? '').trim();
	if (!remark) {
		throw new Error('การเช็คเอาต์ต้องระบุเหตุผลหรือหมายเหตุ');
	}
	return remark;
}

/**
 * Which staff mutation path executes a resolved movement action.
 * `confirm_room` uses the dedicated Zone Arrival Confirmation write path.
 */
export type StatusChangeHandlerKind =
	'check_in' | 'check_out' | 'confirm_room' | 'revert_status' | 'record';

export function statusChangeHandlerKind(action: MovementAction): StatusChangeHandlerKind {
	if (action === 'check_in') return 'check_in';
	if (action === 'check_out') return 'check_out';
	if (action === 'confirm_room') return 'confirm_room';
	if (action === 'revert_status') return 'revert_status';
	return 'record';
}

// ---------------------------------------------------------------- shelter close (CR-219)

/**
 * CR-219 FR-3/FR-4: check one evacuee out because the shelter is closing. Returns the
 * `check_out` movement (`reason = shelter_closed`, `zone = null`) and the evacuee with the
 * movement applied through {@link applyMovementToStay} — never a direct status write.
 */
export function buildShelterCloseCheckout(
	evacuee: Evacuee,
	ctx: AuthorContext,
	occurredAt: Timestamp = now()
): { movement: Movement; evacuee: Evacuee } {
	const movement = createMovement(
		{
			evacuee_id: evacuee._id,
			action: 'check_out',
			zone: null,
			reason: SHELTER_CLOSED_REASON,
			occurred_at: occurredAt
		},
		ctx
	);
	return { movement, evacuee: applyMovementToStay(evacuee, movement, { systemClose: true }) };
}

/**
 * #1401: an evacuee checks themselves out at the kiosk. Unlike {@link buildShelterCloseCheckout}
 * this goes through the normal guard (`active` / `room_confirmed` only, non-empty `reason`), so a
 * stay staff must move by hand is refused. `destinationType` also lands on the movement
 * (`returned_home` → `home`, `other` → `other`) so per-person reports see where they went.
 */
export function buildKioskSelfCheckout(
	evacuee: Evacuee,
	ctx: AuthorContext,
	reason: string,
	destinationType?: Extract<CheckoutDestinationType, 'returned_home' | 'other'>,
	occurredAt: Timestamp = now()
): { movement: Movement; evacuee: Evacuee } {
	const destination: MovementDestination | undefined =
		destinationType === 'returned_home'
			? { kind: 'home' }
			: destinationType === 'other'
				? { kind: 'other', detail: 'เช็คเอาต์ที่ตู้ kiosk' }
				: undefined;
	assertMovementAllowed(evacuee, 'check_out', { reason });
	const movement = createMovement(
		{
			evacuee_id: evacuee._id,
			action: 'check_out',
			zone: null,
			...(destination ? { destination } : {}),
			reason,
			occurred_at: occurredAt
		},
		ctx
	);
	return { movement, evacuee: applyMovementToStay(evacuee, movement) };
}

/**
 * CR-219 FR-6: cancel a booked (`pre_registered` / `reserved`) stay with hold-cancel semantics
 * (`cancelPreRegistration`) — `status = cancelled`, `since = now`, no movement.
 */
export function buildShelterCloseCancel(evacuee: Evacuee, since: Timestamp = now()): Evacuee {
	if (!isShelterCloseCancelStatus(evacuee.current_stay.status)) {
		throw new Error(`ไม่สามารถยกเลิกจากการปิดศูนย์จากสถานะ ${evacuee.current_stay.status} ได้`);
	}
	return {
		...evacuee,
		updated_at: now(),
		current_stay: { ...evacuee.current_stay, status: 'cancelled', since }
	};
}

/**
 * CR-219 FR-5/FR-6b: re-derive a household after its members were closed out. A household
 * that becomes `checked_out` with no destination gets `{ type: 'shelter_closed' }`; an
 * existing destination is kept. Returns `null` when nothing changes.
 */
export function deriveShelterCloseHousehold<
	H extends Pick<Household, 'status' | 'checkout_destination' | 'updated_at'>
>(household: H, memberStayStatuses: readonly StayStatus[]): H | null {
	const status = deriveHouseholdStatus(memberStayStatuses);
	const destination =
		status === 'checked_out' && !household.checkout_destination
			? { type: 'shelter_closed' as const }
			: household.checkout_destination;
	if (status === household.status && destination === household.checkout_destination) return null;
	return { ...household, status, checkout_destination: destination, updated_at: now() };
}

/** CR-219 FR-6a: one audit per household whose pre-registered members the close cancelled. */
export function buildShelterCloseCancelAudit(
	householdId: string,
	evacueeIds: readonly string[],
	ctx: AuthorContext,
	context: Record<string, unknown> = {}
): AuditEntry {
	return buildAuditEntry({
		actor: ctx.createdBy,
		shelterCode: ctx.shelterCode,
		action: 'other',
		entityType: 'household',
		entityId: householdId,
		reason: SHELTER_CLOSED_REASON,
		context: {
			cancelled_member_count: evacueeIds.length,
			evacuee_ids: [...evacueeIds],
			...context
		}
	});
}

// ---------------------------------------------------------------- display helpers

/** First/last name, trimmed; an empty/whitespace last_name (mononym) is omitted. */
export function personNameParts(person: {
	first_name: string;
	last_name?: string | null;
}): string[] {
	return [person.first_name, person.last_name ?? ''].map((part) => part.trim()).filter(Boolean);
}

/** Display name; empty/whitespace last_name (mononym) is omitted — no trailing space. */
export function formatPersonName(person: {
	first_name: string;
	last_name?: string | null;
}): string {
	return personNameParts(person).join(' ');
}

export function maskNationalId(id: string | null | undefined): string {
	if (!id || id.length < 6) return '—';
	return `${id.slice(0, 3)}***${id.slice(-3)}`;
}

/** True when `query` matches an evacuee's own or emergency-contact phone. */
export function matchesEvacueePhoneSearch(
	evacuee: Pick<Evacuee, 'phone' | 'emergency_contact'>,
	query: string
): boolean {
	const normalizedQuery = normalizeThaiPhone(query);
	if (!normalizedQuery || !/\d/.test(normalizedQuery)) return false;
	return [evacuee.phone, evacuee.emergency_contact?.phone].some((phone) => {
		const normalizedPhone = normalizeThaiPhone(phone ?? '');
		return normalizedPhone.includes(normalizedQuery);
	});
}

/** True when `query` matches evacuee name, nickname, phone, or person ID (incl. masked). */
export function matchesEvacueeSearch(
	evacuee: Evacuee,
	query: string,
	options: { isPublicSearch?: boolean } = {}
): boolean {
	const q = query.trim().toLowerCase();
	if (!q) return true;
	if (options.isPublicSearch && evacuee.privacy?.search_excluded) return false;
	if (
		evacuee.first_name.toLowerCase().includes(q) ||
		evacuee.last_name.toLowerCase().includes(q) ||
		formatPersonName(evacuee).toLowerCase().includes(q) ||
		(evacuee.nickname?.toLowerCase().includes(q) ?? false)
	) {
		return true;
	}
	const cardNumber = evacuee.person_id?.number?.toLowerCase();
	if (cardNumber?.includes(q)) return true;
	const masked = maskNationalId(evacuee.person_id?.number).toLowerCase();
	if (masked.includes(q)) return true;
	const digitsOnly = q.replace(/\D/g, '');
	if (digitsOnly) {
		if (matchesEvacueePhoneSearch(evacuee, q)) return true;
		if (evacuee.person_id?.number?.replace(/\D/g, '').includes(digitsOnly)) return true;
	}
	return false;
}

/**
 * Age in years to display for an evacuee: prefers the stored `age` snapshot
 * (CR-057), falling back to deriving from `birth_year` (พ.ศ., +543 offset)
 * when `age` isn't set. Returns `null` when neither field is available.
 */
export function evacueeAgeYears(doc: {
	age?: number | null;
	birth_year?: number | null;
}): number | null {
	if (typeof doc.age === 'number') return doc.age;
	if (typeof doc.birth_year === 'number') return new Date().getFullYear() + 543 - doc.birth_year;
	return null;
}

/** Minimal zone shape for display lookup (shelter living zones). */
export type ZoneLabelSource = {
	code: string;
	name?: string | null;
	/** Abbreviation printed on the QR label (shelter `zones[].short_name`). */
	short_name?: string | null;
};

function findZone(
	code: string,
	zones: readonly ZoneLabelSource[] | null | undefined
): ZoneLabelSource | undefined {
	const lower = code.toLowerCase();
	return zones?.find((z) => z.code.toLowerCase() === lower);
}

/**
 * Name of a stay-zone code, or null when no zone is assigned. Prefers the shelter zone `name`
 * (matched case-insensitively) and falls back to the raw code only when no name is available.
 */
export function stayZoneName(
	zone: string | null | undefined,
	zones?: readonly ZoneLabelSource[] | null
): string | null {
	const code = zone?.trim();
	if (!code) return null;
	return findZone(code, zones)?.name?.trim() || code;
}

/**
 * Zone text for the printed QR label: the zone's short name, else its full name (the label cuts
 * one too long for the row with an ellipsis), else the raw code; null when no zone is assigned.
 */
export function labelZoneName(
	zone: string | null | undefined,
	zones?: readonly ZoneLabelSource[] | null
): string | null {
	const code = zone?.trim();
	if (!code) return null;
	const match = findZone(code, zones);
	return match?.short_name?.trim() || match?.name?.trim() || code;
}

/**
 * Display label for a stay-zone code. Prefer the shelter zone `name` when a
 * lookup list is provided; never surface internal codes like `z1` when a name
 * exists. Falls back to the raw code only when no name is available.
 */
export function zoneLabel(
	zone: string | null | undefined,
	zones?: readonly ZoneLabelSource[] | null
): string {
	return stayZoneName(zone, zones) ?? '—';
}

// ---------------------------------------------------------------- type guards

export const isEvacuee = (d: unknown): d is Evacuee =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'evacuee';
export const isMedical = (d: unknown): d is Medical =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'medical';
export const isHousehold = (d: unknown): d is Household =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'household';
export const isMovement = (d: unknown): d is Movement =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'movement';
export const isScreening = (d: unknown): d is Screening =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'screening';

export interface EwarSymptom {
	/** Persisted in `Screening.symptoms` — never rename. */
	id: string;
	emoji: string;
	/** Plain-Thai checkbox text staff read first. */
	label: string;
	/** Clinical / English term shown small under the label. */
	sublabel?: string;
}

export interface EwarSymptomGroup {
	title: string;
	symptoms: EwarSymptom[];
}

export const EWAR_SYMPTOM_GROUPS: EwarSymptomGroup[] = [
	{
		title: 'อาการเฝ้าระวังทั่วไปและเหตุฉุกเฉินอื่นๆ',
		symptoms: [
			{
				id: 'high_fever',
				emoji: '🔥',
				label: 'ไข้สูงเกิน 38.5 °C'
			},
			{
				id: 'trauma',
				emoji: '💥',
				label: 'ได้รับบาดเจ็บ',
				sublabel: 'Trauma'
			},
			{
				id: 'chemical_poisoning',
				emoji: '☠️',
				label: 'ได้รับสารเคมี / สารพิษ',
				sublabel: 'Chemical poisoning'
			}
		]
	},
	{
		title: 'กลุ่มอาการทางเดินหายใจ',
		symptoms: [
			{
				id: 'acute_respiratory',
				emoji: '😷',
				label: 'ติดเชื้อทางเดินหายใจเฉียบพลัน (ไอ เจ็บคอ หายใจลำบาก)',
				sublabel: 'Acute respiratory infection'
			}
		]
	},
	{
		title: 'กลุ่มอาการทางเดินอาหาร',
		symptoms: [
			{
				id: 'acute_watery_diarrhea',
				emoji: '💧',
				label: 'ท้องเสียถ่ายเป็นน้ำ (สงสัยอหิวาต์)',
				sublabel: 'อุจจาระร่วงเฉียบพลัน · Acute watery diarrhoea / Cholera'
			},
			{
				id: 'acute_bloody_diarrhea',
				emoji: '🩸',
				label: 'ถ่ายเป็นมูกเลือด (สงสัยโรคบิด)',
				sublabel: 'ท้องร่วงเป็นเลือด · Acute bloody diarrhoea / Shigellosis'
			},
			{
				id: 'typhoid',
				emoji: '🌡️',
				label: 'ไข้ไทฟอยด์',
				sublabel: 'Typhoid'
			}
		]
	},
	{
		title: 'กลุ่มโรคที่มีพาหะนำโรค',
		symptoms: [
			{
				id: 'dengue',
				emoji: '🦟',
				label: 'ไข้เลือดออก',
				sublabel: 'Dengue'
			},
			{
				id: 'malaria',
				emoji: '🤒',
				label: 'ไข้มาลาเรีย',
				sublabel: 'Malaria'
			}
		]
	},
	{
		title: 'กลุ่มโรคติดต่อรุนแรงและไข้ออกผื่น',
		symptoms: [
			{
				id: 'measles',
				emoji: '🔴',
				label: 'โรคหัด (ไข้ร่วมกับผื่น)',
				sublabel: 'Measles'
			},
			{
				id: 'pertussis',
				emoji: '😮‍💨',
				label: 'ไอกรน (ไอเป็นชุด ๆ)',
				sublabel: 'Pertussis'
			},
			{
				id: 'meningitis',
				emoji: '🧠',
				label: 'เยื่อหุ้มสมองอักเสบ (ไข้ ปวดหัว คอแข็ง)',
				sublabel: 'Meningitis'
			},
			{
				id: 'diphtheria',
				emoji: '🗣️',
				label: 'คอตีบ',
				sublabel: 'Diphtheria'
			}
		]
	},
	{
		title: 'กลุ่มอาการตับอักเสบ',
		symptoms: [
			{
				id: 'acute_jaundice_syndrome',
				emoji: '🟡',
				label: 'ตัวเหลือง ตาเหลืองเฉียบพลัน',
				sublabel: 'ภาวะดีซ่านเฉียบพลัน · Acute jaundice syndrome'
			},
			{
				id: 'Hepatitis A or E',
				emoji: '🦠',
				label: 'ไวรัสตับอักเสบ เอ หรือ อี',
				sublabel: 'Hepatitis A or E'
			}
		]
	},
	{
		title: 'กลุ่มอาการทางระบบประสาทและอื่นๆ',
		symptoms: [
			{
				id: 'acute_haemorrhagic_fever_syndrome',
				emoji: '🩸',
				label: 'ไข้ร่วมกับเลือดออกผิดปกติ',
				sublabel: 'กลุ่มอาการไข้เลือดออกรุนแรง · Acute haemorrhagic fever syndrome'
			},
			{
				id: 'tetanus',
				emoji: '🩹',
				label: 'บาดทะยัก',
				sublabel: 'Tetanus'
			},
			{
				id: 'acute_flaccid_paralysis',
				emoji: '🦿',
				label: 'แขนขาอ่อนแรงเฉียบพลัน (สงสัยโปลิโอ)',
				sublabel: 'กล้ามเนื้ออ่อนปวกเปียกเฉียบพลัน · Acute flaccid paralysis / Polio'
			}
		]
	}
];

/**
 * English mirror of `EWAR_SYMPTOM_GROUPS`: same group order, symptom ids and emoji; `sublabel`
 * keeps only the clinical term (the Thai groups prefix some with a Thai gloss).
 */
export const EWAR_SYMPTOM_GROUPS_EN: EwarSymptomGroup[] = [
	{
		title: 'General warning signs and other emergencies',
		symptoms: [
			{ id: 'high_fever', emoji: '🔥', label: 'High fever above 38.5 °C' },
			{ id: 'trauma', emoji: '💥', label: 'Injury', sublabel: 'Trauma' },
			{
				id: 'chemical_poisoning',
				emoji: '☠️',
				label: 'Chemical / toxin exposure',
				sublabel: 'Chemical poisoning'
			}
		]
	},
	{
		title: 'Respiratory symptoms',
		symptoms: [
			{
				id: 'acute_respiratory',
				emoji: '😷',
				label: 'Acute respiratory infection (cough, sore throat, difficulty breathing)',
				sublabel: 'Acute respiratory infection'
			}
		]
	},
	{
		title: 'Gastrointestinal symptoms',
		symptoms: [
			{
				id: 'acute_watery_diarrhea',
				emoji: '💧',
				label: 'Watery diarrhoea (suspected cholera)',
				sublabel: 'Acute watery diarrhoea / Cholera'
			},
			{
				id: 'acute_bloody_diarrhea',
				emoji: '🩸',
				label: 'Bloody stools (suspected dysentery)',
				sublabel: 'Acute bloody diarrhoea / Shigellosis'
			},
			{ id: 'typhoid', emoji: '🌡️', label: 'Typhoid fever', sublabel: 'Typhoid' }
		]
	},
	{
		title: 'Vector-borne diseases',
		symptoms: [
			{ id: 'dengue', emoji: '🦟', label: 'Dengue fever', sublabel: 'Dengue' },
			{ id: 'malaria', emoji: '🤒', label: 'Malaria', sublabel: 'Malaria' }
		]
	},
	{
		title: 'Severe infectious diseases and fever with rash',
		symptoms: [
			{ id: 'measles', emoji: '🔴', label: 'Measles (fever with rash)', sublabel: 'Measles' },
			{
				id: 'pertussis',
				emoji: '😮‍💨',
				label: 'Whooping cough (coughing fits)',
				sublabel: 'Pertussis'
			},
			{
				id: 'meningitis',
				emoji: '🧠',
				label: 'Meningitis (fever, headache, stiff neck)',
				sublabel: 'Meningitis'
			},
			{ id: 'diphtheria', emoji: '🗣️', label: 'Diphtheria', sublabel: 'Diphtheria' }
		]
	},
	{
		title: 'Liver inflammation symptoms',
		symptoms: [
			{
				id: 'acute_jaundice_syndrome',
				emoji: '🟡',
				label: 'Sudden yellowing of the skin and eyes',
				sublabel: 'Acute jaundice syndrome'
			},
			{
				id: 'Hepatitis A or E',
				emoji: '🦠',
				label: 'Viral hepatitis A or E',
				sublabel: 'Hepatitis A or E'
			}
		]
	},
	{
		title: 'Neurological and other symptoms',
		symptoms: [
			{
				id: 'acute_haemorrhagic_fever_syndrome',
				emoji: '🩸',
				label: 'Fever with unusual bleeding',
				sublabel: 'Acute haemorrhagic fever syndrome'
			},
			{ id: 'tetanus', emoji: '🩹', label: 'Tetanus', sublabel: 'Tetanus' },
			{
				id: 'acute_flaccid_paralysis',
				emoji: '🦿',
				label: 'Sudden limb weakness (suspected polio)',
				sublabel: 'Acute flaccid paralysis / Polio'
			}
		]
	}
];

export const ewarSymptomGroupsByLanguage: Record<LanguageCode, EwarSymptomGroup[]> = {
	th: EWAR_SYMPTOM_GROUPS,
	en: EWAR_SYMPTOM_GROUPS_EN
};

const EWAR_SYMPTOM_LABELS_BY_LANGUAGE: Record<LanguageCode, ReadonlyMap<string, string>> = {
	th: new Map(EWAR_SYMPTOM_GROUPS.flatMap((g) => g.symptoms.map((s) => [s.id, s.label] as const))),
	en: new Map(
		EWAR_SYMPTOM_GROUPS_EN.flatMap((g) => g.symptoms.map((s) => [s.id, s.label] as const))
	)
};

/** Plain-language label for a persisted `Screening.symptoms` id (Thai by default); unknown ids are shown as-is. */
export function ewarSymptomLabel(id: string, language: LanguageCode = 'th'): string {
	return EWAR_SYMPTOM_LABELS_BY_LANGUAGE[language].get(id) ?? id;
}
