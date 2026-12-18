/**
 * Pure planning for the "ศูนย์อพยพ" → "ศูนย์พักพิง" term migration (GitHub #1717).
 *
 * Rewrites the old term in the stored fields the UI shows: the labels of `master_data` items
 * (the site-kind `evacuation_center` label) and a shelter's `name` / legacy free-text
 * `shelter_type`. Free of I/O so `scripts/migrate-shelter-term.ts` runs under plain `tsx`.
 */

export const OLD_TERM = 'ศูนย์อพยพ';
export const NEW_TERM = 'ศูนย์พักพิง';

const MASTER_ITEM_FIELDS = ['label_th', 'label', 'label_th_short', 'description'] as const;
const SHELTER_FIELDS = ['name', 'shelter_type'] as const;

export type CouchDoc = Record<string, unknown> & { _id: string; _rev?: string };

export interface TermChange {
	/** Path of the rewritten field, e.g. `items[0].label_th` or `name`. */
	field: string;
	from: string;
	to: string;
}

export interface TermPlan {
	_id: string;
	changes: TermChange[];
	doc: CouchDoc;
}

export type MigrationArgs =
	{ ok: true; write: boolean; scanAll: boolean } | { ok: false; error: string };

/** Dry-run by default; `--write --confirm` applies; `--scan-all` also reports leftovers in every DB. */
export function parseMigrationArgs(argv: readonly string[]): MigrationArgs {
	let write = false;
	let confirm = false;
	let scanAll = false;
	for (const arg of argv) {
		if (arg === '--write') write = true;
		else if (arg === '--confirm') confirm = true;
		else if (arg === '--scan-all') scanAll = true;
		else if (arg !== '--dry-run') return { ok: false, error: `unknown argument: ${arg}` };
	}
	if (write && argv.includes('--dry-run')) {
		return { ok: false, error: '--dry-run and --write cannot be combined' };
	}
	if (write && !confirm) {
		return { ok: false, error: '--write requires --confirm (a typo could write to production)' };
	}
	if (confirm && !write) return { ok: false, error: '--confirm only applies with --write' };
	return { ok: true, write, scanAll };
}

function rewrite(value: unknown, field: string, changes: TermChange[]): unknown {
	if (typeof value !== 'string' || !value.includes(OLD_TERM)) return value;
	const to = value.replaceAll(OLD_TERM, NEW_TERM);
	changes.push({ field, from: value, to });
	return to;
}

function stamp(doc: CouchDoc, now: string, runId: string): CouchDoc {
	return { ...doc, updated_at: now, updated_by: `migration:${runId}` };
}

/** The rewritten doc and its changes, or `null` when the doc holds no old term to migrate. */
export function planTermMigration(doc: CouchDoc, now: string, runId: string): TermPlan | null {
	const changes: TermChange[] = [];
	let next: CouchDoc;
	if (doc.type === 'master_data' && Array.isArray(doc.items)) {
		const items = doc.items.map((item: unknown, index) => {
			if (!item || typeof item !== 'object') return item;
			const copy = { ...(item as Record<string, unknown>) };
			for (const key of MASTER_ITEM_FIELDS) {
				copy[key] = rewrite(copy[key], `items[${index}].${key}`, changes);
			}
			return Object.fromEntries(Object.entries(copy).filter(([, v]) => v !== undefined));
		});
		next = { ...doc, items };
	} else if (doc.type === 'shelter') {
		next = { ...doc };
		for (const key of SHELTER_FIELDS) {
			if (key in next) next[key] = rewrite(next[key], key, changes);
		}
	} else {
		return null;
	}
	if (changes.length === 0) return null;
	return { _id: doc._id, changes, doc: stamp(next, now, runId) };
}

/** Dotted paths of every string field still holding the old term; used to report leftovers. */
export function findOldTermPaths(value: unknown, path = ''): string[] {
	if (typeof value === 'string') return value.includes(OLD_TERM) ? [path] : [];
	if (Array.isArray(value)) return value.flatMap((v, i) => findOldTermPaths(v, `${path}[${i}]`));
	if (value && typeof value === 'object') {
		return Object.entries(value).flatMap(([k, v]) =>
			k === '_rev' ? [] : findOldTermPaths(v, path ? `${path}.${k}` : k)
		);
	}
	return [];
}

/**
 * Dotted paths of fields that still hold the old term after this run.
 * In dry-run for `registry` docs, inspects the post-migration doc so unmigrated fields
 * (e.g. `name_short`) on a partially migrated doc are still reported as leftovers.
 */
export function findLeftoverTermPaths(
	doc: CouchDoc,
	options: { isRegistry: boolean; write: boolean; now: string; runId: string }
): string[] {
	const planned =
		options.isRegistry && !options.write
			? planTermMigration(doc, options.now, options.runId)
			: null;
	return findOldTermPaths(planned ? planned.doc : doc);
}
