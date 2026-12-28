// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { mintConsentStamp } from '$lib/features/consent/server';
import type { EvacueeConsentWrite } from './people';
import {
	EWAR_SYMPTOM_GROUPS,
	ewarSymptomLabel,
	canScanCheckIn,
	needsIntakeBeforeStay,
	createEvacuee,
	genderLabelTh,
	createDraftEvacueeFromCard,
	createKioskEvacueeFromCard,
	createMovement,
	createScreening,
	applyMovementToStay,
	buildKioskSelfCheckout,
	assertMovementAllowed,
	movementConflictMessage,
	canCheckInEvacuee,
	canCheckOutEvacuee,
	canChangeEvacueeZone,
	canCancelEvacueePreRegistration,
	canCancelHouseholdPreRegistration,
	canConfirmRoom,
	isPendingZoneArrivalConfirmation,
	listPendingZoneArrivalConfirmations,
	CHECK_IN_ELIGIBLE_STATUSES,
	CHECK_OUT_ELIGIBLE_STATUSES,
	resolveStatusChangeAction,
	canRevertStatusTo,
	listRevertTargets,
	resolveRevertZone,
	revertNeedsZone,
	normalizeCheckoutRemark,
	CHECKOUT_REASON_PRESETS,
	composeCheckoutReason,
	statusChangeHandlerKind,
	matchesEvacueePhoneSearch,
	matchesEvacueeSearch,
	zoneLabel,
	stayZoneName,
	labelZoneName,
	isEvacuee,
	createHousehold,
	isHousehold,
	migrateHouseholdV3ToV4,
	checkEvacueeHouseholdConflict,
	assertEvacueeHouseholdAssignment,
	planHouseholdZoneMove,
	assertHouseholdStatusTransition,
	HOUSEHOLD_STATUS_TRANSITIONS,
	householdStatusSchema,
	isActiveHouseholdStatus,
	peopleLabels,
	assertCheckoutDestination,
	deriveHouseholdStatus,
	evacueeInputSchema,
	station1EvacueeInputSchema,
	withoutBookingRef,
	triageLevelSchema,
	screeningInputSchema,
	householdPreRegisterEvacueeSchema,
	householdPreRegisterAddressFormSchema,
	householdPostArrivalAddressFormSchema,
	evacueePersonalEditFormSchema,
	evacueeEmergencyEditFormSchema,
	evacueeHealthEditFormSchema,
	formatPersonName,
	stayStatusSchema,
	STATUS_LABELS,
	CARD_NUMBER_MAX_LENGTH,
	cardNumberMaxLength,
	cardNumberEffectiveLength,
	clampCardNumber,
	personIdSchema,
	mintAnonymousId,
	isAnonymousId,
	replacePersonId,
	migrateVulnerableGroupCode,
	migrateVulnerableGroupCodes,
	admissionSupportsVulnerableGroup,
	mergeVulnerableGroupsAndSpecialNeeds,
	type CardSnapshot,
	housingTypeSchema,
	householdInputSchema,
	migratePetGroup,
	migratePetGroups,
	groupPetsBySpecies,
	petSpeciesLabel,
	checkoutDestinationTypeSchema,
	SHELTER_CLOSED_REASON,
	SHELTER_CLOSED_REASON_LABEL,
	movementReasonLabel,
	BACKFILL_IMPORT_REASON
} from './people';
import type { AuthorContext } from '$lib/db/model';
import type { Evacuee, ScreeningInput, StayStatus } from './people';
import { isUlid } from '$lib/db/ulid';
import { ConflictError } from '$lib/utils/errors';

const kioskConsent: EvacueeConsentWrite = {
	consent: {
		mode: 'full',
		health: false,
		...mintConsentStamp(new Date('2026-10-25T03:00:00.000Z')),
		channel: 'kiosk',
		given_by: 'self',
		giver_evacuee_id: null,
		recorded_verbally_by: null
	},
	searchExcluded: false
};

const ctx: AuthorContext = { shelterCode: 'SH001', createdBy: 'staff1' };

describe('card number max length by card type', () => {
	it('exposes max lengths matching household / Station 1 UI rules', () => {
		expect(CARD_NUMBER_MAX_LENGTH).toEqual({
			national_id: 13,
			passport: 9,
			pink_card: undefined,
			other: undefined,
			anonymous: undefined
		});
		expect(cardNumberMaxLength('national_id')).toBe(13);
		expect(cardNumberMaxLength('passport')).toBe(9);
		expect(cardNumberMaxLength('pink_card')).toBeUndefined();
		expect(cardNumberMaxLength('other')).toBeUndefined();
		expect(cardNumberMaxLength('anonymous')).toBeUndefined();
	});

	it('clamps national_id to digits and passport to 9 chars', () => {
		expect(clampCardNumber('national_id', '1-2345-67890-12-34')).toBe('1234567890123');
		expect(clampCardNumber('passport', 'AB1234567890')).toBe('AB1234567');
		expect(clampCardNumber('other', 'ABCDEFGHIJKLMNOP')).toBe('ABCDEFGHIJKLMNOP');
	});

	it('rejects person_id numbers longer than the type max via personIdSchema', () => {
		expect(
			personIdSchema.safeParse({ cardType: 'national_id', number: '12345678901234' }).success
		).toBe(false);
		expect(personIdSchema.safeParse({ cardType: 'passport', number: 'AB12345678' }).success).toBe(
			false
		);
		expect(personIdSchema.safeParse({ cardType: 'passport', number: 'AB1234567' }).success).toBe(
			true
		);
		expect(
			personIdSchema.safeParse({ cardType: 'other', number: 'ABCDEFGHIJKLMNOP' }).success
		).toBe(true);
	});

	it('rejects over-length passport on evacueePersonalEditFormSchema', () => {
		const result = evacueePersonalEditFormSchema.safeParse({
			firstName: 'Alex',
			lastName: 'Doe',
			nickname: '',
			birthYear: '',
			age: '',
			gender: 'other',
			phone: '',
			noPhone: true,
			cardType: 'passport',
			cardNumber: 'AB12345678',
			country: 'USA',
			religion: 'unknown'
		});
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.some((i) => i.path.includes('cardNumber'))).toBe(true);
		}
	});

	it('reports effective length digits-only for national_id', () => {
		expect(cardNumberEffectiveLength('national_id', '1-2345-67890-12-3')).toBe(13);
		expect(cardNumberEffectiveLength('passport', 'AB1234567')).toBe(9);
	});
});

describe('stayStatusSchema and STATUS_LABELS', () => {
	it('accepts arriving and room_confirmed', () => {
		expect(stayStatusSchema.parse('arriving')).toBe('arriving');
		expect(stayStatusSchema.parse('room_confirmed')).toBe('room_confirmed');
		expect(stayStatusSchema.parse('kiosk_registered')).toBe('kiosk_registered');
	});

	it('lists reserved (จอง) right after pre_registered for stays and households (CR-283)', () => {
		expect(stayStatusSchema.options.slice(0, 2)).toEqual(['pre_registered', 'reserved']);
		expect(householdStatusSchema.options.slice(0, 2)).toEqual(['pre_registered', 'reserved']);
		expect(STATUS_LABELS.reserved).toBe('จอง');
		expect(peopleLabels('en').stayStatus.reserved).toBe('Reserved');
	});

	it('contains arriving, room_confirmed, and checked_out in STATUS_LABELS with Thai labels', () => {
		expect(STATUS_LABELS.arriving).toBe('รายงานตัวแล้ว · รอจัดโซน');
		expect(STATUS_LABELS.room_confirmed).toBe('ยืนยันถึงโซนแล้ว');
		expect(STATUS_LABELS.checked_out).toBe('ออกจากศูนย์แล้ว');
		expect(STATUS_LABELS.kiosk_registered).toBe('ลงทะเบียนที่ตู้ (รอยืนยัน)');
	});
});

describe('vulnerable_groups vs special_needs', () => {
	it('defaults vulnerable_groups to [] and keeps special_needs independent', () => {
		const e = createEvacuee(
			{
				first_name: 'เปราะบาง',
				last_name: 'แยกฟิลด์',
				gender: 'other',
				phone: null,
				special_needs: ['ใช้ออกซิเจน'],
				vulnerable_groups: ['wheelchair', 'pregnant']
			},
			ctx,
			null
		);
		expect(e.vulnerable_groups).toEqual(['wheelchair', 'pregnant']);
		expect(e.special_needs).toEqual(['ใช้ออกซิเจน']);
		expect(e.schema_v).toBe(16);

		const bare = createEvacuee(
			{ first_name: 'A', last_name: 'B', gender: 'other', phone: null },
			ctx,
			null
		);
		expect(bare.vulnerable_groups).toEqual([]);
		expect(bare.special_needs).toEqual([]);
	});

	it('hard-migrates legacy VG codes elderly→elderly_dependent and disabled→disability_other', () => {
		expect(migrateVulnerableGroupCode('elderly')).toBe('elderly_dependent');
		expect(migrateVulnerableGroupCode('disabled')).toBe('disability_other');
		expect(migrateVulnerableGroupCode('chronic_illness')).toBe('chronic_illness');
		expect(migrateVulnerableGroupCode('wheelchair')).toBe('wheelchair');
		expect(migrateVulnerableGroupCodes(['elderly', 'disabled', 'infant'])).toEqual([
			'elderly_dependent',
			'disability_other',
			'infant'
		]);
	});

	it('admission_policy legacy elderly/disabled still match CR-112 capability codes', () => {
		expect(admissionSupportsVulnerableGroup(['elderly'], 'elderly_dependent')).toBe(true);
		expect(admissionSupportsVulnerableGroup(['disabled'], 'disability_other')).toBe(true);
		expect(admissionSupportsVulnerableGroup(['elderly_dependent'], 'elderly')).toBe(true);
		expect(admissionSupportsVulnerableGroup(['disability_other'], 'disabled')).toBe(true);
		expect(admissionSupportsVulnerableGroup(['wheelchair'], 'disability_other')).toBe(false);
		expect(admissionSupportsVulnerableGroup(undefined, 'elderly_dependent')).toBe(false);
	});

	it('merges Vulnerable Groups and Special Needs independently without cross-contaminating', () => {
		expect(
			mergeVulnerableGroupsAndSpecialNeeds(
				{ vulnerable_groups: ['elderly'], special_needs: ['ใช้ออกซิเจน'] },
				{ vulnerable_groups: ['pregnant'], special_needs: ['อาหารอ่อน'] }
			)
		).toEqual({
			vulnerable_groups: ['elderly_dependent', 'pregnant'],
			special_needs: ['ใช้ออกซิเจน', 'อาหารอ่อน']
		});
	});
});

describe('Anonymous ID', () => {
	it('mints ANON-{ulid} handles', () => {
		const id = mintAnonymousId();
		expect(id.startsWith('ANON-')).toBe(true);
		expect(isAnonymousId(id)).toBe(true);
		expect(isUlid(id.slice('ANON-'.length))).toBe(true);
	});

	it('createEvacuee with cardType anonymous persists a unique ANON-{ulid}', () => {
		const a = createEvacuee(
			{
				first_name: 'ไม่มี',
				last_name: 'บัตร',
				gender: 'other',
				phone: null,
				person_id: { cardType: 'anonymous' }
			},
			ctx,
			null
		);
		const b = createEvacuee(
			{
				first_name: 'อีกคน',
				last_name: 'ไม่มีบัตร',
				gender: 'other',
				phone: null,
				person_id: { cardType: 'anonymous', number: '' }
			},
			ctx,
			null
		);
		expect(a.schema_v).toBe(16);
		expect(a.person_id?.cardType).toBe('anonymous');
		expect(isAnonymousId(a.person_id?.number ?? '')).toBe(true);
		expect(b.person_id?.number).not.toBe(a.person_id?.number);
		expect(a.country).toBe('THAILAND');
	});

	it('finds an Evacuee by Anonymous ID via matchesEvacueeSearch', () => {
		const e = createEvacuee(
			{
				first_name: 'ค้นหา',
				last_name: 'อนนาม',
				gender: 'other',
				phone: null,
				person_id: { cardType: 'anonymous' }
			},
			ctx,
			null
		);
		const anon = e.person_id!.number!;
		expect(matchesEvacueeSearch(e, anon)).toBe(true);
		expect(matchesEvacueeSearch(e, anon.toLowerCase())).toBe(true);
		expect(matchesEvacueeSearch(e, anon.slice(5, 15))).toBe(true);
		expect(matchesEvacueeSearch(e, 'ANON-NOTREAL')).toBe(false);
	});

	it('replacePersonId swaps Anonymous ID for a real card without a separate Person entity', () => {
		const e = createEvacuee(
			{
				first_name: 'สมศรี',
				last_name: 'มีบัตรทีหลัง',
				gender: 'female',
				phone: '0811111111',
				person_id: { cardType: 'anonymous' }
			},
			ctx,
			null
		);
		const replaced = replacePersonId(e, {
			cardType: 'national_id',
			number: '1103700123458'
		});
		expect(replaced.person_id).toEqual({
			cardType: 'national_id',
			number: '1103700123458'
		});
		expect(replaced._id).toBe(e._id);
		expect(isAnonymousId(replaced.person_id?.number ?? '')).toBe(false);
	});

	it('requires country and defaults Registration input to THAILAND', () => {
		expect(evacueeInputSchema.safeParse({}).success).toBe(false);
		const parsed = evacueeInputSchema.parse({
			first_name: 'A',
			last_name: 'B',
			gender: 'other',
			phone: null
		});
		expect(parsed.country).toBe('THAILAND');
		expect(personIdSchema.safeParse({ cardType: 'anonymous' }).success).toBe(true);
	});
});

describe('createEvacuee', () => {
	it('stamps the envelope and applies spec defaults', () => {
		const e = createEvacuee(
			{ first_name: '  สมชาย ', last_name: 'ใจดี', gender: 'male', phone: '0812345678' },
			ctx,
			null
		);
		expect(e._id.startsWith('evacuee:')).toBe(true);
		expect(e.type).toBe('evacuee');
		expect(e.schema_v).toBe(16);
		expect(e.shelter_code).toBe('SH001');
		expect(e.created_by).toBe('staff1');
		expect(e.created_at).toBe(e.updated_at);
		expect(e.first_name).toBe('สมชาย'); // trimmed
		expect(e.privacy).toEqual({ search_excluded: false });
		expect(e.current_stay.status).toBe('pre_registered');
		expect(e.country).toBe('THAILAND');
		expect(e.special_needs).toEqual([]);
		expect(e.registered_via).toBe('staff');
		expect(isEvacuee(e)).toBe(true);
	});

	it('stamps schema_v: 11 and supports status arriving', () => {
		const e = createEvacuee(
			{
				first_name: 'วิภา',
				last_name: 'สุขใจ',
				gender: 'female',
				phone: '0899999999',
				status: 'arriving'
			},
			ctx,
			null
		);
		expect(e.schema_v).toBe(16);
		expect(e.current_stay.status).toBe('arriving');
	});

	it('creates evacuee from card snapshot with schema_v 16, arriving, and registered_via kiosk', () => {
		const card = {
			citizen_id: '1234567890121',
			title_th: 'นาย',
			first_name_th: 'สมศักดิ์',
			last_name_th: 'รักชาติ',
			gender: 'male' as const,
			birth_year_ce: 1990,
			age: 36,
			scanned_at: '2026-08-29T10:00:00Z',
			device_id: 'DEV-01',
			station_name: 'จุดสแกน Kiosk 1'
		};
		const kioskEv = createDraftEvacueeFromCard(card, ctx, kioskConsent);
		expect(kioskEv._id.startsWith('evacuee:')).toBe(true);
		expect(kioskEv.type).toBe('evacuee');
		expect(kioskEv.schema_v).toBe(16);
		expect(kioskEv.consent).toEqual(kioskConsent.consent);
		expect(kioskEv.first_name).toBe('สมศักดิ์');
		expect(kioskEv.last_name).toBe('รักชาติ');
		expect(kioskEv.birth_year).toBe(2533);
		expect(kioskEv.age).toBe(36);
		expect(kioskEv.current_stay.status).toBe('arriving');
		expect(kioskEv.household_id).toBeNull();
		expect(kioskEv.registered_via).toBe('kiosk');
		expect(kioskEv.person_id?.number).toBe('1234567890121');
		expect(kioskEv.card_snapshot?.station_name).toBe('จุดสแกน Kiosk 1');
	});

	it('uses a persisted kiosk photo id and never stores the card photo base64 in the snapshot', () => {
		const card = {
			citizen_id: '1234567890123',
			first_name_th: 'สมชาย',
			photo_base64: 'data:image/jpeg;base64,/9j/AA=='
		} as CardSnapshot;
		const evacuee = createKioskEvacueeFromCard(
			card,
			ctx,
			kioskConsent,
			'image:01ARZ3NDEKTSV4RRFFQ69G5FAV'
		);
		expect(evacuee.photo).toBe('image:01ARZ3NDEKTSV4RRFFQ69G5FAV');
		expect(evacuee.card_snapshot).not.toHaveProperty('photo_base64');
	});

	it('creates draft evacuee and calculates age automatically from birth_year_ce when age is not provided', () => {
		const card = {
			citizen_id: '1234567890121',
			first_name_th: 'วิชัย',
			last_name_th: 'ใจดี',
			birth_year_ce: 1996,
			scanned_at: '2026-08-29T10:00:00Z',
			device_id: 'DEV-01'
		};
		const draft = createDraftEvacueeFromCard(card, ctx, kioskConsent);
		expect(draft.birth_year).toBe(2539);
		expect(draft.age).toBe(new Date().getFullYear() + 543 - 2539);
	});

	it('accepts "no phone" as null', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'other', phone: null },
			ctx,
			null
		);
		expect(e.phone).toBeNull();
	});

	// CR-070 D-REG-VIA — public booking writes `web`; the enum stays additive so
	// existing `app` / `import` / `paper` docs need no backfill.
	it('carries registered_via "web" for public bookings', () => {
		const e = createEvacuee(
			{
				first_name: 'ก',
				last_name: 'ข',
				gender: 'female',
				phone: '0812345678',
				registered_via: 'web'
			},
			ctx,
			null
		);
		expect(e.registered_via).toBe('web');
		expect(e.current_stay.status).toBe('pre_registered');
	});

	it('rejects an unknown registration channel', () => {
		expect(() =>
			createEvacuee(
				{
					first_name: 'ก',
					last_name: 'ข',
					gender: 'male',
					phone: '0812345678',
					// `api` became valid with CR-154; anything outside the enum is still rejected.
					registered_via: 'fax' as never
				},
				ctx,
				null
			)
		).toThrow();
	});

	it('rejects an empty first name', () => {
		expect(() =>
			createEvacuee({ first_name: '  ', last_name: 'ข', gender: 'male', phone: null }, ctx, null)
		).toThrow();
	});

	it('allows an empty last name for mononyms (CR-106 FR-18)', () => {
		const e = createEvacuee(
			{ first_name: 'Aung San', last_name: '  ', gender: 'male', phone: null, country: 'MYANMAR' },
			ctx,
			null
		);
		expect(e.first_name).toBe('Aung San');
		expect(e.last_name).toBe('');
	});

	it('defaults photo to absent, and carries it through when set (CR-054)', () => {
		const withoutPhoto = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'other', phone: null },
			ctx,
			null
		);
		expect(withoutPhoto.photo).toBeUndefined();

		const withPhoto = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'other', phone: null, photo: 'image:01H...' },
			ctx,
			null
		);
		expect(withPhoto.photo).toBe('image:01H...');
	});
});

describe('household wizard schemas', () => {
	it('requires identity and emergency contact for pre-registration with Thai errors', () => {
		const result = householdPreRegisterEvacueeSchema.safeParse({
			first_name: 'สมชาย',
			last_name: 'ใจดี',
			gender: 'male',
			phone: '0812345678',
			person_id: { cardType: 'national_id', number: '' },
			emergency_contact: { name: '', phone: '', relation: 'contact' }
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.map((issue) => issue.message)).toEqual(
				expect.arrayContaining([
					'กรุณากรอกเลขประจำตัวหรือเลขที่เอกสาร',
					'กรุณากรอกชื่อ-นามสกุลผู้ติดต่อฉุกเฉิน',
					'กรุณากรอกเบอร์ติดต่อฉุกเฉินให้ครบ 10 หลัก'
				])
			);
		}
	});

	it('validates all required pre-registration address fields', () => {
		const result = householdPreRegisterAddressFormSchema.safeParse({
			addressNo: '',
			villageNo: '',
			subdistrict: '',
			district: '',
			province: '',
			postalCode: '',
			municipalityZone: '',
			community: ''
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues).toHaveLength(8);
			expect(result.error.issues.every((issue) => /[ก-๙]/.test(issue.message))).toBe(true);
		}
	});

	it('keeps post-arrival notes optional while validating the base address', () => {
		const result = householdPostArrivalAddressFormSchema.safeParse({
			addressNo: '12/3',
			villageNo: '',
			subdistrict: 'หาดใหญ่',
			district: 'หาดใหญ่',
			province: 'สงขลา',
			postalCode: '',
			municipalityZone: '',
			community: ''
		});

		expect(result.success).toBe(true);
		if (result.success) expect(result.data.notes).toBe('');
	});
});

describe('station1EvacueeInputSchema emergency contact', () => {
	const base = { first_name: 'ก', last_name: 'ข', gender: 'male' as const, phone: null };

	it('keeps emergency contact optional on evacueeInputSchema for kiosk and import', () => {
		expect(evacueeInputSchema.safeParse(base).success).toBe(true);
	});

	it('accepts a missing or blank emergency contact on Station 1', () => {
		expect(station1EvacueeInputSchema.safeParse(base).success).toBe(true);

		const blank = station1EvacueeInputSchema.safeParse({
			...base,
			emergency_contact: { name: '', phone: '', relation: '' }
		});
		expect(blank.success).toBe(true);
		if (blank.success) {
			expect(blank.data.emergency_contact).toBeUndefined();
		}
	});

	it('rejects a partial emergency contact on Station 1', () => {
		const partial = station1EvacueeInputSchema.safeParse({
			...base,
			emergency_contact: { name: 'มานี', phone: '', relation: '' }
		});
		expect(partial.success).toBe(false);
		if (!partial.success) {
			expect(partial.error.issues.map((issue) => issue.message)).toEqual(
				expect.arrayContaining([
					'กรุณากรอกเบอร์ติดต่อฉุกเฉินให้ครบ 10 หลัก',
					'กรุณาระบุความสัมพันธ์ของผู้ติดต่อฉุกเฉิน'
				])
			);
		}
	});

	it('normalises a formatted emergency phone and rejects a 9-digit landline (CR-210)', () => {
		const ok = station1EvacueeInputSchema.safeParse({
			...base,
			emergency_contact: { name: 'มานี', phone: '081-234-5678', relation: 'มารดา' }
		});
		expect(ok.success).toBe(true);
		if (ok.success) expect(ok.data.emergency_contact?.phone).toBe('0812345678');

		const landline = station1EvacueeInputSchema.safeParse({
			...base,
			emergency_contact: { name: 'มานี', phone: '022222222', relation: 'มารดา' }
		});
		expect(landline.success).toBe(false);
	});

	it('accepts a complete emergency contact on Station 1', () => {
		const result = station1EvacueeInputSchema.safeParse({
			...base,
			emergency_contact: { name: 'มานี', phone: '0812345678', relation: 'มารดา' }
		});
		expect(result.success).toBe(true);
	});
});

describe('evacueeInputSchema birth_year', () => {
	const base = { first_name: 'ก', last_name: 'ข', gender: 'male' as const, phone: null };

	it('accepts a plausible birth_year (พ.ศ.)', () => {
		const result = evacueeInputSchema.safeParse({ ...base, birth_year: 2530 });
		expect(result.success).toBe(true);
	});

	it('leaves birth_year optional', () => {
		const result = evacueeInputSchema.safeParse(base);
		expect(result.success).toBe(true);
	});

	it('rejects a birth_year implying an age over 150 years', () => {
		const currentBEYear = new Date().getFullYear() + 543;
		const minBirthYearBE = currentBEYear - 150;
		const result = evacueeInputSchema.safeParse({ ...base, birth_year: minBirthYearBE - 1 });
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.map((i) => i.message)).toContain(
				`ปีเกิด (พ.ศ.) ต้องอยู่ระหว่าง ${minBirthYearBE}–${currentBEYear}`
			);
		}
	});

	it('accepts a birth_year implying an age of exactly 150 years (CR-148 inclusive bound)', () => {
		const currentBEYear = new Date().getFullYear() + 543;
		const result = evacueeInputSchema.safeParse({ ...base, birth_year: currentBEYear - 150 });
		expect(result.success).toBe(true);
	});

	it('rejects a birth_year that is not 4 digits (CR-148)', () => {
		const result = evacueeInputSchema.safeParse({ ...base, birth_year: 253 });
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.map((i) => i.message)).toContain('กรุณากรอกปีเกิด 4 หลัก');
		}
	});

	it('accepts a newborn — birth_year equal to the current year (age 0)', () => {
		const currentBEYear = new Date().getFullYear() + 543;
		const result = evacueeInputSchema.safeParse({ ...base, birth_year: currentBEYear });
		expect(result.success).toBe(true);
	});

	it('rejects a birth_year in the future', () => {
		const currentBEYear = new Date().getFullYear() + 543;
		const result = evacueeInputSchema.safeParse({ ...base, birth_year: currentBEYear + 1 });
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues.map((i) => i.message)).toContain(
				`ปีเกิด (พ.ศ.) ต้องอยู่ระหว่าง ${currentBEYear - 150}–${currentBEYear}`
			);
		}
	});
});

describe('evacueePersonalEditFormSchema age', () => {
	it('accepts newborn age 0 without treating it as empty', () => {
		const currentBEYear = new Date().getFullYear() + 543;
		const result = evacueePersonalEditFormSchema.safeParse({
			firstName: 'ทารก',
			lastName: 'แรกเกิด',
			nickname: '',
			birthYear: String(currentBEYear),
			age: '0',
			gender: 'other',
			phone: '',
			noPhone: true,
			cardType: 'national_id',
			cardNumber: '',
			country: 'THAILAND',
			religion: 'unknown'
		});

		expect(result.success).toBe(true);
	});

	it('allows an empty lastName (CR-106 FR-18)', () => {
		const result = evacueePersonalEditFormSchema.safeParse({
			firstName: 'Suu Kyi',
			lastName: '',
			nickname: '',
			birthYear: '',
			age: '',
			gender: 'female',
			phone: '',
			noPhone: true,
			cardType: 'passport',
			cardNumber: 'AB1234567',
			country: 'MYANMAR',
			religion: 'buddhist'
		});

		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.lastName).toBe('');
		}
	});
});

describe('formatPersonName', () => {
	it('joins first and last name', () => {
		expect(formatPersonName({ first_name: 'สมชาย', last_name: 'ใจดี' })).toBe('สมชาย ใจดี');
	});

	it('omits empty last name without trailing space', () => {
		expect(formatPersonName({ first_name: 'Aung San', last_name: '' })).toBe('Aung San');
		expect(formatPersonName({ first_name: 'Aung San', last_name: '   ' })).toBe('Aung San');
	});
});

describe('evacueeHealthEditFormSchema temperature', () => {
	const base = {
		bloodGroup: 'unknown' as const,
		careTrack: 'normal' as const,
		conditions: '',
		medications: '',
		allergies: '',
		medicalNotes: '',
		screeningNotes: '',
		selectedSymptoms: [],
		referral: false,
		specialNeeds: []
	};

	// `<input type="number">` bindings hand us a number, so the schema must take one as-is.
	it('accepts the number a number input binds', () => {
		const result = evacueeHealthEditFormSchema.safeParse({ ...base, temperature: 37.5 });

		expect(result.success).toBe(true);
		expect(result.data?.temperature).toBe(37.5);
	});

	it('accepts null for a cleared field', () => {
		const result = evacueeHealthEditFormSchema.safeParse({ ...base, temperature: null });

		expect(result.success).toBe(true);
		expect(result.data?.temperature).toBeNull();
	});

	it('rejects a temperature outside 30–45 °C', () => {
		for (const temperature of [29.9, 45.1]) {
			const result = evacueeHealthEditFormSchema.safeParse({ ...base, temperature });

			expect(result.success).toBe(false);
			expect(result.error?.issues[0].message).toBe('อุณหภูมิต้องอยู่ระหว่าง 30 ถึง 45 °C');
		}
	});

	it('accepts the 30 and 45 °C bounds', () => {
		for (const temperature of [30, 45]) {
			expect(evacueeHealthEditFormSchema.safeParse({ ...base, temperature }).success).toBe(true);
		}
	});

	it('supports Station 2 aligned fields with defaults', () => {
		const result = evacueeHealthEditFormSchema.safeParse({
			careTrack: 'fast_track',
			conditions: 'ความดันสูง',
			medications: 'Amlodipine',
			allergies: 'ไม่มี',
			generalSymptoms: 'ปวดศีรษะเล็กน้อย',
			vulnerableGroups: ['elderly_dependent', 'wheelchair'],
			specialNeeds: ['ต้องการไม้เท้า'],
			selectedSymptoms: ['fever']
		});

		expect(result.success).toBe(true);
		expect(result.data?.vulnerableGroups).toEqual(['elderly_dependent', 'wheelchair']);
		expect(result.data?.generalSymptoms).toBe('ปวดศีรษะเล็กน้อย');
		expect(result.data?.careTrack).toBe('fast_track');
	});
});

describe('movement → current_stay', () => {
	it('check_in moves the snapshot to active at the event time', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const m = createMovement(
			{
				evacuee_id: e._id,
				action: 'check_in',
				zone: 'Z1',
				occurred_at: '2026-06-11T03:00:00.000Z'
			},
			ctx
		);
		const updated = applyMovementToStay(e, m);
		expect(updated.current_stay.status).toBe('active');
		expect(updated.current_stay.zone).toBe('Z1');
		expect(updated.current_stay.since).toBe('2026-06-11T03:00:00.000Z');
	});

	it('allows check_in transition from arriving to active via applyMovementToStay', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const arriving = {
			...e,
			current_stay: { status: 'arriving' as const, zone: null, since: e.current_stay.since }
		};
		expect(canCheckInEvacuee(arriving)).toBe(true);

		const m = createMovement(
			{
				evacuee_id: e._id,
				action: 'check_in',
				zone: 'Z1',
				occurred_at: '2026-06-11T03:00:00.000Z'
			},
			ctx
		);
		const updated = applyMovementToStay(arriving, m);
		expect(updated.current_stay.status).toBe('active');
		expect(updated.current_stay.zone).toBe('Z1');
		expect(updated.current_stay.since).toBe('2026-06-11T03:00:00.000Z');
	});

	it('allows check_in from eligible stay statuses only', () => {
		const statuses = [
			'pre_registered',
			'arriving',
			'temporary_leave',
			'checked_out',
			'transferred',
			'active',
			'deceased',
			'cancelled'
		] as const;

		const base = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);

		const allowed = statuses.filter((status) =>
			canCheckInEvacuee({
				...base,
				current_stay: { status, zone: null, since: base.current_stay.since }
			})
		);

		expect(allowed).toEqual([
			'pre_registered',
			'arriving',
			'temporary_leave',
			'checked_out',
			'transferred'
		]);
		expect(
			canCheckInEvacuee({
				...base,
				current_stay: { status: 'kiosk_registered', zone: null, since: base.current_stay.since }
			})
		).toBe(false);
	});

	it('rejects check_in from deceased (terminal status)', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const deceased = {
			...e,
			current_stay: { status: 'deceased' as const, zone: null, since: e.current_stay.since }
		};
		expect(canCheckInEvacuee(deceased)).toBe(false);
		expect(canCheckOutEvacuee(deceased)).toBe(false);
		expect(() => assertMovementAllowed(deceased, 'check_in')).toThrow(/เสียชีวิต/);

		const m = createMovement({ evacuee_id: e._id, action: 'check_in', zone: null }, ctx);
		expect(() => applyMovementToStay(deceased, m)).toThrow(/เสียชีวิต/);
	});

	it('rejects movement from cancelled stay (terminal status)', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const cancelled = {
			...e,
			current_stay: { status: 'cancelled' as const, zone: null, since: e.current_stay.since }
		};
		expect(canCheckInEvacuee(cancelled)).toBe(false);
		expect(canCancelEvacueePreRegistration(cancelled)).toBe(false);
		expect(() => assertMovementAllowed(cancelled, 'check_in')).toThrow(/ยกเลิก/);
	});

	it('canCancel* helpers allow pending registration stays', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		expect(canCancelEvacueePreRegistration(e)).toBe(true);
		expect(
			canCancelEvacueePreRegistration({
				...e,
				current_stay: { status: 'kiosk_registered', zone: null, since: e.current_stay.since }
			})
		).toBe(true);
		const reserved = {
			...e,
			current_stay: { status: 'reserved' as const, zone: null, since: e.current_stay.since }
		};
		expect(canCancelEvacueePreRegistration(reserved)).toBe(true);
		expect(canCheckInEvacuee(reserved)).toBe(true);
		expect(needsIntakeBeforeStay(reserved)).toBe(true);
		expect(canScanCheckIn(reserved)).toBe(false);
		expect(resolveRevertZone({ zone: 'Z1' }, 'reserved')).toBeNull();
		const hh = createHousehold(
			{
				label: 'บ้านทดสอบ',
				head_evacuee_id: e._id,
				status: 'pre_registered',
				municipality_zone: null,
				community: null,
				pets: [],
				vehicles: []
			},
			ctx
		);
		expect(canCancelHouseholdPreRegistration(hh)).toBe(true);
		expect(canCancelHouseholdPreRegistration({ ...hh, status: 'reserved' })).toBe(true);
		expect(canCancelHouseholdPreRegistration({ ...hh, status: 'checked_in' })).toBe(false);
	});

	it('rejects check_out unless status is active or room_confirmed, and requires reason', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		expect(canCheckOutEvacuee(e)).toBe(false);
		expect(() => assertMovementAllowed(e, 'check_out', { reason: 'กลับบ้าน' })).toThrow(
			/เช็คเอาต์/
		);

		const active = {
			...e,
			current_stay: { status: 'active' as const, zone: 'Z1', since: e.current_stay.since }
		};
		expect(() => assertMovementAllowed(active, 'check_out')).toThrow(/เหตุผล/);
		expect(() => assertMovementAllowed(active, 'check_out', { reason: 'กลับบ้าน' })).not.toThrow();

		const confirmed = {
			...e,
			current_stay: { status: 'room_confirmed' as const, zone: 'Z1', since: e.current_stay.since }
		};
		expect(canCheckOutEvacuee(confirmed)).toBe(true);
		expect(() =>
			assertMovementAllowed(confirmed, 'check_out', { notes: ' ย้ายออก ' })
		).not.toThrow();
	});

	it('confirm_room moves active → room_confirmed and lists pending confirmations', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const active = {
			...e,
			current_stay: { status: 'active' as const, zone: 'Z1', since: e.current_stay.since }
		};
		expect(canConfirmRoom(active)).toBe(true);
		expect(isPendingZoneArrivalConfirmation(active)).toBe(true);
		expect(listPendingZoneArrivalConfirmations([active, e])).toEqual([active]);

		const m = createMovement(
			{
				evacuee_id: e._id,
				action: 'confirm_room',
				zone: 'Z1',
				occurred_at: '2026-09-03T05:00:00.000Z'
			},
			ctx
		);
		const updated = applyMovementToStay(active, m);
		expect(updated.current_stay.status).toBe('room_confirmed');
		expect(updated.current_stay.zone).toBe('Z1');
		expect(canConfirmRoom(updated)).toBe(false);
		expect(isPendingZoneArrivalConfirmation(updated)).toBe(false);

		expect(() => assertMovementAllowed(e, 'confirm_room')).toThrow(/ยืนยันถึงโซน/);
	});

	it('zone_change keeps status and updates zone from active or room_confirmed', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const active = {
			...e,
			current_stay: { status: 'active' as const, zone: 'Z1', since: e.current_stay.since }
		};
		expect(canChangeEvacueeZone(active)).toBe(true);
		const m = createMovement(
			{
				evacuee_id: e._id,
				action: 'zone_change',
				zone: 'Z2',
				occurred_at: '2026-09-03T04:00:00.000Z'
			},
			ctx
		);
		const updated = applyMovementToStay(active, m);
		expect(updated.current_stay.status).toBe('active');
		expect(updated.current_stay.zone).toBe('Z2');
		expect(updated.current_stay.since).toBe('2026-09-03T04:00:00.000Z');

		const confirmed = {
			...e,
			current_stay: { status: 'room_confirmed' as const, zone: 'Z1', since: e.current_stay.since }
		};
		expect(canChangeEvacueeZone(confirmed)).toBe(true);
		const rezoned = applyMovementToStay(confirmed, m);
		expect(rezoned.current_stay.status).toBe('room_confirmed');
		expect(rezoned.current_stay.zone).toBe('Z2');
	});

	it('rejects zone_change without destination or from non-active', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		expect(canChangeEvacueeZone(e)).toBe(false);
		const active = {
			...e,
			current_stay: { status: 'active' as const, zone: 'Z1', since: e.current_stay.since }
		};
		const m = createMovement({ evacuee_id: e._id, action: 'zone_change', zone: null }, ctx);
		expect(() => applyMovementToStay(active, m)).toThrow(/โซนปลายทาง/);
	});

	it('bulk rezone candidate filter (canChangeEvacueeZone) excludes discharged household members', () => {
		const base = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const withStatus = (status: StayStatus) => ({
			...base,
			current_stay: { status, zone: 'Z1', since: base.current_stay.since }
		});
		// A household mid-rezone: some still on-site, some already discharged/left.
		const household = [
			withStatus('active'),
			withStatus('room_confirmed'),
			withStatus('checked_out'),
			withStatus('transferred'),
			withStatus('deceased')
		];
		const candidates = household.filter(canChangeEvacueeZone);
		expect(candidates.map((e) => e.current_stay.status)).toEqual(['active', 'room_confirmed']);
	});

	it('never drops or nulls household_id across check_in, confirm_room, zone_change, and check_out (FR-14)', () => {
		const e = {
			...createEvacuee({ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null }, ctx, null),
			household_id: 'household:shared'
		};

		const checkedIn = applyMovementToStay(
			e,
			createMovement({ evacuee_id: e._id, action: 'check_in', zone: 'Z1' }, ctx)
		);
		expect(checkedIn.household_id).toBe('household:shared');

		const confirmed = applyMovementToStay(
			checkedIn,
			createMovement({ evacuee_id: e._id, action: 'confirm_room', zone: 'Z1' }, ctx)
		);
		expect(confirmed.household_id).toBe('household:shared');

		const rezoned = applyMovementToStay(
			confirmed,
			createMovement({ evacuee_id: e._id, action: 'zone_change', zone: 'Z2' }, ctx)
		);
		expect(rezoned.household_id).toBe('household:shared');

		const checkedOut = applyMovementToStay(
			rezoned,
			createMovement(
				{ evacuee_id: e._id, action: 'check_out', zone: null, reason: 'กลับบ้าน' },
				ctx
			)
		);
		expect(checkedOut.household_id).toBe('household:shared');
	});

	it('allows check_in from eligible stay statuses only', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		expect(canCheckInEvacuee(e)).toBe(true); // pre_registered
		expect(CHECK_IN_ELIGIBLE_STATUSES).toContain('pre_registered');
		expect(CHECK_IN_ELIGIBLE_STATUSES).not.toContain('kiosk_registered');
		expect(CHECK_OUT_ELIGIBLE_STATUSES).toEqual(['active', 'room_confirmed']);

		const active = {
			...e,
			current_stay: { status: 'active' as const, zone: 'Z1', since: e.current_stay.since }
		};
		expect(canCheckInEvacuee(active)).toBe(false);
		expect(canCheckOutEvacuee(active)).toBe(true);
	});

	it('rejects transfer_out / leave_temporary unless status is active or room_confirmed', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		expect(() => assertMovementAllowed(e, 'transfer_out')).toThrow(/ย้ายออก/);
		expect(() => assertMovementAllowed(e, 'leave_temporary')).toThrow(/ลาชั่วคราว/);

		const active = {
			...e,
			current_stay: { status: 'active' as const, zone: 'Z1', since: e.current_stay.since }
		};
		expect(() => assertMovementAllowed(active, 'transfer_out')).not.toThrow();
		expect(() => assertMovementAllowed(active, 'leave_temporary')).not.toThrow();

		const confirmed = {
			...e,
			current_stay: { status: 'room_confirmed' as const, zone: 'Z1', since: e.current_stay.since }
		};
		expect(() => assertMovementAllowed(confirmed, 'transfer_out')).not.toThrow();
		expect(() => assertMovementAllowed(confirmed, 'leave_temporary')).not.toThrow();
	});

	it('movementConflictMessage gives friendly Thai copy for a write conflict, and falls through otherwise', () => {
		expect(movementConflictMessage(new ConflictError('evacuee:01J'))).toBe(
			'ข้อมูลถูกแก้ไขจากที่อื่นแล้ว กรุณาโหลดข้อมูลใหม่แล้วลองอีกครั้ง'
		);
		expect(movementConflictMessage(new Error('การเช็คอินต้องระบุโซน'))).toBe(
			'การเช็คอินต้องระบุโซน'
		);
		expect(movementConflictMessage('not an error')).toBe('บันทึกไม่สำเร็จ');
	});

	it('rejects check_in without a zone', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const m = createMovement({ evacuee_id: e._id, action: 'check_in', zone: null }, ctx);
		expect(() => applyMovementToStay(e, m)).toThrow(/โซน/);
	});

	it('rejects return_from_leave — leave return is Check-in → active only (CR-112 A1)', () => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const onLeave = {
			...e,
			current_stay: {
				status: 'temporary_leave' as const,
				zone: 'Z1',
				since: e.current_stay.since
			}
		};
		expect(() => assertMovementAllowed(onLeave, 'return_from_leave')).toThrow(/เช็คอิน/);
		const m = createMovement({ evacuee_id: e._id, action: 'return_from_leave', zone: 'Z1' }, ctx);
		expect(() => applyMovementToStay(onLeave, m)).toThrow(/เช็คอิน/);

		const checkIn = createMovement({ evacuee_id: e._id, action: 'check_in', zone: 'Z1' }, ctx);
		const returned = applyMovementToStay(onLeave, checkIn);
		expect(returned.current_stay.status).toBe('active');
		expect(returned.current_stay.zone).toBe('Z1');
	});
});

describe('resolveStatusChangeAction', () => {
	it('returns null when the status is unchanged', () => {
		expect(resolveStatusChangeAction('active', 'active')).toBeNull();
	});

	it('resolves active → room_confirmed to confirm_room', () => {
		expect(resolveStatusChangeAction('active', 'room_confirmed')).toBe('confirm_room');
		// No normal action fits: the manual override (revert_status) covers it (CR-262 A1).
		expect(resolveStatusChangeAction('pre_registered', 'room_confirmed')).toBe('revert_status');
	});

	it('falls back to revert_status when no normal action fits (CR-262 A1)', () => {
		expect(resolveStatusChangeAction('pre_registered', 'checked_out')).toBe('revert_status');
		expect(resolveStatusChangeAction('checked_out', 'temporary_leave')).toBe('revert_status');
		expect(resolveStatusChangeAction('checked_out', 'transferred')).toBe('revert_status');
	});

	it('resolves a way out of the terminal statuses (deceased, cancelled) to revert_status', () => {
		expect(resolveStatusChangeAction('deceased', 'active')).toBe('revert_status');
		expect(resolveStatusChangeAction('cancelled', 'active')).toBe('revert_status');
	});

	it('resolves valid transitions to their movement action', () => {
		expect(resolveStatusChangeAction('pre_registered', 'active')).toBe('check_in');
		expect(resolveStatusChangeAction('active', 'checked_out')).toBe('check_out');
		expect(resolveStatusChangeAction('active', 'transferred')).toBe('transfer_out');
		expect(resolveStatusChangeAction('active', 'temporary_leave')).toBe('leave_temporary');
		expect(resolveStatusChangeAction('active', 'deceased')).toBe('mark_deceased');
	});

	it('resolves temporary_leave → active via check_in (zone required; not return_from_leave)', () => {
		expect(resolveStatusChangeAction('temporary_leave', 'active')).toBe('check_in');
		expect(CHECK_IN_ELIGIBLE_STATUSES).toContain('temporary_leave');

		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		const onLeave = {
			...e,
			current_stay: {
				status: 'temporary_leave' as const,
				zone: 'Z1',
				since: e.current_stay.since
			}
		};
		expect(canCheckInEvacuee(onLeave)).toBe(true);
		const withoutZone = createMovement({ evacuee_id: e._id, action: 'check_in', zone: null }, ctx);
		expect(() => applyMovementToStay(onLeave, withoutZone)).toThrow(/โซน/);

		const withZone = createMovement(
			{
				evacuee_id: e._id,
				action: 'check_in',
				zone: 'Z2',
				occurred_at: '2026-09-03T06:00:00.000Z'
			},
			ctx
		);
		const updated = applyMovementToStay(onLeave, withZone);
		expect(updated.current_stay.status).toBe('active');
		expect(updated.current_stay.zone).toBe('Z2');
	});
});

describe('normalizeCheckoutRemark', () => {
	it('trims and returns a nonempty checkout remark', () => {
		expect(normalizeCheckoutRemark(' กลับบ้าน ')).toBe('กลับบ้าน');
	});

	it('rejects empty or whitespace-only remarks', () => {
		expect(() => normalizeCheckoutRemark('')).toThrow(/เหตุผล/);
		expect(() => normalizeCheckoutRemark('   ')).toThrow(/เหตุผล/);
		expect(() => normalizeCheckoutRemark(null)).toThrow(/เหตุผล/);
		expect(() => normalizeCheckoutRemark(undefined)).toThrow(/เหตุผล/);
	});

	it('checkout presets are unique, non-empty remarks (#1493)', () => {
		expect(new Set(CHECKOUT_REASON_PRESETS).size).toBe(CHECKOUT_REASON_PRESETS.length);
		for (const preset of CHECKOUT_REASON_PRESETS) {
			expect(normalizeCheckoutRemark(preset)).toBe(preset);
		}
	});
});

describe('composeCheckoutReason (#1493)', () => {
	it('requires a picked reason', () => {
		expect(composeCheckoutReason(null, 'อะไรก็ได้')).toEqual({
			ok: false,
			error: 'choice_required'
		});
	});

	it('uses the preset alone, or preset — detail', () => {
		expect(composeCheckoutReason('ส่งโรงพยาบาล', '  ')).toEqual({
			ok: true,
			reason: 'ส่งโรงพยาบาล'
		});
		expect(composeCheckoutReason('ส่งโรงพยาบาล', ' รพ.หาดใหญ่ ')).toEqual({
			ok: true,
			reason: 'ส่งโรงพยาบาล — รพ.หาดใหญ่'
		});
	});

	it('อื่นๆ needs the detail and stores only the detail', () => {
		expect(composeCheckoutReason('other', ' ')).toEqual({ ok: false, error: 'detail_required' });
		expect(composeCheckoutReason('other', 'ไปทำงานต่างจังหวัด')).toEqual({
			ok: true,
			reason: 'ไปทำงานต่างจังหวัด'
		});
	});
});

describe('statusChangeHandlerKind', () => {
	it('routes check_in, check_out, and confirm_room to dedicated handlers', () => {
		expect(statusChangeHandlerKind('check_in')).toBe('check_in');
		expect(statusChangeHandlerKind('check_out')).toBe('check_out');
		expect(statusChangeHandlerKind('confirm_room')).toBe('confirm_room');
		expect(statusChangeHandlerKind('leave_temporary')).toBe('record');
		expect(statusChangeHandlerKind('return_from_leave')).toBe('record');
	});

	it('routes revert_status to its own handler', () => {
		expect(statusChangeHandlerKind('revert_status')).toBe('revert_status');
	});
});

describe('revert_status — manual status override (CR-262 A1)', () => {
	const ALL_STATUSES = stayStatusSchema.options;
	const stayOf = (status: StayStatus, zone: string | null = 'Z1') => {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			ctx,
			null
		);
		return { ...e, current_stay: { status, zone, since: '2026-09-02T10:00:00.000Z' } };
	};
	const revert = (
		e: ReturnType<typeof stayOf>,
		to: StayStatus,
		reason = 'บันทึกผิดคน',
		zone: string | null = null
	) =>
		createMovement(
			{
				evacuee_id: e._id,
				action: 'revert_status',
				zone,
				reason,
				from_status: e.current_stay.status,
				to_status: to
			},
			ctx
		);

	it('allows any status to any other status, and never the same one', () => {
		for (const from of ALL_STATUSES) {
			for (const to of ALL_STATUSES) {
				expect(canRevertStatusTo(from, to)).toBe(from !== to);
			}
		}
	});

	it('lists every other status as an override target, terminal ones included', () => {
		expect(listRevertTargets('arriving')).toContain('pre_registered');
		expect(listRevertTargets('deceased')).toEqual(ALL_STATUSES.filter((s) => s !== 'deceased'));
		expect(listRevertTargets('cancelled')).not.toContain('cancelled');
		expect(listRevertTargets('active')).toHaveLength(ALL_STATUSES.length - 1);
	});

	it('resolves a pick to a normal action when one fits, otherwise to revert_status', () => {
		expect(resolveStatusChangeAction('arriving', 'active')).toBe('check_in');
		expect(resolveStatusChangeAction('active', 'room_confirmed')).toBe('confirm_room');
		expect(resolveStatusChangeAction('active', 'checked_out')).toBe('check_out');
		expect(resolveStatusChangeAction('active', 'transferred')).toBe('transfer_out');
		expect(resolveStatusChangeAction('active', 'temporary_leave')).toBe('leave_temporary');
		expect(resolveStatusChangeAction('active', 'deceased')).toBe('mark_deceased');
		expect(resolveStatusChangeAction('arriving', 'pre_registered')).toBe('revert_status');
		expect(resolveStatusChangeAction('room_confirmed', 'active')).toBe('revert_status');
		expect(resolveStatusChangeAction('active', 'arriving')).toBe('revert_status');
		expect(resolveStatusChangeAction('checked_out', 'room_confirmed')).toBe('revert_status');
		expect(resolveStatusChangeAction('temporary_leave', 'checked_out')).toBe('revert_status');
		expect(resolveStatusChangeAction('deceased', 'active')).toBe('revert_status');
		expect(resolveStatusChangeAction('cancelled', 'pre_registered')).toBe('revert_status');
		expect(resolveStatusChangeAction('active', 'active')).toBeNull();
	});

	it('assertMovementAllowed requires a nonempty reason', () => {
		const e = stayOf('room_confirmed');
		expect(() => assertMovementAllowed(e, 'revert_status', { toStatus: 'active' })).toThrow(
			/เหตุผล/
		);
		expect(() =>
			assertMovementAllowed(e, 'revert_status', { toStatus: 'active', reason: '   ' })
		).toThrow(/เหตุผล/);
		expect(() =>
			assertMovementAllowed(e, 'revert_status', { toStatus: 'active', reason: 'ผิดคน' })
		).not.toThrow();
	});

	it('assertMovementAllowed rejects a missing or unchanged target', () => {
		expect(() =>
			assertMovementAllowed(stayOf('active'), 'revert_status', { reason: 'x' })
		).toThrow();
		expect(() =>
			assertMovementAllowed(stayOf('active'), 'revert_status', {
				toStatus: 'active',
				reason: 'x'
			})
		).toThrow();
	});

	it('assertMovementAllowed lets a revert_status leave deceased and cancelled, other actions stay blocked', () => {
		expect(() =>
			assertMovementAllowed(stayOf('deceased'), 'revert_status', {
				toStatus: 'active',
				reason: 'x'
			})
		).not.toThrow();
		expect(() =>
			assertMovementAllowed(stayOf('cancelled'), 'revert_status', {
				toStatus: 'pre_registered',
				reason: 'x'
			})
		).not.toThrow();
		expect(() => assertMovementAllowed(stayOf('deceased'), 'check_out', { reason: 'x' })).toThrow(
			/สุดท้าย/
		);
		expect(() => assertMovementAllowed(stayOf('cancelled'), 'check_in')).toThrow(/สุดท้าย/);
	});

	it('createMovement stamps reason and from/to status', () => {
		const e = stayOf('room_confirmed');
		const m = revert(e, 'active');
		expect(m.action).toBe('revert_status');
		expect(m.reason).toBe('บันทึกผิดคน');
		expect(m.from_status).toBe('room_confirmed');
		expect(m.to_status).toBe('active');
	});

	it.each(['pre_registered', 'kiosk_registered', 'arriving', 'cancelled'] as const)(
		'clears the zone when overriding to %s',
		(target) => {
			const e = stayOf('active', 'Z1');
			expect(applyMovementToStay(e, revert(e, target)).current_stay).toMatchObject({
				status: target,
				zone: null
			});
			expect(resolveRevertZone(e.current_stay, target, 'Z9')).toBeNull();
		}
	);

	it.each(['active', 'room_confirmed'] as const)(
		'keeps the current zone when overriding to %s',
		(target) => {
			const e = stayOf('checked_out', 'Z1');
			expect(applyMovementToStay(e, revert(e, target)).current_stay).toMatchObject({
				status: target,
				zone: 'Z1'
			});
		}
	);

	it('uses the picked zone for an in-shelter target when the stay has none', () => {
		const e = stayOf('arriving', null);
		expect(revertNeedsZone(e.current_stay, 'active')).toBe(true);
		expect(revertNeedsZone(stayOf('arriving', 'Z1').current_stay, 'active')).toBe(false);
		expect(revertNeedsZone(e.current_stay, 'checked_out')).toBe(false);
		expect(
			applyMovementToStay(e, revert(e, 'room_confirmed', 'x', 'Z7')).current_stay
		).toMatchObject({
			status: 'room_confirmed',
			zone: 'Z7'
		});
	});

	it.each(['active', 'room_confirmed'] as const)(
		'refuses an in-shelter override to %s when no zone exists',
		(target) => {
			const e = stayOf('checked_out', null);
			expect(() =>
				assertMovementAllowed(e, 'revert_status', { toStatus: target, reason: 'x' })
			).toThrow(/โซน/);
			expect(() => applyMovementToStay(e, revert(e, target))).toThrow(/โซน/);
			expect(() => resolveRevertZone(e.current_stay, target, '  ')).toThrow(/โซน/);
		}
	);

	it.each(['checked_out', 'temporary_leave', 'transferred', 'deceased'] as const)(
		'keeps the current zone when overriding to %s, like the normal action',
		(target) => {
			const e = stayOf('active', 'Z1');
			expect(applyMovementToStay(e, revert(e, target)).current_stay).toMatchObject({
				status: target,
				zone: 'Z1'
			});
			const noZone = stayOf('arriving', null);
			expect(applyMovementToStay(noZone, revert(noZone, target)).current_stay.zone).toBeNull();
		}
	);

	it('applyMovementToStay refuses an override without a reason or to the same status', () => {
		const e = stayOf('active');
		expect(() => applyMovementToStay(e, revert(e, 'arriving', ''))).toThrow(/เหตุผล/);
		expect(() => applyMovementToStay(e, revert(e, 'active'))).toThrow();
	});

	it('overrides out of deceased', () => {
		const e = stayOf('deceased', 'Z1');
		expect(applyMovementToStay(e, revert(e, 'active')).current_stay).toMatchObject({
			status: 'active',
			zone: 'Z1'
		});
	});
});

describe('triageLevelSchema and screeningInputSchema', () => {
	it('validates triageLevelSchema enum green, yellow, red', () => {
		expect(triageLevelSchema.parse('green')).toBe('green');
		expect(triageLevelSchema.parse('yellow')).toBe('yellow');
		expect(triageLevelSchema.parse('red')).toBe('red');
		expect(() => triageLevelSchema.parse('blue')).toThrow();
	});

	it('screeningInputSchema keeps triage_level but drops vital signs on new input (CR-106 2026-09-07)', () => {
		// Extra/legacy keys on the raw input are silently dropped, not thrown on —
		// a caller still sending them (an old client, a stale form) must not 422.
		const parsed = screeningInputSchema.parse({
			evacuee_id: 'evacuee:01J',
			track: 'normal',
			triage_level: 'yellow',
			blood_pressure_sys: 120,
			blood_pressure_dia: 80,
			heart_rate: 75,
			spo2_percent: 98
		} as never);
		expect(parsed.triage_level).toBe('yellow');
		expect(parsed).not.toHaveProperty('blood_pressure_sys');
		expect(parsed).not.toHaveProperty('vital_signs');
		expect(parsed).not.toHaveProperty('temperature_c');
		expect(parsed).not.toHaveProperty('needs_referral');
	});

	it('screeningInputSchema rejects a triage_level outside green/yellow/red', () => {
		expect(() =>
			screeningInputSchema.parse({
				evacuee_id: 'evacuee:01J',
				track: 'normal',
				triage_level: 'blue'
			} as never)
		).toThrow();
	});
});

describe('createScreening', () => {
	it('defaults the screening time to now when omitted and stamps schema_v: 2', () => {
		const s = createScreening({ evacuee_id: 'evacuee:x', track: 'fast_track' }, ctx);
		expect(s.type).toBe('screening');
		expect(s.schema_v).toBe(2);
		expect(s.symptoms).toEqual([]);
		expect(typeof s.screened_at).toBe('string');
	});

	it('stamps triage_level when given and leaves it off when omitted', () => {
		const withTriage = createScreening(
			{ evacuee_id: 'evacuee:x', track: 'normal', triage_level: 'red' },
			ctx
		);
		expect(withTriage.triage_level).toBe('red');
		const without = createScreening({ evacuee_id: 'evacuee:x', track: 'normal' }, ctx);
		expect(without).not.toHaveProperty('triage_level');
	});

	it('never stamps temperature_c, needs_referral, or vital_signs on a new doc (CR-106 2026-09-07 amendment)', () => {
		// A stale caller might still send these legacy fields — they must be
		// ignored, not persisted. Cast the whole literal since ScreeningInput
		// no longer declares them.
		const staleInput = {
			evacuee_id: 'evacuee:x',
			track: 'fast_track',
			symptoms: ['fever'],
			triage_level: 'red',
			blood_pressure_sys: 140,
			blood_pressure_dia: 90,
			heart_rate: 105,
			spo2_percent: 92,
			temperature_c: 39,
			needs_referral: true
		} as unknown as ScreeningInput;
		const s = createScreening(staleInput, ctx);
		expect(s.schema_v).toBe(2);
		expect(s.triage_level).toBe('red');
		expect(s).not.toHaveProperty('vital_signs');
		expect(s).not.toHaveProperty('temperature_c');
		expect(s).not.toHaveProperty('needs_referral');
	});
});

describe('pet species dog|cat|other', () => {
	it('accepts dog/cat/other and requires notes for other', () => {
		expect(
			householdInputSchema.safeParse({
				label: 'มีหมา',
				pets: [{ species: 'dog', count: 1 }]
			}).success
		).toBe(true);
		expect(
			householdInputSchema.safeParse({
				label: 'สัตว์อื่นๆ',
				pets: [{ species: 'other', count: 1, notes: 'กระต่าย' }]
			}).success
		).toBe(true);
		expect(
			householdInputSchema.safeParse({
				label: 'other ไม่มี notes',
				pets: [{ species: 'other', count: 1 }]
			}).success
		).toBe(false);
		expect(
			householdInputSchema.safeParse({
				label: 'bird เลิกใช้',
				pets: [{ species: 'bird', count: 1 }]
			}).success
		).toBe(false);
	});

	it('migrates legacy bird pets to other with notes นก', () => {
		expect(migratePetGroup({ species: 'bird', count: 2 })).toEqual({
			species: 'other',
			count: 2,
			notes: 'นก'
		});
		expect(migratePetGroup({ species: 'dog', count: 1, notes: 'friendly' })).toEqual({
			species: 'dog',
			count: 1,
			notes: 'friendly'
		});
		expect(
			migratePetGroups([
				{ species: 'bird', count: 1 },
				{ species: 'cat', count: 1 }
			])
		).toEqual([
			{ species: 'other', count: 1, notes: 'นก' },
			{ species: 'cat', count: 1 }
		]);
	});

	it('groupPetsBySpecies sums duplicate same-species entries into one group', () => {
		expect(
			groupPetsBySpecies([
				{ species: 'cat', count: 1 },
				{ species: 'cat', count: 1 }
			])
		).toEqual([{ species: 'cat', count: 2, hasCage: false }]);

		expect(
			groupPetsBySpecies([
				{ species: 'dog', count: 1, has_cage: true },
				{ species: 'dog', count: 2 },
				{ species: 'cat', count: 1 }
			])
		).toEqual([
			{ species: 'dog', count: 3, hasCage: true },
			{ species: 'cat', count: 1, hasCage: false }
		]);

		expect(groupPetsBySpecies([])).toEqual([]);
	});

	it('petSpeciesLabel returns Thai labels for each species', () => {
		expect(petSpeciesLabel('dog')).toBe('สุนัข');
		expect(petSpeciesLabel('cat')).toBe('แมว');
		expect(petSpeciesLabel('other')).toBe('อื่นๆ');
	});
});

describe('household housing_type and homeless Residence', () => {
	it('stamps housing_type and optional residence_landmark at schema_v 5', () => {
		const h = createHousehold(
			{
				label: 'บ้านมีที่',
				housing_type: 'owned_house',
				residence_landmark: 'ใกล้สะพาน',
				address_no: '10',
				subdistrict: 'หาดใหญ่',
				district: 'หาดใหญ่',
				province: 'สงขลา'
			},
			ctx
		);
		expect(h.schema_v).toBe(7);
		expect(h.housing_type).toBe('owned_house');
		expect(h.residence_landmark).toBe('ใกล้สะพาน');
		expect(housingTypeSchema.parse('homeless')).toBe('homeless');
	});

	it('allows homeless Household with empty address_no when landmark is present', () => {
		const h = createHousehold(
			{
				label: 'ไร้บ้านเลขที่',
				housing_type: 'homeless',
				residence_landmark: 'ริมคลองข้างตลาด',
				address_no: null
			},
			ctx
		);
		expect(h.address_no).toBeNull();
		expect(h.housing_type).toBe('homeless');
	});

	it('allows homeless Household with empty address_no when geo is complete', () => {
		const result = householdInputSchema.safeParse({
			label: 'ไร้บ้านแต่มีภูมิ',
			housing_type: 'homeless',
			address_no: '',
			subdistrict: 'หาดใหญ่',
			district: 'หาดใหญ่',
			province: 'สงขลา'
		});
		expect(result.success).toBe(true);
	});

	it('rejects homeless Residence with no address_no, no landmark, and incomplete geo', () => {
		const result = householdInputSchema.safeParse({
			label: 'ข้อมูลไม่ครบ',
			housing_type: 'homeless',
			address_no: null,
			residence_landmark: '',
			subdistrict: 'หาดใหญ่',
			district: null,
			province: 'สงขลา'
		});
		expect(result.success).toBe(false);
	});
});

describe('createHousehold', () => {
	it('stamps the household document correctly and parses pets, assets, and vehicles', () => {
		const h = createHousehold(
			{
				label: ' บ้านทองดี ',
				head_evacuee_id: 'evacuee:123',
				municipality_zone: 'zone_1',
				community: 'z1_c01',
				pets: [
					{
						species: 'dog',
						count: 2,
						notes: 'friendly',
						has_cage: true,
						image_url: 'http://image.png'
					}
				],
				assets: { description: 'สร้อยคอทองคำ', image_url: null },
				vehicles: [{ type: 'car', license_plate: 'กข 1234' }],
				notes: 'ใกล้ประตูทางออก',
				address_no: ' 123/45 ',
				village_no: ' หมู่ 2 ',
				subdistrict: ' หาดใหญ่ ',
				district: ' หาดใหญ่ ',
				province: ' สงขลา ',
				postal_code: ' 90110 '
			},
			ctx
		);

		expect(h._id.startsWith('household:')).toBe(true);
		expect(h.type).toBe('household');
		expect(h.schema_v).toBe(7);
		expect(h.status).toBe('arriving');
		expect(h.checkout_destination).toBeNull();
		expect(h.shelter_code).toBe('SH001');
		expect(h.created_by).toBe('staff1');
		expect(h.label).toBe('บ้านทองดี'); // trimmed
		expect(h.head_evacuee_id).toBe('evacuee:123');
		expect(h.municipality_zone).toBe('zone_1');
		expect(h.community).toBe('z1_c01');
		expect((h as unknown as { zone?: unknown }).zone).toBeUndefined();
		expect(h.pets).toEqual([
			{ species: 'dog', count: 2, notes: 'friendly', has_cage: true, image_url: 'http://image.png' }
		]);
		expect(h.assets).toEqual({ description: 'สร้อยคอทองคำ', image_url: null });
		expect(h.vehicles).toEqual([{ type: 'car', license_plate: 'กข 1234' }]);
		expect(h.notes).toBe('ใกล้ประตูทางออก');
		expect(h.address_no).toBe('123/45'); // trimmed
		expect(h.village_no).toBe('หมู่ 2'); // trimmed
		expect(h.subdistrict).toBe('หาดใหญ่'); // trimmed
		expect(h.district).toBe('หาดใหญ่'); // trimmed
		expect(h.province).toBe('สงขลา'); // trimmed
		expect(h.postal_code).toBe('90110'); // trimmed
		expect(isHousehold(h)).toBe(true);
	});

	it('sets omitted address fields to null to match schema', () => {
		const h = createHousehold(
			{
				label: 'บ้านเดียวดาย',
				head_evacuee_id: null,
				municipality_zone: null,
				community: null,
				pets: []
			},
			ctx
		);
		expect(h.address_no).toBeNull();
		expect(h.village_no).toBeNull();
		expect(h.subdistrict).toBeNull();
		expect(h.district).toBeNull();
		expect(h.province).toBeNull();
		expect(h.postal_code).toBeNull();
	});

	describe('migrateHouseholdV3ToV4', () => {
		it('performs lazy migration from v3 to v4 with defaults', () => {
			const v3Doc = {
				_id: 'household:123',
				type: 'household',
				schema_v: 3,
				label: 'บ้านเก่า',
				head_evacuee_id: null,
				pets: []
			};

			const migrated = migrateHouseholdV3ToV4(v3Doc);
			expect(migrated.schema_v).toBe(5);
			expect(migrated.status).toBe('checked_in'); // fallback default for existing active stays
			expect(migrated.checkout_destination).toBeNull();
			expect(migrated.vehicles).toEqual([]);
		});

		it('performs lazy migration from v2 to v4 converting vehicle object to vehicles array', () => {
			const v2Doc = {
				_id: 'household:123',
				type: 'household',
				schema_v: 2,
				label: 'บ้านเก่า',
				head_evacuee_id: null,
				vehicle: { type: 'car', license_plate: 'กข 1234' },
				pets: []
			};

			const migrated = migrateHouseholdV3ToV4(v2Doc);
			expect(migrated.schema_v).toBe(5);
			expect(migrated.status).toBe('checked_in');
			expect(migrated.checkout_destination).toBeNull();
			expect(migrated.vehicles).toEqual([{ type: 'car', license_plate: 'กข 1234' }]);
			// expect((migrated as any).vehicle).toBeUndefined();
			expect(migrated).not.toHaveProperty('vehicle');
		});

		it('performs lazy migration from v3 to v4 keeping empty vehicles array', () => {
			const v3Doc = {
				_id: 'household:123',
				type: 'household',
				schema_v: 3,
				label: 'บ้านเก่า',
				head_evacuee_id: null,
				vehicles: [],
				pets: []
			};

			const migrated = migrateHouseholdV3ToV4(v3Doc);
			expect(migrated.schema_v).toBe(5);
			expect(migrated.vehicles).toEqual([]);
			// expect((migrated as any).vehicle).toBeUndefined();
			expect(migrated).not.toHaveProperty('vehicle');
		});

		it('preserves existing status and destination if already present', () => {
			const activeDoc = {
				_id: 'household:123',
				type: 'household',
				schema_v: 4,
				label: 'บ้านใหม่',
				head_evacuee_id: null,
				status: 'pre_registered',
				checkout_destination: null,
				pets: []
			};

			const migrated = migrateHouseholdV3ToV4(activeDoc);
			expect(migrated.schema_v).toBe(5);
			expect(migrated.status).toBe('pre_registered');
		});
	});
});

describe('household membership invariant', () => {
	const makeEvacuee = (id: string, householdId: string | null) => ({
		...createEvacuee(
			{ first_name: id, last_name: 'ทดสอบ', gender: 'other', phone: null },
			ctx,
			null
		),
		_id: id,
		household_id: householdId
	});
	const makeHousehold = (id: string, status: 'checked_in' | 'checked_out' = 'checked_in') => ({
		...createHousehold({ label: id, head_evacuee_id: null, status }, ctx),
		_id: id
	});

	it('blocks moving the head away from an active household that has other members', () => {
		const household = {
			...makeHousehold('household:old'),
			head_evacuee_id: 'evacuee:1'
		};
		const target = makeHousehold('household:new');
		const head = makeEvacuee('evacuee:1', household._id);
		const sibling = makeEvacuee('evacuee:2', household._id);

		expect(
			checkEvacueeHouseholdConflict(head, target._id, [household, target], [head, sibling])
		).toMatchObject({ conflicted: true, householdId: household._id });
		expect(() =>
			assertEvacueeHouseholdAssignment(head, target._id, [household, target], [head, sibling])
		).toThrow(/ยังมีสมาชิกอื่นอยู่/);
	});

	it('allows a non-head to leave an active household that has other members (CR-106)', () => {
		const household = {
			...makeHousehold('household:old'),
			head_evacuee_id: 'evacuee:1'
		};
		const target = makeHousehold('household:new');
		const head = makeEvacuee('evacuee:1', household._id);
		const member = makeEvacuee('evacuee:2', household._id);

		expect(
			checkEvacueeHouseholdConflict(member, target._id, [household, target], [head, member])
		).toEqual({ conflicted: false });
		expect(() =>
			assertEvacueeHouseholdAssignment(member, target._id, [household, target], [head, member])
		).not.toThrow();
	});

	it('allows moving a solo member or a member from an inactive household', () => {
		const active = makeHousehold('household:active');
		const inactive = makeHousehold('household:inactive', 'checked_out');
		const target = makeHousehold('household:target');
		const solo = makeEvacuee('evacuee:solo', active._id);
		const historical = makeEvacuee('evacuee:historical', inactive._id);

		expect(checkEvacueeHouseholdConflict(solo, target._id, [active, target], [solo])).toEqual({
			conflicted: false
		});
		expect(
			checkEvacueeHouseholdConflict(historical, target._id, [inactive, target], [historical])
		).toEqual({ conflicted: false });
	});
});

describe('household status transitions', () => {
	it('allows forward transitions and rejects reopening terminal statuses', () => {
		expect(() => assertHouseholdStatusTransition('pre_registered', 'checked_in')).not.toThrow();
		expect(() => assertHouseholdStatusTransition('checked_in', 'checked_out')).not.toThrow();
		expect(() => assertHouseholdStatusTransition('checked_out', 'checked_in')).toThrow(
			/ไม่สามารถเปลี่ยนสถานะ/
		);
		expect(() => assertHouseholdStatusTransition('cancelled', 'arriving')).toThrow(
			/ไม่สามารถเปลี่ยนสถานะ/
		);
	});

	it('allows cancelling a pre-registered household (CR-029)', () => {
		expect(() => assertHouseholdStatusTransition('pre_registered', 'cancelled')).not.toThrow();
	});

	it('gives reserved the pre_registered transitions (CR-283)', () => {
		expect(HOUSEHOLD_STATUS_TRANSITIONS.reserved).toEqual(
			HOUSEHOLD_STATUS_TRANSITIONS.pre_registered
		);
		expect(isActiveHouseholdStatus('reserved')).toBe(true);
	});
});

describe('deriveHouseholdStatus (CR-112 A2)', () => {
	it('returns cancelled when there are no members or all are cancelled', () => {
		expect(deriveHouseholdStatus([])).toBe('cancelled');
		expect(deriveHouseholdStatus(['cancelled', 'cancelled'])).toBe('cancelled');
	});

	it('prefers Present Occupancy → checked_in (includes room_confirmed)', () => {
		expect(deriveHouseholdStatus(['pre_registered', 'room_confirmed'])).toBe('checked_in');
		expect(deriveHouseholdStatus(['active'])).toBe('checked_in');
		expect(deriveHouseholdStatus(['temporary_leave', 'arriving'])).toBe('checked_in');
	});

	it('falls through arriving → pre_registered → checked_out', () => {
		expect(deriveHouseholdStatus(['arriving', 'pre_registered'])).toBe('arriving');
		expect(deriveHouseholdStatus(['pre_registered', 'cancelled'])).toBe('pre_registered');
		expect(deriveHouseholdStatus(['kiosk_registered', 'cancelled'])).toBe('pre_registered');
		expect(deriveHouseholdStatus(['checked_out', 'transferred'])).toBe('checked_out');
		expect(deriveHouseholdStatus(['deceased'])).toBe('checked_out');
	});

	it('ranks reserved under arriving and over pre_registered (CR-283)', () => {
		expect(deriveHouseholdStatus(['reserved', 'active'])).toBe('checked_in');
		expect(deriveHouseholdStatus(['reserved', 'arriving'])).toBe('arriving');
		expect(deriveHouseholdStatus(['pre_registered', 'reserved', 'kiosk_registered'])).toBe(
			'reserved'
		);
		expect(deriveHouseholdStatus(['reserved', 'cancelled'])).toBe('reserved');
		expect(deriveHouseholdStatus(['reserved', 'checked_out'])).toBe('reserved');
	});
});

describe('assertCheckoutDestination', () => {
	it('rejects a missing destination', () => {
		expect(() => assertCheckoutDestination(null)).toThrow(/ต้องระบุปลายทาง/);
		expect(() => assertCheckoutDestination(undefined)).toThrow(/ต้องระบุปลายทาง/);
	});

	it('allows returned_home with no extra fields', () => {
		expect(() => assertCheckoutDestination({ type: 'returned_home' })).not.toThrow();
	});

	it('requires destination_name for transferred_shelter / referred_facility', () => {
		expect(() => assertCheckoutDestination({ type: 'transferred_shelter' })).toThrow(
			/ชื่อ\/รหัสสถานที่ปลายทาง/
		);
		expect(() => assertCheckoutDestination({ type: 'referred_facility' })).toThrow(
			/ชื่อ\/รหัสสถานที่ปลายทาง/
		);
		expect(() =>
			assertCheckoutDestination({ type: 'transferred_shelter', destination_name: 'ศูนย์ B' })
		).not.toThrow();
	});

	it('requires notes for "other"', () => {
		expect(() => assertCheckoutDestination({ type: 'other' })).toThrow(/หมายเหตุ/);
		expect(() =>
			assertCheckoutDestination({ type: 'other', notes: 'ญาตินำกลับไปดูแลเอง' })
		).not.toThrow();
	});
});

describe('matchesEvacueeSearch', () => {
	const evacuee = createEvacuee(
		{ first_name: 'สมชาย', last_name: 'ใจดี', gender: 'male', phone: '0812345678' },
		ctx,
		null
	);

	it('returns true for an empty/blank query', () => {
		expect(matchesEvacueeSearch(evacuee, '')).toBe(true);
		expect(matchesEvacueeSearch(evacuee, '   ')).toBe(true);
	});

	it('matches by first name, last name, full name, and phone digits', () => {
		expect(matchesEvacueeSearch(evacuee, 'สมชาย')).toBe(true);
		expect(matchesEvacueeSearch(evacuee, 'ใจดี')).toBe(true);
		expect(matchesEvacueeSearch(evacuee, 'สมชาย ใจดี')).toBe(true);
		expect(matchesEvacueeSearch(evacuee, '0812345678')).toBe(true);
		expect(matchesEvacueeSearch(evacuee, 'ไม่มีตัวตน')).toBe(false);
	});

	it('normalizes +66 and matches an emergency-contact phone', () => {
		const withEmergencyPhone = {
			...evacuee,
			phone: null,
			emergency_contact: {
				name: 'ผู้ติดต่อฉุกเฉิน',
				phone: '081-234-5678',
				relation: 'ญาติ'
			}
		};

		expect(matchesEvacueePhoneSearch(withEmergencyPhone, '+66 81 234 5678')).toBe(true);
		expect(matchesEvacueeSearch(withEmergencyPhone, '+66 81 234 5678')).toBe(true);
	});

	it('defaults to including search_excluded evacuees (internal staff search)', () => {
		const excluded = { ...evacuee, privacy: { search_excluded: true } };
		expect(matchesEvacueeSearch(excluded, 'สมชาย')).toBe(true);
		expect(matchesEvacueeSearch(excluded, 'สมชาย', { isPublicSearch: false })).toBe(true);
	});

	it('excludes search_excluded evacuees only when isPublicSearch is true', () => {
		const excluded = { ...evacuee, privacy: { search_excluded: true } };
		expect(matchesEvacueeSearch(excluded, 'สมชาย', { isPublicSearch: true })).toBe(false);

		const included = { ...evacuee, privacy: { search_excluded: false } };
		expect(matchesEvacueeSearch(included, 'สมชาย', { isPublicSearch: true })).toBe(true);
	});

	it('an empty query still short-circuits to true even when search_excluded + isPublicSearch', () => {
		const excluded = { ...evacuee, privacy: { search_excluded: true } };
		expect(matchesEvacueeSearch(excluded, '', { isPublicSearch: true })).toBe(true);
	});
});

describe('stayZoneName', () => {
	const zones = [{ code: 'z1', name: 'โซนชาย' }];

	it('returns null when no zone is assigned', () => {
		expect(stayZoneName(null, zones)).toBeNull();
		expect(stayZoneName(undefined, zones)).toBeNull();
		expect(stayZoneName('  ', zones)).toBeNull();
	});

	it('resolves the zone name by code, case-insensitively', () => {
		expect(stayZoneName('Z1', zones)).toBe('โซนชาย');
	});

	it('falls back to the code when the name is unknown', () => {
		expect(stayZoneName('z9', zones)).toBe('z9');
		expect(stayZoneName('z1')).toBe('z1');
		expect(stayZoneName('z1', [{ code: 'z1', name: '  ' }])).toBe('z1');
	});
});

describe('labelZoneName', () => {
	const zones = [
		{ code: 'z1', name: 'โซนผู้สูงอายุ อาคาร 2', short_name: 'A3' },
		{ code: 'z2', name: 'โซนหญิง', short_name: null },
		{ code: 'z3', name: 'โซนชาย', short_name: '  ' }
	];

	it('returns null when no zone is assigned', () => {
		expect(labelZoneName(null, zones)).toBeNull();
		expect(labelZoneName(' ', zones)).toBeNull();
	});

	it('prints the short name when the zone has one', () => {
		expect(labelZoneName('Z1', zones)).toBe('A3');
	});

	it('falls back to the full zone name without a short name', () => {
		expect(labelZoneName('z2', zones)).toBe('โซนหญิง');
		expect(labelZoneName('z3', zones)).toBe('โซนชาย');
	});

	it('falls back to the code for an unknown zone', () => {
		expect(labelZoneName('z9', zones)).toBe('z9');
		expect(labelZoneName('z1')).toBe('z1');
	});
});

describe('zoneLabel', () => {
	it('returns em dash when zone is missing', () => {
		expect(zoneLabel(null)).toBe('—');
		expect(zoneLabel(undefined)).toBe('—');
		expect(zoneLabel('')).toBe('—');
	});

	it('resolves name from zones list (case-insensitive code)', () => {
		const zones = [
			{ code: 'z1', name: 'โซนชาย' },
			{ code: 'z2', name: 'โซนหญิง' }
		];
		expect(zoneLabel('z1', zones)).toBe('โซนชาย');
		expect(zoneLabel('Z2', zones)).toBe('โซนหญิง');
	});

	it('falls back to the raw code when no matching name exists', () => {
		expect(zoneLabel('z9', [{ code: 'z1', name: 'โซนชาย' }])).toBe('z9');
		expect(zoneLabel('z1')).toBe('z1');
	});
});

describe('ewarSymptomLabel', () => {
	it('maps a persisted symptom id to its plain-Thai label', () => {
		expect(ewarSymptomLabel('acute_respiratory')).toBe(
			'ติดเชื้อทางเดินหายใจเฉียบพลัน (ไอ เจ็บคอ หายใจลำบาก)'
		);
	});

	it('returns unknown ids unchanged', () => {
		expect(ewarSymptomLabel('legacy_code')).toBe('legacy_code');
	});
});

describe('EWAR_SYMPTOM_GROUPS curated order (#605)', () => {
	const groupTitles = EWAR_SYMPTOM_GROUPS.map((g) => g.title);
	const idsOf = (title: string) =>
		EWAR_SYMPTOM_GROUPS.find((g) => g.title === title)?.symptoms.map((s) => s.id);
	const allIds = EWAR_SYMPTOM_GROUPS.flatMap((g) => g.symptoms.map((s) => s.id));

	it('puts the groups staff meet most often first', () => {
		expect(groupTitles).toEqual([
			'อาการเฝ้าระวังทั่วไปและเหตุฉุกเฉินอื่นๆ',
			'กลุ่มอาการทางเดินหายใจ',
			'กลุ่มอาการทางเดินอาหาร',
			'กลุ่มโรคที่มีพาหะนำโรค',
			'กลุ่มโรคติดต่อรุนแรงและไข้ออกผื่น',
			'กลุ่มอาการตับอักเสบ',
			'กลุ่มอาการทางระบบประสาทและอื่นๆ'
		]);
	});

	it('orders the symptoms inside every group as the medical draft asks', () => {
		expect(idsOf('อาการเฝ้าระวังทั่วไปและเหตุฉุกเฉินอื่นๆ')).toEqual([
			'high_fever',
			'trauma',
			'chemical_poisoning'
		]);
		expect(idsOf('กลุ่มอาการทางเดินหายใจ')).toEqual(['acute_respiratory']);
		expect(idsOf('กลุ่มอาการทางเดินอาหาร')).toEqual([
			'acute_watery_diarrhea',
			'acute_bloody_diarrhea',
			'typhoid'
		]);
		expect(idsOf('กลุ่มโรคที่มีพาหะนำโรค')).toEqual(['dengue', 'malaria']);
		expect(idsOf('กลุ่มโรคติดต่อรุนแรงและไข้ออกผื่น')).toEqual([
			'measles',
			'pertussis',
			'meningitis',
			'diphtheria'
		]);
		expect(idsOf('กลุ่มอาการตับอักเสบ')).toEqual(['acute_jaundice_syndrome', 'Hepatitis A or E']);
		expect(idsOf('กลุ่มอาการทางระบบประสาทและอื่นๆ')).toEqual([
			'acute_haemorrhagic_fever_syndrome',
			'tetanus',
			'acute_flaccid_paralysis'
		]);
	});

	it('keeps every persisted symptom id, listed exactly once', () => {
		expect([...allIds].sort()).toEqual(
			[
				'Hepatitis A or E',
				'acute_bloody_diarrhea',
				'acute_flaccid_paralysis',
				'acute_haemorrhagic_fever_syndrome',
				'acute_jaundice_syndrome',
				'acute_respiratory',
				'acute_watery_diarrhea',
				'chemical_poisoning',
				'dengue',
				'diphtheria',
				'high_fever',
				'malaria',
				'measles',
				'meningitis',
				'pertussis',
				'tetanus',
				'trauma',
				'typhoid'
			].sort()
		);
		expect(new Set(allIds).size).toBe(allIds.length);
		expect(new Set(groupTitles).size).toBe(groupTitles.length);
	});
});

describe('scan check-in gate (every person goes through Station 2/3)', () => {
	const stay = (status: StayStatus) => ({ current_stay: { status, zone: 'Z5', since: '' } });

	it('only lets people coming back check in from the scan page', () => {
		expect(canScanCheckIn(stay('temporary_leave'))).toBe(true);
		expect(canScanCheckIn(stay('checked_out'))).toBe(true);
		expect(canScanCheckIn(stay('transferred'))).toBe(true);
	});

	it('never checks in someone who has not been screened and zoned yet', () => {
		expect(canScanCheckIn(stay('pre_registered'))).toBe(false);
		expect(canScanCheckIn(stay('arriving'))).toBe(false);
		expect(needsIntakeBeforeStay(stay('pre_registered'))).toBe(true);
		expect(needsIntakeBeforeStay(stay('arriving'))).toBe(true);
		expect(needsIntakeBeforeStay(stay('active'))).toBe(false);
	});
});

describe('gender nullable (schema_v 12, CR-154; decision sync 2026-10-09)', () => {
	it('labels null and legacy other gender as ไม่ระบุ, known values in Thai', () => {
		expect(genderLabelTh(null)).toBe('ไม่ระบุ');
		expect(genderLabelTh(undefined)).toBe('ไม่ระบุ');
		expect(genderLabelTh('male')).toBe('ชาย');
		expect(genderLabelTh('female')).toBe('หญิง');
		expect(genderLabelTh('other')).toBe('ไม่ระบุ');
	});

	it('accepts null gender (ไม่ระบุเพศ) on intake; key still required', () => {
		const base = { first_name: 'A', last_name: 'B', phone: null };
		expect(evacueeInputSchema.safeParse({ ...base, gender: null }).success).toBe(true);
		expect(evacueeInputSchema.safeParse(base).success).toBe(false);
		expect(evacueeInputSchema.safeParse({ ...base, gender: 'female' }).success).toBe(true);
	});

	it('createEvacuee persists gender null', () => {
		const e = createEvacuee(
			{ first_name: 'A', last_name: 'B', gender: null, phone: null },
			ctx,
			null
		);
		expect(e.gender).toBeNull();
	});

	it('legacy other stays valid input; unknown values are rejected without the required-gender message', () => {
		const base = { first_name: 'A', last_name: 'B', phone: null };
		expect(evacueeInputSchema.safeParse({ ...base, gender: 'other' }).success).toBe(true);
		const bad = evacueeInputSchema.safeParse({ ...base, gender: '' });
		expect(bad.success).toBe(false);
		expect(JSON.stringify(bad.error?.issues)).not.toContain('กรุณาเลือกเพศ');
	});

	it('personal edit form schema accepts null and legacy other gender', () => {
		const base = {
			firstName: 'A',
			lastName: 'B',
			nickname: '',
			birthYear: '',
			age: '30',
			phone: '',
			noPhone: true,
			cardType: 'national_id' as const,
			cardNumber: '',
			country: 'THAILAND',
			religion: 'unknown' as const
		};
		for (const gender of [null, 'other', 'male'] as const) {
			const parsed = evacueePersonalEditFormSchema.safeParse({ ...base, gender });
			expect(parsed.success, String(gender)).toBe(true);
		}
	});

	it('kiosk card without gender persists null (no fabricated other)', () => {
		const card = {
			citizen_id: '1101700230673',
			scanned_at: '2026-10-09T00:00:00.000Z',
			device_id: 'scanner-1'
		};
		const e = createKioskEvacueeFromCard(card, ctx, kioskConsent);
		expect(e.gender).toBeNull();
		const female = createKioskEvacueeFromCard({ ...card, gender: 'female' }, ctx, kioskConsent);
		expect(female.gender).toBe('female');
	});

	it('kiosk card keeps the phone typed at the kiosk, and null when none was given', () => {
		const card = {
			citizen_id: '1101700230673',
			scanned_at: '2026-10-09T00:00:00.000Z',
			device_id: 'scanner-1'
		};
		expect(createKioskEvacueeFromCard(card, ctx, kioskConsent).phone).toBeNull();
		expect(createKioskEvacueeFromCard(card, ctx, kioskConsent, undefined, '0812345678').phone).toBe(
			'0812345678'
		);
	});

	it('accepts registered_via api', () => {
		const parsed = evacueeInputSchema.safeParse({
			first_name: 'A',
			last_name: 'B',
			gender: 'male',
			phone: null,
			registered_via: 'api'
		});
		expect(parsed.success).toBe(true);
	});
});

describe('preferred_zone (schema_v 13, CR-159)', () => {
	const base = { first_name: 'A', last_name: 'B', gender: 'male' as const, phone: null };
	const ctx = { shelterCode: 'SH001', createdBy: 'staff' };

	it("stores Station 1's suggestion without zoning the person", () => {
		const e = createEvacuee({ ...base, status: 'arriving', preferred_zone: 'Z5' }, ctx, null);
		expect(e.preferred_zone).toBe('Z5');
		expect(e.current_stay).toMatchObject({ status: 'arriving', zone: null });
	});

	it('leaves the field out when no zone was suggested', () => {
		expect(createEvacuee({ ...base, preferred_zone: '' }, ctx, null)).not.toHaveProperty(
			'preferred_zone'
		);
		expect(createEvacuee(base, ctx, null)).not.toHaveProperty('preferred_zone');
	});
});

describe('evacuee booking_ref (CR-169, schema_v 14)', () => {
	const base = { first_name: 'A', last_name: 'B', gender: 'other' as const, phone: null };

	it('keeps booking_ref when given', () => {
		const e = createEvacuee({ ...base, booking_ref: 'BK-01TEST' }, ctx, null);
		expect(e.booking_ref).toBe('BK-01TEST');
		expect(e.schema_v).toBe(16);
	});

	it('omits the booking_ref key when not given, null, or empty', () => {
		expect(createEvacuee(base, ctx, null)).not.toHaveProperty('booking_ref');
		expect(createEvacuee({ ...base, booking_ref: null }, ctx, null)).not.toHaveProperty(
			'booking_ref'
		);
		expect(createEvacuee({ ...base, booking_ref: '' }, ctx, null)).not.toHaveProperty(
			'booking_ref'
		);
	});

	it('omits the booking_ref key when it is whitespace only', () => {
		expect(createEvacuee({ ...base, booking_ref: '   ' }, ctx, null)).not.toHaveProperty(
			'booking_ref'
		);
	});

	it('strips booking_ref from the form-facing schemas (FR-61)', () => {
		expect(station1EvacueeInputSchema.parse({ ...base, booking_ref: 'BK-X' })).not.toHaveProperty(
			'booking_ref'
		);
		expect(
			householdPreRegisterEvacueeSchema.parse({
				...base,
				person_id: { cardType: 'national_id', number: '1234567890121' },
				emergency_contact: { name: 'ก', phone: '0899999999', relation: 'ญาติ' },
				booking_ref: 'BK-X'
			})
		).not.toHaveProperty('booking_ref');
	});

	it('withoutBookingRef drops only booking_ref and does not mutate the input', () => {
		const input = { ...base, booking_ref: 'BK-X' };
		const out = withoutBookingRef(input);
		expect(out).not.toHaveProperty('booking_ref');
		expect(out).toEqual(base);
		expect(input.booking_ref).toBe('BK-X');
		expect(withoutBookingRef(base)).toEqual(base);
	});
});

describe('evacuee edit forms require a 10-digit mobile (CR-210)', () => {
	const personal = (phone: string) =>
		evacueePersonalEditFormSchema.safeParse({
			firstName: 'A',
			lastName: 'B',
			nickname: '',
			birthYear: '',
			age: '',
			gender: 'other',
			phone,
			noPhone: false,
			cardType: 'other',
			cardNumber: '',
			country: 'TH',
			religion: 'unknown'
		});

	it('rejects a 10-digit number that is not a 0-prefixed mobile', () => {
		expect(personal('1234567890').success).toBe(false);
		expect(personal('0812345678').success).toBe(true);
		expect(personal('081-234-5678').success).toBe(true);
	});

	it('rejects a non-0 emergency phone', () => {
		const run = (phone: string) =>
			evacueeEmergencyEditFormSchema.safeParse({ name: 'N', phone, relation: 'R' }).success;
		expect(run('1234567890')).toBe(false);
		expect(run('0812345678')).toBe(true);
	});
});

describe('shelter-closed checkout display (CR-219 FR-1, FR-21)', () => {
	it('maps the shelter_closed reason to its Thai label', () => {
		expect(SHELTER_CLOSED_REASON).toBe('shelter_closed');
		expect(movementReasonLabel('shelter_closed')).toBe('ศูนย์ปิด');
		expect(movementReasonLabel(SHELTER_CLOSED_REASON)).toBe(SHELTER_CLOSED_REASON_LABEL);
	});

	it('passes free-text reasons through and blanks empty ones', () => {
		expect(movementReasonLabel('ญาติมารับ')).toBe('ญาติมารับ');
		expect(movementReasonLabel('')).toBe('');
		expect(movementReasonLabel(null)).toBe('');
		expect(movementReasonLabel(undefined)).toBe('');
	});

	it('maps the backfill_import reason to its label in both languages', () => {
		expect(movementReasonLabel(BACKFILL_IMPORT_REASON)).toBe('นำเข้าย้อนหลัง');
		expect(movementReasonLabel('backfill_import', 'en')).toBe('Backfill import');
	});

	it('accepts shelter_closed as a stored destination', () => {
		expect(checkoutDestinationTypeSchema.safeParse('shelter_closed').success).toBe(true);
	});
});

describe('buildKioskSelfCheckout (#1401)', () => {
	const AT = '2026-11-14T09:00:00.000Z';
	const REASON = 'เช็คเอาต์ด้วยตนเองที่ตู้ kiosk (kiosk-3)';
	const kioskCtx = { shelterCode: 'SH001', createdBy: 'scanner:kiosk-3' };

	function evacueeIn(status: StayStatus): Evacuee {
		const e = createEvacuee(
			{ first_name: 'ก', last_name: 'ข', gender: 'male', phone: null },
			kioskCtx,
			null
		);
		return {
			...e,
			household_id: 'household:H1',
			current_stay: { status, zone: 'Z1', since: '2026-10-01T00:00:00.000Z' }
		};
	}

	it.each(['active', 'room_confirmed'] as const)(
		'checks out %s through a normal check_out movement',
		(status) => {
			const before = evacueeIn(status);
			const { movement, evacuee } = buildKioskSelfCheckout(before, kioskCtx, REASON, undefined, AT);
			expect(movement).toMatchObject({
				type: 'movement',
				evacuee_id: before._id,
				action: 'check_out',
				zone: null,
				reason: REASON,
				occurred_at: AT,
				created_by: 'scanner:kiosk-3',
				shelter_code: 'SH001'
			});
			expect(evacuee.current_stay).toMatchObject({ status: 'checked_out', since: AT });
			expect(evacuee.household_id).toBe('household:H1');
		}
	);

	it('puts a home destination on the movement for returned_home', () => {
		const { movement } = buildKioskSelfCheckout(
			evacueeIn('active'),
			kioskCtx,
			REASON,
			'returned_home',
			AT
		);
		expect(movement.destination).toEqual({ kind: 'home' });
	});

	it('puts an other destination with a detail on the movement for other', () => {
		const { movement } = buildKioskSelfCheckout(evacueeIn('active'), kioskCtx, REASON, 'other', AT);
		expect(movement.destination).toEqual({ kind: 'other', detail: 'เช็คเอาต์ที่ตู้ kiosk' });
	});

	it('leaves the destination off when none is given', () => {
		const { movement } = buildKioskSelfCheckout(
			evacueeIn('active'),
			kioskCtx,
			REASON,
			undefined,
			AT
		);
		expect(movement.destination).toBeUndefined();
	});

	it.each(['arriving', 'temporary_leave', 'checked_out', 'pre_registered'] as const)(
		'refuses %s (only staff or the shelter-close flow may move those)',
		(status) => {
			expect(() => buildKioskSelfCheckout(evacueeIn(status), kioskCtx, REASON)).toThrow();
		}
	);

	it('refuses an empty reason', () => {
		expect(() => buildKioskSelfCheckout(evacueeIn('active'), kioskCtx, '   ')).toThrow(/เหตุผล/);
	});
});

describe('planHouseholdZoneMove', () => {
	const at = (id: string, status: StayStatus, zone: string | null) =>
		({ _id: id, current_stay: { status, zone, since: '2026-12-22T03:00:00.000Z' } }) as Evacuee;
	const family = [
		at('evacuee:a', 'active', 'A1'),
		at('evacuee:b', 'room_confirmed', 'B1'),
		at('evacuee:c', 'temporary_leave', 'A1'),
		at('evacuee:d', 'pre_registered', null)
	];

	it('moves people staying and says why each other person is skipped', () => {
		const plan = planHouseholdZoneMove(family);
		expect(plan.movers.map((e) => e._id)).toEqual(['evacuee:a', 'evacuee:b']);
		expect(plan.skipped.map((s) => [s.evacuee._id, s.reason])).toEqual([
			['evacuee:c', 'temporary_leave'],
			['evacuee:d', 'pre_registered']
		]);
	});

	it('skips a person already in the chosen zone', () => {
		const plan = planHouseholdZoneMove(family, 'B1');
		expect(plan.movers.map((e) => e._id)).toEqual(['evacuee:a']);
		expect(plan.skipped[0]).toMatchObject({ evacuee: { _id: 'evacuee:b' }, reason: 'same_zone' });
	});
});
