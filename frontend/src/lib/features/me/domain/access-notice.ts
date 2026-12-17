import { isSystemAdmin, parseCompoundCapability } from '$lib/auth/roles';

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

/** While the answer is on its way: says nothing about why, so no account reads the wrong reason. */
export const ACCESS_NOTICE_PENDING: AccessNoticeText = {
	title: 'กำลังตรวจสอบสิทธิ์ใช้งานของคุณ…',
	body: ''
};

/** The answer could not be read: whom to ask still holds whatever the reason is. */
export const ACCESS_NOTICE_FAILED: AccessNoticeText = {
	title: 'ตรวจสอบสิทธิ์ใช้งานของคุณไม่สำเร็จ',
	body: 'ลองอีกครั้ง หรือติดต่อผู้ประสานงานอาสาสมัครหรือผู้จัดการศูนย์ที่คุณช่วยงาน'
};

const ENDED_TITLE: Record<Extract<MyAccessNotice, { kind: 'ended' }>['reason'], string> = {
	expired: 'สิทธิ์ใช้งานระบบของคุณหมดอายุแล้ว',
	revoked: 'สิทธิ์ใช้งานระบบของคุณถูกเพิกถอนแล้ว',
	verification_revoked: 'สิทธิ์ใช้งานระบบของคุณสิ้นสุดแล้ว เพราะผลยืนยันตัวตนถูกยกเลิก'
};

/** Thai copy for the notice; `roleLabel` and `formatDate` are passed in so this stays pure. */
export function accessNoticeText(
	notice: MyAccessNotice,
	roleLabel: (role: string) => string,
	formatDate: (iso: string) => string
): AccessNoticeText {
	if (notice.kind === 'none') {
		return {
			title: 'บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งานในศูนย์ใด',
			body: 'ติดต่อผู้ประสานงานอาสาสมัครหรือผู้จัดการศูนย์ที่คุณช่วยงาน เพื่อขอสิทธิ์ใช้งานระบบ'
		};
	}
	// The audit keeps the compound role (`SH001:kitchen_staff`); the sentence names the shelter
	// itself, so the label leaves the code out.
	const role = notice.role && (parseCompoundCapability(notice.role)?.capability ?? notice.role);
	const what = role ? `สิทธิ์ตำแหน่ง${roleLabel(role)} ` : 'สิทธิ์';
	return {
		title: ENDED_TITLE[notice.reason],
		body: `${what}ที่${notice.shelter_name} สิ้นสุดเมื่อ ${formatDate(notice.ended_at)} — ติดต่อผู้ประสานงานอาสาสมัครของศูนย์เพื่อขอสิทธิ์ใหม่`
	};
}
