import type { AuditEventView } from '../domain/audit-query';

/** Page-supplied text for one changed value; `null` falls back to the audit log's own text. */
export type AuditValueNamer = (field: string, value: unknown) => string | null;

/** `_id` is unique per database only, and a page mixes several. */
export const keyOf = (item: AuditEventView) => `${item.shelter_code ?? ''}|${item._id}`;

/** Names are not unique, so a person or household shown by name keeps a short id. */
export const shortIdOf = ({ entity }: AuditEventView) =>
	entity.label && ['evacuee', 'medical', 'household'].includes(entity.type)
		? entity.id.slice(entity.id.lastIndexOf(':') + 1)
		: null;

/** A feature's own entry uses its reason as the title, so it is not repeated. */
export const reasonOf = (item: AuditEventView) => (item.reason === item.event ? null : item.reason);

export const hasDetails = (item: AuditEventView) =>
	Boolean(item.changes?.length || reasonOf(item) || item.changes_unknown);

export function actorLabel({ actor }: AuditEventView): string {
	if (actor.kind === 'unknown') return 'ไม่ทราบผู้ดำเนินการ';
	if (actor.kind === 'system' || actor.kind === 'worker') return 'ระบบ';
	return actor.display_name;
}
