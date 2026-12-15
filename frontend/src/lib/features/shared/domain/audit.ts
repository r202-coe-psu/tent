import { z } from 'zod';
import { type BaseDoc, type AuthorContext, type Timestamp, makeDoc, now } from '$lib/db/model';

export const auditActionSchema = z.enum([
	'duplicate_override',
	'retro_edit',
	'export',
	'purge',
	'conflict_resolved',
	'manual_adjust',
	'created',
	'privacy_change',
	'other',
	'update',
	'delete',
	'status_change'
]);
export type AuditAction = z.infer<typeof auditActionSchema>;

/** Schema written today. Stored v1 entries stay valid and are never migrated (schema.md §2.12). */
export const AUDIT_SCHEMA_V = 2;

export const auditSourceSchema = z.enum(['bff', 'browser']);
export type AuditSource = z.infer<typeof auditSourceSchema>;

export const auditActorKindSchema = z.enum(['user', 'system', 'worker', 'unknown']);
export type AuditActorKind = z.infer<typeof auditActorKindSchema>;

/** One changed top-level field. Without `from`/`to` the value was deliberately not recorded. */
export const auditChangeSchema = z.object({
	field: z.string().min(1),
	from: z.unknown().optional(),
	to: z.unknown().optional()
});
export type AuditChange = { field: string; from?: unknown; to?: unknown };

/** Everything after `occurred_at` is v2 and optional. The actor is `created_by`. */
export interface AuditEntry extends BaseDoc {
	type: 'audit';
	action: AuditAction;
	target_type: string;
	target_id: string;
	/** Always present on v1 entries. */
	reason?: string;
	context?: Record<string, unknown>;
	occurred_at: Timestamp;
	/** `{entity}.{verb}`, e.g. `evacuee.updated`. */
	event?: string;
	changes?: AuditChange[];
	changes_unknown?: boolean;
	/** Absent when a feature wrote the entry itself. */
	source?: AuditSource;
	source_ref?: string;
	target_label?: string | null;
	actor_kind?: AuditActorKind;
}

export const isAuditEntry = (d: unknown): d is AuditEntry =>
	!!d && typeof d === 'object' && (d as { type?: unknown }).type === 'audit';

export const auditEntryInputSchema = z.object({
	action: auditActionSchema,
	target_type: z.string().min(1),
	target_id: z.string().min(1),
	reason: z.string().min(1).optional(),
	context: z.record(z.string(), z.unknown()).optional(),
	occurred_at: z.string().optional(),
	event: z.string().min(1).optional(),
	changes: z.array(auditChangeSchema).optional(),
	changes_unknown: z.boolean().optional(),
	source: auditSourceSchema.optional(),
	source_ref: z.string().optional(),
	target_label: z.string().nullable().optional(),
	actor_kind: auditActorKindSchema.optional()
});
export type AuditEntryInput = z.input<typeof auditEntryInputSchema>;

/** The audit fields without the envelope; unset optional fields are left out of the doc. */
export function auditEntryBody(
	d: z.output<typeof auditEntryInputSchema>,
	occurredAt: Timestamp
): Omit<AuditEntry, keyof BaseDoc> {
	const keepsChanges = d.action !== 'created' && d.action !== 'delete';
	return {
		action: d.action,
		target_type: d.target_type,
		target_id: d.target_id,
		...(d.reason !== undefined ? { reason: d.reason } : {}),
		...(d.context ? { context: d.context } : {}),
		occurred_at: occurredAt,
		...(d.event !== undefined ? { event: d.event } : {}),
		...(keepsChanges && d.changes ? { changes: d.changes } : {}),
		...(d.changes_unknown !== undefined ? { changes_unknown: d.changes_unknown } : {}),
		...(d.source !== undefined ? { source: d.source } : {}),
		...(d.source_ref !== undefined ? { source_ref: d.source_ref } : {}),
		...(d.target_label !== undefined ? { target_label: d.target_label } : {}),
		...(d.actor_kind !== undefined ? { actor_kind: d.actor_kind } : {})
	};
}

/**
 * `id` pins the `_id` for a caller that must not record the same event twice (a retried
 * request writes the same doc, which CouchDB then refuses as a conflict).
 */
export function createAuditEntry(
	input: AuditEntryInput,
	ctx: AuthorContext,
	id?: string
): AuditEntry {
	const d = auditEntryInputSchema.parse(input);
	return makeDoc('audit', AUDIT_SCHEMA_V, auditEntryBody(d, d.occurred_at ?? now()), ctx, id);
}

/** Fields whose values are never recorded, per document type; `'*'` denies the whole type. */
export type AuditValueDenylist = Readonly<Record<string, readonly string[]>>;

/** Empty until the team decides which personal fields to hide (#1693). */
export const AUDIT_VALUE_DENYLIST: AuditValueDenylist = {};

/** A longer value (as JSON) is recorded by field name only, so one edit cannot bloat the log. */
export const AUDIT_MAX_VALUE_JSON_CHARS = 2000;

const IGNORED_FIELDS = new Set([
	'type',
	'schema_v',
	'created_at',
	'updated_at',
	'created_by',
	'updated_by',
	'password',
	'password_sha',
	'password_scheme',
	'derived_key',
	'salt',
	'iterations',
	'pbkdf2_prf'
]);

function canonical(value: unknown): string {
	if (value === undefined || value === null) return 'null';
	if (typeof value !== 'object') return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
	const entries = Object.keys(value as Record<string, unknown>)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`);
	return `{${entries.join(',')}}`;
}

/** Changed top-level fields; `keepsValue` decides which ones also record `from`/`to`. */
export function diffAuditFields(
	before: object | null | undefined,
	after: object | null | undefined,
	keepsValue: (field: string, from: unknown, to: unknown) => boolean
): AuditChange[] {
	const prev = (before ?? {}) as Record<string, unknown>;
	const next = (after ?? {}) as Record<string, unknown>;
	return [...new Set([...Object.keys(prev), ...Object.keys(next)])]
		.filter((field) => !field.startsWith('_') && !IGNORED_FIELDS.has(field))
		.sort()
		.filter((field) => canonical(prev[field]) !== canonical(next[field]))
		.map((field) =>
			keepsValue(field, prev[field], next[field])
				? { field, from: prev[field] ?? null, to: next[field] ?? null }
				: { field }
		);
}

export function computeAuditChanges(
	type: string,
	before: object | null | undefined,
	after: object | null | undefined,
	{ denylist = AUDIT_VALUE_DENYLIST }: { denylist?: AuditValueDenylist } = {}
): AuditChange[] {
	const denied = new Set(denylist[type] ?? []);
	const fits = (value: unknown) =>
		JSON.stringify(value ?? null).length <= AUDIT_MAX_VALUE_JSON_CHARS;
	return diffAuditFields(
		before,
		after,
		(field, from, to) => !denied.has('*') && !denied.has(field) && fits(from) && fits(to)
	);
}
