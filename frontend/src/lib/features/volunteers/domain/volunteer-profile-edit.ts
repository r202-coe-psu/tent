/**
 * The "แก้ไขข้อมูลส่วนบุคคล" form of the volunteer profile (#1743). Text inputs bind to `''` for
 * "not given"; `applyProfileEdit` turns that back into `null` on the way to the document. The
 * national ID is not editable here: changing it needs a new identity check.
 */
import { z } from 'zod';
import { isVolunteerMobile, VOLUNTEER_PHONE_MESSAGE } from './phone';
import {
	MAX_OCCUPATION_LENGTH,
	OCCUPATION_TOO_LONG_MESSAGE,
	personnelTypeSchema,
	type Volunteer
} from './volunteer.schema';

export const profileEditSchema = z.object({
	first_name: z.string().trim().min(1, 'กรุณากรอกชื่อ'),
	last_name: z.string().trim().min(1, 'กรุณากรอกนามสกุล'),
	nickname: z.string().trim(),
	occupation: z.string().trim().max(MAX_OCCUPATION_LENGTH, OCCUPATION_TOO_LONG_MESSAGE),
	phone: z
		.string()
		.trim()
		.refine((v) => v === '' || isVolunteerMobile(v), VOLUNTEER_PHONE_MESSAGE),
	email: z.union([z.literal(''), z.string().trim().email('อีเมลไม่ถูกต้อง')]),
	organization: z.string().trim(),
	personnel_type: personnelTypeSchema
});
export type ProfileEditValues = z.infer<typeof profileEditSchema>;

export function profileEditValues(volunteer: Volunteer): ProfileEditValues {
	return {
		first_name: volunteer.first_name,
		last_name: volunteer.last_name,
		nickname: volunteer.nickname ?? '',
		occupation: volunteer.occupation ?? '',
		phone: volunteer.phone ?? '',
		email: volunteer.email ?? '',
		organization: volunteer.organization ?? '',
		personnel_type: volunteer.personnel_type
	};
}

export function applyProfileEdit(volunteer: Volunteer, values: ProfileEditValues): Volunteer {
	return {
		...volunteer,
		first_name: values.first_name,
		last_name: values.last_name,
		nickname: values.nickname || undefined,
		occupation: values.occupation || null,
		phone: values.phone || null,
		email: values.email || null,
		organization: values.organization || null,
		personnel_type: values.personnel_type
	};
}
