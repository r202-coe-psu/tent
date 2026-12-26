import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryRepository } from '$lib/db/in-memory-repository';

const couch = vi.hoisted(() => ({ findDocsPage: vi.fn(), bulkDocsDetailed: vi.fn() }));
vi.mock('$lib/db/couch-db', () => couch);

import { countMissingReviews, topUpSkillReviews } from './skill-review-top-up.remote';

const MEDICAL = [{ code: 'medical', aliases: ['medical', 'การแพทย์'] }];
type Doc = {
	_id: string;
	_rev?: string;
	skills: string[];
	skill_verifications: Record<string, unknown>;
	first_name?: string;
};
let repo = createInMemoryRepository();
const all = () => repo.find<Doc>({ selector: { type: 'volunteer' } });
const seed = (id: string, skills: string[], skill_verifications = {}) =>
	repo.put({
		_id: `volunteer:${id}`,
		type: 'volunteer',
		created_at: '2026-12-01',
		first_name: 'สมชาย',
		skills,
		skill_verifications
	});
/** Like CouchDB: a stale `_rev` is refused per document. */
async function write(docs: Doc[]) {
	return Promise.all(
		docs.map(async (doc) => {
			const stored = await repo.get<Doc>(doc._id);
			if (stored?._rev !== doc._rev)
				return { id: doc._id, ok: false, status: 409, error: 'conflict', reason: '' };
			return { id: doc._id, ok: true, rev: (await repo.put(doc))._rev };
		})
	);
}

beforeEach(async () => {
	repo = createInMemoryRepository();
	vi.clearAllMocks();
	// A snapshot, as over HTTP; the bookmark continues after the last id served.
	couch.findDocsPage.mockImplementation(async (_db, query) => {
		const { docs } = await repo.findPage<Doc>({ ...query, bookmark: undefined, limit: 10_000 });
		const rest = docs.filter((doc) => doc._id > (query.bookmark ?? '')).slice(0, query.limit);
		return { docs: structuredClone(rest), bookmark: rest.at(-1)?._id ?? query.bookmark ?? null };
	});
	couch.bulkDocsDetailed.mockImplementation((_db, docs) => write(docs));
	for (let n = 0; n < 120; n++) await seed(`m${String(n).padStart(3, '0')}`, ['medical']);
	await seed('label', ['การแพทย์']);
	await seed('done', ['medical'], { medical: { status: 'verified' } });
	await seed('alias-done', ['การแพทย์'], { medical: { status: 'verified' } });
	await seed('other', ['cooking']);
});

describe('topUpSkillReviews', () => {
	it('fills every missing entry, at most 50 documents at a time, and only once', async () => {
		expect(await countMissingReviews('shelter_sh001', MEDICAL)).toBe(121);
		const filled = vi.fn();

		expect(await topUpSkillReviews('shelter_sh001', MEDICAL, filled)).toBe(0);

		expect(filled.mock.calls.flat().reduce((a, b) => a + b, 0)).toBe(121);
		for (const [, docs] of couch.bulkDocsDetailed.mock.calls) {
			expect(docs.length).toBeLessThanOrEqual(50);
		}
		const byId = new Map((await all()).map((doc) => [doc._id, doc.skill_verifications]));
		expect(byId.get('volunteer:m000')).toEqual({ medical: { status: 'pending' } });
		expect(byId.get('volunteer:label')).toEqual({ การแพทย์: { status: 'pending' } });
		expect(byId.get('volunteer:done')).toEqual({ medical: { status: 'verified' } });
		expect(byId.get('volunteer:alias-done')).toEqual({ medical: { status: 'verified' } });
		expect(byId.get('volunteer:other')).toEqual({});
		expect(await countMissingReviews('shelter_sh001', MEDICAL)).toBe(0);
	});

	it('ends in the same state when it broke half-way and is run again', async () => {
		couch.bulkDocsDetailed
			.mockImplementationOnce((_db, docs) => write(docs))
			.mockRejectedValueOnce(new Error('เน็ตหลุด'));
		const filled = vi.fn();
		// The first batch of 50 also held `alias-done`, which needs nothing: 49 written.
		await expect(topUpSkillReviews('shelter_sh001', MEDICAL, filled)).rejects.toThrow('เน็ตหลุด');
		expect(await countMissingReviews('shelter_sh001', MEDICAL)).toBe(72);

		expect(await topUpSkillReviews('shelter_sh001', MEDICAL, filled)).toBe(0);
		expect(await countMissingReviews('shelter_sh001', MEDICAL)).toBe(0);
	});

	it('reads a document changed meanwhile again instead of overwriting it', async () => {
		couch.bulkDocsDetailed.mockImplementationOnce(async (_db, docs) => {
			const stored = (await repo.get<Doc>('volunteer:m000'))!;
			await repo.put({ ...stored, first_name: 'แก้พร้อมกัน' });
			return write(docs);
		});

		expect(await topUpSkillReviews('shelter_sh001', MEDICAL, vi.fn())).toBe(0);
		expect(await repo.get<Doc>('volunteer:m000')).toMatchObject({
			first_name: 'แก้พร้อมกัน',
			skill_verifications: { medical: { status: 'pending' } }
		});
	});

	it('reports the documents it could not write', async () => {
		couch.bulkDocsDetailed.mockImplementation(async (_db, docs: Doc[]) =>
			docs.map((doc) => ({ id: doc._id, ok: false, status: 403, error: 'forbidden', reason: '' }))
		);
		expect(await topUpSkillReviews('shelter_sh001', MEDICAL, vi.fn())).toBe(121);
	});

	it('asks for nothing when no skill is controlled', async () => {
		expect(await countMissingReviews('shelter_sh001', [])).toBe(0);
		expect(await topUpSkillReviews('shelter_sh001', [], vi.fn())).toBe(0);
		expect(couch.findDocsPage).not.toHaveBeenCalled();
	});
});
