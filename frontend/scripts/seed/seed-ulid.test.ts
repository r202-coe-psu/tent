import { describe, expect, it } from 'vitest';
import { isUlid, ulid } from '$lib/db/ulid';
import { EVACUEE_ID, parsePersonQr } from '$lib/utils/evacuee-qr';
import {
	isSeedEvacueeId,
	SEED_ULID_MAX_INDEX,
	seedEvacueeId,
	seedEvacueeIdRange,
	seedEvacueeUlid
} from './seed-ulid';

describe('seedEvacueeId (#1678)', () => {
	it('is an evacuee:{ULID} id the QR issue route and Person QR parser accept', () => {
		for (const index of [0, 1, 29, 1234, SEED_ULID_MAX_INDEX]) {
			const id = seedEvacueeId('staging', 'SH001', index);
			expect(isUlid(id.slice('evacuee:'.length))).toBe(true);
			expect(EVACUEE_ID.test(id)).toBe(true);
			expect(parsePersonQr(`${id}@a1b2c3`)).toEqual({ evacuee_id: id, hash6: 'a1b2c3' });
		}
	});

	it('gives the same id for the same person on every run', () => {
		expect(seedEvacueeId('bulk', 'SH001', 42)).toBe(seedEvacueeId('bulk', 'SH001', 42));
		expect(seedEvacueeId('bulk', 'sh001', 42)).toBe(seedEvacueeId('bulk', 'SH001', 42));
	});

	it('never collides across people, shelters or seed kinds', () => {
		const ids = new Set<string>();
		for (const kind of ['staging', 'bulk'] as const) {
			for (const shelter of ['SH001', 'SH002', 'SH003']) {
				for (let i = 0; i < 2000; i++) ids.add(seedEvacueeId(kind, shelter, i));
			}
		}
		expect(ids.size).toBe(2 * 3 * 2000);
	});

	it('sorts by person index within a kind', () => {
		const a = seedEvacueeUlid('staging', 'SH001', 9);
		const b = seedEvacueeUlid('staging', 'SH001', 10);
		expect(a < b).toBe(true);
	});

	it('rejects an index outside 0..max', () => {
		expect(() => seedEvacueeId('staging', 'SH001', -1)).toThrow();
		expect(() => seedEvacueeId('staging', 'SH001', 1.5)).toThrow();
		expect(() => seedEvacueeId('bulk', 'SH001', SEED_ULID_MAX_INDEX + 1)).toThrow();
	});
});

describe('seedEvacueeIdRange (#1678)', () => {
	it('holds every seed id of its kind, first to last', () => {
		const { startkey, endkey } = seedEvacueeIdRange('bulk');
		for (const index of [0, 500, SEED_ULID_MAX_INDEX]) {
			const id = seedEvacueeId('bulk', 'SH004', index);
			expect(id >= startkey && id <= endkey).toBe(true);
			expect(isSeedEvacueeId(id, 'bulk')).toBe(true);
		}
	});

	it('keeps the kinds apart so unseeding bulk never touches staging', () => {
		const staging = seedEvacueeId('staging', 'SH001', SEED_ULID_MAX_INDEX);
		const bulk = seedEvacueeId('bulk', 'SH001', 0);
		expect(isSeedEvacueeId(staging, 'bulk')).toBe(false);
		expect(isSeedEvacueeId(bulk, 'staging')).toBe(false);
		expect(seedEvacueeIdRange('staging').endkey < seedEvacueeIdRange('bulk').startkey).toBe(true);
	});

	it('excludes evacuees registered through the app (ULIDs minted now)', () => {
		const registered = `evacuee:${ulid()}`;
		expect(isSeedEvacueeId(registered, 'staging')).toBe(false);
		expect(isSeedEvacueeId(registered, 'bulk')).toBe(false);
	});

	it('excludes the old prefixed seed ids', () => {
		expect(isSeedEvacueeId('evacuee:seed-st:sh001:0029', 'staging')).toBe(false);
		expect(isSeedEvacueeId('evacuee:seed-bulk:sh001:000000', 'bulk')).toBe(false);
	});
});
