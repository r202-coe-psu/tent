/* eslint-disable no-restricted-imports */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authorizeTransfer, resolveShelterCode, handleEndpointError } from './_auth';
import { TransferServerRepository } from '$lib/features/operations/data/transfer.server-repository';
import {
	transferFilterSchema,
	transferInputSchema,
	transferStatusSchema,
	TRANSFER_IDS_PER_REQUEST
} from '$lib/features/operations/server';

export const prerender = false;

/** Absent → `undefined` so the schema default applies; anything else must parse as a number. */
function numberParam(raw: string | null): number | undefined {
	return raw === null || raw === '' ? undefined : Number(raw);
}

/**
 * GET /api/back-office/transfer
 * List transfers for a shelter (source or destination), filter by status. Repeated `id` params
 * read exactly those transfers (ledger ref labels, #811), still scoped to the shelter.
 * `limit` / `skip` page the list (#949).
 */
export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeTransfer(
			request.headers.get('cookie'),
			url.searchParams.get('shelter_code')
		);
		const shelterCode = resolveShelterCode(caller, url.searchParams.get('shelter_code'));

		const statusParam = url.searchParams.get('status') || undefined;
		const statusParsed = statusParam ? transferStatusSchema.safeParse(statusParam) : undefined;
		const status = statusParsed?.success ? statusParsed.data : undefined;
		const ids = url.searchParams.getAll('id').filter(Boolean);
		if (ids.length > TRANSFER_IDS_PER_REQUEST) {
			return json({ error: `At most ${TRANSFER_IDS_PER_REQUEST} id params` }, { status: 400 });
		}

		const page = transferFilterSchema.pick({ limit: true, skip: true }).safeParse({
			limit: numberParam(url.searchParams.get('limit')),
			skip: numberParam(url.searchParams.get('skip'))
		});
		if (!page.success) {
			return json({ error: 'Invalid limit/skip' }, { status: 400 });
		}

		const repo = new TransferServerRepository('central_ops', shelterCode);
		const list = await repo.list(ids.length > 0 ? { status, ids } : { status, ...page.data });

		return json(list);
	} catch (e: unknown) {
		return handleEndpointError(e, 'Transfer API GET');
	}
};

/**
 * POST /api/back-office/transfer
 * Create a new inter-shelter transfer request (status `requested`).
 */
export const POST: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeTransfer(
			request.headers.get('cookie'),
			url.searchParams.get('shelter_code')
		);
		const shelterCode = resolveShelterCode(caller, url.searchParams.get('shelter_code'));

		const body = await request.json().catch(() => ({}));
		const parsed = transferInputSchema.safeParse(body);
		if (!parsed.success) {
			return json({ error: 'Validation failed', details: parsed.error.format() }, { status: 400 });
		}

		if (parsed.data.from_shelter.toUpperCase() !== shelterCode.toUpperCase()) {
			return json({ error: 'from_shelter must match the creating shelter scope' }, { status: 422 });
		}
		if (parsed.data.from_shelter.toUpperCase() === parsed.data.to_shelter.toUpperCase()) {
			return json({ error: 'Cannot transfer to the same shelter' }, { status: 422 });
		}

		const repo = new TransferServerRepository('central_ops', shelterCode);
		const created = await repo.create(parsed.data, { shelterCode, createdBy: caller.name });

		return json(created, { status: 201 });
	} catch (e: unknown) {
		return handleEndpointError(e, 'Transfer API POST');
	}
};
