import type { ShiftAssignment } from './shift-assignment.schema';
import type { VerificationStatus } from './verification';
import type { Volunteer } from './volunteer.schema';

/**
 * Whether staff may give this volunteer another shift (#1520), as the people tab's status column
 * says it: on a shift right now, free to take more, or not yet — and why. Being on a shift does
 * not stop them taking another one at another time; the assign page still checks clashes.
 */
export type ShiftReadiness =
	{ kind: 'on_duty' } | { kind: 'available' } | { kind: 'blocked'; reason: string };

export function shiftReadiness(
	volunteer: Pick<Volunteer, 'status' | 'checked_in'>,
	identity: VerificationStatus
): ShiftReadiness {
	if (volunteer.status === 'inactive') {
		return { kind: 'blocked', reason: 'ปิดใช้งานอยู่ ต้องเปิดใช้งานก่อน' };
	}
	if (volunteer.checked_in) return { kind: 'on_duty' };
	if (identity === 'rejected') {
		return { kind: 'blocked', reason: 'ผลตรวจบัตรประชาชนไม่ผ่าน ต้องตรวจใหม่' };
	}
	if (identity !== 'verified') {
		return { kind: 'blocked', reason: 'ต้องให้เจ้าหน้าที่ตรวจบัตรประชาชนก่อน' };
	}
	return { kind: 'available' };
}

type UpcomingFields = Pick<ShiftAssignment, 'volunteer_id' | 'status' | 'duty_window'>;

/**
 * The volunteer's shifts still to come or running and not checked in (accepted or offered), the
 * earliest first: `next` for the "กะถัดไป" line and how many more after it.
 */
export function upcomingShifts<T extends UpcomingFields>(
	assignments: readonly T[],
	volunteerId: string,
	nowMs: number
): { next: T | null; more: number } {
	const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : Number.NaN);
	const mine = assignments
		.filter(
			(a) =>
				a.volunteer_id === volunteerId &&
				(a.status === 'assigned' || a.status === 'standby') &&
				!(ms(a.duty_window?.end_ts) <= nowMs)
		)
		.sort((a, b) => (ms(a.duty_window?.start_ts) || 0) - (ms(b.duty_window?.start_ts) || 0));
	return { next: mine[0] ?? null, more: Math.max(mine.length - 1, 0) };
}

/**
 * The start of the shifts to read for "กะถัดไป": the start of yesterday in Bangkok, so an
 * overnight shift that began yesterday and still runs is not missed. `today` is `YYYY-MM-DD`.
 */
export function upcomingWindowStart(today: string): string {
	const start = Date.parse(`${today}T00:00:00+07:00`);
	return new Date(start - 24 * 60 * 60 * 1000).toISOString();
}
