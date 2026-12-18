/**
 * Browser entry: the audited repository reads the signed-in user and shelter, so a server module
 * must not import it (it would load the client stores). Server code builds entries with
 * `buildAuditEntry` from `$lib/features/shared/server`.
 */
export {
	createAuditedRepository,
	onAuditWriteError,
	type AuditedRepositoryOptions
} from './data/audited-repository';
/** Importing this registers the Thai toast as the handler of a failed audit write. */
export { warnAuditWriteFailed } from './application/audit-write-warning';
