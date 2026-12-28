/**
 * Thai names of the people module's fixed choices. Pure data, so the profile screens and the audit
 * log read the same words without the log depending on UI files.
 */

/** Where a registration came from (`evacuee.registered_via`). */
export const REGISTERED_VIA_LABELS_TH: Readonly<Record<string, string>> = {
	kiosk: 'ตู้ Kiosk',
	web: 'ออนไลน์ Web',
	staff: 'โต๊ะเจ้าหน้าที่',
	backoffice: 'Backoffice',
	import: 'นำเข้าไฟล์',
	paper: 'เอกสารกระดาษ',
	app: 'แอปพลิเคชัน',
	api: 'จองจาก EOC'
};

/** The identity documents (`evacuee.person_id.cardType`). */
export const ID_DOCUMENT_LABELS_TH: Readonly<Record<string, string>> = {
	national_id: 'บัตรประชาชน',
	passport: 'หนังสือเดินทาง',
	pink_card: 'บัตรชมพู',
	other: 'เอกสารอื่นๆ',
	anonymous: 'ไม่มีบัตร'
};

/** The care tracks of a medical record (`medical.track`). */
export const CARE_TRACK_LABELS_TH: Readonly<Record<string, string>> = {
	normal: 'ดูแลตามปกติ (Normal)',
	fast_track: 'Fast track'
};
