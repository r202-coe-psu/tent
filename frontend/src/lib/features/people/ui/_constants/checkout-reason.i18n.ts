import type { CheckoutReasonPreset } from '../../domain/people';

const th = {
	reasonLabel: 'เหตุผล',
	presets: {
		กลับบ้าน: 'กลับบ้าน',
		'ไปพักกับญาติ/คนรู้จัก': 'ไปพักกับญาติ/คนรู้จัก',
		ย้ายไปศูนย์พักพิงอื่น: 'ย้ายไปศูนย์พักพิงอื่น',
		ส่งโรงพยาบาล: 'ส่งโรงพยาบาล'
	} satisfies Record<CheckoutReasonPreset, string>,
	other: 'อื่นๆ',
	detailLabel: 'รายละเอียดเพิ่มเติม',
	optional: '(ไม่บังคับ)',
	detailPlaceholder: 'เช่น ที่อยู่ปลายทาง หรือชื่อสถานพยาบาล',
	choiceRequired: 'กรุณาเลือกเหตุผล 1 ข้อ',
	detailRequired: 'กรุณาระบุรายละเอียดเมื่อเลือก "อื่นๆ"'
};

const en: typeof th = {
	reasonLabel: 'Reason',
	presets: {
		กลับบ้าน: 'Return home',
		'ไปพักกับญาติ/คนรู้จัก': 'Stay with family or friends',
		ย้ายไปศูนย์พักพิงอื่น: 'Move to another shelter',
		ส่งโรงพยาบาล: 'Transfer to a hospital'
	},
	other: 'Other',
	detailLabel: 'More details',
	optional: '(optional)',
	detailPlaceholder: 'e.g. destination address or facility name',
	choiceRequired: 'Pick one reason',
	detailRequired: 'Add details when you pick "Other"'
};

export const CHECKOUT_REASON_I18N = { th, en };
