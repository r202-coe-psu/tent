import { describe, expect, it } from 'vitest';
import { ConflictError } from '$lib/utils/errors';
import { makeDoc, type BaseDoc } from './model';
import type { FindPageResult, Repository } from './repository';
import { ulid } from './ulid';

/**
 * What every {@link Repository} must do, whatever stands behind it.
 *
 * Feature adapters are written against these behaviours, so a replacement for direct CouchDB
 * access is seamless only when it passes the same list. Cases touch nothing but `Repository`,
 * mint their own ids, and mark their documents with `batch`, so they can share a database.
 */
interface Note extends BaseDoc {
	batch: string;
	text: string;
	rank: number;
	tags?: { colour?: string | null };
}

const ctx = { shelterCode: 'SH001', createdBy: 'shelter_manager' };

/** Types `_design/access` accepts with nothing but the envelope. */
type NoteType = 'daily_calc' | 'meal_session' | 'job' | 'job_application';

function note(batch: string, fields: Partial<Note> = {}, type: NoteType = 'daily_calc'): Note {
	return makeDoc(type, 1, { batch, text: 'hello', rank: 0, ...fields }, ctx) as Note;
}

const inBatch =
	(batch: string) =>
	(d: unknown): d is Note =>
		(d as Note | null)?.batch === batch;

const ids = (docs: readonly { _id: string }[]) => docs.map((d) => d._id).sort();

type Case = (repo: Repository, batch: string) => Promise<void>;

const CASES: Record<string, Case> = {
	'returns the saved document with a _rev, and reads back the same document': async (repo, b) => {
		const doc = note(b, { text: 'ผู้พักพิง “ก–ฮ” 🏕️', tags: { colour: null } });
		const saved = await repo.put(doc);
		expect(saved).toMatchObject(doc);
		expect(saved._rev).toEqual(expect.any(String));
		expect(await repo.get(doc._id)).toMatchObject({ ...doc, _rev: saved._rev });
	},

	'reads a missing document as null': async (repo, b) => {
		expect(await repo.get(note(b)._id)).toBeNull();
	},

	'replaces the document when the current _rev is sent': async (repo, b) => {
		const first = await repo.put(note(b, { tags: { colour: 'red' } }));
		const edited: Note = { ...first, text: 'edited' };
		delete edited.tags;
		const second = await repo.put(edited);
		expect(second._rev).not.toBe(first._rev);
		const stored = await repo.get<Note>(first._id);
		expect(stored).toMatchObject({ text: 'edited', _rev: second._rev });
		expect(stored).not.toHaveProperty('tags');
	},

	'refuses a stale _rev with ConflictError and keeps the winner': async (repo, b) => {
		const first = await repo.put(note(b));
		await repo.put({ ...first, text: 'winner' });
		await expect(repo.put({ ...first, text: 'late' })).rejects.toBeInstanceOf(ConflictError);
		expect(await repo.get<Note>(first._id)).toMatchObject({ text: 'winner' });
	},

	'lets exactly one of several writers of the same _rev through': async (repo, b) => {
		const first = await repo.put(note(b));
		const outcomes = await Promise.allSettled(
			[1, 2, 3, 4, 5].map((rank) => repo.put({ ...first, rank }))
		);
		const won = outcomes.filter((o) => o.status === 'fulfilled');
		expect(won).toHaveLength(1);
		expect(await repo.get<Note>(first._id)).toMatchObject({ rank: won[0].value.rank });
	},

	'answers a repeated create with the stored document instead of overwriting it': async (
		repo,
		b
	) => {
		const doc = note(b, { text: 'original' });
		const saved = await repo.put(doc);
		await repo.put({ ...saved, text: 'edited since' });
		const again = await repo.put({ ...doc, text: 'resent' });
		expect(again.text).toBe('edited since');
		expect(await repo.get<Note>(doc._id)).toMatchObject({ text: 'edited since' });
	},

	'removes a document from every way of reading it': async (repo, b) => {
		const saved = await repo.put(note(b));
		await repo.remove(saved);
		expect(await repo.get(saved._id)).toBeNull();
		expect(await repo.allByType('daily_calc', inBatch(b))).toEqual([]);
		expect(await repo.find({ selector: { type: 'daily_calc', batch: b } })).toEqual([]);
	},

	'removes the latest revision when no _rev is given, and ignores a missing one': async (
		repo,
		b
	) => {
		const saved = await repo.put(note(b));
		await repo.remove({ _id: saved._id });
		expect(await repo.get(saved._id)).toBeNull();
		await expect(repo.remove({ _id: saved._id })).resolves.toBeUndefined();
	},

	'refuses to remove a stale revision': async (repo, b) => {
		const first = await repo.put(note(b));
		await repo.put({ ...first, text: 'edited' });
		await expect(repo.remove(first)).rejects.toBeInstanceOf(ConflictError);
		expect(await repo.get<Note>(first._id)).toMatchObject({ text: 'edited' });
	},

	'lets a removed id be created again': async (repo, b) => {
		const doc = note(b);
		await repo.remove(await repo.put(doc));
		await repo.put({ ...doc, text: 'back' });
		expect(await repo.get<Note>(doc._id)).toMatchObject({ text: 'back' });
	},

	'lists one type in _id order': async (repo, b) => {
		const docs = ['C', 'A', 'B'].map((n) => ({ ...note(b), _id: `daily_calc:${b}${n}` }));
		for (const doc of docs) await repo.put(doc);
		const listed = await repo.allByType('daily_calc', inBatch(b));
		expect(listed.map((d) => d._id)).toEqual(['A', 'B', 'C'].map((n) => `daily_calc:${b}${n}`));
	},

	'does not list a type whose name only starts the same': async (repo, b) => {
		const job = note(b, {}, 'job');
		await repo.bulkDocs([job, note(b, {}, 'job_application')]);
		expect(ids(await repo.allByType('job', inBatch(b)))).toEqual([job._id]);
	},

	'leaves out documents the guard refuses': async (repo, b) => {
		await repo.bulkDocs([note(b, { rank: 1 }), note(b, { rank: 2 })]);
		const guard = (d: unknown): d is Note => inBatch(b)(d) && d.rank === 2;
		expect((await repo.allByType('daily_calc', guard)).map((d) => d.rank)).toEqual([2]);
	},

	'pages a type in both directions and clamps a page past the end': async (repo, b) => {
		// Totals cover the whole type, so they are compared with what was there before.
		const page = (n: number, options?: { descending?: boolean }) =>
			repo.pageByType('meal_session', inBatch(b), n, 2, options);
		const before = (await page(1)).total;
		const docs = Array.from({ length: 5 }, (_, rank) => note(b, { rank }, 'meal_session'));
		await repo.bulkDocs(docs);
		const newestFirst = ids(docs).reverse();
		const total = before + 5;
		const totalPages = Math.ceil(total / 2);

		const first = await page(1, { descending: true });
		expect(first).toMatchObject({ total, page: 1, pageSize: 2, totalPages });
		expect(first.items.map((d) => d._id)).toEqual(newestFirst.slice(0, 2));
		const second = await page(2, { descending: true });
		expect(second.items.map((d) => d._id)).toEqual(newestFirst.slice(2, 4));

		const last = await page(99);
		expect(last.page).toBe(totalPages);
		expect(last.items.map((d) => d._id)).toEqual(
			newestFirst.slice(0, total - (totalPages - 1) * 2).reverse()
		);
	},

	'finds by equality, list, range, presence, nested field and alternatives': async (repo, b) => {
		const [red, blue, bare] = [
			note(b, { rank: 1, text: 'กข', tags: { colour: 'red' } }),
			note(b, { rank: 2, text: 'คง', tags: { colour: 'blue' } }),
			note(b, { rank: 3, text: 'จฉ' })
		];
		await repo.bulkDocs([red, blue, bare]);
		const found = async (condition: Record<string, unknown>) =>
			ids(await repo.find<Note>({ selector: { type: 'daily_calc', batch: b, ...condition } }));

		expect(await found({ rank: 2 })).toEqual(ids([blue]));
		expect(await found({ rank: { $in: [1, 3] } })).toEqual(ids([red, bare]));
		expect(await found({ rank: { $gte: 2 } })).toEqual(ids([blue, bare]));
		expect(await found({ text: { $gte: 'ค', $lt: 'จ' } })).toEqual(ids([blue]));
		expect(await found({ 'tags.colour': 'red' })).toEqual(ids([red]));
		expect(await found({ tags: { $exists: false } })).toEqual(ids([bare]));
		expect(await found({ 'tags.colour': { $gt: null } })).toEqual(ids([red, blue]));
		expect(await found({ $or: [{ rank: 1 }, { text: 'จฉ' }] })).toEqual(ids([red, bare]));
		expect(await found({ rank: 9 })).toEqual([]);
	},

	'returns at most `limit` documents, and 25 when no limit is given': async (repo, b) => {
		await repo.bulkDocs(Array.from({ length: 30 }, (_, rank) => note(b, { rank })));
		const selector = { type: 'daily_calc', batch: b };
		expect(await repo.find({ selector })).toHaveLength(25);
		expect(await repo.find({ selector, limit: 7 })).toHaveLength(7);
		expect(await repo.find({ selector, limit: 100 })).toHaveLength(30);
	},

	'returns only the requested fields': async (repo, b) => {
		const saved = await repo.put(note(b, { rank: 4 }));
		const rows = await repo.find({
			selector: { type: 'daily_calc', batch: b },
			fields: ['_id', 'rank']
		});
		expect(rows).toEqual([{ _id: saved._id, rank: 4 }]);
	},

	'walks a search with bookmarks, meeting every document once': async (repo, b) => {
		const docs = Array.from({ length: 7 }, (_, rank) => note(b, { rank }));
		await repo.bulkDocs(docs);
		const seen: Note[] = [];
		const sizes: number[] = [];
		let bookmark: string | null = null;
		do {
			const page: FindPageResult<Note> = await repo.findPage<Note>({
				selector: { type: 'daily_calc', batch: b },
				limit: 3,
				...(bookmark ? { bookmark } : {})
			});
			seen.push(...page.docs);
			sizes.push(page.docs.length);
			bookmark = page.bookmark;
		} while (sizes.at(-1) === 3);
		expect(sizes).toEqual([3, 3, 1]);
		expect(ids(seen)).toEqual(ids(docs));
	},

	'saves several documents in one call, each with its _rev': async (repo, b) => {
		const docs = [note(b, { rank: 1 }), note(b, { rank: 2 })];
		const saved = await repo.bulkDocs(docs);
		expect(saved.map((d) => d._id)).toEqual(docs.map((d) => d._id));
		for (const doc of saved) {
			expect(await repo.get(doc._id)).toMatchObject({ _rev: doc._rev, rank: doc.rank });
		}
		expect(await repo.bulkDocs([])).toEqual([]);
	},

	'accepts a repeated bulk create without changing what is stored': async (repo, b) => {
		const doc = note(b, { text: 'original' });
		await repo.bulkDocs([doc]);
		await expect(repo.bulkDocs([{ ...doc, text: 'resent' }])).resolves.toHaveLength(1);
		expect(await repo.get<Note>(doc._id)).toMatchObject({ text: 'original' });
	}
};

/**
 * Run the list against one implementation. `differs` names the cases it is known to fail: each
 * must really fail, so an entry has to be deleted once the implementation catches up.
 */
export function describeRepositoryContract(
	label: string,
	open: () => Repository,
	differs: readonly string[] = []
): void {
	const unknown = differs.filter((name) => !(name in CASES));
	if (unknown.length > 0) throw new Error(`No such contract case: ${unknown.join('; ')}`);

	describe(`Repository contract — ${label}`, () => {
		for (const [name, run] of Object.entries(CASES)) {
			const test = differs.includes(name) ? it.fails : it;
			test(name, () => run(open(), ulid()));
		}
	});
}
