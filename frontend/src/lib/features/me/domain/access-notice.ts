import { isSystemAdmin, parseCompoundCapability, type StaffCapability } from '$lib/auth/roles';

/**
 * Why a signed-in account holds no role (#1077, draft CR amending CR-221), as
 * `GET /api/v1/me/access-notice` returns it: the newest grant of it that ended in any shelter, or
 * `none` when none ever ended (never given one, or a public self-signup account).
 */
export type MyAccessNotice =
	| { kind: 'none' }
	| {
			kind: 'ended';
			shelter_code: string;
			shelter_name: string;
			role: string;
			reason: 'expired' | 'revoked' | 'verification_revoked';
			ended_at: string;
	  };

/** True when the session holds no role in any shelter, so `/portal` has nothing to offer. */
export function holdsNoShelterRole(roles: readonly string[]): boolean {
	return !isSystemAdmin(roles) && !roles.some((role) => role.startsWith('shelter:'));
}

export type AccessNoticeText = { title: string; body: string };

/** The languages `/portal` offers; the notice follows the one picked there. */
export type AccessNoticeLanguage = 'th' | 'en';

type EndedReason = Extract<MyAccessNotice, { kind: 'ended' }>['reason'];

type AccessNoticeCopy = {
	/** While the answer is on its way: says nothing about why, so no account reads the wrong reason. */
	pending: AccessNoticeText;
	/** The answer could not be read: whom to ask still holds whatever the reason is. */
	failed: AccessNoticeText;
	/** No grant of this account ever ended. */
	none: AccessNoticeText;
	endedTitle: Record<EndedReason, string>;
	/** `role` is empty when the audit kept none. */
	endedBody: (ended: { role: string; shelter: string; date: string }) => string;
	retry: string;
};

export const ACCESS_NOTICE_COPY: Record<AccessNoticeLanguage, AccessNoticeCopy> = {
	th: {
		pending: { title: 'กำลังตรวจสอบสิทธิ์ใช้งานของคุณ…', body: '' },
		failed: {
			title: 'ตรวจสอบสิทธิ์ใช้งานของคุณไม่สำเร็จ',
			body: 'ลองอีกครั้ง หรือติดต่อผู้ประสานงานอาสาสมัครหรือผู้จัดการศูนย์ที่คุณช่วยงาน'
		},
		none: {
			title: 'บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งานในศูนย์ใด',
			body: 'ติดต่อผู้ประสานงานอาสาสมัครหรือผู้จัดการศูนย์ที่คุณช่วยงาน เพื่อขอสิทธิ์ใช้งานระบบ'
		},
		endedTitle: {
			expired: 'สิทธิ์ใช้งานระบบของคุณหมดอายุแล้ว',
			revoked: 'สิทธิ์ใช้งานระบบของคุณถูกเพิกถอนแล้ว',
			verification_revoked: 'สิทธิ์ใช้งานระบบของคุณสิ้นสุดแล้ว เพราะผลยืนยันตัวตนถูกยกเลิก'
		},
		endedBody: ({ role, shelter, date }) =>
			`${role ? `สิทธิ์ตำแหน่ง${role} ` : 'สิทธิ์'}ที่${shelter} สิ้นสุดเมื่อ ${date} — ติดต่อผู้ประสานงานอาสาสมัครของศูนย์เพื่อขอสิทธิ์ใหม่`,
		retry: 'ลองอีกครั้ง'
	},
	en: {
		pending: { title: 'Checking your access…', body: '' },
		failed: {
			title: 'Could not check your access',
			body: 'Try again, or contact the volunteer coordinator or manager of the shelter you help at'
		},
		none: {
			title: 'This account has no access to any shelter yet',
			body: 'Contact the volunteer coordinator or manager of the shelter you help at to ask for access'
		},
		endedTitle: {
			expired: 'Your system access has expired',
			revoked: 'Your system access has been revoked',
			verification_revoked: 'Your system access has ended: your identity verification was cancelled'
		},
		endedBody: ({ role, shelter, date }) =>
			`Your ${role ? `${role} ` : ''}access at ${shelter} ended on ${date} — contact the shelter's volunteer coordinator to ask for access again`,
		retry: 'Try again'
	}
};

/** English role names for the notice; `roleDisplayLabel` only has the Thai ones. */
const ROLE_NAMES_EN: Record<StaffCapability | 'shelter_manager', string> = {
	shelter_manager: 'Shelter manager',
	registration_staff: 'Registration staff',
	triage_staff: 'Triage staff',
	medical_staff: 'Medical staff',
	kitchen_staff: 'Kitchen staff',
	supply_coordinator: 'Supply coordinator',
	warehouse_staff: 'Warehouse staff',
	volunteer_coordinator: 'Volunteer coordinator',
	security_officer: 'Security officer',
	facility_staff: 'Facility staff',
	distribution_staff: 'Distribution staff',
	donation_staff: 'Donation staff',
	kiosk_staff: 'Kiosk staff',
	pr_staff: 'Public relations staff'
};

export function roleNameEn(role: string): string {
	return ROLE_NAMES_EN[role as keyof typeof ROLE_NAMES_EN] ?? role;
}

/** Copy for the notice; `roleLabel` and `formatDate` are passed in so this stays pure. */
export function accessNoticeText(
	notice: MyAccessNotice,
	roleLabel: (role: string) => string,
	formatDate: (iso: string) => string,
	language: AccessNoticeLanguage = 'th'
): AccessNoticeText {
	const copy = ACCESS_NOTICE_COPY[language];
	if (notice.kind === 'none') return copy.none;
	// The audit keeps the compound role (`SH001:kitchen_staff`); the sentence names the shelter
	// itself, so the label leaves the code out.
	const role = notice.role && (parseCompoundCapability(notice.role)?.capability ?? notice.role);
	return {
		title: copy.endedTitle[notice.reason],
		body: copy.endedBody({
			role: role ? roleLabel(role) : '',
			shelter: notice.shelter_name,
			date: formatDate(notice.ended_at)
		})
	};
}
