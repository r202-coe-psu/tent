import { z } from 'zod';
import { AUDIT_ACTIONS, type AuditEventData } from './audit-event';

export const AUDIT_LOG_DEFAULT_LIMIT = 50;
export const AUDIT_LOG_MAX_LIMIT = 200;
/** Newest entries one query looks through; a date range reaches the older ones. */
export const AUDIT_LOG_WINDOW = 10_000;

/** `shelter_code` value for the entries that belong to no shelter (the `audit_log` database). */
export const AUDIT_CENTRAL_SCOPE = '_central';

/** One choice of the actor filter. */
export type AuditActorOption = { name: string; display_name: string | null };

const optionalText = z
	.string()
	.trim()
	.transform((v) => (v === '' ? undefined : v))
	.optional();

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const isoBound = (edge: 'start' | 'end') =>
	z
		.string()
		.trim()
		.optional()
		.transform((v) => (v ? v : undefined))
		.refine((v) => v === undefined || !Number.isNaN(Date.parse(v)), 'วันที่ไม่ถูกต้อง')
		.transform((v) => {
			if (v === undefined) return undefined;
			if (DATE_ONLY.test(v)) {
				return `${v}T${edge === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`;
			}
			return new Date(v).toISOString();
		});

export const auditLogQuerySchema = z
	.object({
		shelter_code: optionalText,
		entity_type: optionalText,
		entity_id: optionalText,
		actor: optionalText,
		action: z.enum(AUDIT_ACTIONS).optional(),
		from: isoBound('start'),
		to: isoBound('end'),
		page: z.preprocess(
			(v) => (v === '' || v === undefined ? undefined : v),
			z.coerce.number().int().min(1).default(1)
		),
		limit: z.preprocess(
			(v) => (v === '' || v === undefined ? undefined : v),
			z.coerce.number().int().min(1).max(AUDIT_LOG_MAX_LIMIT).default(AUDIT_LOG_DEFAULT_LIMIT)
		)
	})
	.refine((q) => !q.from || !q.to || q.from <= q.to, 'วันที่เริ่มต้นต้องไม่อยู่หลังวันที่สิ้นสุด');
export type AuditLogQuery = z.output<typeof auditLogQuerySchema>;
export type AuditLogFilters = Omit<z.input<typeof auditLogQuerySchema>, 'limit' | 'page'> & {
	limit?: number;
	page?: number;
};

export function parseAuditLogQuery(params: URLSearchParams): AuditLogQuery {
	const raw: Record<string, string> = {};
	for (const [key, value] of params) raw[key] = value;
	return auditLogQuerySchema.parse(raw);
}

export function auditLogSearchParams(filters: AuditLogFilters): URLSearchParams {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(filters)) {
		if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
	}
	return params;
}

export type AuditViewName =
	| 'audit_by_occurred_at'
	| 'audit_by_target'
	| 'audit_by_actor'
	| 'audit_by_type'
	| 'audit_by_action'
	| 'audit_by_type_action';
/** `prefix` is the fixed part of the view key; `occurred_at` always comes last. */
export type AuditViewRange = { view: AuditViewName; prefix: string[] };

export function chooseAuditView(query: AuditLogQuery): AuditViewRange {
	if (query.entity_type && query.entity_id) {
		return { view: 'audit_by_target', prefix: [query.entity_type, query.entity_id] };
	}
	if (query.actor) return { view: 'audit_by_actor', prefix: [query.actor] };
	if (query.entity_type && query.action) {
		return { view: 'audit_by_type_action', prefix: [query.entity_type, query.action] };
	}
	if (query.entity_type) return { view: 'audit_by_type', prefix: [query.entity_type] };
	if (query.action) return { view: 'audit_by_action', prefix: [query.action] };
	return { view: 'audit_by_occurred_at', prefix: [] };
}

/** Descending key range of the query's dates. */
export function auditViewKeys(
	{ prefix }: AuditViewRange,
	query: AuditLogQuery
): { startkey: unknown; endkey: unknown } {
	const newest = query.to ?? {};
	if (prefix.length === 0) return { startkey: newest, endkey: query.from ?? '' };
	return {
		startkey: [...prefix, newest],
		endkey: query.from ? [...prefix, query.from] : prefix
	};
}

export function matchesAuditQuery(event: AuditEventData, query: AuditLogQuery): boolean {
	// With a full target the view already chose the rows, related medical entries included.
	const oneTarget = Boolean(query.entity_type && query.entity_id);
	if (!oneTarget && query.entity_type && event.entity.type !== query.entity_type) return false;
	if (!oneTarget && query.entity_id && event.entity.id !== query.entity_id) return false;
	if (query.actor && event.actor.name !== query.actor) return false;
	if (query.action && event.action !== query.action) return false;
	if (query.from && event.occurred_at < query.from) return false;
	if (query.to && event.occurred_at > query.to) return false;
	return true;
}

export type AuditEventView = Omit<AuditEventData, 'actor'> & {
	actor: AuditEventData['actor'] & { display_name: string };
};

/** `capped`: older entries exist beyond {@link AUDIT_LOG_WINDOW} and are not in `total`. */
export type AuditLogPage = { items: AuditEventView[]; total: number; capped: boolean };
