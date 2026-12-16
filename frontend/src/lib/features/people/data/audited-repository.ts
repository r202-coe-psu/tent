/**
 * data/audited-repository.ts — audit entries for every evacuee / medical write (#1693)
 *
 * The one place that logs these two types: it wraps the shelter database, so a repository method
 * cannot forget its entry. The data is saved first and stays saved when the entry cannot be
 * written; `putDoc` already retries with the same `_id`, and what still fails is reported through
 * {@link onPeopleAuditError}.
 */
import type { Repository } from '$lib/db/repository';
import { getShelterCode } from '$lib/db/shelter';
import { computeAuditChanges, createAuditEntry, type AuditEntryInput } from '$lib/features/shared';
import { authStore } from '$lib/stores/auth.svelte';

type StoredDoc = {
	_id: string;
	_rev?: string;
	type?: string;
	shelter_code?: string;
	created_at?: string;
	updated_at?: string;
	evacuee_id?: string;
	current_stay?: { status?: string };
};

/** Reads kept so the state before a save usually needs no extra request. */
const MAX_REMEMBERED = 100;

let reportError: (err: unknown) => void = (err) =>
	console.warn('Failed to record people audit:', err);

/** The application layer decides how staff are told that an entry was not written. */
export function onPeopleAuditError(report: (err: unknown) => void): void {
	reportError = report;
}

const isAudited = (doc: StoredDoc): boolean => doc.type === 'evacuee' || doc.type === 'medical';

/** A component may hand over a doc that still holds `$state` proxies; structuredClone refuses those. */
const clone = (doc: StoredDoc): StoredDoc => JSON.parse(JSON.stringify(doc));

function describeWrite(before: StoredDoc | null, after: StoredDoc): AuditEntryInput | null {
	const type = after.type!;
	const base = {
		target_type: type,
		target_id: after._id,
		source: 'browser' as const,
		actor_kind: 'user' as const,
		...(type === 'medical' ? { context: { evacuee_id: after.evacuee_id } } : {})
	};
	if (!before)
		return { ...base, action: 'update', event: `${type}.updated`, changes_unknown: true };
	const changes = computeAuditChanges(type, before, after);
	if (changes.length === 0) return null;
	const statusChanged = before.current_stay?.status !== after.current_stay?.status;
	return statusChanged
		? { ...base, action: 'status_change', event: `${type}.status_changed`, changes }
		: { ...base, action: 'update', event: `${type}.updated`, changes };
}

function describeLifecycle(doc: StoredDoc, action: 'created' | 'delete'): AuditEntryInput {
	return {
		action,
		event: `${doc.type}.${action === 'created' ? 'created' : 'deleted'}`,
		target_type: doc.type!,
		target_id: doc._id,
		source: 'browser',
		actor_kind: 'user',
		...(doc.type === 'medical' ? { context: { evacuee_id: doc.evacuee_id } } : {})
	};
}

export function createAuditedRepository(repo: Repository): Repository {
	const remembered = new Map<string, StoredDoc>();

	const remember = (doc: StoredDoc): void => {
		if (!isAudited(doc)) return;
		remembered.delete(doc._id);
		remembered.set(doc._id, clone(doc));
		if (remembered.size > MAX_REMEMBERED) remembered.delete(remembered.keys().next().value!);
	};

	/** The revision a save replaces; null when it cannot be read (the save itself decides). */
	async function readBefore(doc: StoredDoc): Promise<StoredDoc | null> {
		if (!doc._rev || !isAudited(doc)) return null;
		const known = remembered.get(doc._id);
		if (known?._rev === doc._rev) return known;
		const stored = await repo.get<StoredDoc>(doc._id).catch(() => null);
		return stored?._rev === doc._rev ? clone(stored) : null;
	}

	/** Never rejects: the data is already saved. */
	async function record(doc: StoredDoc, describe: () => AuditEntryInput | null): Promise<void> {
		try {
			const input = describe();
			if (!input) return;
			await repo.put(
				createAuditEntry(input, {
					shelterCode: doc.shelter_code ?? getShelterCode(),
					// The database only accepts the signed-in name here.
					createdBy: authStore.user?.name ?? 'unknown'
				})
			);
		} catch (err) {
			reportError(err);
		}
	}

	const recordSave = (sent: StoredDoc, before: StoredDoc | null): Promise<void> =>
		record(sent, () =>
			sent._rev ? describeWrite(before, sent) : describeLifecycle(sent, 'created')
		);

	/**
	 * A request is retried when its answer is lost, and the retry then fails or conflicts although
	 * the first try was stored. Reads the doc back and logs it if it is the one that was sent.
	 */
	async function recordIfLanded(
		sent: StoredDoc,
		before: StoredDoc | null,
		onUnreadable?: (err: unknown) => void
	): Promise<void> {
		if (!isAudited(sent) || !sent.updated_at) return;
		try {
			const stored = await repo.get<StoredDoc>(sent._id);
			if (!stored || stored._rev === sent._rev || stored.updated_at !== sent.updated_at) return;
			remember(stored);
		} catch (err) {
			onUnreadable?.(err);
			return;
		}
		await recordSave(sent, before);
	}

	return {
		allByType: (type, guard) => repo.allByType(type, guard),
		pageByType: (type, guard, page, pageSize, options) =>
			repo.pageByType(type, guard, page, pageSize, options),
		find: (query) => repo.find(query),
		findPage: (query) => repo.findPage(query),
		async get<T extends { _id: string }>(id: string): Promise<T | null> {
			const doc = await repo.get<T>(id);
			if (doc) remember(doc);
			return doc;
		},
		async put<T extends { _id: string }>(doc: T): Promise<T> {
			const sent = doc as StoredDoc;
			if (!isAudited(sent)) return repo.put(doc);
			const before = await readBefore(sent);
			let saved: T;
			try {
				saved = await repo.put(doc);
			} catch (err) {
				await recordIfLanded(sent, before);
				throw err;
			}
			remember(saved);
			// A create answered with an older doc stored nothing new.
			if (!sent._rev && (saved as StoredDoc).created_at !== sent.created_at) return saved;
			await recordSave(sent, before);
			return saved;
		},
		async bulkDocs<T extends { _id: string; _rev?: string }>(docs: T[]): Promise<T[]> {
			const befores = await Promise.all(docs.map((doc) => readBefore(doc)));
			let saved: T[];
			try {
				saved = await repo.bulkDocs(docs);
			} catch (err) {
				await Promise.all(docs.map((doc, i) => recordIfLanded(doc, befores[i])));
				throw err;
			}
			await Promise.all(
				docs.map(async (doc, i) => {
					if (!isAudited(doc)) return;
					// A conflict comes back without a new revision.
					if (!saved[i]?._rev || saved[i]._rev === doc._rev) {
						return recordIfLanded(doc, befores[i], reportError);
					}
					remember(saved[i]);
					await recordSave(doc, befores[i]);
				})
			);
			return saved;
		},
		async remove(doc: { _id: string; _rev?: string }): Promise<void> {
			await repo.remove(doc);
			remembered.delete(doc._id);
			if (isAudited(doc)) await record(doc, () => describeLifecycle(doc, 'delete'));
		}
	};
}
