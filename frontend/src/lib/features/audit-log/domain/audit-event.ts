import { capabilitiesForShelter, shelterCodesFromRoles } from '$lib/auth/roles';
import {
	AUDIT_SCHEMA_V,
	auditEntryBody,
	auditEntryInputSchema,
	diffAuditFields,
	type AuditAction as StoredAuditAction,
	type AuditChange,
	type AuditEntry,
	type AuditSource
} from '$lib/features/shared/domain/audit';

export type { AuditChange };

export const AUDIT_ACTIONS = ['create', 'update', 'delete', 'status_change', 'other'] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ACTOR_KINDS = ['user', 'system', 'worker', 'unknown'] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

export const AUDIT_ENTITY_TYPES = [
	'shelter',
	'user',
	'master_data',
	'api_key',
	'thirdparty_client',
	'item_category',
	'item_master',
	'recipe',
	'unit_of_measure',
	'food_sphere_standard',
	'requirement_group',
	'replenishment_policy',
	'evacuee',
	'household',
	'medical'
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export const AUDIT_EVENTS = {
	shelterCreated: 'shelter.created',
	shelterUpdated: 'shelter.updated',
	shelterClosed: 'shelter.closed',
	shelterZoneClosed: 'shelter.zone_closed',
	shelterZoneReopened: 'shelter.zone_reopened',
	shelterStoragePointChanged: 'shelter.storage_point_changed',
	shelterImported: 'shelter.imported',
	userCreated: 'user.created',
	userUpdated: 'user.updated',
	userRolesChanged: 'user.roles_changed',
	userDeleted: 'user.deleted',
	userPasswordReset: 'user.password_reset',
	userStaffCardRotated: 'user.staff_card_rotated',
	masterDataUpdated: 'master_data.updated',
	apiKeyCreated: 'api_key.created',
	apiKeyUpdated: 'api_key.updated',
	apiKeyRevoked: 'api_key.revoked',
	thirdpartyClientCreated: 'thirdparty_client.created',
	thirdpartyClientUpdated: 'thirdparty_client.updated',
	thirdpartyClientDeleted: 'thirdparty_client.deleted',
	thirdpartyClientSecretViewed: 'thirdparty_client.secret_viewed'
} as const;
export type AuditEventName = (typeof AUDIT_EVENTS)[keyof typeof AUDIT_EVENTS];

export type AuditActor = { name: string; kind: AuditActorKind };
export type AuditEntity = { type: string; id: string; label: string | null };

/** One `audit` doc as the readers show it; `shelter_code` is the shelter of its database. */
export interface AuditEventData {
	_id: string;
	occurred_at: string;
	actor: AuditActor;
	action: AuditAction;
	event: string;
	entity: AuditEntity;
	shelter_code: string | null;
	changes?: AuditChange[];
	changes_unknown?: boolean;
	reason: string | null;
	/** `null` when a feature wrote the entry itself. */
	source: AuditSource | null;
}

/**
 * Value allowlist for events the BFF records itself (`recordAudit`, CR-259 FR-30): only these
 * fields keep `from`/`to`; any other changed field is recorded by name. Evacuee
 * and medical changes are logged by the browser instead, under `AUDIT_VALUE_DENYLIST` (#1693).
 */
export const AUDIT_VALUE_ALLOWLIST: Partial<Record<AuditEntityType, readonly string[]>> = {
	shelter: [
		'name',
		'operation_status',
		'capacity',
		'site_kind',
		'shelter_type',
		'project_level',
		'area_m2',
		'area_type',
		'floor_count',
		'province',
		'district',
		'subdistrict'
	],
	user: ['roles', 'display_name', 'active'],
	master_data: [],
	api_key: ['name', 'scopes', 'status', 'expires_at'],
	thirdparty_client: ['name', 'status', 'allowed_scopes']
};

function isLoggableValue(value: unknown): boolean {
	if (value === null || value === undefined) return true;
	if (['string', 'number', 'boolean'].includes(typeof value)) return true;
	return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

export function computeAuditChanges(
	entityType: AuditEntityType,
	before: object | null | undefined,
	after: object | null | undefined
): AuditChange[] {
	const allowlist = new Set(AUDIT_VALUE_ALLOWLIST[entityType] ?? []);
	return diffAuditFields(
		before,
		after,
		(field, from, to) => allowlist.has(field) && isLoggableValue(from) && isLoggableValue(to)
	);
}

export type AuditEventInput = {
	actor: string;
	actorKind?: AuditActorKind;
	action: AuditAction;
	event: string;
	entity: AuditEntity;
	shelterCode: string | null;
	changes?: AuditChange[];
	reason?: string | null;
	occurredAt?: string;
};

/** The stored `audit` doc keeps the v1 name `created`; every other action has the same name. */
const STORED_ACTION: Record<AuditAction, StoredAuditAction> = {
	create: 'created',
	update: 'update',
	delete: 'delete',
	status_change: 'status_change',
	other: 'other'
};

/** A `shelter_*` entry carries the database's `shelter_code`; a `registry` entry has none. */
export type BffAuditEntry = Omit<AuditEntry, 'shelter_code'> & { shelter_code?: string };

export function buildAuditEntry(input: AuditEventInput, id: string, now: string): BffAuditEntry {
	const body = auditEntryInputSchema.parse({
		action: STORED_ACTION[input.action],
		target_type: input.entity.type,
		target_id: input.entity.id,
		target_label: input.entity.label,
		event: input.event,
		changes: input.changes,
		reason: input.reason || undefined,
		source: 'bff',
		actor_kind: input.actorKind ?? 'user'
	});
	return {
		_id: `audit:${id}`,
		type: 'audit',
		schema_v: AUDIT_SCHEMA_V,
		...(input.shelterCode ? { shelter_code: input.shelterCode } : {}),
		created_at: now,
		updated_at: now,
		created_by: input.actor,
		...auditEntryBody(body, input.occurredAt ?? now)
	};
}

const VIEW_ACTION: Partial<Record<StoredAuditAction, AuditAction>> = {
	created: 'create',
	update: 'update',
	delete: 'delete',
	status_change: 'status_change'
};

/** An entry without `event` was written by a feature: its action is shown as `audit.{action}`. */
export function toAuditEvent(
	doc: Omit<AuditEntry, 'shelter_code'>,
	shelterCode: string | null
): AuditEventData {
	const featureEvent = doc.action === 'other' && doc.reason ? doc.reason : `audit.${doc.action}`;
	return {
		_id: doc._id,
		occurred_at: doc.occurred_at,
		actor: {
			name: doc.created_by,
			kind: doc.actor_kind ?? (doc.created_by === 'worker' ? 'worker' : 'user')
		},
		action: (doc.event && VIEW_ACTION[doc.action]) || 'other',
		event: doc.event ?? featureEvent,
		entity: { type: doc.target_type, id: doc.target_id, label: doc.target_label ?? null },
		shelter_code: shelterCode,
		...(doc.changes ? { changes: doc.changes } : {}),
		...(doc.changes_unknown ? { changes_unknown: true } : {}),
		reason: doc.reason ?? null,
		source: doc.source ?? null
	};
}

export function auditShelterCodesForRoleChange(
	before: readonly string[] | null | undefined,
	after: readonly string[] | null | undefined
): Array<string | null> {
	const prev = before ?? [];
	const next = after ?? [];
	const prevCodes = shelterCodesFromRoles(prev);
	const nextCodes = shelterCodesFromRoles(next);
	const changed = new Set<string>();
	for (const code of new Set([...prevCodes, ...nextCodes])) {
		const hadScope = prevCodes.includes(code);
		const hasScope = nextCodes.includes(code);
		const left = [...capabilitiesForShelter(prev, code)].sort().join('\u0000');
		const right = [...capabilitiesForShelter(next, code)].sort().join('\u0000');
		if (hadScope !== hasScope || left !== right) changed.add(code);
	}
	return changed.size > 0 ? [...changed].sort() : [null];
}

export function auditShelterCodesFromRoles(
	...roleLists: ReadonlyArray<readonly string[] | null | undefined>
): Array<string | null> {
	const codes = new Set<string>();
	for (const roles of roleLists) {
		for (const role of roles ?? []) {
			if (role.startsWith('shelter:')) codes.add(role.slice('shelter:'.length));
		}
	}
	return codes.size > 0 ? [...codes].sort() : [null];
}
