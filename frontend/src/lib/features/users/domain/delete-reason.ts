/** #1681 FR-17 — the reason a user delete must give: free text, trimmed, within these bounds. */
export const DELETE_REASON_MIN = 5;
export const DELETE_REASON_MAX = 500;

/** Why `value` is not an acceptable delete reason, or `null` when it is. */
export function deleteReasonError(value: unknown): string | null {
	const length = typeof value === 'string' ? value.trim().length : 0;
	if (length >= DELETE_REASON_MIN && length <= DELETE_REASON_MAX) return null;
	return `กรุณาระบุเหตุผลที่ลบ ${DELETE_REASON_MIN}–${DELETE_REASON_MAX} ตัวอักษร`;
}
