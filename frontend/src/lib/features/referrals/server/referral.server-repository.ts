import { adminRaw } from '$lib/server/couch-admin';
import { findMasterByCode } from '$lib/server/shelters.admin';
import { isShelterAcceptingReferrals } from '$lib/features/shelters/server';
import { makeDoc, touch, type AuthorContext } from '$lib/db/model';
import { shelterDbName, REFERRAL_MANGO_INDEXES } from '$lib/server/shelter-access-design';
import { isEvacuee, type Evacuee, type Movement } from '$lib/features/people/domain/people';
import {
	isReferral,
	type Referral,
	type ReferralFilter,
	type ReferralPage,
	referralFilterSchema,
	type ReferralInput,
	type ReferralStatus,
	type EvacueeSummary,
	buildReferralBody,
	referralSchema
} from '../domain/referral.schema';
import { applyTransition, canTransition } from '../domain/referral.transitions';
import {
	M5_REFERRAL_SCHEMA_V,
	assertM5TransitionAllowed,
	buildM5BatchReferralBodies,
	type M5BatchInput,
	type ReferralTransitionChannel
} from '../domain/referral.m5';
import {
	assertActorMayTransition,
	ReferralAuthorizationError
} from '../domain/referral.authorization';
import {
	buildCapacityTransferDocs,
	buildDestinationIntakeDocs,
	CapacityTransferError
} from '../domain/referral.capacity-transfer';
import { referralBatchBucketBounds, referralBatchKey } from '../domain/referral.batch-group';
import type { ReferralRepository } from '../data/referral.repository';

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_NOT_FOUND = 404;
const HTTP_FORBIDDEN = 403;

/** CR-251 FR-18/FR-18a: 422 when the destination shelter switched referral intake off (read from the registry). */
// shortcut: registry read and write are not transactional, a toggle between them lets one accept through, acceptable until referrals get a revision check
export async function assertDestinationAcceptsReferrals(toShelterCode: string): Promise<void> {
	const master = await findMasterByCode(toShelterCode);
	if (master && !isShelterAcceptingReferrals(master)) {
		throw new CouchDbReferralError('ศูนย์ปลายทางปิดรับการส่งต่อ', 422);
	}
}

export class CouchDbReferralError extends Error {
	constructor(
		message: string,
		public readonly status: number,
		public readonly details?: unknown
	) {
		super(message);
		this.name = 'CouchDbReferralError';
	}
}

interface MangoFindResponse {
	docs: Record<string, unknown>[];
	bookmark?: string;
	warning?: string;
}

interface PutResultResponse {
	ok: boolean;
	id: string;
	rev: string;
}

interface BulkDocsRow {
	id: string;
	rev?: string;
	ok?: boolean;
	error?: string;
	reason?: string;
}

/** Extra knobs for `transition()` used by the M5 batch path (CR §4). */
export type TransitionOptions = {
	/** Who drives the transition; `row` (default) is the per-item endpoint. */
	channel?: ReferralTransitionChannel;
	/** Applied to the transitioned doc before it is written (e.g. attach `external`). */
	patch?: (doc: Referral) => Referral;
};

/** Cap on members read for one `batch_id` (an M5 batch is one transfer, far below this). */
const BATCH_ID_LIMIT = 1000;
const UPDATE_MAX_ATTEMPTS = 3;
const ACTIVE_LOOKUP_PAGE_SIZE = 500;
/** A referral in any other status blocks a new one for the same evacuee (FR-002). */
const INACTIVE_REFERRAL_STATUSES = ['closed', 'rejected'];

let centralOpsDbCreated = false;
async function ensureCentralDb() {
	if (centralOpsDbCreated) return;
	const { status } = await adminRaw('/central_ops', 'PUT');
	if (status === 201 || status === 412 || status === 200) {
		centralOpsDbCreated = true;
		for (const def of REFERRAL_MANGO_INDEXES) {
			await adminRaw('/central_ops/_index', 'POST', def);
		}
	}
}

/** Server side owns the per-item path; the bulk call is `bulkTransition()` in ./referral.bulk-transition. */
export class CouchDbReferralServerRepository implements Omit<ReferralRepository, 'bulkTransition'> {
	constructor(
		private readonly dbName: string,
		private readonly contextShelterCode: string
	) {}

	private async couchGet<T>(dbName: string, path: string): Promise<{ status: number; data: T }> {
		if (dbName === 'central_ops') await ensureCentralDb();
		const res = await adminRaw(`/${dbName}${path}`, 'GET');
		return { status: res.status, data: res.data as T };
	}

	private async couchPost<T>(
		dbName: string,
		path: string,
		body: unknown
	): Promise<{ status: number; data: T }> {
		if (dbName === 'central_ops') await ensureCentralDb();
		const res = await adminRaw(`/${dbName}${path}`, 'POST', body);
		return { status: res.status, data: res.data as T };
	}

	private async couchPut<T>(
		dbName: string,
		path: string,
		body: unknown
	): Promise<{ status: number; data: T }> {
		if (dbName === 'central_ops') await ensureCentralDb();
		const res = await adminRaw(`/${dbName}${path}`, 'PUT', body);
		return { status: res.status, data: res.data as T };
	}

	private async putDoc(dbName: string, doc: { _id: string; _rev?: string }): Promise<string> {
		const { status, data } = await this.couchPut<PutResultResponse>(
			dbName,
			`/${encodeURIComponent(doc._id)}`,
			doc
		);
		if (status !== HTTP_CREATED && status !== HTTP_OK) {
			throw new CouchDbReferralError(`Failed to write ${doc._id} in ${dbName}`, status, data);
		}
		return data.rev;
	}

	/** PUT that reuses an existing `_rev` when the deterministic id already exists. */
	private async putDocIdempotent(
		dbName: string,
		doc: { _id: string; _rev?: string }
	): Promise<string> {
		if (!doc._rev) {
			const { status, data } = await this.couchGet<{ _rev?: string }>(
				dbName,
				`/${encodeURIComponent(doc._id)}`
			);
			if (status === HTTP_OK && data._rev) {
				return this.putDoc(dbName, { ...doc, _rev: data._rev });
			}
		}
		return this.putDoc(dbName, doc);
	}

	/**
	 * Cross-DB capacity transfer (admin path — required because destination DB
	 * is outside the caller's shelter session scope).
	 *
	 * Order: destination first, then source — prefer brief double-count over a lost person.
	 * Idempotent when source is already `transferred` and dest already has an active copy.
	 */
	async completeCapacityTransfer(
		referral: Referral,
		actor: string,
		nowIso: string,
		reason?: string
	): Promise<void> {
		if (referral.referral_type !== 'capacity' || !referral.to_shelter_code) {
			throw new CapacityTransferError('Referral is not a capacity transfer with to_shelter_code');
		}

		const fromCode = referral.shelter_code;
		const toCode = referral.to_shelter_code;
		const fromDb = shelterDbName(fromCode);
		const toDb = shelterDbName(toCode);

		const { status: srcStatus, data: srcRaw } = await this.couchGet<unknown>(
			fromDb,
			`/${encodeURIComponent(referral.evacuee_id)}`
		);
		if (srcStatus === HTTP_NOT_FOUND || !isEvacuee(srcRaw)) {
			throw new CapacityTransferError(
				`Evacuee ${referral.evacuee_id} not found in ${fromDb} — cannot complete shelter transfer`
			);
		}
		const sourceEvacuee = srcRaw;

		const { status: destStatus, data: destRaw } = await this.couchGet<unknown>(
			toDb,
			`/${encodeURIComponent(referral.evacuee_id)}`
		);
		const destExists = destStatus === HTTP_OK && isEvacuee(destRaw);
		const destActive = destExists && (destRaw as Evacuee).current_stay.status === 'active';
		const sourceAlreadyTransferred = sourceEvacuee.current_stay.status === 'transferred';

		if (sourceAlreadyTransferred && destActive) {
			return;
		}

		if (sourceAlreadyTransferred && !destActive) {
			const docs = this.prepareDestinationIntakeDocs(
				sourceEvacuee,
				fromCode,
				toCode,
				actor,
				nowIso,
				referral._id,
				reason
			);
			await this.writeDestTransfer(toDb, docs.destEvacuee, docs.destMovement, destRaw);
			return;
		}

		const docs = this.prepareFullCapacityTransferDocs(
			sourceEvacuee,
			fromCode,
			toCode,
			actor,
			nowIso,
			referral._id,
			reason
		);

		// Dest already active but source not closed — finish source only (avoid duplicate transfer_in).
		if (destActive) {
			await this.putDocIdempotent(fromDb, docs.sourceMovement);
			await this.putDoc(fromDb, {
				...docs.sourceEvacuee,
				_rev: sourceEvacuee._rev
			});
			return;
		}

		await this.writeDestTransfer(toDb, docs.destEvacuee, docs.destMovement, destRaw);
		await this.putDocIdempotent(fromDb, docs.sourceMovement);
		await this.putDoc(fromDb, {
			...docs.sourceEvacuee,
			_rev: sourceEvacuee._rev
		});
	}

	/** Helper: Constructs destination intake document payloads for idempotent retry */
	private prepareDestinationIntakeDocs(
		sourceEvacuee: Evacuee,
		fromCode: string,
		toCode: string,
		actor: string,
		nowIso: string,
		referralId: string,
		reason?: string
	) {
		return buildDestinationIntakeDocs({
			evacuee: sourceEvacuee,
			fromShelterCode: fromCode,
			toShelterCode: toCode,
			actor,
			nowIso,
			referralId,
			reason
		});
	}

	/** Helper: Constructs full capacity transfer document payloads (source + destination) */
	private prepareFullCapacityTransferDocs(
		sourceEvacuee: Evacuee,
		fromCode: string,
		toCode: string,
		actor: string,
		nowIso: string,
		referralId: string,
		reason?: string
	) {
		return buildCapacityTransferDocs({
			evacuee: sourceEvacuee,
			fromShelterCode: fromCode,
			toShelterCode: toCode,
			actor,
			nowIso,
			referralId,
			reason
		});
	}

	private async writeDestTransfer(
		toDb: string,
		destEvacuee: Evacuee,
		destMovement: Movement,
		existingDest: unknown
	): Promise<void> {
		const withRev: Evacuee =
			isEvacuee(existingDest) && existingDest._rev
				? { ...destEvacuee, _rev: existingDest._rev }
				: destEvacuee;
		await this.putDoc(toDb, withRev);
		await this.putDocIdempotent(toDb, destMovement);
	}

	async list(filter?: ReferralFilter): Promise<Referral[]> {
		return (await this.listPage(filter)).items;
	}

	/**
	 * One page of referrals. With `direction`, the selector targets a single shelter field and the
	 * sort covers every field of the `(type, <shelter field>, created_at)` index so Mango uses it
	 * directly. Without `direction`, falls back to the `$or` selector (evacuee lookups).
	 * Pages by `bookmark` (never `skip`); `hasMore` counts raw docs before malformed ones are dropped.
	 * A full page probes one row past the bookmark, so an exact multiple of `limit` (50, 100, …)
	 * ends with "next" off instead of an empty page. Not `limit + 1`: the bookmark would then point
	 * past the extra row and the next page would skip it.
	 */
	async listPage(filter?: ReferralFilter): Promise<ReferralPage> {
		const parsed = referralFilterSchema.parse(filter ?? {});
		// A channel exists on `medical-emergency` only (CR-274 FR-4a): intersect, never overwrite.
		const types = parsed.dispatch_mode
			? (parsed.referral_types ?? ['medical-emergency']).filter((t) => t === 'medical-emergency')
			: parsed.referral_types;
		if (types && types.length === 0) return { items: [], bookmark: null, hasMore: false };
		const selector: Record<string, unknown> = { type: 'referral' };
		const dir = parsed.sort === 'created_at_asc' ? 'asc' : 'desc';
		let sort: Record<string, string>[];

		if (parsed.direction) {
			const field = parsed.direction === 'outgoing' ? 'shelter_code' : 'to_shelter_code';
			selector[field] = this.contextShelterCode;
			sort = [{ type: dir }, { [field]: dir }, { created_at: dir }];
		} else {
			selector.$or = [
				{ shelter_code: this.contextShelterCode },
				{ to_shelter_code: this.contextShelterCode }
			];
			sort = [{ type: dir }, { created_at: dir }];
		}

		if (parsed.status) {
			selector.status = parsed.status;
		}
		if (parsed.evacuee_id) {
			selector.evacuee_id = parsed.evacuee_id;
		}
		if (types) {
			selector.referral_type = { $in: types };
		}
		if (parsed.dispatch_mode === 'm5') {
			selector.dispatch_mode = 'm5';
		} else if (parsed.dispatch_mode === 'tracking') {
			// No field = tracking (M5 CR D3). Joined with the shelter `$or` by `$and`, never replacing it.
			const tracking = {
				$or: [{ dispatch_mode: { $exists: false } }, { dispatch_mode: 'tracking' }]
			};
			const shelterOr = selector.$or;
			delete selector.$or;
			selector.$and = shelterOr ? [{ $or: shelterOr }, tracking] : [tracking];
		}

		const body: Record<string, unknown> = { selector, limit: parsed.limit, sort };
		if (parsed.bookmark) {
			body.bookmark = parsed.bookmark;
		} else if (parsed.skip) {
			body.skip = parsed.skip;
		}

		const { status, data } = await this.couchPost<MangoFindResponse>(this.dbName, '/_find', body);

		if (status !== HTTP_OK) {
			throw new CouchDbReferralError(`CouchDB _find query failed`, status, data);
		}

		const rawDocs = data.docs || [];
		let hasMore = false;
		if (rawDocs.length === parsed.limit && data.bookmark) {
			// A failed probe (bad status or network error) keeps "next" on rather than hiding rows
			// that may exist; the next page request then surfaces the real error.
			try {
				const probe = await this.couchPost<MangoFindResponse>(this.dbName, '/_find', {
					selector,
					sort,
					limit: 1,
					bookmark: data.bookmark
				});
				hasMore = probe.status !== HTTP_OK || (probe.data?.docs ?? []).length > 0;
			} catch {
				hasMore = true;
			}
		}
		return {
			items: rawDocs.filter((d): d is Referral => isReferral(d)),
			bookmark: data.bookmark ?? null,
			hasMore
		};
	}

	/** Docs per `_find` request while reading a batch bucket. */
	static readonly BATCH_LIMIT = 200;
	/** Sanity cap on pages per batch read; exceeding it throws instead of returning a partial batch. */
	static readonly BATCH_MAX_PAGES = 50;

	/**
	 * Members of the batch `anchor` belongs to, oldest first. A batch is defined by its creator's
	 * side, so the selector always uses the anchor's `shelter_code` (every sibling shares it and
	 * `to_shelter_code`; the caller is authorized on the anchor by the route). Reads the whole
	 * 2-minute bucket on the `(type, shelter_code, created_at)` index, paging by `bookmark`, then
	 * keeps docs whose `referralBatchKey` matches.
	 */
	async getBatchFor(anchor: Referral): Promise<Referral[]> {
		if ('batch_id' in anchor && anchor.batch_id) {
			return this.findByBatchId(anchor.batch_id, anchor.shelter_code);
		}
		const { start, end } = referralBatchBucketBounds(anchor.created_at);
		const key = referralBatchKey(anchor);
		const limit = CouchDbReferralServerRepository.BATCH_LIMIT;
		const members: Referral[] = [];
		let bookmark: string | undefined;

		for (let page = 0; page < CouchDbReferralServerRepository.BATCH_MAX_PAGES; page++) {
			const body: Record<string, unknown> = {
				selector: {
					type: 'referral',
					shelter_code: anchor.shelter_code,
					created_at: { $gte: start, $lt: end }
				},
				sort: [{ type: 'asc' }, { shelter_code: 'asc' }, { created_at: 'asc' }],
				limit
			};
			if (bookmark) body.bookmark = bookmark;

			const { status, data } = await this.couchPost<MangoFindResponse>(this.dbName, '/_find', body);
			if (status !== HTTP_OK) {
				throw new CouchDbReferralError(`CouchDB _find query failed`, status, data);
			}
			const docs = data.docs || [];
			for (const d of docs) {
				if (isReferral(d) && referralBatchKey(d) === key) members.push(d);
			}
			if (docs.length < limit) return members;
			bookmark = data.bookmark;
		}
		throw new CouchDbReferralError('Referral batch exceeds the page cap', 500);
	}

	/** Members of a stored batch (`batch_id`, M5), oldest first, scoped to the source shelter. */
	async findByBatchId(batchId: string, shelterCode = this.contextShelterCode): Promise<Referral[]> {
		const { status, data } = await this.couchPost<MangoFindResponse>(this.dbName, '/_find', {
			selector: { type: 'referral', batch_id: batchId, shelter_code: shelterCode },
			limit: BATCH_ID_LIMIT
		});
		if (status !== HTTP_OK) {
			throw new CouchDbReferralError(`CouchDB _find query failed`, status, data);
		}
		return (data.docs || [])
			.filter((d): d is Referral => isReferral(d))
			.sort((a, b) => a.created_at.localeCompare(b.created_at) || a._id.localeCompare(b._id));
	}

	/**
	 * Create every draft of one M5 batch in a single `_bulk_docs` write (schema_v 3, FR-B2).
	 * All-or-nothing: if any row fails, the rows that were written are deleted again.
	 */
	async createM5Batch(
		input: M5BatchInput,
		batchId: string,
		ctx: AuthorContext,
		summaries: ReadonlyMap<string, EvacueeSummary | undefined>
	): Promise<Referral[]> {
		const docs = buildM5BatchReferralBodies(input, batchId, summaries).map((body) =>
			referralSchema.parse(makeDoc('referral', M5_REFERRAL_SCHEMA_V, body, ctx))
		);
		const { status, data } = await this.couchPost<BulkDocsRow[]>(this.dbName, '/_bulk_docs', {
			docs
		});
		if (status !== HTTP_CREATED || !Array.isArray(data)) {
			throw new CouchDbReferralError('Failed to create referral batch', status, data);
		}
		const written = data.filter((r) => r.ok && r.rev);
		if (written.length !== docs.length) {
			if (written.length) {
				await this.couchPost(this.dbName, '/_bulk_docs', {
					docs: written.map((r) => ({ _id: r.id, _rev: r.rev, _deleted: true }))
				});
			}
			throw new CouchDbReferralError('Failed to create referral batch', 500, data);
		}
		const revs = new Map(written.map((r) => [r.id, r.rev!]));
		return docs.map((d) => ({ ...d, _rev: revs.get(d._id) }));
	}

	/**
	 * Read-modify-write of one referral without a status change (e.g. `external.status` after
	 * TRF-005). `mutate` returns `null` to skip. Retries on 409.
	 */
	async update(id: string, mutate: (doc: Referral) => Referral | null): Promise<Referral | null> {
		for (let attempt = 0; attempt < UPDATE_MAX_ATTEMPTS; attempt++) {
			const latest = await this.get(id);
			if (!latest) throw new CouchDbReferralError('Referral not found', HTTP_NOT_FOUND);
			const next = mutate(latest);
			if (!next) return null;
			const touched = touch(next);
			const { status, data } = await this.couchPut<PutResultResponse>(
				this.dbName,
				`/${encodeURIComponent(touched._id)}`,
				touched
			);
			if (status === HTTP_CREATED || status === HTTP_OK) return { ...touched, _rev: data.rev };
			if (status !== 409) {
				throw new CouchDbReferralError('Failed to update referral', status, data);
			}
		}
		throw new CouchDbReferralError('Conflict: referral update failed', 409);
	}

	async getBatch(id: string): Promise<Referral[]> {
		const anchor = await this.get(id);
		return anchor ? this.getBatchFor(anchor) : [];
	}

	async hasActiveReferral(evacueeId: string): Promise<boolean> {
		const { status, data } = await this.couchPost<MangoFindResponse>(this.dbName, '/_find', {
			selector: {
				type: 'referral',
				evacuee_id: evacueeId,
				status: { $nin: INACTIVE_REFERRAL_STATUSES }
			},
			limit: 1,
			fields: ['_id']
		});
		if (status !== HTTP_OK) return false;
		return (data.docs || []).length > 0;
	}

	/**
	 * Which of `evacueeIds` already have an active referral (#555) — the batch form of
	 * `hasActiveReferral`, so the picker can mark them before submit instead of waiting for 409.
	 * Pages with a bookmark because one evacuee may hold several active referrals.
	 */
	async activeReferralEvacueeIds(evacueeIds: readonly string[]): Promise<string[]> {
		const wanted = [...new Set(evacueeIds)];
		if (wanted.length === 0) return [];
		const found = new Set<string>();
		let bookmark: string | undefined;
		for (;;) {
			const { status, data } = await this.couchPost<MangoFindResponse>(this.dbName, '/_find', {
				selector: {
					type: 'referral',
					evacuee_id: { $in: wanted },
					status: { $nin: INACTIVE_REFERRAL_STATUSES }
				},
				fields: ['evacuee_id'],
				limit: ACTIVE_LOOKUP_PAGE_SIZE,
				...(bookmark ? { bookmark } : {})
			});
			if (status !== HTTP_OK) {
				throw new CouchDbReferralError('Failed to look up active referrals', status, data);
			}
			const docs = data.docs ?? [];
			for (const doc of docs) {
				if (typeof doc.evacuee_id === 'string') found.add(doc.evacuee_id);
			}
			if (docs.length < ACTIVE_LOOKUP_PAGE_SIZE || !data.bookmark) break;
			bookmark = data.bookmark;
		}
		return wanted.filter((id) => found.has(id));
	}

	async get(id: string): Promise<Referral | null> {
		const { status, data } = await this.couchGet<unknown>(
			this.dbName,
			`/${encodeURIComponent(id)}`
		);

		if (status === HTTP_NOT_FOUND) {
			return null;
		}
		if (status !== HTTP_OK) {
			throw new CouchDbReferralError(`Failed to fetch referral`, status, data);
		}

		return isReferral(data) ? data : null;
	}

	async create(
		input: ReferralInput,
		ctx: AuthorContext,
		evacueeSummary?: EvacueeSummary
	): Promise<Referral> {
		const body = buildReferralBody(input, evacueeSummary);
		const rawDoc = makeDoc('referral', 2, body, ctx);

		const doc = referralSchema.parse(rawDoc);

		const { status, data } = await this.couchPut<PutResultResponse>(
			this.dbName,
			`/${encodeURIComponent(doc._id)}`,
			doc
		);

		if (status !== HTTP_CREATED && status !== HTTP_OK) {
			throw new CouchDbReferralError(`Failed to write referral doc`, status, data);
		}

		return { ...doc, _rev: data.rev };
	}

	/**
	 * @param actorShelter — caller's shelter scope (destination must accept capacity).
	 */
	async transition(
		id: string,
		to: ReferralStatus,
		actor: string,
		reason?: string,
		actorShelter?: string,
		options: TransitionOptions = {}
	): Promise<Referral> {
		const latest = await this.get(id);
		if (!latest) {
			throw new CouchDbReferralError(`Referral not found`, HTTP_NOT_FOUND);
		}

		const scope = actorShelter ?? latest.shelter_code;
		try {
			assertActorMayTransition(latest, to, scope);
		} catch (e: unknown) {
			if (e instanceof ReferralAuthorizationError) {
				throw new CouchDbReferralError(e.message, HTTP_FORBIDDEN);
			}
			throw e;
		}

		// Check the state matrix before any cross-DB transfer. Otherwise a stale or concurrent
		// accept (latest already rejected/accepted) would move the evacuee before failing.
		if (!canTransition(latest.status, to)) {
			throw new CouchDbReferralError('Invalid referral transition', 422);
		}

		// M5 referrals: status comes from M5; send/withdraw only per batch (CR §4 rules 1–4).
		// Throws ExternallyManagedError, which the retry loop never treats as a conflict.
		assertM5TransitionAllowed(latest, to, options.channel ?? 'row');

		const nowIso = new Date().toISOString();

		// CR-251 FR-18a: refuse to send to a destination that closed intake (status stays draft).
		if (to === 'sent' && latest.referral_type === 'capacity' && latest.to_shelter_code) {
			await assertDestinationAcceptsReferrals(latest.to_shelter_code);
		}

		// Capacity accept: cross-DB transfer BEFORE marking referral accepted (fail-fast).
		// Only reachable when actorShelter === to_shelter_code (asserted above).
		if (to === 'accepted' && latest.referral_type === 'capacity' && latest.to_shelter_code) {
			await assertDestinationAcceptsReferrals(latest.to_shelter_code);
			try {
				await this.completeCapacityTransfer(latest, actor, nowIso, reason);
			} catch (e: unknown) {
				if (e instanceof CapacityTransferError) {
					throw new CouchDbReferralError(e.message, 422);
				}
				throw e;
			}
		}

		const transitioned = applyTransition(latest, to, actor, nowIso, reason);
		const updated = options.patch ? options.patch(transitioned) : transitioned;
		const touched = touch(updated);

		const { status, data } = await this.couchPut<PutResultResponse>(
			this.dbName,
			`/${encodeURIComponent(touched._id)}`,
			touched
		);

		if (status !== HTTP_CREATED && status !== HTTP_OK) {
			throw new CouchDbReferralError(`Failed to update referral transition`, status, data);
		}

		const saved: Referral = { ...touched, _rev: data.rev };

		return saved;
	}
}
