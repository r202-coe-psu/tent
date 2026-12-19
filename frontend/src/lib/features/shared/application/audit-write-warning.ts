/** application/audit-write-warning.ts — tells staff when an audit entry could not be written (#1693) */
import { toast } from 'svelte-sonner';
import { onAuditWriteError } from '../data/audited-repository';

/** Fixed id so a bulk save that fails per record shows one warning, not one per record. */
const WARNING_TOAST_ID = 'audit-write-warning';

/** The data itself is saved, so this is a warning and must not invite a second save. */
export function warnAuditWriteFailed(err?: unknown): void {
	console.error('[audit] entry not written', err);
	toast.warning('บันทึกข้อมูลแล้ว แต่บันทึกประวัติการแก้ไขไม่สำเร็จ', { id: WARNING_TOAST_ID });
}

onAuditWriteError(warnAuditWriteFailed);
