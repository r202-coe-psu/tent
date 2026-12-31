import {
	capabilitiesForShelter,
	parseCompoundCapability,
	shelterCodesFromRoles
} from '$lib/auth/roles';
import {
	buildAuditEntry,
	computeAuditChanges as computeRecordChanges,
	type AuditAction as StoredAuditAction,
	type AuditChange,
	type AuditEntry,
	type AuditSource,
	type UnscopedAuditEntry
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
	shelterSoftDeleted: 'shelter.soft_deleted',
	shelterRestored: 'shelter.restored',
	shelterHardDeleted: 'shelter.hard_deleted',
	userCreated: 'user.created',
	userUpdated: 'user.updated',
	userRolesChanged: 'user.roles_changed',
	userDeleted: 'user.deleted',
	userRestored: 'user.restored',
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

/** The diff the browser records with: masked and excluded fields follow the entity type. */
export function computeAuditChanges(
	entityType: AuditEntityType,
	before: object | null | undefined,
	after: object | null | undefined
): AuditChange[] {
	return computeRecordChanges(before, after, entityType);
}

export type AuditEventInput = {
	actor: string;
	actorKind?: AuditActorKind;
	action: AuditAction;
	event: string;
	entity: AuditEntity;
	shelterCode: string | null;
	/** Recorded as given; without it `before`/`after` are diffed by entity type. */
	changes?: AuditChange[];
	before?: object | null;
	after?: object | null;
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

/** A `shelter_*` entry carries the database's `shelter_code`; an `audit_log` entry has none. */
export type BffAuditEntry = UnscopedAuditEntry;

/** The BFF's view of an event as the one shared entry builder takes it: written by the server. */
export function buildBffAuditEntry(input: AuditEventInput, id: string): BffAuditEntry {
	return buildAuditEntry({
		id,
		entityType: input.entity.type,
		entityId: input.entity.id,
		label: input.entity.label,
		action: STORED_ACTION[input.action],
		actor: input.actor,
		actorKind: input.actorKind ?? 'user',
		shelterCode: input.shelterCode,
		event: input.event,
		changes: input.changes,
		before: input.before,
		after: input.after,
		reason: input.reason || undefined,
		occurredAt: input.occurredAt,
		source: 'bff'
	});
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

/** The shelter a role belongs to (`shelter:{code}`, `{code}:{capability}`), or `null` for a global one. */
function roleShelterCode(role: string): string | null {
	if (role.startsWith('shelter:')) return role.slice('shelter:'.length);
	return parseCompoundCapability(role)?.code ?? null;
}

/**
 * The part of a `_users` doc a shelter's own audit entry may show: its roles, grants and edge
 * scope narrowed to `shelterCode`, so staff of one shelter never read the user's other shelters.
 * Global roles stay. An entry of no shelter (`audit_log`, system admins only) keeps the whole doc.
 */
export function userDocForShelterAudit<T extends object | null | undefined>(
	doc: T,
	shelterCode: string | null
): T {
	if (!doc || !shelterCode) return doc;
	const user = doc as Record<string, unknown>;
	const scoped: Record<string, unknown> = { ...user };
	if (Array.isArray(user.roles)) {
		scoped.roles = user.roles.filter((role) => {
			const code = typeof role === 'string' ? roleShelterCode(role) : null;
			return code === null || code === shelterCode;
		});
	}
	if (Array.isArray(user.role_grants)) {
		scoped.role_grants = user.role_grants.filter(
			(grant) => (grant as { shelter_code?: unknown })?.shelter_code === shelterCode
		);
	}
	if (Array.isArray(user.edge_shelters)) {
		scoped.edge_shelters = user.edge_shelters.filter((code) => code === shelterCode);
	}
	return scoped as T;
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
