/**
 * GET /api/back-office/shelter/[code]/dashboard/station-queues
 *
 * Returns the current queue per intake station (CR-192 FR-STL-23), counted here from the
 * shelter's `evacuee:` and `screening:` docs with `countStationQueues` — the same rule the
 * intake pipeline uses. The browser gets the counts only, never the evacuee roster (#1114).
 *
 * Security (security-rbac-bestpractices §2 & §3):
 *  - Caller must be authenticated and scoped to this shelter or be a SA.
 *  - Docs are read via adminRaw (server-only); the response holds aggregate counts only — no PII.
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	adminRaw,
	requireShelterScopeOrSA,
	serviceOrHttpError,
	ServiceError
} from '$lib/server/couch-admin';
import { StationQueuesPayloadSchema } from '$lib/features/dashboard';
import { countStationQueues, isEvacuee, isScreening } from '$lib/features/people';
import { findMasterByCode } from '$lib/server/shelters.admin';

export const prerender = false;

const HIGH = '￰';

/** Every doc whose `_id` starts with `prefix`, read in one `_all_docs` range. */
async function docsByPrefix(db: string, prefix: string): Promise<unknown[]> {
	const range =
		`startkey=${encodeURIComponent(JSON.stringify(prefix))}` +
		`&endkey=${encodeURIComponent(JSON.stringify(prefix + HIGH))}`;
	const res = await adminRaw(
		`/${encodeURIComponent(db)}/_all_docs?include_docs=true&${range}`,
		'GET'
	);
	if (res.status >= 400) {
		throw new ServiceError('INTERNAL', `Could not read ${prefix} docs (${res.status})`);
	}
	const rows = (res.data as { rows?: { doc?: unknown }[] } | null)?.rows ?? [];
	return rows.map((r) => r.doc).filter((d) => d != null);
}

export const GET: RequestHandler = async ({ params, request }) => {
	try {
		const code = params.code;
		await requireShelterScopeOrSA(request.headers.get('cookie'), code);

		const db = `shelter_${code.toLowerCase()}`;
		const [evacueeDocs, master] = await Promise.all([
			docsByPrefix(db, 'evacuee:'),
			findMasterByCode(code.toUpperCase())
		]);
		const enableMedicalScreening = master?.feature_flags?.enable_medical_screening ?? false;

		// Screening docs only matter when Station 2 is on — skip the scan otherwise.
		const screeningDocs = enableMedicalScreening ? await docsByPrefix(db, 'screening:') : [];
		const screened = new Set(screeningDocs.filter(isScreening).map((s) => s.evacuee_id));
		const queues = countStationQueues(evacueeDocs.filter(isEvacuee), screened, {
			enableMedicalScreening
		});

		return json(StationQueuesPayloadSchema.parse({ shelter_code: code, ...queues }));
	} catch (e) {
		return serviceOrHttpError(e);
	}
};
