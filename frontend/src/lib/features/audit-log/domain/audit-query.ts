import { z } from 'zod';
import { AUDIT_ACTIONS, type AuditEventData } from './audit-event';

export const AUDIT_LOG_DEFAULT_LIMIT = 50;
export const AUDIT_LOG_MAX_LIMIT = 200;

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

export const auditLogQuerySchema = z.object({
	shelter_code: optionalText,
	entity_type: optionalText,
	entity_id: optionalText,
	actor: optionalText,
	action: z.enum(AUDIT_ACTIONS).optional(),
	from: isoBound('start'),
	to: isoBound('end'),
	cursor: optionalText,
	limit: z.preprocess(
		(v) => (v === '' || v === undefined ? undefined : v),
		z.coerce.number().int().min(1).max(AUDIT_LOG_MAX_LIMIT).default(AUDIT_LOG_DEFAULT_LIMIT)
	)
});
export type AuditLogQuery = z.output<typeof auditLogQuerySchema>;
export type AuditLogFilters = Omit<z.input<typeof auditLogQuerySchema>, 'limit'> & {
	limit?: number;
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

/**
 * Last event read, in the order shared by every database: newest first, then database name, then
 * newest id. One position is enough for all of them, so the cursor does not grow with the number
 * of shelters.
 */
export type AuditCursor = { at: string; db: string; id: string };

export function encodeAuditCursor(cursor: AuditCursor): string {
	return JSON.stringify(cursor);
}

export function decodeAuditCursor(raw: string | undefined): AuditCursor | null {
	if (!raw) return null;
	try {
		const { at, db, id } = JSON.parse(raw) as Partial<AuditCursor>;
		if (typeof at !== 'string' || typeof db !== 'string' || typeof id !== 'string') return null;
		return { at, db, id };
	} catch {
		return null;
	}
}

export type AuditViewName = 'audit_by_occurred_at' | 'audit_by_target' | 'audit_by_actor';
/** `prefix` is the fixed part of the view key; `occurred_at` always comes last. */
export type AuditViewRange = { view: AuditViewName; prefix: string[] };

export function chooseAuditView(query: AuditLogQuery): AuditViewRange {
	if (query.entity_type && query.entity_id) {
		return { view: 'audit_by_target', prefix: [query.entity_type, query.entity_id] };
	}
	if (query.actor) return { view: 'audit_by_actor', prefix: [query.actor] };
	return { view: 'audit_by_occurred_at', prefix: [] };
}

/** Descending key range starting at `startAt`, or at the newest event. */
export function auditViewKeys(
	{ prefix }: AuditViewRange,
	query: AuditLogQuery,
	startAt: string | undefined
): { startkey: unknown; endkey: unknown } {
	const newest = startAt ?? {};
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

export type AuditLogPage = { items: AuditEventView[]; next_cursor: string | null };

export function cursorWithinQuery(query: AuditLogQuery, cursor: AuditCursor): boolean {
	if (query.to && cursor.at > query.to) return false;
	if (query.from && cursor.at < query.from) return false;
	return true;
}
