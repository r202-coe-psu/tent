import { findAllDocs } from './find-all';
import { createRemoteRepository, type Repository } from '$lib/db/repository';
import { getShelterDb } from '$lib/db/shelter';
import { normalizeThaiPhone, touch, type AuthorContext } from '$lib/db/model';
import { sha256Hex } from '$lib/db/hash';
import { createAuditedRepository } from '$lib/features/shared/client';
import {
	isVolunteer,
	volunteerSchema,
	makeVolunteer,
	VOLUNTEER_SCHEMA_V,
	type Volunteer,
	type VolunteerInput,
	type VolunteerStatus
} from '../domain/volunteer.schema';
import { VolunteerPhoneTakenError } from '../domain/phone-errors';
import {
	formatMintedTicketToken,
	trackingTokenHashFromPayload,
	TRACKING_TOKEN_RANDOM_BYTES
} from '$lib/features/volunteer-portal/domain/volunteer';
import { nextVolunteerCode } from '../domain/volunteer-code';
import type { AcceptedFrom, VerificationStatus } from '../domain/verification';
import type {
	VolunteerFilter,
	VolunteerRepository,
	VolunteerSearchRecord
} from './volunteer.repository';

/** `phone_hash` for a stored phone; null when the phone is missing or blank. */
async function phoneHashOf(phone: string | null | undefined): Promise<string | null> {
	const normalized = phone ? normalizeThaiPhone(phone) : '';
	return normalized ? sha256Hex(normalized) : null;
}

/** Mint the permanent role-card secret without ever persisting its plaintext. */
function mintTrackingToken(): string {
	return formatMintedTicketToken(
		crypto.getRandomValues(new Uint8Array(TRACKING_TOKEN_RANDOM_BYTES))
	);
}

/**
 * Remote CouchDB repository for the volunteers feature (`volunteer` doc type).
 * Writes go to the active shelter DB (`getShelterDb()`) via cookie-authenticated
 * HTTP — mirrors `people.remote.ts` / `operations.remote.ts`.
 */
/** Ids per `_find` in `getMany` (bounded so one request stays small). */
const GET_MANY_CHUNK = 200;

export class VolunteerRemoteRepository implements VolunteerRepository {
	private readonly repo: Repository;

	constructor(private readonly dbName: string) {
		this.repo = createRemoteRepository(dbName);
	}

	/**
	 * Validate before every write — `createRemoteRepository.put` validates
	 * nothing, so without this an invalid document shape persists and is then
	 * trusted on read by the rest of the slice.
	 */
	private save(doc: Volunteer, repo: Repository = this.repo): Promise<Volunteer> {
		return repo.put(volunteerSchema.parse(doc) as Volunteer);
	}

	async activeIdentityFlags(): Promise<Pick<Volunteer, 'status' | 'identity_verified'>[]> {
		return findAllDocs(
			this.repo,
			{ type: 'volunteer', status: 'active' },
			(doc) => {
				if (!doc || typeof doc !== 'object') return null;
				const d = doc as { status?: unknown; identity_verified?: unknown };
				return d.status === 'active'
					? { status: 'active' as const, identity_verified: d.identity_verified === true }
					: null;
			},
			['status', 'identity_verified']
		);
	}

	async getMany(ids: readonly string[]): Promise<Volunteer[]> {
		const wanted = [...new Set(ids)].filter((id) => id.startsWith('volunteer:')).sort();
		const out: Volunteer[] = [];
		for (let i = 0; i < wanted.length; i += GET_MANY_CHUNK) {
			const chunk = wanted.slice(i, i + GET_MANY_CHUNK);
			// `$gte`/`$lte` bound the `_all_docs` range; `$in` alone would scan from the start.
			const docs = await this.repo.find<unknown>({
				selector: { _id: { $gte: chunk[0], $lte: chunk.at(-1), $in: chunk } },
				limit: chunk.length
			});
			for (const doc of docs) if (isVolunteer(doc)) out.push(doc);
		}
		return out;
	}

	async searchFieldsByIds(ids: readonly string[]): Promise<VolunteerSearchRecord[]> {
		const wanted = [...new Set(ids)].filter((id) => id.startsWith('volunteer:')).sort();
		const out: VolunteerSearchRecord[] = [];
		for (let i = 0; i < wanted.length; i += GET_MANY_CHUNK) {
			const chunk = wanted.slice(i, i + GET_MANY_CHUNK);
			const docs = await this.repo.find<VolunteerSearchRecord>({
				selector: { _id: { $gte: chunk[0], $lte: chunk.at(-1), $in: chunk } },
				fields: [
					'_id',
					'first_name',
					'last_name',
					'nickname',
					'phone',
					'volunteer_code',
					'occupation'
				],
				limit: chunk.length
			});
			for (const doc of docs) if (typeof doc?._id === 'string') out.push(doc);
		}
		return out;
	}

	async list(filter?: VolunteerFilter): Promise<Volunteer[]> {
		const selector: Record<string, unknown> = {};
		if (filter?.status) selector.status = filter.status;
		if (filter?.source) selector.source = filter.source;
		if (filter?.checkedIn !== undefined) selector.checked_in = filter.checkedIn;
		// Field filters run in CouchDB (#1605); free-text search has no index and stays here.
		let all =
			Object.keys(selector).length === 0
				? await this.repo.allByType('volunteer', isVolunteer)
				: await findAllDocs(this.repo, { type: 'volunteer', ...selector }, (d) =>
						isVolunteer(d) ? d : null
					);
		const q = filter?.search?.trim().toLowerCase();
		if (q) {
			all = all.filter((v) =>
				[v.first_name, v.last_name, v.nickname ?? '', v.phone ?? '']
					.join(' ')
					.toLowerCase()
					.includes(q)
			);
		}
		return all;
	}

	async get(id: string): Promise<Volunteer | null> {
		const doc = await this.repo.get<Volunteer>(id);
		if (doc === null) return null;
		return isVolunteer(doc) ? doc : null;
	}

	async getByTrackingToken(token: string): Promise<Volunteer | null> {
		const normalized = token.trim().toUpperCase();
		const embeddedHash = trackingTokenHashFromPayload(normalized);
		const docs = await this.repo.find<Volunteer>({
			selector: {
				type: 'volunteer',
				$or: [
					{ tracking_token_hash: embeddedHash ?? (await sha256Hex(normalized)) },
					{ tracking_token: token }
				]
			},
			limit: 1
		});
		return docs.filter(isVolunteer)[0] ?? null;
	}

	async listByPhoneHash(phoneHash: string): Promise<Volunteer[]> {
		const docs = await this.repo.find<Volunteer>({
			selector: { type: 'volunteer', phone_hash: phoneHash },
			limit: 100
		});
		// `merged_into` is filtered in JS: Mango `$ne` skips docs where the field is absent (most
		// profiles) and the in-memory test repo has no `$ne`. A shelter holding >100 profiles on one
		// phone is not a realistic case, so the 100-doc cap is accepted.
		return docs.filter(isVolunteer).filter((v) => !v.merged_into);
	}

	async create(
		input: VolunteerInput,
		ctx: AuthorContext,
		fields?: { status?: VolunteerStatus }
	): Promise<Volunteer> {
		const phoneHash = await phoneHashOf(input.phone);
		if (phoneHash) {
			const duplicates = await this.listByPhoneHash(phoneHash);
			if (duplicates.length > 0) {
				throw VolunteerPhoneTakenError.fromVolunteers(duplicates);
			}
		}

		const existing = await this.repo.allByType('volunteer', isVolunteer);
		const volunteer_code = nextVolunteerCode(existing.map((v) => v.volunteer_code));
		const doc = makeVolunteer(input, ctx, { volunteer_code, status: fields?.status });
		const trackingToken = input.source === 'public_apply' ? null : mintTrackingToken();
		return this.save({
			...doc,
			phone_hash: phoneHash,
			tracking_token_hash: trackingToken ? await sha256Hex(trackingToken) : null
		});
	}

	async update(volunteer: Volunteer): Promise<Volunteer> {
		const latest = await this.repo.get<Volunteer>(volunteer._id);
		if (!latest) throw new Error(`ไม่พบข้อมูลอาสาสมัคร: ${volunteer._id}`);

		const newPhoneHash = await phoneHashOf(volunteer.phone);
		// Only a real phone change is checked: a legacy profile (null/stale `phone_hash`) that already
		// shares its phone must stay editable, so compare against the hash of the stored phone too.
		const phoneChanged =
			newPhoneHash !== null &&
			newPhoneHash !== latest.phone_hash &&
			newPhoneHash !== (await phoneHashOf(latest.phone));
		if (phoneChanged && newPhoneHash) {
			const duplicates = (await this.listByPhoneHash(newPhoneHash)).filter(
				(v) => v._id !== volunteer._id
			);
			if (duplicates.length > 0) {
				throw VolunteerPhoneTakenError.fromVolunteers(duplicates);
			}
		}

		return this.save(
			touch({
				...volunteer,
				phone_hash: newPhoneHash,
				merged_into: volunteer.merged_into ?? latest.merged_into ?? null,
				merged_at: volunteer.merged_at ?? latest.merged_at ?? null,
				merged_by: volunteer.merged_by ?? latest.merged_by ?? null,
				migration_run_id: volunteer.migration_run_id ?? latest.migration_run_id ?? null,
				_rev: latest._rev
			})
		);
	}

	/** Closes the profile and logs who closed it, when and why (CR-221 decision log 2026-12-23). */
	async deactivate(id: string, reason: string): Promise<Volunteer> {
		const audited = createAuditedRepository(this.repo, {
			types: ['volunteer'],
			reasonOf: () => reason.trim()
		});
		const latest = await audited.get<Volunteer>(id);
		if (!latest) throw new Error(`ไม่พบข้อมูลอาสาสมัคร: ${id}`);
		return this.save(touch({ ...latest, status: 'inactive', _rev: latest._rev }), audited);
	}

	async reactivate(id: string): Promise<Volunteer> {
		const latest = await this.repo.get<Volunteer>(id);
		if (!latest) throw new Error(`ไม่พบข้อมูลอาสาสมัคร: ${id}`);
		return this.save(touch({ ...latest, status: 'active', _rev: latest._rev }));
	}

	async reviewIdentity(
		id: string,
		status: VerificationStatus,
		actor: string,
		notes?: string | null,
		acceptedFrom?: AcceptedFrom
	): Promise<Volunteer> {
		const latest = await this.repo.get<Volunteer>(id);
		if (!latest) throw new Error(`ไม่พบข้อมูลอาสาสมัคร: ${id}`);
		return this.save(
			touch({
				...latest,
				schema_v: VOLUNTEER_SCHEMA_V,
				identity_verified: status === 'verified',
				identity_verification: {
					status,
					reviewed_at: new Date().toISOString(),
					reviewed_by: actor,
					notes: notes ?? null,
					...(acceptedFrom ? { accepted_from: acceptedFrom } : {})
				}
			})
		);
	}

	async reviewSkill(
		id: string,
		skillCode: string,
		status: VerificationStatus,
		actor: string,
		notes?: string | null,
		credentialReference?: string | null,
		acceptedFrom?: AcceptedFrom
	): Promise<Volunteer> {
		const latest = await this.repo.get<Volunteer>(id);
		if (!latest) throw new Error(`ไม่พบข้อมูลอาสาสมัคร: ${id}`);
		return this.save(
			touch({
				...latest,
				schema_v: VOLUNTEER_SCHEMA_V,
				skill_verifications: {
					...(latest.skill_verifications ?? {}),
					[skillCode]: {
						status,
						reviewed_at: new Date().toISOString(),
						reviewed_by: actor,
						notes: notes ?? null,
						credential_reference: credentialReference ?? null,
						...(acceptedFrom ? { accepted_from: acceptedFrom } : {})
					}
				}
			})
		);
	}

	async setCheckedIn(
		id: string,
		checkedIn: boolean,
		shelterCode: string | null
	): Promise<Volunteer> {
		const latest = await this.repo.get<Volunteer>(id);
		if (!latest) throw new Error(`ไม่พบข้อมูลอาสาสมัคร: ${id}`);
		return this.save(
			touch({
				...latest,
				checked_in: checkedIn,
				current_shelter_code: checkedIn ? (shelterCode ?? latest.current_shelter_code) : null
			})
		);
	}
}

let singleton: VolunteerRepository | null = null;
let singletonDbName: string | null = null;

export function volunteerRepository(): VolunteerRepository {
	const currentDb = getShelterDb();
	if (!singleton || singletonDbName !== currentDb) {
		singleton = new VolunteerRemoteRepository(currentDb);
		singletonDbName = currentDb;
	}
	return singleton;
}

/**
 * Repository bound to one named shelter rather than the active one. Only for the cross-shelter
 * write a platform-wide operator makes: user management links a `_users` account to a volunteer
 * profile in the shelter *the form selected*, which for an SA is not necessarily the shelter the
 * sidebar is currently viewing (CR-096 §2.4). Pass nothing for the active shelter.
 */
export function volunteerRepositoryFor(shelterCode?: string | null): VolunteerRepository {
	if (!shelterCode) return volunteerRepository();
	const db = `shelter_${shelterCode.toLowerCase()}`;
	if (db === getShelterDb()) return volunteerRepository();
	return new VolunteerRemoteRepository(db);
}

/** Test-only constructor that bypasses the `getShelterDb()` singleton. */
export function createVolunteerRepositoryForTest(dbName: string): VolunteerRemoteRepository {
	return new VolunteerRemoteRepository(dbName);
}

/** Test-only: force `volunteerRepository()` to rebuild against the current mocked store. */
export function clearVolunteerRepositoryCache(): void {
	singleton = null;
	singletonDbName = null;
}
