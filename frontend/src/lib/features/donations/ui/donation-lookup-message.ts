/**
 * Thai toast for a failed booking lookup. The API answers in English and staff read Thai;
 * a 403 is a booking of another shelter, which retrying never fixes.
 */
export function donationLookupFailedMessage(status: number, query: string): string {
	if (status === 404) return `ไม่พบใบจองบริจาค “${query}” — ตรวจรหัสอีกครั้ง`;
	// 403 is another shelter's booking, or a central-warehouse receipt this role may not open
	// (CR-274 FR-16 — donation_staff).
	if (status === 403)
		return `ใบจอง “${query}” รับเข้าที่นี่ไม่ได้ — เป็นของศูนย์อื่น หรือเป็นใบรับของจากคลังกลาง`;
	return 'ตรวจสอบใบจองไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
}

/**
 * A booking scanned on the wrong page (CR-274 FR-8, D-2): central-warehouse receipts are received
 * on "สิ่งของจากคลังกลาง", every other donation on "บริจาค".
 */
export function donationChannelMismatchMessage(query: string, isM6: boolean): string {
	return isM6
		? `“${query}” เป็นใบรับของจากคลังกลาง — รับเข้าที่หน้า "สิ่งของจากคลังกลาง"`
		: `“${query}” ไม่ใช่ใบรับของจากคลังกลาง — รับเข้าที่หน้า "บริจาค"`;
}
