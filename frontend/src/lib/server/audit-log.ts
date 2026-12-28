import {
	buildBffAuditEntry,
	userDocForShelterAudit,
	type AuditEntityType,
	type AuditEventInput,
	type BffAuditEntry
} from '$lib/features/audit-log/server';
import { ulid } from '$lib/db/ulid';
import { adminRaw } from './couch-admin';
import { AUDIT_LOG_DB } from './audit-log-design';
import { shelterDbName } from './shelter-access-design';

export const AUDIT_LOG_WRITE_ATTEMPTS = 3;
const AUDIT_RETRYABLE_STATUSES = new Set([408, 429]);
const RETRY_DELAY_MS = 150;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Where an event is stored: its shelter's database, or `audit_log` when it has no shelter. */
function auditDb(shelterCode: string | null): string {
	return shelterCode ? shelterDbName(shelterCode) : AUDIT_LOG_DB;
}

/** Writes a built entry; retries with its own `_id`, so the same event is never stored twice. */
async function writeAuditEntry(doc: BffAuditEntry): Promise<boolean> {
	const path = `/${auditDb(doc.shelter_code ?? null)}/${encodeURIComponent(doc._id)}`;
	let lastError: unknown = null;
	for (let attempt = 1; attempt <= AUDIT_LOG_WRITE_ATTEMPTS; attempt++) {
		try {
			const res = await adminRaw(path, 'PUT', doc);
			if (res.status < 400 || res.status === 409) return true;
			lastError = `HTTP ${res.status}`;
			if (res.status < 500 && !AUDIT_RETRYABLE_STATUSES.has(res.status)) break;
		} catch (error) {
			lastError = error;
		}
		if (attempt < AUDIT_LOG_WRITE_ATTEMPTS) await sleep(RETRY_DELAY_MS * attempt);
	}
	console.error('[audit-log] event not written', { event: doc, error: lastError });
	return false;
}

export function recordAudit(input: AuditEventInput): Promise<boolean> {
	return writeAuditEntry(buildBffAuditEntry(input, ulid()));
}

export type AuditedWrite = {
	actor: string;
	event: string;
	action: AuditEventInput['action'];
	entityType: AuditEntityType;
	entityId: string;
	label?: string | null;
	shelterCode: string | null;
	before?: object | null;
	after?: object | null;
	reason?: string | null;
	onlyWhenChanged?: boolean;
};

export async function recordAuditedWrites(
	write: Omit<AuditedWrite, 'shelterCode'>,
	shelterCodes: ReadonlyArray<string | null>
): Promise<void> {
	for (const shelterCode of shelterCodes) await recordAuditedWrite({ ...write, shelterCode });
}

export function recordAuditedWrite(write: AuditedWrite): Promise<boolean> {
	const forShelter = <T extends object | null>(doc: T): T =>
		write.entityType === 'user' ? userDocForShelterAudit(doc, write.shelterCode) : doc;
	const doc = buildBffAuditEntry(
		{
			actor: write.actor,
			action: write.action,
			event: write.event,
			entity: { type: write.entityType, id: write.entityId, label: write.label ?? null },
			shelterCode: write.shelterCode,
			before: forShelter(write.before ?? null),
			after: forShelter(write.after ?? null),
			reason: write.reason ?? null
		},
		ulid()
	);
	if (write.onlyWhenChanged && doc.changes?.length === 0) return Promise.resolve(false);
	return writeAuditEntry(doc);
}

function nameFromProxiedBody(body: unknown): string | null {
	if (!body || typeof body !== 'object') return null;
	const record = body as Record<string, unknown>;
	if (typeof record.name === 'string') return record.name;
	for (const key of ['key', 'client', 'api_key', 'thirdparty_client']) {
		const nested = record[key];
		if (nested && typeof nested === 'object') {
			const name = (nested as Record<string, unknown>).name;
			if (typeof name === 'string') return name;
		}
	}
	return null;
}

export async function recordProxiedWrite(
	res: Response,
	write: Omit<AuditedWrite, 'entityId' | 'label'> & { entityId?: string; label?: string | null }
): Promise<void> {
	if (!res.ok) return;
	const body = (await res
		.clone()
		.json()
		.catch(() => null)) as { id?: unknown } | null;
	const bodyId =
		typeof body?.id === 'string' || typeof body?.id === 'number' ? String(body.id) : null;
	const bodyName = nameFromProxiedBody(body);
	const entityId = write.entityId ?? bodyId;
	if (!entityId) {
		console.warn('[audit-log] event not written: upstream body carried no id', {
			event: write.event,
			entityType: write.entityType
		});
		return;
	}
	await recordAuditedWrite({
		...write,
		entityId,
		label: write.label ?? bodyName
	});
}
