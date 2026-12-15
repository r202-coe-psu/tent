/** application/people-audit.ts — tells staff when an audit entry could not be written (#1693) */
import { toast } from 'svelte-sonner';
import { onPeopleAuditError } from '../data/audited-repository';

/** Fixed id so a bulk save that fails per person shows one warning, not one per person. */
const WARNING_TOAST_ID = 'people-audit-write-warning';

/** The data itself is saved, so this is a warning and must not invite a second save. */
export function warnPeopleAuditFailed(): void {
	toast.warning('บันทึกข้อมูลแล้ว แต่บันทึกประวัติการแก้ไขไม่สำเร็จ', { id: WARNING_TOAST_ID });
}

onPeopleAuditError(warnPeopleAuditFailed);
