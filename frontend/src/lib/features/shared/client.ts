/**
 * Browser entry: the audited repository reads the signed-in user and shelter, so a server module
 * must not import it (it would load the client stores). Server code builds entries with
 * `buildAuditEntry` from `$lib/features/shared/server`.
 */
import { onAuditWriteError } from './data/audited-repository';
import { warnAuditWriteFailed } from './application/audit-write-warning';

export {
	createAuditedRepository,
	onAuditWriteError,
	type AuditedRepositoryOptions
} from './data/audited-repository';
export { warnAuditWriteFailed };

// Every feature that audits imports this entry, so the Thai toast is set before its first write.
onAuditWriteError(warnAuditWriteFailed);
