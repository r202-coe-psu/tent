/**
 * Guard against seeding on top of evacuees written before #1678, whose ids were
 * `evacuee:seed-st:…` / `evacuee:seed-bulk:…` instead of ULIDs. Re-seeding such a DB would add a
 * second copy of every person under the new ids while the old households (same ids, conflicts
 * ignored) still point at the old heads — so the seed stops and asks for an unseed instead.
 */
import { prefixRangeEnd } from '../t31-seed-support';

export type CouchGet = (method: 'GET', path: string) => Promise<{ status: number; data: unknown }>;

/** Old evacuee id prefixes, e.g. `evacuee:seed-st:` or `evacuee:seed-bulk:sh001:`. */
export function legacyEvacueePrefix(idPrefix: string, shelterCode?: string): string {
	const slug = shelterCode ? `${shelterCode.toLowerCase()}:` : '';
	return `evacuee:${idPrefix}:${slug}`;
}

/** Throws with the unseed command to run when `db` still holds evacuees under `prefix`. */
export async function assertNoLegacySeedEvacuees(
	db: string,
	prefix: string,
	unseedHint: string,
	req: CouchGet
): Promise<void> {
	const startkey = encodeURIComponent(JSON.stringify(prefix));
	const endkey = encodeURIComponent(JSON.stringify(prefixRangeEnd(prefix)));
	const { status, data } = await req(
		'GET',
		`/${encodeURIComponent(db)}/_all_docs?startkey=${startkey}&endkey=${endkey}&limit=1`
	);
	if (status === 404) return;
	if (status !== 200) throw new Error(`Cannot check ${db} for old seed ids (HTTP ${status})`);
	const rows = (data as { rows?: unknown[] } | null)?.rows ?? [];
	if (rows.length === 0) return;
	throw new Error(
		`${db} still holds evacuees with old seed ids (${prefix}…); seed ids are ULIDs since #1678. ` +
			`Remove the old data first: ${unseedHint}`
	);
}
