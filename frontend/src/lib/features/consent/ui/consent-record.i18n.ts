import type { ConsentChannel } from '../domain/consent';

/** Labels of the read-only consent record. The consent wording itself stays in `consent-notice.i18n`. */
const th = {
	missing: 'ยังไม่มีบันทึกความยินยอมของคนนี้',
	notRecorded: 'ยังไม่มีบันทึก',
	bySystem: (answer: string) => `${answer} (ระบบเติม)`,
	missingHint: 'ลงทะเบียนผ่านช่องทางที่ไม่ได้ถามความยินยอม',
	backfill: 'ระบบเติมบันทึกนี้ย้อนหลัง ไม่ใช่สิ่งที่เจ้าตัวกดเลือกเอง',
	otherNotice: 'ให้ความยินยอมไว้กับประกาศคนละฉบับกับปัจจุบัน จึงแสดงเฉพาะหัวข้อ',
	shown: 'ญาติค้นหาชื่อและศูนย์ที่พักได้',
	hidden: 'ญาติค้นหาคนนี้ไม่พบ',
	searchOn: 'แสดงอยู่',
	searchOff: 'ซ่อนอยู่',
	giver: 'ผู้ให้ความยินยอม',
	consentedFor: 'ให้ความยินยอมแทน',
	givers: { self: 'เจ้าตัว', guardian: 'ผู้ปกครอง', household_member: 'สมาชิกครัวเรือน' },
	channel: 'ช่องทาง',
	channels: {
		staff: 'เจ้าหน้าที่ลงทะเบียนให้',
		kiosk: 'ตู้ Kiosk',
		web: 'เว็บไซต์',
		backfill: 'ระบบเติมย้อนหลัง'
	} satisfies Record<ConsentChannel, string> as Record<ConsentChannel, string>
};

const en: typeof th = {
	missing: 'No consent record for this person',
	notRecorded: 'Not recorded',
	bySystem: (answer: string) => `${answer} (by system)`,
	missingHint: 'They were registered through a channel that did not ask for consent',
	backfill: 'The system filled in this record later; the person did not make these choices',
	otherNotice: 'Given under a different version of the notice, so only the topics are shown',
	shown: 'Relatives can find their name and shelter',
	hidden: 'Relatives cannot find this person',
	searchOn: 'Shown',
	searchOff: 'Hidden',
	giver: 'Consent given by',
	consentedFor: 'Gave consent for',
	givers: { self: 'The person', guardian: 'Guardian', household_member: 'Household member' },
	channel: 'Channel',
	channels: {
		staff: 'Registered by staff',
		kiosk: 'Kiosk',
		web: 'Website',
		backfill: 'Filled in by the system'
	}
};

export const CONSENT_RECORD_I18N = { th, en };
