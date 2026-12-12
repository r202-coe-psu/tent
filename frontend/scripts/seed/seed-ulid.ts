/**
 * Deterministic `evacuee:{ULID}` ids for seed data (#1678).
 *
 * Seed evacuees need real ULID ids: Person QR issuing (`EVACUEE_ID`) and the server search's scan
 * path only accept `evacuee:{ULID}`. They also need to stay findable so unseed can remove them
 * without touching people registered through the app, and re-running a seed must give the same
 * ids (idempotent writes, resumable chunks).
 *
 * So each seed kind owns a reserved time window in 2000-01 (real ULIDs carry the time they were
 * minted, years later): the time part is `base + index` ms, so ids of one kind sort together and
 * one `_all_docs` key range finds them all. The random part is derived from the kind, shelter
 * code and index, so the same person always gets the same id and shelters never collide.
 * No I/O; Node only (`node:crypto`).
 */
import { createHash } from 'node:crypto';

export type SeedIdKind = 'staging' | 'bulk';

/** Highest person index a kind can hold (bulk ids used to be padded to 6 digits). */
export const SEED_ULID_MAX_INDEX = 999_999;

/** Start of each kind's reserved window; windows are a day apart, each spans < 17 minutes. */
const KIND_BASE_MS: Record<SeedIdKind, number> = {
	staging: Date.UTC(2000, 0, 1),
	bulk: Date.UTC(2000, 0, 2)
};

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32 (no I, L, O, U)
const TIME_LEN = 10;
const RANDOM_LEN = 16;

function encodeTime(time: number): string {
	let out = '';
	for (let i = 0; i < TIME_LEN; i++) {
		out = ENCODING[time % 32] + out;
		time = Math.floor(time / 32);
	}
	return out;
}

/** 16 base32 chars (80 bits) taken from SHA-1 of the person's seed identity. */
function deterministicRandom(kind: SeedIdKind, shelterCode: string, index: number): string {
	const digest = createHash('sha1')
		.update(`${kind}:${shelterCode.toUpperCase()}:${index}`, 'utf8')
		.digest();
	let out = '';
	for (let i = 0; i < RANDOM_LEN; i++) {
		// Read 5 bits starting at bit i*5.
		const bit = i * 5;
		const byte = bit >> 3;
		const word = (digest[byte] << 8) | digest[byte + 1];
		out += ENCODING[(word >> (11 - (bit & 7))) & 31];
	}
	return out;
}

function assertIndex(index: number): void {
	if (!Number.isInteger(index) || index < 0 || index > SEED_ULID_MAX_INDEX) {
		throw new Error(`seed person index must be an integer 0..${SEED_ULID_MAX_INDEX}, got ${index}`);
	}
}

/** The 26-char ULID of seed person `index` of `kind` in `shelterCode`; same input, same id. */
export function seedEvacueeUlid(kind: SeedIdKind, shelterCode: string, index: number): string {
	assertIndex(index);
	return encodeTime(KIND_BASE_MS[kind] + index) + deterministicRandom(kind, shelterCode, index);
}

/** `evacuee:{ULID}` doc id of seed person `index` of `kind` in `shelterCode`. */
export function seedEvacueeId(kind: SeedIdKind, shelterCode: string, index: number): string {
	return `evacuee:${seedEvacueeUlid(kind, shelterCode, index)}`;
}

/**
 * Inclusive `_all_docs` key range holding every seed evacuee of `kind` (and nothing else a seed
 * or the app writes): pass both as JSON-encoded `startkey` / `endkey`.
 */
export function seedEvacueeIdRange(kind: SeedIdKind): { startkey: string; endkey: string } {
	const base = KIND_BASE_MS[kind];
	return {
		startkey: `evacuee:${encodeTime(base)}${'0'.repeat(RANDOM_LEN)}`,
		endkey: `evacuee:${encodeTime(base + SEED_ULID_MAX_INDEX)}${'Z'.repeat(RANDOM_LEN)}`
	};
}

/** True when `id` falls in the reserved range of `kind`. */
export function isSeedEvacueeId(id: string, kind: SeedIdKind): boolean {
	const { startkey, endkey } = seedEvacueeIdRange(kind);
	return id.length === startkey.length && id >= startkey && id <= endkey;
}
