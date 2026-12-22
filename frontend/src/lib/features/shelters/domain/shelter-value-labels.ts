import {
	UNKNOWN_STATUS_LABEL,
	type AreaType,
	type OperationStatus,
	type ProjectLevel
} from './schema';

/** Thai names of the shelter form's fixed choices — shared with the audit log. */
export const OPERATION_STATUS_LABELS: Record<OperationStatus, string> = {
	standby: 'กำลังเตรียมการ (Preparing)',
	active: 'เปิดรับผู้พักพิง (Active)',
	full_capacity: 'เต็มความจุ (Full Capacity)',
	closed: 'ปิดศูนย์ (Closed)',
	cancelled: 'ยกเลิกศูนย์ (Cancelled)',
	unknown: `${UNKNOWN_STATUS_LABEL} (Unknown)`
};

export const PROJECT_LEVEL_LABELS: Record<ProjectLevel, string> = {
	community: 'ระดับชุมชน (จุดพักพิงย่อย/บ้านพี่เลี้ยง)',
	lao: 'ระดับ อปท. (ศูนย์พักพิงหลักของเทศบาล)',
	provincial: 'ระดับเมือง/จังหวัด (ศูนย์บัญชาการขนาดใหญ่/จุดยุทธศาสตร์)'
};

export const AREA_TYPE_LABELS: Record<AreaType, string> = {
	indoor: 'อาคารปิด (Indoor)',
	outdoor: 'ลานเปิด (Outdoor)',
	hybrid: 'แบบผสม (Hybrid)'
};
