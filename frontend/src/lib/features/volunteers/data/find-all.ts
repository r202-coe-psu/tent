import type { Repository } from '$lib/db/repository';

/** `_find` page size for {@link findAllDocs}'s bookmark loop. */
export const FIND_ALL_PAGE_SIZE = 200;

/**
 * Every doc matching `selector`, read page by page with `_find` bookmarks (a short page is the
 * last). `accept` turns a raw doc into a typed one or drops it (`null`), so a corrupt doc is
 * skipped the same way `allByType`'s guard skips it.
 */
export async function findAllDocs<T>(
	repo: Pick<Repository, 'findPage'>,
	selector: Record<string, unknown>,
	accept: (doc: unknown) => T | null,
	/** Project these fields only (CouchDB `fields`), for reads that need a few of them. */
	fields?: readonly string[]
): Promise<T[]> {
	const out: T[] = [];
	let bookmark: string | undefined;
	for (;;) {
		const page = await repo.findPage<unknown>({
			selector,
			limit: FIND_ALL_PAGE_SIZE,
			...(fields ? { fields: [...fields] } : {}),
			...(bookmark ? { bookmark } : {})
		});
		for (const doc of page.docs) {
			const typed = accept(doc);
			if (typed !== null) out.push(typed);
		}
		if (page.docs.length < FIND_ALL_PAGE_SIZE || !page.bookmark) return out;
		bookmark = page.bookmark;
	}
}
