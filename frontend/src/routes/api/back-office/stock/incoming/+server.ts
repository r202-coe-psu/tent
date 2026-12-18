/* eslint-disable no-restricted-imports */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { authorizeTransfer, handleEndpointError } from '../../transfer/_auth';
import { readIncomingStock } from '$lib/features/operations/data/incoming-stock.server';
import { summarizeIncoming, type IncomingStockResponse } from '$lib/features/operations/server';

export const prerender = false;

const SHELTER_CODE = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * GET /api/back-office/stock/incoming?shelter_code=
 *
 * "Incoming stock" for the stock page (#1153): approved lines of open donation bookings and
 * `shipped` transfers addressed to the shelter, summed per item in the base unit. Each item carries
 * its total over every row but only the first `INCOMING_ROWS_PER_ITEM` rows, so the body grows
 * with the number of items, not bookings (#1280). Lines that cannot be matched to a catalog item
 * are sent as a count. Read-only; no donor PII in the response.
 *
 * Gate = the warehouse side of the shelter (`authorizeTransfer`: SA, shelter_manager,
 * warehouse_staff / supply_coordinator of the caller's own shelter) — deliberately NOT the
 * donation-staff gate, so whoever may read the stock page may read this. A non-SA caller may
 * only ask for their own shelter. SA may name any shelter, or omit `shelter_code` for all.
 */
export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const param = url.searchParams.get('shelter_code')?.trim() || null;
		if (param && !SHELTER_CODE.test(param)) throw error(400, 'Invalid shelter_code');
		// The capability is checked in the shelter the caller asked for (#477), not their first one.
		const caller = await authorizeTransfer(request.headers.get('cookie'), param);

		let shelterCode: string | null;
		if (caller.isSA) {
			shelterCode = param;
		} else {
			if (!caller.shelterCode) throw error(400, 'Missing shelter_code scope');
			if (param && param.toUpperCase() !== caller.shelterCode.toUpperCase()) {
				throw error(403, 'Caller is not in that shelter scope');
			}
			shelterCode = caller.shelterCode;
		}

		const { rows, unmatched } = await readIncomingStock(shelterCode);
		const body: IncomingStockResponse = {
			items: summarizeIncoming(rows),
			unmatched_count: unmatched.length
		};
		return json(body);
	} catch (e: unknown) {
		return handleEndpointError(e, 'Incoming stock API GET');
	}
};
