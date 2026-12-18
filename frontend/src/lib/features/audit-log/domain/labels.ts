import type { AuditModule } from '$lib/features/shared/domain/audit-module';
import type { AuditAction, AuditEntityType } from './audit-event';

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
	create: 'สร้าง',
	update: 'แก้ไข',
	delete: 'ลบ',
	status_change: 'เปลี่ยนสถานะ',
	other: 'อื่น ๆ'
};

/** The department (ฝ่าย) an entry belongs to. */
export const AUDIT_MODULE_LABELS: Record<AuditModule, string> = {
	registration: 'ทะเบียน',
	donation: 'รับบริจาค',
	volunteer: 'อาสาสมัคร',
	kitchen: 'ครัว',
	facility: 'สถานที่',
	security: 'รักษาความปลอดภัย',
	admin: 'บริหาร',
	pr: 'ประชาสัมพันธ์',
	system: 'ระบบ'
};

/** Empty for an entry written before departments existed. */
export function auditModuleLabel(module: AuditModule | undefined): string {
	return module ? AUDIT_MODULE_LABELS[module] : '';
}

export const AUDIT_ENTITY_LABELS: Record<AuditEntityType, string> = {
	shelter: 'ศูนย์พักพิง',
	user: 'ผู้ใช้งาน',
	master_data: 'ข้อมูลหลัก',
	api_key: 'API key',
	thirdparty_client: 'หน่วยงานภายนอก',
	item_category: 'หมวดสินค้า',
	item_master: 'สินค้า',
	recipe: 'สูตรอาหาร',
	unit_of_measure: 'หน่วยนับ',
	food_sphere_standard: 'มาตรฐาน Food Sphere',
	requirement_group: 'กลุ่มความต้องการ',
	replenishment_policy: 'นโยบายเติมสต็อก',
	evacuee: 'ผู้พักพิง',
	household: 'ครัวเรือน',
	medical: 'ข้อมูลการแพทย์'
};

/** Types written only by a feature's own entries; they are not filter options. */
const FEATURE_ENTITY_LABELS: Record<string, string> = {
	donation: 'การบริจาค',
	donation_campaign: 'ประกาศรับบริจาค',
	daily_calc: 'การคำนวณรายวัน',
	sop_profile: 'มาตรฐาน SOP',
	sop_override: 'ค่า SOP เฉพาะศูนย์',
	volunteer: 'อาสาสมัคร'
};

const VERB_LABELS: Record<string, string> = {
	created: 'สร้าง',
	updated: 'แก้ไข',
	deleted: 'ลบ',
	status_changed: 'เปลี่ยนสถานะ'
};

const EVENT_LABELS: Record<string, string> = {
	'shelter.created': 'สร้างศูนย์',
	'shelter.updated': 'แก้ไขข้อมูลศูนย์',
	'shelter.closed': 'ปิดศูนย์',
	'shelter.zone_closed': 'ปิดโซน',
	'shelter.zone_reopened': 'เปิดโซนอีกครั้ง',
	'shelter.storage_point_changed': 'แก้ไขจุดเก็บของ',
	'shelter.imported': 'นำเข้าจาก Excel',
	'evacuee.updated': 'แก้ไขข้อมูลผู้พักพิง',
	'user.created': 'สร้างผู้ใช้',
	'user.updated': 'แก้ไขผู้ใช้',
	'user.roles_changed': 'เปลี่ยนสิทธิ์ผู้ใช้',
	'user.deleted': 'ลบผู้ใช้',
	'user.password_reset': 'รีเซ็ตรหัสผ่าน',
	'user.staff_card_rotated': 'หมุนบัตร QR เจ้าหน้าที่',
	'master_data.updated': 'แก้ไขข้อมูลหลัก',
	'api_key.created': 'สร้าง API key',
	'api_key.updated': 'แก้ไข API key',
	'api_key.revoked': 'เพิกถอน API key',
	'thirdparty_client.created': 'เพิ่มหน่วยงานภายนอก',
	'thirdparty_client.updated': 'แก้ไขหน่วยงานภายนอก',
	'thirdparty_client.deleted': 'ลบหน่วยงานภายนอก',
	'thirdparty_client.secret_viewed': 'เปิดดู secret ของหน่วยงานภายนอก',
	'audit.duplicate_override': 'ยืนยันรายการซ้ำ',
	'audit.privacy_change': 'เปลี่ยนการแสดงในระบบค้นหาญาติ',
	'audit.export': 'ส่งออกข้อมูล',
	'audit.retro_edit': 'แก้ไขย้อนหลัง',
	'audit.manual_adjust': 'ปรับยอดด้วยมือ',
	'audit.conflict_resolved': 'แก้ข้อมูลชนกัน',
	'audit.purge': 'ลบข้อมูลถาวร',
	'audit.created': 'สร้างรายการ',
	'audit.update': 'แก้ไขรายการ',
	'audit.delete': 'ลบรายการ',
	'audit.status_change': 'เปลี่ยนสถานะรายการ',
	'audit.other': 'รายการอื่น ๆ',
	'role_grant.issued': 'ให้สิทธิ์ชั่วคราว',
	'role_grant.renewed': 'ต่ออายุสิทธิ์ชั่วคราว',
	'role_grant.shortened': 'ลดเวลาสิทธิ์ชั่วคราว',
	'role_grant.revoked': 'เพิกถอนสิทธิ์',
	'role_grant.expired': 'สิทธิ์ชั่วคราวหมดอายุ',
	'role_grant.verification_revoked': 'ถอนสิทธิ์เพราะการยืนยันตัวตนถูกยกเลิก',
	'role_grant.made_permanent': 'เปลี่ยนเป็นสิทธิ์ถาวร',
	'role_grant.permanent_issued': 'ให้สิทธิ์ถาวร',
	'cross_shelter_verification.search': 'ค้นหาอาสาสมัครข้ามศูนย์',
	shelter_closed: 'ปรับสถานะของผู้พักพิงเนื่องจากปิดศูนย์',
	donor_contact_view: 'เปิดดูข้อมูลติดต่อผู้บริจาค'
};

export function auditEventLabel(event: string): string {
	if (EVENT_LABELS[event]) return EVENT_LABELS[event];
	if (event.startsWith('role_grant.'))
		return `สิทธิ์ชั่วคราว (${event.slice('role_grant.'.length)})`;
	const dot = event.lastIndexOf('.');
	const verb = VERB_LABELS[event.slice(dot + 1)];
	if (dot > 0 && verb) return `${verb}${auditEntityLabel(event.slice(0, dot))}`;
	return event;
}

export function auditEntityLabel(type: string): string {
	return (
		(AUDIT_ENTITY_LABELS as Record<string, string>)[type] ?? FEATURE_ENTITY_LABELS[type] ?? type
	);
}

const ADDRESS_FIELD_LABELS = {
	address_no: 'บ้านเลขที่',
	village_no: 'หมู่ที่',
	subdistrict: 'ตำบล / แขวง',
	district: 'อำเภอ / เขต',
	province: 'จังหวัด',
	postal_code: 'รหัสไปรษณีย์',
	municipality_zone: 'เขตเทศบาล',
	community: 'ชุมชน'
};

const CATALOG_FIELD_LABELS = {
	name: 'ชื่อ',
	label: 'ชื่อ',
	code: 'รหัส',
	description: 'รายละเอียด',
	status: 'สถานะ',
	source: 'แหล่งอ้างอิง',
	shelter_code: 'รหัสศูนย์',
	deactivated: 'ปิดใช้งาน',
	is_default: 'ค่าเริ่มต้น',
	is_protected: 'รายการที่ระบบป้องกัน',
	sort_order: 'ลำดับการแสดง'
};

/** Form wording per record type; a field without an entry shows its raw name. */
const FIELD_LABELS: Record<AuditEntityType, Readonly<Record<string, string>>> = {
	evacuee: {
		first_name: 'ชื่อ',
		last_name: 'นามสกุล',
		nickname: 'ชื่อเล่น',
		gender: 'เพศ',
		phone: 'เบอร์โทรศัพท์',
		birth_year: 'ปีเกิด',
		age: 'อายุ',
		person_id: 'บัตรประจำตัว',
		country: 'ประเทศ',
		religion: 'ศาสนา',
		religion_other: 'ศาสนาอื่น ๆ',
		vulnerable_groups: 'กลุ่มเปราะบาง',
		disability_other_detail: 'รายละเอียดความพิการอื่น ๆ',
		special_needs: 'ความต้องการพิเศษ',
		emergency_contact: 'ผู้ติดต่อฉุกเฉิน',
		photo: 'รูปถ่าย',
		card_snapshot: 'ข้อมูลจากบัตรประชาชน',
		household_id: 'ครัวเรือน',
		current_stay: 'สถานะการเข้าพัก',
		preferred_zone: 'โซนที่ต้องการ',
		booking_ref: 'รหัสการจองกลุ่ม',
		privacy: 'การแสดงในระบบค้นหาญาติ',
		consent: 'ความยินยอม',
		registered_via: 'ช่องทางลงทะเบียน',
		anonymized: 'ลบข้อมูลระบุตัวตนแล้ว',
		shelter_code: 'ศูนย์พักพิง'
	},
	medical: {
		evacuee_id: 'ผู้พักพิง',
		blood_group: 'หมู่เลือด',
		conditions: 'โรคประจำตัว',
		medications: 'ยาที่ใช้ประจำ',
		allergies: 'ประวัติการแพ้',
		track: 'แนวทางดูแล',
		notes: 'หมายเหตุ'
	},
	household: {
		...ADDRESS_FIELD_LABELS,
		label: 'ชื่อเรียกครอบครัว',
		head_evacuee_id: 'หัวหน้าครอบครัว',
		status: 'สถานะครัวเรือน',
		checkout_destination: 'ปลายทางหลังออกจากศูนย์',
		pets: 'สัตว์เลี้ยง',
		assets: 'สัมภาระและสิ่งของมีค่า',
		vehicle: 'ยานพาหนะ',
		vehicles: 'ยานพาหนะ',
		notes: 'หมายเหตุ',
		housing_type: 'ประเภทที่อยู่อาศัย',
		residence_landmark: 'จุดสังเกตที่พัก',
		dorm_name: 'ชื่อหอพัก',
		dorm_building: 'อาคารหอพัก',
		dorm_floor: 'ชั้นหอพัก',
		dorm_room: 'ห้องหอพัก',
		linked_shelter_code: 'ศูนย์ที่เชื่อมโยง',
		origin_household_id: 'ครัวเรือนต้นทาง',
		merged_to_household_id: 'ครัวเรือนที่รวมเข้า'
	},
	shelter: {
		...ADDRESS_FIELD_LABELS,
		code: 'รหัสศูนย์',
		name: 'ชื่อศูนย์พักพิง',
		name_short: 'ชื่อย่อ',
		operating_org: 'หน่วยงานที่ดูแล',
		delivery_note: 'ข้อจำกัดการเข้าถึงสำหรับรถส่งของ',
		site_kind: 'ประเภทศูนย์',
		operation_status: 'สถานะการปฏิบัติการ',
		is_external: 'ศูนย์ภายนอก',
		external_url: 'ลิงก์ไปยังระบบต้นทาง',
		shelter_type: 'ประเภทอาคาร',
		floor_count: 'จำนวนชั้น',
		project_level: 'ระดับโครงการ',
		location: 'ตำแหน่งพิกัด',
		contact: 'ข้อมูลติดต่อ',
		key_personnel: 'บุคลากรหลัก',
		capacity: 'ความจุสูงสุด',
		area_m2: 'พื้นที่ใช้สอยรวม (ตร.ม.)',
		area_type: 'สถานะพื้นที่อาคาร',
		facilities: 'สิ่งอำนวยความสะดวก',
		common_areas: 'พื้นที่ส่วนกลาง',
		utilities: 'สาธารณูปโภคพื้นฐาน',
		risk: 'ความเสี่ยงและข้อจำกัด',
		zones: 'โซนที่พักและความจุ',
		storage_points: 'จุดเก็บของ',
		food_distribution_points: 'จุดแจกอาหาร',
		parking_points: 'จุดจอดรถ',
		admission_policy: 'นโยบายการรับเข้าพัก',
		luggage_policy: 'นโยบายสัมภาระ',
		parking_policy: 'นโยบายที่จอดรถ',
		feature_flags: 'การเปิดใช้งานฟีเจอร์',
		closed_at: 'เวลาปิดศูนย์'
	},
	user: {
		name: 'ชื่อผู้ใช้',
		display_name: 'ชื่อ-นามสกุล',
		roles: 'สิทธิ์',
		permanent_roles: 'สิทธิ์ถาวร',
		personnel_type: 'ประเภทผู้ปฏิบัติงาน',
		organization: 'หน่วยงาน / องค์กรต้นสังกัด',
		position: 'ตำแหน่ง / วิชาชีพ',
		phone: 'เบอร์โทรศัพท์',
		email: 'อีเมลติดต่อ',
		notes: 'หมายเหตุเพิ่มเติม',
		active: 'เปิดใช้งาน',
		volunteer_id: 'รหัสอาสาสมัคร',
		duty_window: 'ช่วงเวลาปฏิบัติงาน',
		affiliation_tags: 'แท็กสังกัด',
		must_change_password: 'ต้องเปลี่ยนรหัสผ่าน',
		consent: 'ความยินยอม'
	},
	master_data: {
		items: 'รายการข้อมูล',
		disabled_global_codes: 'รายการกลางที่ปิดใช้',
		default_global_code: 'รายการกลางที่เป็นค่าเริ่มต้น',
		shelter_code: 'รหัสศูนย์'
	},
	api_key: {
		name: 'ชื่อ',
		owner: 'เจ้าของ',
		scopes: 'ขอบเขตสิทธิ์',
		status: 'สถานะ',
		expires_at: 'วันหมดอายุ',
		revoked_at: 'เวลาเพิกถอน'
	},
	thirdparty_client: {
		name: 'ชื่อ',
		description: 'รายละเอียด',
		module_name: 'โมดูล',
		status: 'สถานะ',
		is_active: 'เปิดใช้งาน',
		allowed_scopes: 'ขอบเขตสิทธิ์'
	},
	item_category: {
		...CATALOG_FIELD_LABELS,
		name: 'ชื่อหมวดสินค้า',
		default_class: 'ประเภทเริ่มต้น'
	},
	item_master: {
		...CATALOG_FIELD_LABELS,
		name: 'ชื่อสินค้า',
		sku: 'รหัสสินค้า (SKU)',
		barcode: 'บาร์โค้ด',
		category: 'หมวดสินค้า',
		type_class: 'ประเภท',
		base_unit: 'หน่วยหลัก',
		conversions: 'หน่วยและการแปลง',
		default_inventory_uom: 'หน่วยรับเข้าเริ่มต้น',
		default_issue_uom: 'หน่วยเบิกเริ่มต้น',
		storage_type: 'การจัดเก็บ',
		shelf_life_days: 'อายุเก็บรักษา (วัน)',
		allergens: 'สารก่อภูมิแพ้',
		dietary: 'ข้อจำกัดด้านอาหาร',
		distribution_type: 'ประเภทการแจก',
		qty_per_person: 'จำนวนต่อคน',
		target_gender: 'เพศที่ใช้ได้',
		age_group: 'ช่วงวัย',
		asset_status: 'สถานะครุภัณฑ์',
		returnable: 'ต้องคืน'
	},
	recipe: {
		...CATALOG_FIELD_LABELS,
		label: 'ชื่อสูตรอาหาร',
		description: 'รายละเอียดสูตร',
		ingredients: 'วัตถุดิบ',
		standard_portions: 'ยอดกำลังผลิตมาตรฐาน (ที่)',
		standard_duration_hours: 'เวลาผลิตมาตรฐาน (ชั่วโมง)'
	},
	unit_of_measure: {
		...CATALOG_FIELD_LABELS,
		dimension: 'ประเภทหน่วย',
		label_th: 'ชื่อภาษาไทย',
		label_th_short: 'ชื่อย่อภาษาไทย',
		label_en: 'ชื่อภาษาอังกฤษ'
	},
	food_sphere_standard: {
		...CATALOG_FIELD_LABELS,
		req_group_id: 'กลุ่มความต้องการ',
		daily_demand: 'ปริมาณต่อวัน',
		effective_date: 'วันที่มีผล'
	},
	requirement_group: {
		...CATALOG_FIELD_LABELS,
		standard_uom: 'หน่วยมาตรฐาน',
		item_maps: 'สินค้าที่จับคู่'
	},
	replenishment_policy: {
		...CATALOG_FIELD_LABELS,
		scope_type: 'ระดับที่ใช้นโยบาย',
		target_id: 'รายการที่ใช้นโยบาย',
		lead_time_days: 'ระยะเวลารอคอยสินค้า (วัน)',
		review_period_days: 'รอบการสั่งซื้อ (วัน)',
		safety_days: 'วันสำรองเผื่อฉุกเฉิน',
		min_doc_days: 'วันคงคลังขั้นต่ำ',
		max_doc_days: 'วันคงคลังสูงสุด'
	}
};

export function auditFieldLabel(entityType: string, field: string): string {
	if (!Object.hasOwn(FIELD_LABELS, entityType)) return field;
	const labels = FIELD_LABELS[entityType as AuditEntityType];
	return Object.hasOwn(labels, field) ? labels[field] : field;
}

/** One change value for display; nested values (objects, arrays of objects) as compact JSON. */
export function auditChangeValue(value: unknown): string {
	if (value === null || value === undefined || value === '') return '—';
	if (Array.isArray(value)) {
		if (!value.length) return '—';
		return value.every((item) => item === null || typeof item !== 'object')
			? value.map((item) => auditChangeValue(item)).join(', ')
			: JSON.stringify(value);
	}
	if (typeof value === 'boolean') return value ? 'ใช่' : 'ไม่ใช่';
	if (typeof value === 'object') return JSON.stringify(value);
	return String(value);
}
