import { serviceFetch } from '$lib/api/service';
import {
	auditLogSearchParams,
	type AuditActorOption,
	type AuditLogFilters,
	type AuditLogPage
} from '../domain/audit-query';

const AUDIT_LOG_ENDPOINT = '/api/back-office/audit-log';

export function fetchAuditLog(filters: AuditLogFilters): Promise<AuditLogPage> {
	const params = auditLogSearchParams(filters).toString();
	return serviceFetch<AuditLogPage>(
		params ? `${AUDIT_LOG_ENDPOINT}?${params}` : AUDIT_LOG_ENDPOINT,
		{
			cache: 'no-store'
		}
	);
}

export function fetchAuditActors(shelterCode: string | undefined): Promise<AuditActorOption[]> {
	const query = shelterCode ? `?shelter_code=${encodeURIComponent(shelterCode)}` : '';
	return serviceFetch<AuditActorOption[]>(`${AUDIT_LOG_ENDPOINT}/actors${query}`, {
		cache: 'no-store'
	});
}
