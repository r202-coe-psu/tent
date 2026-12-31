import { beforeAll, describe, expect, it, vi } from 'vitest';
import { homeStaff, HOME } from '$lib/testing/contract/accounts';
import { arrangeDoc, couchAdmin, storedDoc } from '$lib/testing/contract/couch';
import { signIn } from '$lib/testing/contract/session';
import { ConflictError } from '$lib/utils/errors';
import {
	allDocsByIds,
	allDocsByTypePage,
	bulkDocsDetailed,
	countDocsByType,
	getAttachment,
	getDocWithConflicts,
	putAttachment,
	putDoc,
	putDocStrict,
	saveBulkAtomic,
	viewDocsByRanges
} from './couch-db';
import { startChangesSubscriber } from './changes-subscriber';
import { eventChannel, type DataChangeEvent } from './event-channel';
import { makeDoc, type BaseDoc } from './model';
import { ulid } from './ulid';

// The change feed only starts in a browser; the rest of the suite does not care.
vi.mock('$app/environment', async (importOriginal) => ({
	...(await importOriginal<typeof import('$app/environment')>()),
	browser: true
}));

/**
 * The functions of `couch-db.ts` that adapters call around `Repository` (stock, distribution,
 * kitchen, images, SOP). A replacement for direct CouchDB access has to answer these too.
 */
const manager = homeStaff.shelter_manager;
const db = HOME.db;

type Note = BaseDoc & { text: string };
const note = (text = 'hello', type = 'daily_calc'): Note =>
	makeDoc(type, 1, { text }, { shelterCode: HOME.code, createdBy: manager.name });
const isNote = (d: unknown): d is Note => typeof (d as Note | null)?.text === 'string';

beforeAll(() => signIn(manager));

describe('putDocStrict', () => {
	it('reports a create over an existing id as a conflict, unlike putDoc', async () => {
		const saved = await putDocStrict(db, note('original'));
		const { _rev, ...again } = { ...saved, text: 'resent' };
		await expect(putDocStrict(db, again)).rejects.toMatchObject({
			name: 'ConflictError',
			httpStatus: 409
		} satisfies Partial<ConflictError>);
		expect(await putDoc(db, again)).toMatchObject({ text: 'original', _rev });
	});
});

describe('getDocWithConflicts', () => {
	it('lists the losing revisions replication left behind', async () => {
		const doc = note();
		await couchAdmin('POST', `/${db}/_bulk_docs`, {
			new_edits: false,
			docs: [
				{ ...doc, text: 'central', _rev: '1-bbb' },
				{ ...doc, text: 'edge', _rev: '1-aaa' }
			]
		});
		expect(await getDocWithConflicts<Note>(db, doc._id)).toMatchObject({
			text: 'central',
			_conflicts: ['1-aaa']
		});
	});

	it('has no _conflicts on an ordinary document and is null for a missing one', async () => {
		const saved = await putDoc(db, note());
		expect(await getDocWithConflicts(db, saved._id)).not.toHaveProperty('_conflicts');
		expect(await getDocWithConflicts(db, note()._id)).toBeNull();
	});
});

describe('bulkDocsDetailed', () => {
	it('reports each document in the order sent, whatever happened to the others', async () => {
		const taken = await putDoc(db, note('taken'));
		const { _rev, ...repeated } = taken;
		const [refused, fresh] = [note('refused', 'not_a_type'), note('fresh')];

		expect(await bulkDocsDetailed(db, [repeated, refused, fresh])).toEqual([
			{ id: taken._id, ok: false, status: 409, error: 'conflict', reason: expect.any(String) },
			{
				id: refused._id,
				ok: false,
				status: null,
				error: 'forbidden',
				reason: 'doc type not allowed yet: not_a_type'
			},
			{ id: fresh._id, ok: true, rev: expect.any(String) }
		]);
		expect(await storedDoc(db, taken._id)).toMatchObject({ _rev });
		expect(await storedDoc(db, fresh._id)).toMatchObject({ updated_by: manager.name });
	});
});

describe('allDocsByIds', () => {
	it('answers in the order asked, leaving out missing and deleted ids', async () => {
		const [a, b, gone] = await Promise.all(
			[note('a'), note('b'), note()].map((d) => putDoc(db, d))
		);
		await couchAdmin('DELETE', `/${db}/${gone._id}?rev=${gone._rev}`);
		const found = await allDocsByIds(db, [b._id, gone._id, note()._id, a._id], isNote);
		expect(found.map((d) => d.text)).toEqual(['b', 'a']);
		expect(await allDocsByIds(db, [], isNote)).toEqual([]);
	});
});

describe('allDocsByTypePage and countDocsByType', () => {
	it('walks a type with a cursor in both directions', async () => {
		const before = await countDocsByType(db, 'kitchen_counter');
		const docs = Array.from({ length: 5 }, (_, i) => note(String(i), 'kitchen_counter'));
		await Promise.all(docs.map((d) => putDoc(db, d)));
		const ours = new Set(docs.map((d) => d._id));
		const order = [...ours].sort();

		for (const descending of [false, true]) {
			const seen: string[] = [];
			let afterId: string | undefined;
			do {
				const page = await allDocsByTypePage(db, 'kitchen_counter', isNote, {
					limit: 2,
					afterId,
					descending
				});
				expect(page.items.length).toBeLessThanOrEqual(2);
				seen.push(...page.items.map((d) => d._id));
				afterId = page.nextCursor ?? undefined;
			} while (afterId);
			expect(seen.filter((id) => ours.has(id))).toEqual(descending ? order.toReversed() : order);
		}
		expect(await countDocsByType(db, 'kitchen_counter')).toBe(before + 5);
	});
});

describe('saveBulkAtomic', () => {
	it('writes over a newer revision after re-reading it, unless told to stop', async () => {
		const first = await putDoc(db, note('first'));
		await putDoc(db, { ...first, text: 'someone else' });

		await expect(
			saveBulkAtomic(db, [{ ...first, text: 'mine' }], 'note', undefined, { onConflict: 'throw' })
		).rejects.toThrow('409_CONFLICT');
		expect(await storedDoc(db, first._id)).toMatchObject({ text: 'someone else' });

		const [saved] = await saveBulkAtomic(db, [{ ...first, text: 'mine' }], 'note');
		expect(await storedDoc(db, first._id)).toMatchObject({ text: 'mine', _rev: saved._rev });
	});
});

describe('attachments', () => {
	it('returns the same bytes and content type that were stored', async () => {
		const image = await putDoc(db, note('photo', 'image'));
		const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
		const put = await putAttachment(
			db,
			image._id,
			image._rev!,
			'original',
			new Blob([bytes]),
			'image/png'
		);
		expect(put.rev).not.toBe(image._rev);

		const blob = await getAttachment(db, image._id, 'original');
		expect(blob?.type).toBe('image/png');
		expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(bytes);
	});

	it('answers a missing attachment or document with null', async () => {
		const image = await putDoc(db, note('photo', 'image'));
		expect(await getAttachment(db, image._id, 'original')).toBeNull();
		expect(await getAttachment(db, note('', 'image')._id, 'original')).toBeNull();
	});
});

describe('viewDocsByRanges', () => {
	it('is null when the database has no such view', async () => {
		expect(await viewDocsByRanges(db, 'no_such_view', [{ startkey: 1, endkey: 2 }])).toBeNull();
		expect(await viewDocsByRanges(db, 'no_such_view', [])).toEqual([]);
	});
});

describe('live updates', () => {
	it('tells the page which document another account created, changed or deleted', async () => {
		const events: DataChangeEvent[] = [];
		const unsubscribe = eventChannel.subscribe((e) => events.push(e));
		const feed = startChangesSubscriber([db]);
		const doc = { ...note(), _id: `daily_calc:${ulid()}` };
		const heardOf = (type: string) => () =>
			expect(events.splice(0)).toContainEqual({ db, docType: type, docId: doc._id });
		try {
			// Until the first poll is open the feed starts "from now" and misses earlier writes.
			let rev: string | undefined;
			await vi.waitFor(
				async () => {
					rev = (await arrangeDoc(db, { ...doc, ...(rev ? { _rev: rev } : {}) }))._rev;
					await vi.waitFor(heardOf('daily_calc'), { timeout: 1_000 });
				},
				{ timeout: 10_000 }
			);
			await arrangeDoc(db, { ...doc, _rev: rev, text: 'edited' } as Note);
			await vi.waitFor(heardOf('daily_calc'), { timeout: 5_000 });

			const latest = await storedDoc<{ _rev: string }>(db, doc._id);
			await couchAdmin('DELETE', `/${db}/${doc._id}?rev=${latest!._rev}`);
			await vi.waitFor(heardOf('daily_calc'), { timeout: 5_000 });
		} finally {
			feed.stop();
			unsubscribe();
		}
	});
});
