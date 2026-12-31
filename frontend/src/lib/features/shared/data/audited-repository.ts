/**
 * data/audited-repository.ts — audit entries for every write of the listed doc types (#1693)
 *
 * Wraps a repository so a method cannot forget its entry. The data is saved first and stays saved
 * when the entry cannot be written (no rollback): the entry is tried three times with the same
 * `_id`, and what still fails goes to {@link onAuditWriteError}.
 */
import type { Repository } from '$lib/db/repository';
import { getShelterCode } from '$lib/db/shelter';
import { authStore } from '$lib/stores/auth.svelte';
import { CannotConnectError } from '$lib/utils/errors';
import { buildAuditEntry, type AuditAction, type BuildAuditEntryInput } from '../domain/audit';

export type AuditedRepositoryOptions = {
	/** The doc `type`s that are logged; every other doc passes through untouched. */
	types: readonly string[];
	/** Extra `context` of an entry, e.g. the owner of a child record. */
	contextOf?: (doc: StoredDoc) => Record<string, unknown> | undefined;
	/** Why the write was made, when the user had to say. */
	reasonOf?: (doc: StoredDoc) => string | undefined;
	/** Value whose change makes an update a `status_change`; defaults to `doc.status`. */
	statusOf?: (doc: StoredDoc) => unknown;
	/**
	 * True when the values of this doc's changes must not be recorded: each changed field is then
	 * named as `{ field, masked: true }`. Asked only for an update. A lookup that throws counts as
	 * true, so a failure never leaks values.
	 */
	maskValuesOf?: (doc: StoredDoc) => boolean | Promise<boolean>;
};

type StoredDoc = {
	_id: string;
	_rev?: string;
	type?: string;
	shelter_code?: string;
	created_at?: string;
	updated_at?: string;
	[field: string]: unknown;
};

/** Reads kept so the state before a save usually needs no extra request. */
const MAX_REMEMBERED = 100;

/** One try and two retries; every try writes the same entry. */
export const AUDIT_WRITE_ATTEMPTS = 3;

let reportError: (err: unknown) => void = (err) => console.warn('Failed to record audit:', err);

/** The application layer decides how staff are told that an entry was not written. */
export function onAuditWriteError(report: (err: unknown) => void): void {
	reportError = report;
}

/** A component may hand over a doc that still holds `$state` proxies; structuredClone refuses those. */
const clone = (doc: StoredDoc): StoredDoc => JSON.parse(JSON.stringify(doc));

type Described = Pick<
	BuildAuditEntryInput,
	'action' | 'event' | 'before' | 'after' | 'changesUnknown' | 'maskValues'
>;

export function createAuditedRepository(
	repo: Repository,
	options: AuditedRepositoryOptions
): Repository {
	const remembered = new Map<string, StoredDoc>();
	const statusOf = options.statusOf ?? ((doc: StoredDoc) => doc.status);

	const isAudited = (doc: { type?: string }): boolean =>
		!!doc.type && options.types.includes(doc.type);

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

	function describeWrite(before: StoredDoc | null, after: StoredDoc): Described {
		const type = after.type!;
		if (!before) {
			return { action: 'update', event: `${type}.updated`, changesUnknown: true };
		}
		const action: AuditAction = statusOf(before) !== statusOf(after) ? 'status_change' : 'update';
		return {
			action,
			event: `${type}.${action === 'update' ? 'updated' : 'status_changed'}`,
			before,
			after
		};
	}

	function describeLifecycle(doc: StoredDoc, action: 'created' | 'delete'): Described {
		return { action, event: `${doc.type}.${action === 'created' ? 'created' : 'deleted'}` };
	}

	/** The transport already retried a lost connection; trying again would only repeat the wait. */
	async function putEntry(entry: ReturnType<typeof buildAuditEntry>): Promise<void> {
		for (let attempt = 1; ; attempt++) {
			try {
				await repo.put(entry);
				return;
			} catch (err) {
				if (attempt >= AUDIT_WRITE_ATTEMPTS || err instanceof CannotConnectError) throw err;
			}
		}
	}

	async function shouldMaskValues(doc: StoredDoc): Promise<boolean> {
		if (!options.maskValuesOf) return false;
		try {
			return await options.maskValuesOf(doc);
		} catch {
			return true;
		}
	}

	/** Never rejects: the data is already saved. */
	async function record(doc: StoredDoc, describe: () => Described): Promise<void> {
		try {
			const described = describe();
			const entry = buildAuditEntry({
				...described,
				...(described.after && (await shouldMaskValues(doc)) ? { maskValues: true } : {}),
				entityType: doc.type!,
				entityId: doc._id,
				// The database only accepts the signed-in name here.
				actor: authStore.user?.name ?? 'unknown',
				shelterCode: doc.shelter_code ?? getShelterCode(),
				context: options.contextOf?.(doc),
				reason: options.reasonOf?.(doc),
				source: 'browser',
				actorKind: 'user'
			});
			if (entry.changes?.length === 0) return;
			await putEntry(entry);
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
		pageByType: (type, guard, page, pageSize, opts) =>
			repo.pageByType(type, guard, page, pageSize, opts),
		find: (query) => repo.find(query),
		findPage: (query) => repo.findPage(query),
		async get<T extends { _id: string }>(id: string): Promise<T | null> {
			const doc = await repo.get<T>(id);
			if (doc) remember(doc as unknown as StoredDoc);
			return doc;
		},
		async put<T extends { _id: string }>(doc: T): Promise<T> {
			const sent = doc as unknown as StoredDoc;
			if (!isAudited(sent)) return repo.put(doc);
			const before = await readBefore(sent);
			let saved: T;
			try {
				saved = await repo.put(doc);
			} catch (err) {
				await recordIfLanded(sent, before);
				throw err;
			}
			remember(saved as unknown as StoredDoc);
			// A create answered with an older doc stored nothing new.
			if (!sent._rev && (saved as unknown as StoredDoc).created_at !== sent.created_at) {
				return saved;
			}
			await recordSave(sent, before);
			return saved;
		},
		async bulkDocs<T extends { _id: string; _rev?: string }>(docs: T[]): Promise<T[]> {
			const befores = await Promise.all(docs.map((doc) => readBefore(doc as unknown as StoredDoc)));
			let saved: T[];
			try {
				saved = await repo.bulkDocs(docs);
			} catch (err) {
				await Promise.all(
					docs.map((doc, i) => recordIfLanded(doc as unknown as StoredDoc, befores[i]))
				);
				throw err;
			}
			await Promise.all(
				docs.map(async (doc, i) => {
					const sent = doc as unknown as StoredDoc;
					if (!isAudited(sent)) return;
					// A conflict comes back without a new revision.
					if (!saved[i]?._rev || saved[i]._rev === doc._rev) {
						return recordIfLanded(sent, befores[i], reportError);
					}
					remember(saved[i] as unknown as StoredDoc);
					await recordSave(sent, befores[i]);
				})
			);
			return saved;
		},
		async remove(doc: { _id: string; _rev?: string }): Promise<void> {
			await repo.remove(doc);
			remembered.delete(doc._id);
			const stored = doc as StoredDoc;
			if (isAudited(stored)) await record(stored, () => describeLifecycle(stored, 'delete'));
		}
	};
}
