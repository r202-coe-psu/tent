import { z } from 'zod';
import { type BaseDoc, type Timestamp, makeDocId, now } from '$lib/db/model';
import { ulid } from '$lib/db/ulid';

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
	to: z.unknown().optional(),
	/**
	 * The field changed but its values were deliberately not recorded: a credential, a field of
	 * `AUDIT_MASKED_FIELDS` (CR-260 A1) or a `medical` record without health consent.
	 */
	masked: z.literal(true).optional()
});
export type AuditChange = { field: string; from?: unknown; to?: unknown; masked?: true };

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
function auditEntryBody(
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

/** An `audit` entry; one that belongs to no shelter (`audit_log`) carries no `shelter_code`. */
export type UnscopedAuditEntry = Omit<AuditEntry, 'shelter_code'> & { shelter_code?: string };

export interface BuildAuditEntryInput {
	entityType: string;
	entityId: string;
	action: AuditAction;
	/** The author, `created_by`. Never a name the signed-in user does not own (the VDU checks). */
	actor: string;
	/** `null` / absent: the entry belongs to no shelter and carries no `shelter_code`. */
	shelterCode?: string | null;
	/** With `after`, the diff is recorded as `changes` (masked and excluded fields follow `entityType`). */
	before?: object | null;
	after?: object | null;
	/** Changes the caller already has; used instead of diffing `before`/`after`. */
	changes?: AuditChange[];
	changesUnknown?: boolean;
	/** The diff names each changed field as `{ field, masked: true }` without values. */
	maskValues?: boolean;
	label?: string | null;
	event?: string;
	reason?: string;
	context?: Record<string, unknown>;
	occurredAt?: Timestamp;
	source?: AuditSource;
	sourceRef?: string;
	actorKind?: AuditActorKind;
	/** Pins the `_id` so a retried write stores the same entry (CouchDB then answers 409). */
	id?: string;
}

/**
 * The one place an `audit` entry is made, browser and BFF alike: stamps the envelope, diffs
 * `before`/`after` with {@link computeAuditChanges} and keeps unset optional fields out of the doc.
 */
export function buildAuditEntry(input: BuildAuditEntryInput & { shelterCode: string }): AuditEntry;
export function buildAuditEntry(input: BuildAuditEntryInput): UnscopedAuditEntry;
export function buildAuditEntry(input: BuildAuditEntryInput): UnscopedAuditEntry {
	const diffed = input.before !== undefined || input.after !== undefined;
	const d = auditEntryInputSchema.parse({
		action: input.action,
		target_type: input.entityType,
		target_id: input.entityId,
		reason: input.reason || undefined,
		context: input.context,
		occurred_at: input.occurredAt,
		event: input.event,
		changes:
			input.changes ??
			(diffed
				? computeAuditChanges(input.before, input.after, input.entityType, {
						maskValues: input.maskValues
					})
				: undefined),
		changes_unknown: input.changesUnknown,
		source: input.source,
		source_ref: input.sourceRef,
		target_label: input.label,
		actor_kind: input.actorKind
	});
	const at = now();
	return {
		_id: makeDocId('audit', input.id ?? ulid()),
		type: 'audit',
		schema_v: AUDIT_SCHEMA_V,
		...(input.shelterCode ? { shelter_code: input.shelterCode } : {}),
		created_at: at,
		updated_at: at,
		created_by: input.actor,
		...auditEntryBody(d, d.occurred_at ?? at)
	};
}

/** A longer value (as JSON) is recorded by field name only, so one edit cannot bloat the log. */
export const AUDIT_MAX_VALUE_JSON_CHARS = 2000;

/**
 * Never recorded, not even by name: the envelope, CouchDB metadata and the `_users` fields
 * CouchDB derives from a new password (the masked `password` line stands for them).
 */
export const AUDIT_EXCLUDED_FIELDS: ReadonlySet<string> = new Set([
	'type',
	'schema_v',
	'created_at',
	'updated_at',
	'created_by',
	'updated_by',
	'salt',
	'derived_key',
	'iterations',
	'pbkdf2_prf',
	'password_scheme',
	'password_sha'
]);

const isExcludedField = (field: string): boolean =>
	field.startsWith('_') || AUDIT_EXCLUDED_FIELDS.has(field);

/** Credentials of any record type (`password*`, `*_hash`, `*secret*`, `*token*`): the change is recorded, its values never are. */
const AUDIT_CREDENTIAL_NAME_PATTERN = /^password|_hash$|secret|token/i;

const isCredentialField = (field: string): boolean => AUDIT_CREDENTIAL_NAME_PATTERN.test(field);

/**
 * Fields masked by record type, on top of the credentials: a change is recorded as
 * `{ field, masked: true }`, never with its values. `'*'` masks every field of the type.
 * Every other field, personal data included, keeps its values (CR-260 A1). A record whose values
 * depend on the record itself (a `medical` doc follows its evacuee's health consent) is masked
 * per write instead, with `maskValues` of {@link computeAuditChanges}.
 */
export const AUDIT_MASKED_FIELDS: Readonly<Record<string, readonly string[] | '*'>> = {
	evacuee: ['person_id', 'card_snapshot', 'photo'],
	user: ['security_question', 'mfa']
};

function isMaskedField(entityType: string | undefined, field: string): boolean {
	if (isCredentialField(field)) return true;
	if (!entityType || !Object.hasOwn(AUDIT_MASKED_FIELDS, entityType)) return false;
	const masked = AUDIT_MASKED_FIELDS[entityType];
	return masked === '*' || masked.includes(field);
}

function canonical(value: unknown): string {
	if (value === undefined || value === null) return 'null';
	if (typeof value !== 'object') return JSON.stringify(value);
	if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
	const entries = Object.keys(value as Record<string, unknown>)
		.sort()
		.map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`);
	return `{${entries.join(',')}}`;
}

/**
 * Changed top-level fields of a record, the one diff both the browser and the BFF record with.
 * A masked field of `entityType` is named with `masked: true`; a value longer than
 * `AUDIT_MAX_VALUE_JSON_CHARS` is named only. With `maskValues` every changed field is masked.
 */
export function computeAuditChanges(
	before: object | null | undefined,
	after: object | null | undefined,
	entityType?: string,
	options: { maskValues?: boolean } = {}
): AuditChange[] {
	const prev = (before ?? {}) as Record<string, unknown>;
	const next = (after ?? {}) as Record<string, unknown>;
	const fits = (value: unknown) =>
		JSON.stringify(value ?? null).length <= AUDIT_MAX_VALUE_JSON_CHARS;
	return [...new Set([...Object.keys(prev), ...Object.keys(next)])]
		.filter((field) => !isExcludedField(field))
		.sort()
		.filter((field) => canonical(prev[field]) !== canonical(next[field]))
		.map((field): AuditChange => {
			if (options.maskValues || isMaskedField(entityType, field)) return { field, masked: true };
			return fits(prev[field]) && fits(next[field])
				? { field, from: prev[field] ?? null, to: next[field] ?? null }
				: { field };
		});
}
