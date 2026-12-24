import { z } from 'zod';
import { now } from '$lib/db/model';
import {
	assertCheckoutDestination,
	deriveHouseholdStatus,
	stayStatusSchema,
	type CheckoutDestination
} from '$lib/features/people/domain/people';
import {
	isAlreadyCheckedInStatus,
	isListedHouseholdMember,
	isReprintableStatus
} from '../domain/check-in-status';
import { checkoutChannelOf, type KioskCheckoutChannel } from '../domain/checkout-channel';
import { normalizeKioskPhone, phoneVariants } from '../domain/phone';
import { groupPhoneMatches, isPhoneMatchEligible } from '../domain/phone-match';
import { adminFetch } from '$lib/server/couch-admin';
import { shelterDbName } from '$lib/server/shelter-access-design';
import { maskLastName } from '$lib/utils/mask';
import { kioskPhotoPayloadSchema, type KioskPhotoPayload } from '../domain/kiosk-photo';
import {
	claimUnassignedMembers,
	findQueuePrimaryHouseholdId,
	followMergedHousehold,
	findUnassignedRegistration,
	KioskUnassignedPersonMismatchError,
	KioskUnassignedUnavailableError,
	type UnassignedRegistration,
	type UnassignedRegistrationMember
} from './kiosk-unassigned.server';
import {
	deleteKioskCardImage,
	KioskPhotoValidationError,
	putKioskCardImage,
	type KioskCardImageRef
} from './kiosk-photo.server';
import { writeKioskStationLogs } from './kiosk-station-log.server';
import { evaluatePersonQr, parsePersonQr } from '$lib/utils/evacuee-qr';
import { getEvacueeQrPrints, issueEvacueeQr } from '$lib/server/evacuee-qr-service';
import type { VulnerabilityMarker } from '$lib/utils/vulnerability-marker';

const ULID = '[0-7][0-9A-HJKMNP-TV-Z]{25}';
export const evacueeIdSchema = z.string().regex(new RegExp(`^evacuee:${ULID}$`, 'i'));
/** Scanned Person QR payload: `evacuee:{ULID}` or `evacuee:{ULID}@{hex6}` (CR-233 FR-EQR-6, lookup token only). */
const evacueeQrTokenSchema = z.string().regex(new RegExp(`^evacuee:${ULID}(@[0-9a-f]{6})?$`, 'i'));
const bareUlidPattern = new RegExp(`^${ULID}$`, 'i');

export const thaidSessionIdSchema = z.string().regex(/^[0-9a-f]{32}$/);

export const kioskGateInputSchema = z.discriminatedUnion('source', [
	z.object({ source: z.literal('smart-card'), citizen_id: z.string().regex(/^\d{13}$/) }),
	z.object({
		source: z.literal('qr'),
		// `evacuee:{ULID}` (an arrived evacuee's QR) or a bare ULID (an unassigned ticket's registration id).
		token: z.union([evacueeQrTokenSchema, z.string().regex(bareUlidPattern)])
	}),
	z.object({
		source: z.literal('phone'),
		phone: z.string().min(1).max(20),
		primary_evacuee_id: evacueeIdSchema.optional()
	}),
	// FR-KTD-22: the browser only names the scan session; the 13-digit id is resolved server-side.
	z.strictObject({ source: z.literal('thaid'), session_id: thaidSessionIdSchema })
]);

/** Gate input after the server has resolved a ThaiD session to its verified citizen id. */
export type KioskResolvedGateInput =
	| Exclude<z.infer<typeof kioskGateInputSchema>, { source: 'thaid' }>
	| { source: 'thaid'; citizen_id: string };

export const kioskCheckInInputSchema = z
	.object({
		primary_evacuee_id: evacueeIdSchema,
		evacuee_ids: z.array(evacueeIdSchema).min(1).max(20),
		source: z.enum(['smart-card', 'qr', 'phone', 'thaid']).optional(),
		citizen_id: z
			.string()
			.regex(/^\d{13}$/)
			.optional(),
		// FR-KTD-26: the verified ThaiD scan session; the server resolves the citizen id from it.
		thaid_session_id: thaidSessionIdSchema.optional(),
		// CR-192: when the visitor was looked up (ISO). Only the Station 1 `start` time; the server
		// clamps it, and a malformed value is dropped rather than failing the check-in.
		lookup_at: z.string().max(40).optional().catch(undefined),
		// Chip photo from a face `match`; only a smart-card gate has a card to take it from.
		// A malformed photo is dropped (→ null), never a reason to fail the check-in (Phase 6).
		photo: kioskPhotoPayloadSchema.nullable().catch(null).default(null)
	})
	.superRefine((input, ctx) => {
		if (input.source === 'thaid') {
			if (!input.thaid_session_id) {
				ctx.addIssue({
					code: 'custom',
					path: ['thaid_session_id'],
					message: 'thaid_session_id is required for a thaid check-in'
				});
			}
			if (input.citizen_id) {
				ctx.addIssue({
					code: 'custom',
					path: ['citizen_id'],
					message: 'citizen_id is never accepted for a thaid check-in'
				});
			}
		} else if (input.thaid_session_id) {
			ctx.addIssue({
				code: 'custom',
				path: ['thaid_session_id'],
				message: 'thaid_session_id is only accepted for a thaid check-in'
			});
		}
		if (input.photo && (input.source !== 'smart-card' || !input.citizen_id)) {
			ctx.addIssue({
				code: 'custom',
				path: ['photo'],
				message: 'photo is only accepted for a smart-card check-in with citizen_id'
			});
		}
	});

type Stay = { status?: string; zone?: string | null; since?: string };
export type EvacueeDoc = {
	_id: string;
	_rev?: string;
	type?: string;
	shelter_code?: string;
	registered_via?: string;
	first_name?: string;
	last_name?: string;
	phone?: string | null;
	emergency_contact?: { name?: string; phone?: string; relation?: string };
	gender?: string;
	age?: number;
	birth_year?: number;
	household_id?: string | null;
	person_id?: { number?: string };
	photo?: string | null;
	current_stay?: Stay;
	privacy?: { search_excluded?: boolean };
	created_at?: string;
	updated_at?: string;
	[key: string]: unknown;
};

export interface KioskEvacueeSummary {
	evacuee_id: string;
	first_name: string;
	last_name: string;
	gender: string | null;
	age: number | null;
	status: string;
	is_primary: boolean;
	phone_matched?: boolean;
	selectable: boolean;
}

export type KioskLabelIdentity = {
	name: string;
	phone: string | null;
	/**
	 * Vulnerability marker the issued QR was logged with (#1301), so the printed card matches the
	 * log. Only with a `qr_payload`; the marker colour only, never group names or screening details.
	 */
	marker?: VulnerabilityMarker | null;
	/** Emergency contact phone printed under the zone (CR-151 §16); absent when there is none. */
	emergency_phone?: string;
};

export interface KioskLookupResult {
	shelter_code: string;
	primary_evacuee_id: string;
	members: KioskEvacueeSummary[];
}

export interface KioskHouseholdCandidate {
	primary_evacuee_id: string;
	contact_display: string;
	member_count: number;
	pending_count: number;
}

export type KioskLookupOutcome =
	| ({ kind: 'household'; name_masked: boolean } & KioskLookupResult)
	| { kind: 'candidates'; shelter_code: string; candidates: KioskHouseholdCandidate[] }
	| { kind: 'kiosk_registered' }
	/** The scanned person already checked out of this shelter; `channel` is null when unknown. */
	| { kind: 'checked_out'; checked_out_at: string; channel: KioskCheckoutChannel | null }
	/** CR-233 FR-EQR-32: a superseded Person QR (dates only, no personal data). */
	| { kind: 'qr_expired'; issued_at: string | null; current_printed_at: string }
	| { kind: 'qr_invalid' }
	| { kind: 'not_found'; can_register?: boolean }
	| { kind: 'too_many' };

export class KioskInputError extends Error {
	constructor() {
		super('Invalid kiosk gate input');
		this.name = 'KioskInputError';
	}
}

export class KioskLookupUnavailableError extends Error {
	constructor() {
		super('Kiosk lookup dependency unavailable');
		this.name = 'KioskLookupUnavailableError';
	}
}

/** The primary being checked in is not the citizen the ThaiD session verified (FR-KTD-27). */
export class KioskThaidIdentityMismatchError extends Error {
	constructor() {
		super('Primary evacuee does not match the verified ThaiD citizen');
		this.name = 'KioskThaidIdentityMismatchError';
	}
}

export type KioskCheckInMemberResult = {
	evacuee_id: string;
	status: 'checked_in' | 'already_checked_in' | 'not_found' | 'not_eligible' | 'failed';
	stay_status?: string;
	qr_payload?: string;
	/** CR-233 FR-EQR-24: the QR entry could not be written; no `qr_payload`, the kiosk must not print. */
	qr_issue_failed?: true;
	/**
	 * Unmasked name, phone and emergency contact phone (digits only, never the contact's name) for
	 * the printed ID-card label: only with a `qr_payload` (just checked in, or already arriving),
	 * never in a lookup — the lookup screen keeps the masked `last_name`.
	 */
	label?: KioskLabelIdentity;
};

function isEvacueeDoc(value: unknown): value is EvacueeDoc {
	return typeof value === 'object' && value !== null && (value as EvacueeDoc).type === 'evacuee';
}

function responseStatus(error: unknown): number | null {
	if (typeof error !== 'object' || error === null || !('status' in error)) return null;
	const status = (error as { status?: unknown }).status;
	return typeof status === 'number' ? status : null;
}

/**
 * What a household member can be selected for: a check-in (`pre_registered` only, the card / QR /
 * ThaiD gates) or a QR reprint (arriving / active / room_confirmed only, the phone gate).
 */
type SelectableFor = 'check_in' | 'reprint';

function isSelectableFor(doc: EvacueeDoc, mode: SelectableFor): boolean {
	const status = doc.current_stay?.status;
	return mode === 'reprint' ? isReprintableStatus(status) : status === 'pre_registered';
}

function toSummary(
	doc: EvacueeDoc,
	primaryId: string,
	options: { matchedPhoneIds?: ReadonlySet<string>; selectableFor?: SelectableFor } = {}
): KioskEvacueeSummary {
	const status = doc.current_stay?.status ?? 'unknown';
	const selectable = isSelectableFor(doc, options.selectableFor ?? 'check_in');
	return {
		evacuee_id: doc._id,
		first_name: doc.first_name ?? '',
		last_name: maskLastName(doc.last_name),
		gender: doc.gender ?? null,
		age: typeof doc.age === 'number' ? doc.age : null,
		status,
		is_primary: doc._id === primaryId,
		...(options.matchedPhoneIds ? { phone_matched: options.matchedPhoneIds.has(doc._id) } : {}),
		selectable
	};
}

/**
 * Unmasked name + phones for the printed label (check-in and a fresh walk-in registration).
 * `name` is first name, then last name on its own line (`\n`-separated), as on every label.
 */
export function toLabelIdentity(
	doc: Pick<EvacueeDoc, 'first_name' | 'last_name' | 'phone' | 'emergency_contact'>
): KioskLabelIdentity {
	const name = [doc.first_name, doc.last_name]
		.map((part) => part?.trim())
		.filter(Boolean)
		.join('\n');
	// Spaces and dashes dropped: the label row has room for the digits only.
	const emergencyPhone = doc.emergency_contact?.phone?.replace(/[\s-]/g, '');
	return {
		name,
		phone: doc.phone?.trim() || null,
		...(emergencyPhone ? { emergency_phone: emergencyPhone } : {})
	};
}

async function expandHousehold(
	dbName: string,
	primary: EvacueeDoc,
	shelterCode: string
): Promise<EvacueeDoc[]> {
	const members: EvacueeDoc[] = [primary];
	if (!primary.household_id) return members;

	const householdResult = await adminFetch<{ docs?: unknown[] }>(`/${dbName}/_find`, {
		method: 'POST',
		body: JSON.stringify({
			selector: {
				type: 'evacuee',
				household_id: primary.household_id,
				shelter_code: shelterCode
			},
			limit: 100
		})
	});
	for (const doc of (householdResult.docs ?? []).filter(isEvacueeDoc)) {
		if (
			doc._id !== primary._id &&
			doc.shelter_code === shelterCode &&
			doc.household_id === primary.household_id &&
			isListedHouseholdMember(doc)
		) {
			members.push(doc);
		}
	}
	return members;
}

export async function getById(dbName: string, id: string): Promise<EvacueeDoc | null> {
	try {
		const doc = await adminFetch<EvacueeDoc>(`/${dbName}/${encodeURIComponent(id)}`);
		return isEvacueeDoc(doc) ? doc : null;
	} catch (error) {
		if (responseStatus(error) === 404) return null;
		throw error;
	}
}

/** Max concurrent per-household `_find` calls when expanding phone candidates. */
export const HOUSEHOLD_EXPAND_BATCH_SIZE = 8;

/** Runs `fn` over `items` in sequential batches so CouchDB never sees an unbounded burst. */
async function mapInBatches<T, R>(
	items: readonly T[],
	batchSize: number,
	fn: (item: T) => Promise<R>
): Promise<R[]> {
	const results: R[] = [];
	for (let i = 0; i < items.length; i += batchSize) {
		results.push(...(await Promise.all(items.slice(i, i + batchSize).map(fn))));
	}
	return results;
}

async function lookupByPhone(
	shelterCode: string,
	rawPhone: string,
	primaryId?: string
): Promise<KioskLookupOutcome> {
	const canonical = normalizeKioskPhone(rawPhone);
	if (!canonical) throw new KioskInputError();

	const dbName = shelterDbName(shelterCode);
	const variants = phoneVariants(canonical);
	// Query each stored representation with equality so CouchDB can use the (type, phone) index.
	// The +66 variant covers legacy values. Every channel in the shelter is in scope.
	const pageLimit = 50;
	const maxPages = 20;
	const docsById = new Map<string, EvacueeDoc>();
	let truncated = false;
	for (const phone of variants) {
		let bookmark: string | undefined;
		for (let page = 0; page < maxPages; page += 1) {
			const result = await adminFetch<{ docs?: unknown[]; bookmark?: string }>(`/${dbName}/_find`, {
				method: 'POST',
				body: JSON.stringify({
					selector: {
						type: 'evacuee',
						shelter_code: shelterCode,
						phone
					},
					fields: [
						'_id',
						'type',
						'shelter_code',
						'household_id',
						'created_at',
						'current_stay',
						'privacy',
						'first_name',
						'last_name'
					],
					limit: pageLimit,
					...(bookmark ? { bookmark } : {})
				})
			});
			const rawPageDocs = result.docs ?? [];
			for (const doc of rawPageDocs.filter(isEvacueeDoc)) docsById.set(doc._id, doc);
			if (rawPageDocs.length < pageLimit) break;
			if (!result.bookmark || result.bookmark === bookmark) {
				truncated = true;
				break;
			}
			bookmark = result.bookmark;
			if (page === maxPages - 1) truncated = true;
		}
		if (truncated) break;
	}
	const docs = [...docsById.values()];
	// A capped or malformed page sequence cannot prove the match list is complete.
	// Fail closed instead of returning an incomplete household picker.
	if (truncated) return { kind: 'too_many' };
	const householdIds = [
		...new Set(docs.map((doc) => doc.household_id).filter((id): id is string => Boolean(id)))
	];
	const headByHousehold = new Map<string, string | null>();
	if (householdIds.length > 0) {
		const allDocs = await adminFetch<{
			rows?: Array<{ doc?: { _id?: string; type?: string; head_evacuee_id?: string | null } }>;
		}>(`/${dbName}/_all_docs?include_docs=true`, {
			method: 'POST',
			body: JSON.stringify({ keys: householdIds })
		});
		for (const row of allDocs.rows ?? []) {
			const household = row.doc;
			if (household?.type === 'household' && household._id) {
				headByHousehold.set(
					household._id,
					typeof household.head_evacuee_id === 'string' ? household.head_evacuee_id : null
				);
			}
		}
	}

	const groups = groupPhoneMatches(docs, shelterCode, headByHousehold);

	const normalizedPrimaryId = primaryId
		? `evacuee:${primaryId.slice('evacuee:'.length).toUpperCase()}`
		: undefined;
	let group: (typeof groups)[number] | undefined;
	if (primaryId) {
		group = groups.find(
			(candidate) =>
				candidate.primary._id === normalizedPrimaryId ||
				candidate.matched.some((matched) => matched._id === normalizedPrimaryId)
		);
		if (!group) return { kind: 'not_found' };
	} else {
		if (groups.length === 0) return { kind: 'not_found' };
		if (groups.length > 1) {
			const householdIds = [
				...new Set(
					groups.map((candidate) => candidate.householdId).filter((id): id is string => Boolean(id))
				)
			];
			// Equality queries keep the (type, household_id) index usable.
			const memberResults = await mapInBatches(
				householdIds,
				HOUSEHOLD_EXPAND_BATCH_SIZE,
				(householdId) =>
					adminFetch<{ docs?: unknown[] }>(`/${dbName}/_find`, {
						method: 'POST',
						body: JSON.stringify({
							selector: {
								type: 'evacuee',
								household_id: householdId,
								shelter_code: shelterCode
							},
							limit: 100
						})
					})
			);
			const expanded = memberResults.flatMap((result) => (result.docs ?? []).filter(isEvacueeDoc));
			const candidates = groups.map((candidate) => {
				const householdMembers = candidate.householdId
					? expanded.filter(
							(member) =>
								member.household_id === candidate.householdId && member.shelter_code === shelterCode
						)
					: [];
				const members = householdMembers.length > 0 ? householdMembers : [candidate.primary];
				const visibleMembers = members.filter(isListedHouseholdMember);
				return {
					primary_evacuee_id: candidate.primary._id,
					contact_display: [candidate.primary.first_name, maskLastName(candidate.primary.last_name)]
						.filter(Boolean)
						.join(' '),
					member_count: visibleMembers.length,
					// Phone is the reprint gate: counts members whose QR can be reprinted.
					pending_count: visibleMembers.filter((member) => isSelectableFor(member, 'reprint'))
						.length
				};
			});
			return { kind: 'candidates', shelter_code: shelterCode, candidates };
		}
		group = groups[0];
	}

	if (!group) return { kind: 'not_found' };
	const primary = await getById(dbName, group.primary._id);
	if (!primary || !isPhoneMatchEligible(primary, shelterCode)) return { kind: 'not_found' };
	const members = await expandHousehold(dbName, primary, shelterCode);
	const matchedPhoneIds = new Set(group.matched.map((matched) => matched._id));
	return {
		kind: 'household',
		name_masked: true,
		shelter_code: shelterCode,
		primary_evacuee_id: primary._id,
		members: members.map((member) =>
			toSummary(member, primary._id, { matchedPhoneIds, selectableFor: 'reprint' })
		)
	};
}

async function householdFromRegistration(
	shelterCode: string,
	registration: UnassignedRegistration | null
): Promise<KioskLookupOutcome> {
	const dbName = shelterDbName(shelterCode);
	const primaryId =
		registration?.members.find((member) => member.matched && isComingToShelter(member, shelterCode))
			?.reserved_evacuee_id ??
		registration?.members.find((member) => isComingToShelter(member, shelterCode))
			?.reserved_evacuee_id;
	if (!registration || !primaryId) return { kind: 'not_found', can_register: false };

	// Claimed members are read from Couch in parallel; queue order is kept.
	const members = await Promise.all(
		registration.members
			.filter((member) => isComingToShelter(member, shelterCode))
			.map(async (member): Promise<KioskEvacueeSummary> => {
				const couchDoc =
					member.status === 'claimed'
						? await getById(dbName, member.reserved_evacuee_id).catch(asLookupUnavailable)
						: null;
				if (couchDoc) return toSummary(couchDoc, primaryId);
				// Open, or claimed here but never born in Couch (orphan claim): check-in repairs it.
				return {
					evacuee_id: member.reserved_evacuee_id,
					first_name: member.first_name,
					last_name: maskLastName(member.last_name),
					gender: member.gender,
					age: member.age,
					status: 'pre_registered',
					is_primary: member.reserved_evacuee_id === primaryId,
					selectable: true
				};
			})
	);
	return {
		kind: 'household',
		name_masked: true,
		shelter_code: shelterCode,
		primary_evacuee_id: primaryId,
		members
	};
}

/** Open members, and members already claimed into this shelter, can still be checked in here. */
function isComingToShelter(member: UnassignedRegistrationMember, shelterCode: string): boolean {
	return (
		member.status === 'open' ||
		(member.status === 'claimed' && member.claimed_shelter_code === shelterCode)
	);
}

/** Any CouchDB failure during lookup is a 503, whichever source or step hit it. */
function asLookupUnavailable(error: unknown): never {
	if (error instanceof KioskInputError || error instanceof KioskLookupUnavailableError) throw error;
	throw new KioskLookupUnavailableError();
}

type CheckOutMovement = { created_by?: string; reason?: string; occurred_at?: string };

/**
 * The newest check-out of a person already out of this shelter. The stay's `since` is the date;
 * the channel comes from the latest `check_out` movement and is null when it cannot be read
 * (a missing movement must never turn a known check-out into "not found").
 */
async function findCheckedOutNotice(
	dbName: string,
	checkedOut: EvacueeDoc
): Promise<Extract<KioskLookupOutcome, { kind: 'checked_out' }>> {
	const found = await adminFetch<{ docs?: CheckOutMovement[] }>(`/${dbName}/_find`, {
		method: 'POST',
		body: JSON.stringify({
			selector: { type: 'movement', evacuee_id: checkedOut._id, action: 'check_out' },
			limit: 100
		})
	}).catch(() => ({ docs: [] as CheckOutMovement[] }));
	let latest: CheckOutMovement | null = null;
	for (const movement of found.docs ?? []) {
		if (!latest || (movement.occurred_at ?? '') > (latest.occurred_at ?? '')) latest = movement;
	}
	return {
		kind: 'checked_out',
		checked_out_at: latest?.occurred_at ?? checkedOut.current_stay?.since ?? '',
		channel: latest ? checkoutChannelOf(latest) : null
	};
}

/** Resolve a pre-registration or prior check-in only within the authenticated scanner's shelter. */
export async function lookupPreRegisteredEvacuee(
	shelterCode: string,
	input: KioskResolvedGateInput
): Promise<KioskLookupOutcome> {
	if (input.source === 'phone') {
		return lookupByPhone(shelterCode, input.phone, input.primary_evacuee_id).catch(
			asLookupUnavailable
		);
	}

	const dbName = shelterDbName(shelterCode);
	let candidates: EvacueeDoc[];
	if (input.source === 'qr' && bareUlidPattern.test(input.token)) {
		// An unassigned-registration ticket: its QR is the registration id, not an evacuee doc id.
		const registration = await findUnassignedRegistration({ registration_id: input.token }).catch(
			asLookupUnavailable
		);
		return householdFromRegistration(shelterCode, registration);
	}
	if (input.source === 'qr') {
		const parsedQr = parsePersonQr(input.token);
		if (!parsedQr) return { kind: 'qr_invalid' };
		const docId = parsedQr.evacuee_id;
		const doc = await getById(dbName, docId).catch(asLookupUnavailable);
		candidates = doc ? [doc] : [];
		if (doc) {
			// FR-EQR-27/28: compare the scanned hash6 with the stored prints; never hash here.
			const prints = await getEvacueeQrPrints(shelterCode, docId).catch(asLookupUnavailable);
			const verdict = evaluatePersonQr(parsedQr.hash6, prints);
			if (verdict.status === 'expired') {
				return {
					kind: 'qr_expired',
					issued_at: verdict.issued_at,
					current_printed_at: verdict.current_printed_at
				};
			}
			if (verdict.status === 'invalid') return { kind: 'qr_invalid' };
		} else if (parsedQr.hash6 !== null) {
			// A hashed QR with no such evacuee has no log either: row 5.
			return { kind: 'qr_invalid' };
		}
	} else {
		let result: { docs?: unknown[] };
		try {
			result = await adminFetch<{ docs?: unknown[] }>(`/${dbName}/_find`, {
				method: 'POST',
				body: JSON.stringify({
					selector: {
						type: 'evacuee',
						'person_id.number': input.citizen_id,
						shelter_code: shelterCode
					},
					limit: 101
				})
			});
		} catch {
			throw new KioskLookupUnavailableError();
		}
		candidates = (result.docs ?? []).filter(isEvacueeDoc);
	}

	if (candidates.some((doc) => doc.current_stay?.status === 'kiosk_registered')) {
		return { kind: 'kiosk_registered' };
	}
	// Nobody with this verified citizen id (chip or ThaiD) yet: a walk-in may register them.
	if (candidates.length === 0) {
		if (input.source === 'smart-card' || input.source === 'thaid') {
			// FR-KUC-01: the citizen may be waiting in the central queue before a walk-in is offered.
			// FR-KUC-19: an unreachable queue must not block a walk-in, so fail open (no PII logged).
			const registration = await findUnassignedRegistration({
				citizen_id: input.citizen_id
			}).catch((error: unknown) => {
				if (!(error instanceof KioskUnassignedUnavailableError)) throw error;
				console.warn('[Kiosk Lookup] Unassigned queue unavailable; treating as not found');
				return null;
			});
			if (registration) return householdFromRegistration(shelterCode, registration);
		}
		return {
			kind: 'not_found',
			can_register: input.source === 'smart-card' || input.source === 'thaid'
		};
	}

	const eligible = candidates.filter(
		(doc) => doc.shelter_code === shelterCode && isListedHouseholdMember(doc)
	);
	if (eligible.length === 0) {
		const checkedOut = candidates
			.filter(
				(doc) => doc.shelter_code === shelterCode && doc.current_stay?.status === 'checked_out'
			)
			.sort((a, b) => (b.current_stay?.since ?? '').localeCompare(a.current_stay?.since ?? ''))[0];
		if (checkedOut) return findCheckedOutNotice(dbName, checkedOut);
	}
	if (eligible.length !== 1) return { kind: 'not_found', can_register: false };

	const primary = eligible[0];
	const members = await expandHousehold(dbName, primary, shelterCode).catch(asLookupUnavailable);
	return {
		kind: 'household',
		name_masked: true,
		shelter_code: shelterCode,
		primary_evacuee_id: primary._id,
		members: members.map((member) => toSummary(member, primary._id))
	};
}

/** The first selected member already in Couch under the queue registration's household. */
async function findStandInPrimary(
	dbName: string,
	householdId: string,
	evacueeIds: string[]
): Promise<EvacueeDoc | null> {
	for (const evacueeId of evacueeIds) {
		const member = await getById(dbName, evacueeId);
		if (member?.household_id === householdId) return member;
	}
	return null;
}

function isEligiblePrimary(primary: EvacueeDoc, shelterCode: string): boolean {
	return primary.shelter_code === shelterCode && isListedHouseholdMember(primary);
}

function notEligible(evacueeIds: string[]): KioskCheckInMemberResult[] {
	return evacueeIds.map((evacueeId) => ({ evacuee_id: evacueeId, status: 'not_eligible' }));
}

/**
 * Issue a fresh Person QR for one member (CR-233 FR-EQR-22/23). Failure never undoes the check-in:
 * the item just carries `qr_issue_failed` and no `qr_payload`.
 */
async function issueMemberQr(
	shelterCode: string,
	evacueeId: string,
	deviceId: string | undefined,
	doc: Parameters<typeof toLabelIdentity>[0]
): Promise<
	| { qr_payload: string; label: KioskLabelIdentity }
	| { qr_issue_failed: true; label: KioskLabelIdentity }
> {
	const identity = toLabelIdentity(doc);
	try {
		const issued = await issueEvacueeQr({
			shelter_code: shelterCode,
			evacuee_id: evacueeId,
			source: 'kiosk_checkin',
			printed_by: `kiosk:${deviceId ?? 'unknown'}`
		});
		return { qr_payload: issued.qr_payload, label: { ...identity, marker: issued.marker } };
	} catch {
		return { qr_issue_failed: true, label: identity };
	}
}

/** Report in selected household members independently; only committed writes get a QR token. */
export async function checkInSelectedMembers(
	shelterCode: string,
	primaryEvacueeId: string,
	evacueeIds: string[],
	options: {
		requiredPrimaryCitizenId?: string;
		/**
		 * Authenticated scanner device (never from a request body): queue members missing from
		 * Couch are claimed into this shelter first, and it turns on the station_log write.
		 */
		deviceId?: string;
		/** Citizen the queue must contain (smart-card chip); a thaid check-in uses its own. */
		claimPersonId?: string;
		/** The visitor's lookup time from the kiosk — the Station 1 `start` (clamped server-side). */
		lookupAt?: string;
	} = {}
): Promise<KioskCheckInMemberResult[]> {
	const dbName = shelterDbName(shelterCode);
	const normalizedPrimaryId = `evacuee:${primaryEvacueeId.slice('evacuee:'.length).toUpperCase()}`;
	const normalizedEvacueeIds = evacueeIds.map(
		(id) => `evacuee:${id.slice('evacuee:'.length).toUpperCase()}`
	);
	const existingPrimary = await getById(dbName, normalizedPrimaryId);
	// Check a primary already in Couch before claiming, so a rejected check-in births nobody.
	if (existingPrimary) {
		if (
			options.requiredPrimaryCitizenId !== undefined &&
			existingPrimary.person_id?.number !== options.requiredPrimaryCitizenId
		) {
			throw new KioskThaidIdentityMismatchError();
		}
		if (!isEligiblePrimary(existingPrimary, shelterCode)) {
			return notEligible(normalizedEvacueeIds);
		}
	}
	if (options.deviceId) {
		try {
			await claimUnassignedMembers(shelterCode, options.deviceId, normalizedEvacueeIds, {
				requiredPersonId: options.claimPersonId ?? options.requiredPrimaryCitizenId
			});
		} catch (error) {
			if (
				error instanceof KioskUnassignedPersonMismatchError &&
				options.requiredPrimaryCitizenId !== undefined
			) {
				throw new KioskThaidIdentityMismatchError();
			}
			throw error;
		}
	}
	let primary = existingPrimary ?? (await getById(dbName, normalizedPrimaryId));
	// FR-KUC-07a: an unselected primary stays open in the queue; a selected member stands in.
	const standIn =
		!primary &&
		options.deviceId !== undefined &&
		!normalizedEvacueeIds.includes(normalizedPrimaryId);
	if (standIn) {
		const householdId = await findQueuePrimaryHouseholdId(
			normalizedPrimaryId,
			options.requiredPrimaryCitizenId
		);
		if (householdId === null && options.requiredPrimaryCitizenId !== undefined) {
			throw new KioskThaidIdentityMismatchError();
		}
		primary =
			householdId === null
				? null
				: await findStandInPrimary(
						dbName,
						await followMergedHousehold(dbName, householdId),
						normalizedEvacueeIds
					);
	} else if (
		options.requiredPrimaryCitizenId !== undefined &&
		primary?.person_id?.number !== options.requiredPrimaryCitizenId
	) {
		throw new KioskThaidIdentityMismatchError();
	}
	if (!primary || !isEligiblePrimary(primary, shelterCode)) {
		return notEligible(normalizedEvacueeIds);
	}

	const uniqueIds = [...new Set(normalizedEvacueeIds)];
	const results: KioskCheckInMemberResult[] = [];
	for (const evacueeId of uniqueIds) {
		let member: EvacueeDoc | null;
		try {
			member = await getById(dbName, evacueeId);
		} catch {
			results.push({ evacuee_id: evacueeId, status: 'failed' });
			continue;
		}
		if (!member || member.shelter_code !== shelterCode) {
			results.push({ evacuee_id: evacueeId, status: 'not_found' });
			continue;
		}
		const belongsToHousehold =
			member._id === primary._id ||
			(Boolean(primary.household_id) && member.household_id === primary.household_id);
		if (!belongsToHousehold || !isListedHouseholdMember(member)) {
			results.push({ evacuee_id: evacueeId, status: 'not_eligible' });
			continue;
		}
		if (member.current_stay?.status !== 'pre_registered') {
			const stayStatus = member.current_stay?.status ?? 'unknown';
			results.push({
				evacuee_id: evacueeId,
				status: isAlreadyCheckedInStatus(stayStatus) ? 'already_checked_in' : 'not_eligible',
				stay_status: stayStatus,
				...(stayStatus === 'arriving'
					? await issueMemberQr(shelterCode, evacueeId, options.deviceId, member)
					: {})
			});
			continue;
		}

		const timestamp = now();
		try {
			await adminFetch(`/${dbName}/${encodeURIComponent(member._id)}`, {
				method: 'PUT',
				body: JSON.stringify({
					...member,
					current_stay: {
						...member.current_stay,
						status: 'arriving',
						zone: null,
						since: timestamp
					},
					updated_at: timestamp
				})
			});
			results.push({
				evacuee_id: evacueeId,
				status: 'checked_in',
				stay_status: 'arriving',
				...(await issueMemberQr(shelterCode, evacueeId, options.deviceId, member))
			});
		} catch {
			const latest = await getById(dbName, member._id).catch(() => null);
			if (latest && latest.current_stay?.status !== 'pre_registered') {
				const stayStatus = latest.current_stay?.status ?? 'unknown';
				results.push({
					evacuee_id: evacueeId,
					status: 'already_checked_in',
					stay_status: stayStatus,
					...(stayStatus === 'arriving'
						? await issueMemberQr(shelterCode, evacueeId, options.deviceId, latest)
						: {})
				});
			} else {
				results.push({ evacuee_id: evacueeId, status: 'failed' });
			}
		}
	}
	if (primary.household_id && results.some((result) => result.status === 'checked_in')) {
		await refreshHouseholdStatus(dbName, primary.household_id, shelterCode);
	}
	// CR-192: Station 1 start + complete for the members this request actually reported in.
	if (options.deviceId) {
		await writeKioskStationLogs(
			shelterCode,
			options.deviceId,
			results.filter((result) => result.status === 'checked_in').map((result) => result.evacuee_id),
			options.lookupAt
		);
	}
	return results;
}

/**
 * Keep the legacy household status projection aligned with the member stay records.
 * `checkoutDestination` (kiosk self-checkout, #1401) is written only when the household
 * derives to `checked_out` and has no destination yet (R-29-8); an existing one is kept.
 */
export async function refreshHouseholdStatus(
	dbName: string,
	householdId: string,
	shelterCode: string,
	checkoutDestination?: CheckoutDestination
): Promise<void> {
	try {
		const [household, memberResult] = await Promise.all([
			adminFetch<{
				_id: string;
				_rev: string;
				type: string;
				status?: string;
				checkout_destination?: CheckoutDestination | null;
				[key: string]: unknown;
			}>(`/${dbName}/${encodeURIComponent(householdId)}`),
			adminFetch<{ docs?: unknown[] }>(`/${dbName}/_find`, {
				method: 'POST',
				body: JSON.stringify({
					selector: { type: 'evacuee', household_id: householdId, shelter_code: shelterCode },
					limit: 100
				})
			})
		]);
		// `merged` is final: a person still linked to it must not reopen it (CR-112 A1-4).
		if (household.type !== 'household' || household.status === 'merged') return;
		const statuses = (memberResult.docs ?? [])
			.filter(isEvacueeDoc)
			.map((doc) => stayStatusSchema.safeParse(doc.current_stay?.status))
			.filter((parsed) => parsed.success)
			.map((parsed) => parsed.data);
		const status = deriveHouseholdStatus(statuses);
		const destination =
			status === 'checked_out' && checkoutDestination && !household.checkout_destination
				? checkoutDestination
				: undefined;
		if (destination) assertCheckoutDestination(destination);
		if (status === household.status && !destination) return;
		await adminFetch(`/${dbName}/${encodeURIComponent(householdId)}`, {
			method: 'PUT',
			body: JSON.stringify({
				...household,
				status,
				...(destination ? { checkout_destination: destination } : {}),
				updated_at: now()
			})
		});
	} catch (err) {
		// The evacuee write is authoritative; a later read can repair this derived projection.
		console.warn('[Kiosk Check-in] Household status refresh failed', err);
	}
}

export type KioskCheckInPhotoOutcome =
	'saved' | 'has_photo' | 'not_owner' | 'not_checked_in' | 'invalid_photo' | 'failed';

/**
 * Keep the face-matched chip photo as the card owner's profile photo after a check-in.
 * Best effort: never throws, never replaces an existing photo, only when this request checked
 * the owner in, and only touches the one evacuee whose `person_id.number` is the card's citizen
 * id (not the household).
 */
export async function saveKioskCheckInCardPhoto(
	shelterCode: string,
	deviceId: string,
	input: {
		primaryEvacueeId: string;
		citizenId: string;
		photo: KioskPhotoPayload;
		results: readonly KioskCheckInMemberResult[];
	}
): Promise<KioskCheckInPhotoOutcome> {
	const dbName = shelterDbName(shelterCode);
	const ownerId = `evacuee:${input.primaryEvacueeId.slice('evacuee:'.length).toUpperCase()}`;
	const ownerResult = input.results.find((result) => result.evacuee_id === ownerId);
	// Only on the check-in it came with: a re-scan of someone already checked in attaches nothing.
	if (ownerResult?.status !== 'checked_in') return 'not_checked_in';

	let image: KioskCardImageRef | null = null;
	try {
		const owner = await getById(dbName, ownerId);
		if (
			!owner ||
			owner.shelter_code !== shelterCode ||
			owner.person_id?.number !== input.citizenId
		) {
			return 'not_owner';
		}
		if (owner.photo) return 'has_photo';

		image = await putKioskCardImage(dbName, shelterCode, deviceId, input.photo);
		await adminFetch(`/${dbName}/${encodeURIComponent(owner._id)}`, {
			method: 'PUT',
			body: JSON.stringify({ ...owner, photo: image.id, updated_at: now() })
		});
		return 'saved';
	} catch (error) {
		if (image) await deleteKioskCardImage(dbName, image).catch(() => {});
		if (error instanceof KioskPhotoValidationError) {
			console.warn('[Kiosk Check-in] Card photo rejected; check-in kept without photo');
			return 'invalid_photo';
		}
		// Log only the status: the error may echo request context and must never carry image data.
		console.warn('[Kiosk Check-in] Card photo save failed; check-in kept without photo', {
			status: responseStatus(error)
		});
		return 'failed';
	}
}
