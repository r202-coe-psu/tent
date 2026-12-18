/**
 * Wording for the values of a change. The words belong to the module that owns the field; this
 * file only says where they live. Its imports are the modules' pure files, not their barrels:
 * those modules import the audit log, so a barrel here would be a cycle.
 */
import { roleDisplayLabel } from '$lib/auth/roles';
import { API_KEY_STATUS_LABEL } from '$lib/features/api-keys/domain/api-key';
import type { MasterDataType } from '$lib/features/master-data';
import {
	HOUSEHOLD_STATUS_LABELS,
	STATUS_LABELS,
	genderLabelTh,
	type Gender
} from '$lib/features/people/domain/people';
import { RELIGION_CHOICES, SPECIAL_NEED_CHOICES } from '$lib/features/people-import/domain/columns';
import { EVACUEE_PROFILE_I18N } from '$lib/features/people/ui/_constants/evacuee-profile.i18n';
import { HEALTH_MEDICAL_FIELDS_I18N } from '$lib/features/people/ui/_constants/health-medical-fields.i18n';
import { SHARED_BADGES_I18N } from '$lib/features/people/ui/_constants/shared-badges.i18n';
import {
	AREA_TYPE_LABELS,
	OPERATION_STATUS_LABELS,
	PROJECT_LEVEL_LABELS
} from '$lib/features/shelters/domain/shelter-value-labels';
import { scopeShortLabel } from '$lib/features/third-party-clients/domain/third-party-client';
import { getCountryName } from '$lib/utils/country';
import { formatThaiDateTime } from '$lib/utils/date';
import { auditChangeValue } from './labels';

type CodeLabel = (code: string) => string | undefined;

const fromMap =
	(labels: Readonly<Record<string, string>>): CodeLabel =>
	(code) =>
		Object.hasOwn(labels, code) ? labels[code] : undefined;
const fromChoices = (choices: readonly { value: string; label: string }[]) =>
	fromMap(Object.fromEntries(choices.map(({ value, label }) => [value, label])));

const stayStatus = fromMap(STATUS_LABELS);
const careTrack = HEALTH_MEDICAL_FIELDS_I18N.th;

const CODE_LABELS = new Map<string, CodeLabel>(
	Object.entries({
		'evacuee.gender': (code: string) => genderLabelTh(code as Gender),
		'evacuee.religion': fromChoices(RELIGION_CHOICES),
		'evacuee.special_needs': fromChoices(SPECIAL_NEED_CHOICES),
		'evacuee.registered_via': fromMap({
			...SHARED_BADGES_I18N.th.via,
			api: 'ระบบภายนอก (API)'
		}),
		'evacuee.country': (code: string) => getCountryName(code, 'th'),
		'household.status': fromMap(HOUSEHOLD_STATUS_LABELS),
		'medical.blood_group': fromMap({ unknown: 'ไม่ทราบ' }),
		'medical.track': fromMap({
			normal: careTrack.careTrackNormalLabel,
			fast_track: careTrack.careTrackFastLabel
		}),
		'shelter.operation_status': fromMap(OPERATION_STATUS_LABELS),
		'shelter.project_level': fromMap(PROJECT_LEVEL_LABELS),
		'shelter.area_type': fromMap(AREA_TYPE_LABELS),
		'user.roles': roleDisplayLabel,
		'user.permanent_roles': roleDisplayLabel,
		'api_key.status': fromMap(API_KEY_STATUS_LABEL),
		'api_key.scopes': scopeShortLabel,
		'thirdparty_client.status': fromMap(API_KEY_STATUS_LABEL),
		'thirdparty_client.allowed_scopes': scopeShortLabel
	})
);

/** Fields whose codes are named in a master list staff can edit, so the words are read live. */
const MASTER_TYPES = new Map<string, MasterDataType>([
	['evacuee.vulnerable_groups', 'vulnerable_group'],
	['medical.conditions', 'chronic_disease'],
	['medical.allergies', 'allergy'],
	['household.housing_type', 'housing_type'],
	['shelter.shelter_type', 'shelter_type'],
	['shelter.site_kind', 'site_kind']
]);

export function auditMasterType(entityType: string, field: string): MasterDataType | null {
	return MASTER_TYPES.get(`${entityType}.${field}`) ?? null;
}

type Stay = { status?: string; zone?: string | null; since?: string };

/** Fields whose value is a zone code of the entry's shelter, so the name is read live. */
const ZONE_FIELDS = new Set(['evacuee.preferred_zone', 'evacuee.current_stay']);

export function auditIsZoneField(entityType: string, field: string): boolean {
	return ZONE_FIELDS.has(`${entityType}.${field}`);
}

/** Fields that link to a household, so its name is read live. */
export function auditIsHouseholdField(entityType: string, field: string): boolean {
	return entityType === 'evacuee' && field === 'household_id';
}

/** Where an empty value still means something to staff. */
const NULL_TEXT = new Map<string, string>([['evacuee.gender', 'ไม่ระบุ']]);

export function auditNullText(entityType: string, field: string): string | null {
	return NULL_TEXT.get(`${entityType}.${field}`) ?? null;
}

const UNITS = new Map<string, string>([['evacuee.age', 'ปี']]);

const CONSENT_GIVER: Readonly<Record<string, string>> = {
	self: 'ผู้พักพิงให้เอง',
	guardian: 'ผู้ปกครองให้แทน',
	household_member: 'สมาชิกครัวเรือนให้แทน',
	backfill: 'บันทึกย้อนหลัง'
};

const OBJECT_TEXT = new Map<string, (value: object, lookup?: CodeLabel) => string>([
	[
		'evacuee.emergency_contact',
		(value) => {
			const { name, phone, relation } = value as Record<string, string | undefined>;
			return [name, relation && `(${relation})`, phone].filter(Boolean).join(' ');
		}
	],
	[
		'evacuee.current_stay',
		(value, zoneName) => {
			const { status = '', zone, since } = value as Stay;
			return [
				stayStatus(status) ?? status,
				zone && `โซน ${zoneName?.(zone) ?? zone}`,
				since && `ตั้งแต่ ${formatThaiDateTime(since)}`
			]
				.filter(Boolean)
				.join(' · ');
		}
	],
	[
		'evacuee.person_id',
		(value) => {
			const { cardType = '', number } = value as { cardType?: string; number?: string };
			return [EVACUEE_PROFILE_I18N.th.personalCard.documents[cardType] ?? cardType, number]
				.filter(Boolean)
				.join(' ');
		}
	],
	[
		'evacuee.consent',
		(value) => {
			const { mode, health, given_by, given_at, recorded_verbally_by } = value as {
				mode?: string;
				health?: boolean;
				given_by?: string;
				given_at?: string;
				recorded_verbally_by?: string | null;
			};
			return [
				mode === 'full'
					? `ยินยอมเต็มรูปแบบ${health ? ' รวมข้อมูลสุขภาพ' : ' ไม่รวมข้อมูลสุขภาพ'}`
					: 'ยินยอมเฉพาะข้อมูลพื้นฐาน',
				given_by && (CONSENT_GIVER[given_by] ?? given_by),
				recorded_verbally_by && `บันทึกด้วยวาจาโดย ${recorded_verbally_by}`,
				given_at && formatThaiDateTime(given_at)
			]
				.filter(Boolean)
				.join(' · ');
		}
	],
	[
		'evacuee.card_snapshot',
		(value) => {
			const { first_name_th, last_name_th, scanned_at } = value as Record<string, string>;
			const name = [first_name_th, last_name_th].filter(Boolean).join(' ');
			return ['อ่านจากบัตรประชาชน', name, scanned_at && `เมื่อ ${formatThaiDateTime(scanned_at)}`]
				.filter(Boolean)
				.join(' · ');
		}
	],
	[
		'evacuee.privacy',
		(value) => ((value as { search_excluded?: boolean }).search_excluded ? 'ไม่แสดง' : 'แสดง')
	]
]);

/** Links to a person or household: the short id the log shows beside their name. */
const PEOPLE_ID = /^(?:evacuee|household):(?:.*:)?([^:]+)$/;
const ISO_MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** One change value in Thai. `masterLabel` names the codes of {@link auditMasterType}. */
export function auditValueText(
	entityType: string,
	field: string,
	value: unknown,
	masterLabel?: CodeLabel
): string {
	const key = `${entityType}.${field}`;
	const codeLabel = masterLabel ?? CODE_LABELS.get(key);
	const one = (item: unknown) => {
		if (typeof item === 'number' && UNITS.has(key)) return `${item} ${UNITS.get(key)}`;
		if (typeof item !== 'string' || !item) return item;
		if (ISO_MOMENT.test(item)) return formatThaiDateTime(item);
		const shortId = PEOPLE_ID.exec(item)?.[1];
		return shortId ? `รหัส ${shortId}` : codeLabel?.(item) || item;
	};
	if (Array.isArray(value)) return auditChangeValue(value.map(one));
	if (value && typeof value === 'object') {
		return OBJECT_TEXT.get(key)?.(value, masterLabel) || auditChangeValue(value);
	}
	return auditChangeValue(one(value));
}
