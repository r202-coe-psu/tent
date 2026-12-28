import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	assertCountedAgainstCatalog,
	assertDonationLedgerRows,
	authorizeDonation,
	canHandleM6In,
	DONATION_SHELTER_REQUIRED,
	donationScopeCodes,
	resolveDonationWriteShelter,
	listShelterCodes,
	resolveDonationChannel,
	resolveReceivedShelter,
	routeErrorResponse,
	shelterDb,
	toCountedItems
} from '$lib/server/donation-intake';
import { CouchReadError, fetchDocsStrict, findDonationsByStatus } from '$lib/server/donation-docs';
import { adminRaw, type Caller } from '$lib/server/couch-admin';
import { toPendingRow, toReceivedRow } from '$lib/server/donation-rows';
import {
	buildReceivedFindBody,
	isAllowedDonationStatus,
	matchesDonationChannel,
	RECEIVED_BOOKMARK_MAX_LENGTH,
	RECEIVED_PAGE_SIZE,
	walkInIntakeInputSchema,
	type PublicDonationDoc,
	type PendingDonationRow
} from '$lib/features/donations/server';
import {
	createWalkInDonation,
	keyDonationReceipt,
	receiveDonation,
	type CountedItem,
	type Donation,
	type StockLedger
} from '$lib/features/operations/server';
import { buildAuditEntry, type AuditEntry } from '$lib/features/shared';
import { allocateLotNos } from '$lib/server/lot-number';
import { sha256Hex } from '$lib/db/hash';

/**
 * One page of received donations of ONE shelter (#821 FR-9a): the cursor is a
 * CouchDB bookmark, which cannot span databases. Bounded read — the `_find` is pinned to
 * the received index (`allow_fallback: false`), so a database without it answers 503
 * instead of being scanned. End of data is `docs.length < limit`, never a null bookmark.
 */
async function receivedPage(caller: Caller, url: URL): Promise<Response> {
	const bookmark = url.searchParams.get('bookmark');
	if (bookmark !== null && (bookmark === '' || bookmark.length > RECEIVED_BOOKMARK_MAX_LENGTH)) {
		return json({ success: false, error: 'Invalid bookmark' }, { status: 400 });
	}

	const shelter = await resolveReceivedShelter(caller, url.searchParams.get('shelter'));
	if ('response' in shelter) return shelter.response;
	const { code } = shelter;
	// CR-274 FR-8: the channel goes into the Mango selector so `limit` / `has_more` stay exact.
	const channel = resolveDonationChannel(caller, url.searchParams.get('channel'), [code]);

	const res = await adminRaw(
		`/${shelterDb(code)}/_find`,
		'POST',
		buildReceivedFindBody(bookmark, channel)
	);
	if (res.status === 404) {
		return json({ success: true, donations: [], bookmark: null, has_more: false });
	}
	if (res.status >= 400) {
		const detail = (res.data as { error?: string } | null) ?? {};
		if (res.status === 400 && detail.error === 'no_usable_index') {
			return json({ success: false, error: 'DONATION_INDEX_UNAVAILABLE' }, { status: 503 });
		}
		return json({ success: false, error: 'Could not read donations' }, { status: 502 });
	}
	const body = (res.data as { docs?: PublicDonationDoc[]; bookmark?: string } | null) ?? {};
	const docs = (body.docs ?? []).filter((d) => d?.type === 'donation' && d.status === 'received');
	// A full page only means "maybe more": ask for one row past the bookmark, so a shelter with
	// exactly 20, 40, … received donations does not offer a "โหลดเพิ่ม" that loads nothing.
	let hasMore = false;
	if ((body.docs ?? []).length === RECEIVED_PAGE_SIZE && body.bookmark) {
		const probe = await adminRaw(`/${shelterDb(code)}/_find`, 'POST', {
			...buildReceivedFindBody(body.bookmark, channel),
			limit: 1
		});
		hasMore =
			probe.status < 400 && ((probe.data as { docs?: unknown[] } | null)?.docs ?? []).length > 0;
	}
	return json({
		success: true,
		donations: docs.map(toReceivedRow),
		bookmark: hasMore ? (body.bookmark ?? null) : null,
		has_more: hasMore
	});
}

export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeDonation(request.headers.get('cookie'));
		const status = url.searchParams.get('status') ?? 'declared';
		if (!isAllowedDonationStatus(status)) {
			return json({ success: false, error: 'Invalid status' }, { status: 400 });
		}
		if (status === 'received') return await receivedPage(caller, url);

		// Scope first, then read: a non-SA caller never reaches another shelter's db.
		const requested = url.searchParams.get('shelter_code')?.trim() || null;
		let codes = caller.isSA ? await listShelterCodes() : donationScopeCodes(caller, requested);
		// A named shelter narrows the read for SA too, instead of reading every shelter.
		if (caller.isSA && requested) {
			if (!codes.includes(requested)) {
				return json({ success: false, error: 'Unknown shelter' }, { status: 404 });
			}
			codes = [requested];
		}
		// `channel=m6` without a named shelter covers only the shelters the caller handles M6 in;
		// a named one they do not is a 403 (CR-274 FR-8, FR-16).
		const rawChannel = url.searchParams.get('channel');
		if (rawChannel === 'm6' && !caller.isSA && !requested) {
			codes = codes.filter((code) => canHandleM6In(caller.roles, code));
		}
		const channel = resolveDonationChannel(caller, rawChannel, codes);

		const rows: PendingDonationRow[] = [];
		// One shelter that cannot be read must not hide the others, nor go missing unsaid (CR-267).
		const unreadable: string[] = [];
		for (const code of codes) {
			let donations: PublicDonationDoc[];
			try {
				donations = requested
					? await findDonationsByStatus(shelterDb(code), status)
					: await fetchDocsStrict<PublicDonationDoc>(shelterDb(code), 'donation:');
			} catch (e) {
				unreadable.push(code);
				if (unreadable.length === codes.length) {
					// A timeout or a dropped connection is a failed read too, not a server error.
					throw e instanceof CouchReadError
						? e
						: new CouchReadError(shelterDb(code), 'donation:', 0, { cause: e });
				}
				continue;
			}
			for (const d of donations) {
				if (d?.type === 'donation' && d.status === status && matchesDonationChannel(d, channel)) {
					rows.push(toPendingRow(d));
				}
			}
		}

		// Soonest expected arrival first; undated bookings sink to the bottom.
		rows.sort((a, b) =>
			(a.eta ?? a.declared_at ?? '9999-99-99').localeCompare(b.eta ?? b.declared_at ?? '9999-99-99')
		);

		return json({ success: true, donations: rows, unreadable_shelters: unreadable });
	} catch (e) {
		// Said as a failure, never as an empty list; CouchDB's own status is not the caller's.
		if (e instanceof CouchReadError) {
			return json({ success: false, error: 'Could not read donations' }, { status: 502 });
		}
		const { message, status: code } = routeErrorResponse(e);
		return json({ success: false, error: message }, { status: code });
	}
};

/**
 * Counter walk-in intake — declare AND receive in one request.
 *
 * The scan station used to mint the `donation` + `stock_ledger` docs in the browser
 * and `bulkDocs` them straight into CouchDB. That skipped everything this route does:
 * the catalog/unit guard, the server-side lot sequence (CR-088), the audit entry
 * (T-16/FR-33), and — because the client wrote the donation as `declared` next to its
 * own ledger rows — it double-counted the goods against the campaign's needs
 * (outstanding donation + on-hand stock for one delivery).
 *
 * Written as ONE `_bulk_docs`: every doc is brand new with a fresh ulid, so there is
 * no conflict to lose a race to, and a half-written receipt (stock with no donation to
 * reconcile it against, or a locked donation whose goods never reached the ledger) is
 * the one outcome worth ruling out.
 */
export const POST: RequestHandler = async ({ request }) => {
	try {
		const caller = await authorizeDonation(request.headers.get('cookie'));

		const parsed = walkInIntakeInputSchema.safeParse(await request.json());
		if (!parsed.success) {
			return json(
				{
					success: false,
					error_code: 'INVALID_INPUT',
					error: 'Invalid input',
					details: parsed.error.flatten()
				},
				{ status: 422 }
			);
		}
		const input = parsed.data;

		// Scope: staff key donations for their own shelter; SA has none of their own and
		// must name one that exists.
		let shelterCode = '';
		if (!caller.isSA) {
			shelterCode = resolveDonationWriteShelter(caller, input.shelter_code) ?? '';
		} else {
			if (!input.shelter_code) {
				return json(
					{ success: false, error_code: 'SHELTER_REQUIRED', error: 'shelter_code is required' },
					{ status: 400 }
				);
			}
			const codes = await listShelterCodes();
			if (!codes.includes(input.shelter_code)) {
				return json(
					{ success: false, error_code: 'SHELTER_NOT_FOUND', error: 'Unknown shelter_code' },
					{ status: 404 }
				);
			}
			shelterCode = input.shelter_code;
		}
		if (!shelterCode) {
			// Only reached by a caller holding donation intake in several shelters who named none.
			return json(
				{ success: false, error_code: 'SHELTER_REQUIRED', error: DONATION_SHELTER_REQUIRED },
				{ status: 400 }
			);
		}

		const counted = toCountedItems(
			input.items.map((it) => ({
				item_id: it.item_id,
				qty: it.qty,
				unit: it.unit,
				...(it.lot ? { lot: it.lot } : {})
			}))
		);
		try {
			await assertCountedAgainstCatalog(counted, shelterDb(shelterCode));
		} catch (e) {
			return json(
				{
					success: false,
					error_code: 'CATALOG_MISMATCH',
					error: e instanceof Error ? e.message : 'Invalid counted items'
				},
				{ status: 422 }
			);
		}

		const dbName = shelterDb(shelterCode);
		const ctx = { shelterCode, createdBy: caller.name };
		const phone = input.donor.phone; // normalized by walkInIntakeInputSchema (or null)

		// A walk-in has no donor-facing token; the hash still has to be opaque and
		// unique, so it comes from a random value rather than anything guessable.
		const declared = createWalkInDonation(
			{
				donor: {
					name: input.donor.name,
					phone,
					phone_hash: await sha256Hex(phone ?? `walk-in:${crypto.randomUUID()}`)
				},
				kind: 'items',
				items: input.items.map((it) => ({ item_id: it.item_id, qty: it.qty, unit: it.unit })),
				tracking_token_hash: await sha256Hex(crypto.randomUUID())
			},
			ctx
		);

		const lotNos = await allocateLotNos(dbName, counted.length, ctx);
		const countedWithLots: CountedItem[] = counted.map((line, i) => ({
			...line,
			lot: { ...(line.lot ?? {}), lot_no: lotNos[i] }
		}));
		const ledgers: StockLedger[] = keyDonationReceipt(declared, countedWithLots, ctx);
		assertDonationLedgerRows(ledgers);

		// `receiveDonation` is the only thing that moves the lifecycle, so the walk-in
		// edge (`declared → received`) stays defined in one place (schema.md §2.3).
		const received: Donation = receiveDonation(declared);
		const donationDoc = {
			...received,
			...(input.donor.email ? { donor: { ...received.donor, email: input.donor.email } } : {}),
			received_summary: {
				total_items: input.items.length,
				received_at: received.received_at ?? new Date().toISOString(),
				...(input.remarks ? { remarks: input.remarks } : {})
			}
		};

		const audit: AuditEntry = buildAuditEntry({
			actor: ctx.createdBy,
			shelterCode: ctx.shelterCode,
			action: 'manual_adjust',
			entityType: 'donation',
			entityId: declared._id,
			reason: `รับบริจาค walk-in ที่หน้าเคาน์เตอร์ (${declared.booking_ref ?? declared._id})`,
			context: {
				booking_ref: declared.booking_ref ?? null,
				received_by: caller.name,
				// Walk-in has no separate declaration to diverge from: what staff
				// counted IS what was declared.
				received_items: input.items.map((it) => ({
					item_id: it.item_id,
					free_text: null,
					qty: it.qty,
					unit: it.unit
				})),
				has_discrepancy: false,
				ledger_ids: ledgers.map((l) => l._id),
				lot_nos: lotNos
			}
		});

		const writeRes = await adminRaw(`/${dbName}/_bulk_docs`, 'POST', {
			docs: [donationDoc, ...ledgers, audit]
		});
		if (writeRes.status >= 400) {
			throw new Error(`Failed to write walk-in donation: ${JSON.stringify(writeRes.data)}`);
		}
		const rows = (writeRes.data as Array<{ ok?: boolean; error?: string }>) ?? [];
		const failed = rows.filter((r) => !r.ok);
		if (failed.length > 0) {
			throw new Error(`Walk-in donation partially written: ${JSON.stringify(failed)}`);
		}

		return json({
			success: true,
			booking_ref: declared.booking_ref ?? null,
			donation_id: declared._id,
			// Staff label the physical boxes from these (CR-088).
			lots: ledgers.map((l) => ({ item_id: l.item_id, lot_no: l.lot?.lot_no ?? null }))
		});
	} catch (e) {
		const { message, status: code } = routeErrorResponse(e);
		return json({ success: false, error: message }, { status: code });
	}
};
