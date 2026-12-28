import { describe, it, expect } from 'vitest';
import {
	createWalkInDonation,
	DONATION_SCHEMA_V,
	donationChannelSchema,
	walkInDonationInputSchema,
	receiveDonation,
	expireDonation,
	canTransitionDonation,
	keyDonationReceipt,
	createStockLedger,
	createLegacyFlow2StockLedger,
	stockLedgerInputSchema,
	parseStockLedger,
	ledgerReasonSchema,
	stockBalance,
	createCampaign,
	openNeeds,
	calculateReserved,
	keyedDonationIds,
	keyableDonations,
	recordedDonationQty,
	completeDonationReceipt,
	isNeedCutOff,
	needCloseState,
	matchesStatusFilter,
	forceCutOffNeed,
	editNeed,
	buildCampaignNotes,
	parseCampaignNotes,
	publicItemAggregate,
	reopenNeed,
	isDonationOutstanding,
	deriveNeedAvailability,
	createReceiveEntry,
	createDistributeEntry,
	distributeInputSchema,
	createAdjustEntry,
	createDistributionReturnEntry,
	isCanonicalLedgerRef,
	distributionReturnInputSchema,
	projectStockLotBalances,
	sortStockLotsByConsumptionOrder,
	StockLotIntegrityError,
	isNegativeLot,
	negativeLots,
	negativeLotSummary,
	projectLotsByItem,
	usableStockByItem,
	createTransfer,
	dispatchTransfer,
	receiveTransfer,
	cancelTransfer,
	disputeTransfer,
	resumeTransfer,
	buildLotNos,
	lotSeedFindBody,
	parseLotSeedMax,
	LOT_NO_PATTERN,
	lotCounterId,
	maxLotSeq,
	nextCounterLast,
	lotDateStamp,
	stockLotSchema,
	type Donation,
	type LedgerReason,
	type ReceiveSource
} from './operations';
import type { DonationCampaign } from './operations';
import type { AuthorContext } from '$lib/db/model';

const ctx: AuthorContext = { shelterCode: 'SH001', createdBy: 'staff1' };

// CR-055 R2: a 'donation' receipt must point at a real donation doc, so fixtures
// that only need stock on hand still have to name one.
const DONATION_REF = 'donation:01JFIXTUREDONATION';

function declaredItemsDonation(): Donation {
	return createWalkInDonation(
		{
			donor: { name: 'ผู้ใจบุญ', phone: '0800000000', phone_hash: 'hash' },
			kind: 'items',
			items: [{ item_id: 'item:rice', qty: 10, unit: 'kg' }],
			tracking_token_hash: 'tok'
		},
		ctx
	);
}

describe('donation schema_v 12 — the m6 (central warehouse) channel', () => {
	it('stamps schema_v 12 on a walk-in and never makes it an m6 donation', () => {
		const d = declaredItemsDonation();
		expect(DONATION_SCHEMA_V).toBe(12);
		expect(d.schema_v).toBe(12);
		expect(d.channel).toBe('walk_in');
		expect(d.external).toBeUndefined();
	});

	it('does not let the walk-in input pick a channel', () => {
		const parsed = walkInDonationInputSchema.parse({
			donor: { name: 'ผู้ใจบุญ', phone: '0800000000', phone_hash: 'h' },
			kind: 'items',
			items: [{ item_id: 'item:rice', qty: 10, unit: 'kg' }],
			tracking_token_hash: 'tok',
			channel: 'm6'
		});
		expect('channel' in parsed).toBe(false);
		expect(
			createWalkInDonation(
				{
					donor: { name: 'ผู้ใจบุญ', phone: '0800000000', phone_hash: 'h' },
					kind: 'items',
					items: [{ item_id: 'item:rice', qty: 10, unit: 'kg' }],
					tracking_token_hash: 'tok',
					channel: 'm6'
				} as never,
				ctx
			).channel
		).toBe('walk_in');
	});

	it('knows the m6 channel', () => {
		expect(donationChannelSchema.options).toEqual(['public', 'walk_in', 'm6']);
		expect(donationChannelSchema.safeParse('m6').success).toBe(true);
		expect(donationChannelSchema.safeParse('kiosk').success).toBe(false);
	});

	it('receives an m6 donation that has no expires_at, tracking token or logistics', () => {
		const m6: Donation = {
			...declaredItemsDonation(),
			channel: 'm6',
			status: 'verifying',
			donor: { name: 'คลังกลาง M6 · คลังกลาง A', phone: null, phone_hash: '' },
			booking_ref: 'WD-0007',
			external: {
				system: 'm6',
				request_code: 'WD-0007',
				external_ref: 'TENT-SH001-1',
				source_warehouse_code: 'WH-A',
				source_warehouse_name: 'คลังกลาง A',
				confirmed_at: null,
				confirm_error: null
			}
		};
		delete m6.expires_at;
		delete m6.tracking_token_hash;
		delete m6.logistics;
		const received = receiveDonation(m6);
		expect(received.status).toBe('received');
		expect(received.external?.request_code).toBe('WD-0007');
	});
});

describe('walkInDonationInputSchema phone', () => {
	const base = {
		donor: { name: 'ผู้ใจบุญ', phone: '0800000000', phone_hash: 'h' },
		kind: 'items' as const,
		items: [{ item_id: 'item:rice', qty: 10, unit: 'kg' }],
		tracking_token_hash: 'tok'
	};
	const parse = (phone: string | null) =>
		walkInDonationInputSchema.safeParse({ ...base, donor: { ...base.donor, phone } });

	it('normalizes a formatted phone, keeps null, rejects a malformed one', () => {
		expect(parse('080-000-0000').data?.donor.phone).toBe('0800000000');
		expect(parse(null).data?.donor.phone).toBeNull();
		expect(parse('12345').success).toBe(false);
	});
});

// #821 FR-11 / AC-7 — the stock receive form's walk-in donor may leave an email.
describe('walkInDonationInputSchema email', () => {
	const base = {
		donor: { name: 'ผู้ใจบุญ', phone: '0800000000', phone_hash: 'h' },
		kind: 'items' as const,
		items: [{ item_id: 'item:rice', qty: 10, unit: 'kg' }],
		tracking_token_hash: 'tok'
	};
	const make = (email?: string) =>
		createWalkInDonation(
			{ ...base, donor: { ...base.donor, ...(email === undefined ? {} : { email }) } },
			ctx
		);

	it('stores a valid email on donor.email, trimmed', () => {
		expect(make('  somchai@example.com ').donor.email).toBe('somchai@example.com');
	});

	it.each(['somchai', 'somchai@', '@example.com', 'a b@example.com', ''])('refuses %j', (email) => {
		expect(() => make(email)).toThrow();
		expect(
			walkInDonationInputSchema.safeParse({ ...base, donor: { ...base.donor, email } }).success
		).toBe(false);
	});

	it('without an email there is no donor.email key at all', () => {
		expect('email' in make().donor).toBe(false);
	});
});

describe('donation lifecycle (forward-only)', () => {
	it('starts declared with a TTL and no received_at', () => {
		const d = declaredItemsDonation();
		expect(d.status).toBe('declared');
		expect(d.received_at).toBeNull();
		expect(Date.parse(d.expires_at ?? '')).toBeGreaterThan(Date.parse(d.declared_at));
	});

	it('allows declared → received/expired/cancelled only forward', () => {
		expect(canTransitionDonation('declared', 'received')).toBe(true);
		expect(canTransitionDonation('received', 'declared')).toBe(false);
		expect(canTransitionDonation('received', 'expired')).toBe(false);
	});

	// CR-087 — redirecting hands the request to another shelter, and is terminal on
	// THIS doc: the destination continues on its own `donation_redirect` ticket.
	it('allows pending_review/verifying → redirected, and never leaves redirected', () => {
		expect(canTransitionDonation('pending_review', 'redirected')).toBe(true);
		expect(canTransitionDonation('verifying', 'redirected')).toBe(true);
		expect(canTransitionDonation('declared', 'redirected')).toBe(false);
		expect(canTransitionDonation('received', 'redirected')).toBe(false);
		expect(canTransitionDonation('redirected', 'received')).toBe(false);
		expect(canTransitionDonation('redirected', 'pending_review')).toBe(false);
	});

	it('receiveDonation moves lifecycle but creates NO stock', () => {
		const received = receiveDonation(declaredItemsDonation());
		expect(received.status).toBe('received');
		expect(received.received_at).not.toBeNull();
		// receiving returns a donation doc only — never a ledger entry
		expect('item_id' in received).toBe(false);
	});

	it('refuses to receive a non-declared donation', () => {
		const received = receiveDonation(declaredItemsDonation());
		expect(() => receiveDonation(received)).toThrow();
		expect(() => expireDonation(received)).toThrow();
	});
});

describe('keyDonationReceipt — the only donation→stock path', () => {
	it('mints one positive receive ledger entry per counted line, referencing the donation', () => {
		const donation = receiveDonation(declaredItemsDonation());
		// staff counted 8kg actually arrived, not the declared 10kg
		const ledger = keyDonationReceipt(
			donation,
			[{ item_id: 'item:rice', qty: '8', unit: 'kg' }],
			ctx
		);
		expect(ledger).toHaveLength(1);
		expect(ledger[0].type).toBe('stock_ledger');
		expect(ledger[0].qty).toBe('8'); // physical count, not declared 10
		expect(ledger[0].reason).toBe('donation');
		expect(ledger[0].ref_id).toBe(donation._id);
	});
});

describe('stockBalance', () => {
	it('sums signed deltas per item', () => {
		const legacyDistribution = {
			...createStockLedger(
				{
					item_id: 'item:rice',
					qty: 3,
					unit: 'kg',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			),
			_id: 'stock_ledger:legacy-distribution',
			qty: '-3',
			reason: 'distribute' as const,
			ref_id: null,
			lot_ref: undefined
		};
		const ledger = [
			createStockLedger(
				{
					item_id: 'item:rice',
					qty: 10,
					unit: 'kg',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			),
			legacyDistribution,
			createStockLedger(
				{
					item_id: 'item:water',
					qty: 5,
					unit: 'ขวด',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			)
		];
		const balance = stockBalance(ledger);
		expect(balance.get('item:rice')).toBe('7');
		expect(balance.get('item:water')).toBe('5');
	});

	it('rounds float residue so 0.1 + 0.2 balances to 0.3', () => {
		const ledger = [
			createStockLedger(
				{
					item_id: 'item:rice',
					qty: 0.1,
					unit: 'kg',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			),
			createStockLedger(
				{
					item_id: 'item:rice',
					qty: 0.2,
					unit: 'kg',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			)
		];
		expect(stockBalance(ledger).get('item:rice')).toBe('0.3');
	});

	it('rejects a zero-quantity ledger entry', () => {
		expect(() =>
			createStockLedger(
				{ item_id: 'item:rice', qty: 0, unit: 'kg', reason: 'adjust', adjust_reason: 'found' },
				ctx
			)
		).toThrow();
	});
});

describe('stock_ledger schema_v + reason enum (CR-032 / draft-lot-produced-at)', () => {
	// Writer stamps schema_v 7 (CR-234); legacy rows through schema_v 5 remain readable.
	it('stamps schema_v 7 on new ledger rows', () => {
		const entry = createStockLedger(
			{
				item_id: 'item:rice',
				qty: 5,
				unit: 'kg',
				reason: 'receive',
				ref_id: 'distribution_log:fixture'
			},
			ctx
		);
		expect(entry.schema_v).toBe(7);
		expect(entry.lot?.produced_at).toBe(entry.occurred_at);
	});

	it('defaults lot.produced_at to occurred_at on inbound when omitted', () => {
		const entry = createStockLedger(
			{
				item_id: 'item:rice',
				qty: 5,
				unit: 'kg',
				reason: 'receive',
				ref_id: 'distribution_log:fixture',
				lot: { note: 'Zone A' },
				occurred_at: '2026-09-26T08:00:00.000Z'
			},
			ctx
		);
		expect(entry.lot).toEqual({
			note: 'Zone A',
			produced_at: '2026-09-26T08:00:00.000Z'
		});
	});

	it('preserves an explicit lot.produced_at', () => {
		const entry = createStockLedger(
			{
				item_id: 'item:rice',
				qty: 5,
				unit: 'kg',
				reason: 'receive',
				ref_id: 'distribution_log:fixture',
				lot: { produced_at: '2026-09-20T00:00:00.000Z' },
				occurred_at: '2026-09-26T08:00:00.000Z'
			},
			ctx
		);
		expect(entry.lot?.produced_at).toBe('2026-09-20T00:00:00.000Z');
	});

	it('does not invent produced_at on outbound distribute rows', () => {
		const entry = createStockLedger(
			{
				item_id: 'item:rice',
				qty: -2,
				unit: 'kg',
				reason: 'distribute',
				ref_id: 'requisition_ticket:fixture',
				lot_ref: 'stock_ledger:inbound'
			},
			ctx
		);
		expect(entry.lot).toBeUndefined();
		expect(entry.schema_v).toBe(7);
	});

	it('accepts `distribution_return` as a valid reason (CR-059)', () => {
		expect(ledgerReasonSchema.safeParse('distribution_return').success).toBe(true);
	});

	it('rejects malformed persisted ledger documents at a signed-sum boundary', () => {
		const entry = createStockLedger(
			{
				item_id: 'item:rice',
				qty: 5,
				unit: 'kg',
				reason: 'receive',
				ref_id: 'distribution_log:fixture'
			},
			ctx
		);

		expect(parseStockLedger(entry)).toEqual(entry);
		expect(() => parseStockLedger({ ...entry, qty: 'not-a-quantity' })).toThrow();
		expect(() => parseStockLedger({ ...entry, qty: 5 })).toThrow();
		expect(() => parseStockLedger({ ...entry, type: 'donation' })).toThrow();
	});

	it('reads compatible schema_v 2 ledgers', () => {
		const entry = createStockLedger(
			{
				item_id: 'item:rice',
				qty: '1',
				unit: 'kg',
				reason: 'adjust',
				adjust_reason: 'found',
				ref_id: null
			},
			ctx
		);
		const legacy = { ...entry, schema_v: 2 as const };
		expect(parseStockLedger(legacy).schema_v).toBe(2);
		expect(ledgerReasonSchema.safeParse('purchase').success).toBe(false);
	});
});

// CR-055 R1/R2/R6 — the reason ↔ ref_id table, enforced on write. Every reason
// gets both an accept and a reject case; the table below IS the spec table, so a
// new reason that is not listed here fails to compile.
describe('stock_ledger reason ↔ ref_id invariant (CR-055)', () => {
	const base = { item_id: 'item:rice', qty: 5, unit: 'kg' } as const;
	const write = (reason: LedgerReason, ref_id: string | null) => {
		const common = {
			...base,
			qty: reason === 'distribute' ? -5 : base.qty,
			ref_id,
			...(reason === 'distribute' || reason === 'distribution_return'
				? { lot_ref: 'stock_ledger:PHYSICALLOT' }
				: {})
		};
		return reason === 'adjust'
			? createStockLedger({ ...common, reason, adjust_reason: 'found' }, ctx)
			: createStockLedger({ ...common, reason }, ctx);
	};

	const cases: Record<LedgerReason, { valid: string | null; invalid: string | null }> = {
		donation: { valid: 'donation:01J', invalid: 'stock_transfer:01J' },
		requisition: { valid: 'kitchen_requisition:01J', invalid: 'donation:01J' },
		transfer_in: { valid: 'stock_transfer:01J', invalid: 'transfer:01J' },
		transfer_out: { valid: 'stock_transfer:01J', invalid: null },
		adjust: { valid: null, invalid: 'donation:01J' },
		distribute: { valid: 'requisition_ticket:01J', invalid: 'distribution_batch:01J' },
		distribution_return: { valid: 'distribution_batch:01J', invalid: 'donation:01J' },
		receive: { valid: 'bulk_return_pool:01J', invalid: null }
	};

	for (const [reason, { valid, invalid }] of Object.entries(cases) as [
		LedgerReason,
		{ valid: string | null; invalid: string | null }
	][]) {
		it(`accepts ${reason} with ${valid ?? 'no'} ref_id`, () => {
			expect(write(reason, valid).ref_id).toBe(valid);
		});

		it(`rejects ${reason} with ${invalid ?? 'no'} ref_id`, () => {
			expect(() => write(reason, invalid)).toThrow();
		});
	}

	// CR-141 — requisition now accepts either the legacy doc type or the new
	// unified ticket, so old rows stay valid while new writes move to tickets.
	it('accepts distribution_return from a requisition ticket but never a direct issue (CR-208)', () => {
		expect(write('distribution_return', 'requisition_ticket:01J').ref_id).toBe(
			'requisition_ticket:01J'
		);
		expect(() => write('distribution_return', 'requisition_ticket:direct-01J')).toThrow(
			/requisition_ticket:direct-/
		);
		expect(isCanonicalLedgerRef('distribution_return', 'requisition_ticket:direct-01J')).toBe(
			false
		);
	});

	it('accepts requisition with a requisition_ticket: ref_id (CR-141)', () => {
		expect(write('requisition', 'requisition_ticket:01J').ref_id).toBe('requisition_ticket:01J');
	});

	it('rejects a reason that requires a ref_id when none is given', () => {
		expect(() => createStockLedger({ ...base, reason: 'donation' }, ctx)).toThrow();
	});

	it('reports the failure on the ref_id field so forms can show it inline', () => {
		const result = stockLedgerInputSchema.safeParse({ ...base, reason: 'adjust', ref_id: 'x:1' });
		expect(result.success).toBe(false);
		expect(result.error?.issues[0].path).toEqual(['ref_id']);
	});

	it('enforces Ticket-era references on normal writes and isolates legacy Flow 2 compatibility', () => {
		const ticketRef = 'requisition_ticket:01J00000000000000000000000';
		const logRef = 'distribution_log:01J00000000000000000000000';
		const poolRef = 'bulk_return_pool:01J00000000000000000000000';

		expect(() =>
			createStockLedger({ ...base, reason: 'requisition', ref_id: ticketRef }, ctx)
		).not.toThrow();
		expect(() =>
			createStockLedger(
				{
					...base,
					qty: -5,
					reason: 'distribute',
					ref_id: 'distribution_batch:LEGACY',
					lot_ref: 'stock_ledger:PHYSICALLOT'
				},
				ctx
			)
		).toThrow();
		expect(() =>
			createLegacyFlow2StockLedger(
				{
					...base,
					qty: -5,
					reason: 'distribute',
					ref_id: 'distribution_batch:LEGACY',
					lot_ref: 'stock_ledger:PHYSICALLOT'
				},
				ctx
			)
		).not.toThrow();
		expect(() =>
			createStockLedger({ ...base, reason: 'receive', ref_id: logRef }, ctx)
		).not.toThrow();
		expect(() =>
			createStockLedger({ ...base, reason: 'receive', ref_id: poolRef }, ctx)
		).not.toThrow();
		expect(() => createStockLedger({ ...base, reason: 'receive', ref_id: null }, ctx)).toThrow();
		expect(() =>
			createStockLedger(
				{
					...base,
					qty: -5,
					reason: 'distribute',
					ref_id: 'requisition_ticket:',
					lot_ref: 'stock_ledger:PHYSICALLOT'
				},
				ctx
			)
		).toThrow();
		expect(() =>
			createStockLedger({ ...base, reason: 'receive', ref_id: 'distribution_log:' }, ctx)
		).toThrow();
		expect(() =>
			createLegacyFlow2StockLedger({ ...base, reason: 'receive', ref_id: null }, ctx)
		).not.toThrow();
		expect(() =>
			createStockLedger({ ...base, reason: 'transfer_out', ref_id: ticketRef }, ctx)
		).not.toThrow();
	});

	// R5 — the guard is write-only. Rows written before it existed still have to
	// flow through the read paths untouched.
	it('still sums a pre-existing row that violates the invariant', () => {
		const legal = write('receive', 'distribution_log:01J');
		const illegal = {
			...legal,
			_id: 'stock_ledger:legacy',
			reason: 'adjust' as const,
			ref_id: 'x:1'
		};
		expect(stockBalance([legal, illegal]).get('item:rice')).toBe('10');
	});

	it('still reserves against a legacy donation row whose ref_id is malformed', () => {
		// pre-invariant rows used a truncated prefix; `calculateReserved` must keep
		// reading them rather than throwing or silently dropping the donation
		const donation: Donation = {
			...declaredItemsDonation(),
			_id: 'donation:legacy-A',
			status: 'received',
			items: [{ item_id: 'item:water', qty: '20', unit: 'ขวด' }]
		};
		const malformed = {
			...write('receive', 'distribution_log:fixture'),
			reason: 'donation' as const,
			ref_id: 'don:legacy-A'
		};

		// the malformed pointer does not match the donation, so it stays unkeyed
		expect(calculateReserved([donation], [malformed]).get('item:water')).toBe('20');
		// and the read path did not throw on the way through
		expect(keyedDonationIds([malformed]).has('don:legacy-A')).toBe(true);
	});
});

// schema.md §2.16 — the receipt status is derived from the ledger, never stored,
// so the badge can't drift from the balance shown beside it (T-14 DoD).

describe('openNeeds', () => {
	it('subtracts active donations and drops satisfied needs', () => {
		const campaign = createCampaign(
			{
				title: 'น้ำดื่ม',
				needs: [
					{ item_id: 'item:water', qty_target: 100, unit: 'bottle' },
					{ item_id: 'item:rice', qty_target: 50, unit: 'kg' }
				]
			},
			ctx
		);
		const donations: Donation[] = [
			{
				...declaredItemsDonation(),
				campaign_id: campaign._id,
				status: 'declared',
				items: [{ item_id: 'item:water', qty: '100', unit: 'ขวด' }]
			}
		];
		const remaining = openNeeds(campaign, donations, []);
		// water fully covered → dropped; rice untouched → remains
		expect(remaining).toHaveLength(1);
		expect(remaining[0].item_id).toBe('item:rice');
		expect(remaining[0].qty_target).toBe('50');
	});

	it('subtracts on-hand stock and active reservations correctly', () => {
		const campaign = createCampaign(
			{
				title: 'ของยังชีพ',
				needs: [
					{ item_id: 'item:water', qty_target: 100, unit: 'bottle' },
					{ item_id: 'item:rice', qty_target: 50, unit: 'kg' }
				]
			},
			ctx
		);

		const stockLedgers = [
			createStockLedger(
				{
					item_id: 'item:water',
					qty: 30,
					unit: 'ขวด',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			)
		];

		const donations: Donation[] = [
			{
				...declaredItemsDonation(),
				campaign_id: campaign._id,
				status: 'declared',
				items: [{ item_id: 'item:water', qty: '40', unit: 'ขวด' }]
			}
		];

		const remaining = openNeeds(campaign, donations, stockLedgers);

		expect(remaining).toHaveLength(2);
		const waterNeed = remaining.find((r) => r.item_id === 'item:water');
		expect(waterNeed?.qty_target).toBe('30');
	});

	it('filters out closed needs and closed campaigns', () => {
		const campaign = createCampaign(
			{
				title: 'ของยังชีพ',
				needs: [
					{ item_id: 'item:water', qty_target: 100, unit: 'bottle', status: 'closed' },
					{ item_id: 'item:rice', qty_target: 50, unit: 'kg', status: 'open' }
				]
			},
			ctx
		);

		const remaining = openNeeds(campaign, [], []);
		// item:water is closed -> dropped; item:rice is open -> remains
		expect(remaining).toHaveLength(1);
		expect(remaining[0].item_id).toBe('item:rice');

		// If the entire campaign is closed
		const closedCampaign = {
			...campaign,
			status: 'closed' as const
		};
		const remainingClosed = openNeeds(closedCampaign, [], []);
		expect(remainingClosed).toHaveLength(0);
	});
});

// CR-055 R4 — what the receive form's picker is allowed to offer. The picker is
// the reason `ref_id` can no longer be mistyped, so the filter deciding what
// goes in it carries the same weight as the write guard itself.
describe('keyableDonations + keyedDonationIds (CR-055 R4)', () => {
	const donation = (over: Partial<Donation>): Donation => ({
		...declaredItemsDonation(),
		...over
	});

	const keyedRow = (refId: string | null, reason: LedgerReason = 'donation') => ({
		...createStockLedger(
			{
				item_id: 'item:rice',
				qty: '10',
				unit: 'kg',
				reason: 'receive',
				ref_id: 'distribution_log:fixture'
			},
			ctx
		),
		reason,
		ref_id: refId
	});

	it('collects the donation ids that already have a donation ledger row', () => {
		const keyed = keyedDonationIds([
			keyedRow('donation:A'),
			keyedRow('stock_transfer:P', 'transfer_in'),
			keyedRow(null, 'adjust')
		]);
		expect([...keyed]).toEqual(['donation:A']);
	});

	it('offers declared and unkeyed received donations', () => {
		const declared = donation({ _id: 'donation:A', status: 'declared' });
		const received = donation({ _id: 'donation:B', status: 'received' });
		const offered = keyableDonations([declared, received], []);
		expect(offered.map((d) => d._id)).toEqual(['donation:A', 'donation:B']);
	});

	it('drops a donation once a ledger row keys it', () => {
		const declared = donation({ _id: 'donation:A', status: 'declared' });
		const keyed = donation({ _id: 'donation:B', status: 'received' });
		const offered = keyableDonations([declared, keyed], [keyedRow('donation:B')]);
		expect(offered.map((d) => d._id)).toEqual(['donation:A']);
	});

	it('drops terminal donations and money donations', () => {
		const expired = donation({ _id: 'donation:A', status: 'expired' });
		const cancelled = donation({ _id: 'donation:B', status: 'cancelled' });
		const money = donation({ _id: 'donation:C', kind: 'money', items: undefined });
		expect(keyableDonations([expired, cancelled, money], [])).toEqual([]);
	});

	it('is not fooled by a ledger row pointing at another doc type', () => {
		const declared = donation({ _id: 'donation:A', status: 'declared' });
		// a transfer_in row must not un-offer a donation
		const offered = keyableDonations([declared], [keyedRow('stock_transfer:A', 'transfer_in')]);
		expect(offered.map((d) => d._id)).toEqual(['donation:A']);
	});
});

describe('calculateReserved', () => {
	it('sums declared and unkeyed received donations, ignoring keyed, expired, cancelled, or mismatched campaigns', () => {
		const campaignA = 'camp-A';
		const campaignB = 'camp-B';

		// 1. Declared donation for Campaign A
		const donationDeclared: Donation = {
			...declaredItemsDonation(),
			_id: 'don:declared-A',
			campaign_id: campaignA,
			status: 'declared',
			items: [{ item_id: 'item:water', qty: '50', unit: 'ขวด' }]
		};

		// 2. Unkeyed received donation for Campaign A
		const donationUnkeyedReceived: Donation = {
			...declaredItemsDonation(),
			_id: 'donation:unkeyed-A',
			campaign_id: campaignA,
			status: 'received',
			items: [{ item_id: 'item:water', qty: '30', unit: 'ขวด' }]
		};

		// 3. Keyed received donation for Campaign A (has ledger entry)
		const donationKeyedReceived: Donation = {
			...declaredItemsDonation(),
			_id: 'donation:keyed-A',
			campaign_id: campaignA,
			status: 'received',
			items: [{ item_id: 'item:water', qty: '20', unit: 'ขวด' }]
		};

		// 4. Mismatched campaign donation
		const donationOtherCampaign: Donation = {
			...declaredItemsDonation(),
			_id: 'don:other-B',
			campaign_id: campaignB,
			status: 'declared',
			items: [{ item_id: 'item:water', qty: '100', unit: 'ขวด' }]
		};

		// 5. Expired donation
		const donationExpired: Donation = {
			...declaredItemsDonation(),
			_id: 'don:expired-A',
			campaign_id: campaignA,
			status: 'expired',
			items: [{ item_id: 'item:water', qty: '40', unit: 'ขวด' }]
		};

		// 6. Cancelled donation
		const donationCancelled: Donation = {
			...declaredItemsDonation(),
			_id: 'don:cancelled-A',
			campaign_id: campaignA,
			status: 'cancelled',
			items: [{ item_id: 'item:water', qty: '40', unit: 'ขวด' }]
		};

		const donations = [
			donationDeclared,
			donationUnkeyedReceived,
			donationKeyedReceived,
			donationOtherCampaign,
			donationExpired,
			donationCancelled
		];

		// Ledger indicating that donationKeyedReceived has been keyed
		const stockLedgers = [
			createStockLedger(
				{
					item_id: 'item:water',
					qty: 20,
					unit: 'ขวด',
					reason: 'donation',
					ref_id: 'donation:keyed-A'
				},
				ctx
			)
		];

		// When campaignId matches campaignA
		const reservedA = calculateReserved(donations, stockLedgers, campaignA);
		// Should include declared (50) + unkeyed received (30) = 80
		expect(reservedA.get('item:water')).toBe('80');

		// When campaignId matches campaignB
		const reservedB = calculateReserved(donations, stockLedgers, campaignB);
		expect(reservedB.get('item:water')).toBe('100');

		// When no campaignId is passed, should sum all campaigns
		const reservedAll = calculateReserved(donations, stockLedgers);
		// Should include campaignA (80) + campaignB (100) = 180
		expect(reservedAll.get('item:water')).toBe('180');
	});

	// #689: the back-office board counted these under every campaign asking for the item
	// (and guessed the item from the text) while the public board and the quota counter
	// counted them nowhere, so "จองแล้ว" ran ahead of what donors had booked.
	it('leaves a donation with no campaign out of every campaign', () => {
		const donations: Donation[] = [
			{
				...declaredItemsDonation(),
				_id: 'don:public-1',
				campaign_id: null,
				status: 'declared',
				items: [{ item_id: 'item:rice', qty: '15', unit: 'kg' }]
			}
		];

		expect(calculateReserved(donations, [], 'camp-any').get('item:rice')).toBeUndefined();
	});

	it('does not guess an item from free text', () => {
		const donations: Donation[] = [
			{
				...declaredItemsDonation(),
				_id: 'don:public-2',
				campaign_id: 'camp-a',
				status: 'declared',
				items: [{ free_text: 'น้ำดื่ม', qty: '25', unit: 'bottle' }]
			}
		];

		const reserved = calculateReserved(donations, [], 'camp-a');
		expect(reserved.get('item:water')).toBeUndefined();
		expect(reserved.size).toBe(0);
	});

	it('still totals every campaign when no campaign is given', () => {
		const donations: Donation[] = [
			{
				...declaredItemsDonation(),
				_id: 'don:no-campaign',
				campaign_id: null,
				status: 'declared',
				items: [{ item_id: 'item:rice', qty: '15', unit: 'kg' }]
			}
		];

		expect(calculateReserved(donations, []).get('item:rice')).toBe('15');
	});

	it('returns the reserved quota once a donation is expired past its TTL (T-21)', () => {
		const donation: Donation = {
			...declaredItemsDonation(),
			_id: 'don:ttl',
			campaign_id: 'camp-ttl',
			status: 'declared',
			items: [{ item_id: 'item:rice', qty: '30', unit: 'kg' }]
		};

		// While declared, the quota is held.
		expect(calculateReserved([donation], [], 'camp-ttl').get('item:rice')).toBe('30');

		// After the TTL job flips it to expired, the quota is released.
		const expired = expireDonation(donation);
		expect(calculateReserved([expired], [], 'camp-ttl').get('item:rice')).toBeUndefined();
	});
});

describe('Donation Cut-off (T-22) threshold crossing', () => {
	it('Should automatically cut off when On-hand + Reserved >= Target', () => {
		// Case A: Total is less than target (On-hand 40 + Reserved 50 = 90 < 100) -> Still open (false)
		expect(isNeedCutOff(100, 40, 50, 'open', 'open')).toBe(false);

		// Case B: Total equals the target exactly (On-hand 50 + Reserved 50 = 100 >= 100) -> Cut off immediately (true)
		expect(isNeedCutOff(100, 50, 50, 'open', 'open')).toBe(true);

		// Case C: Total exceeds the target (On-hand 60 + Reserved 50 = 110 >= 100) -> Cut off immediately (true)
		expect(isNeedCutOff(100, 60, 50, 'open', 'open')).toBe(true);

		// Case D: float residue that undershoots target without rounding still cuts off
		let noisySum = 0;
		for (let i = 0; i < 10; i++) noisySum += 0.1; // 0.999…9 in IEEE-754
		expect(noisySum < 1).toBe(true);
		expect(isNeedCutOff(1, noisySum, 0, 'open', 'open')).toBe(true);
	});

	it('Should automatically reopen when inventory drops below target due to distribution', () => {
		// First: Inventory exceeds target (On-hand 120 + Reserved 0 >= 100) -> Cut off (true)
		expect(isNeedCutOff(100, 120, 0, 'open', 'open')).toBe(true);

		// Later: Staff distributed items to evacuees, leaving 80 items (On-hand 80 + Reserved 0 < 100) -> Must reopen (false)
		expect(isNeedCutOff(100, 80, 0, 'open', 'open')).toBe(false);
	});

	it('Should always remain closed if the campaign or the need is manually closed (Manual Override)', () => {
		// Case A: Campaign status is 'closed', need status is 'open' -> Must cut off (true)
		expect(isNeedCutOff(100, 10, 10, 'open', 'closed')).toBe(true);

		// Case B: Campaign status is 'open', need status is 'closed' -> Must cut off (true)
		expect(isNeedCutOff(100, 10, 10, 'closed', 'open')).toBe(true);

		// Case C: Both are closed -> Must cut off (true)
		expect(isNeedCutOff(100, 10, 10, 'closed', 'closed')).toBe(true);
	});
});

// #816/#817 — the needs board splits "takes no more" by cause. A stored close always
// wins (the docs carry no reason, so it cannot be told apart from a target that was met);
// otherwise "reached" is derived live from on-hand + reserved ≥ target.
describe('needCloseState', () => {
	it('below target stays open', () => {
		expect(needCloseState(100, 40, 50, 'open', 'open')).toBe('open');
	});

	it('reached counts reservations, at and over the target', () => {
		expect(needCloseState(100, 50, 50, 'open', 'open')).toBe('reached');
		expect(needCloseState(100, 60, 50, 'open', 'open')).toBe('reached');
		expect(needCloseState(100, 0, 100, 'open', 'open')).toBe('reached');
	});

	it('a need closed before its target is closed', () => {
		expect(needCloseState(100, 10, 10, 'closed', 'open')).toBe('closed');
	});

	it('a closed need stays closed when stock later passes the target', () => {
		expect(needCloseState(100, 150, 0, 'closed', 'open')).toBe('closed');
	});

	it('releasing a reservation reopens a reached need', () => {
		expect(needCloseState(100, 60, 50, 'open', 'open')).toBe('reached');
		expect(needCloseState(100, 60, 0, 'open', 'open')).toBe('open');
	});

	it('distributing stock below target reopens it', () => {
		expect(needCloseState(100, 120, 0, 'open', 'open')).toBe('reached');
		expect(needCloseState(100, 80, 0, 'open', 'open')).toBe('open');
	});

	it('a reached need closed by hand is closed', () => {
		const campaign = createCampaign(
			{ title: 'น้ำ', needs: [{ item_id: 'item:water', qty_target: 100, unit: 'bottle' }] },
			ctx
		);
		const need = forceCutOffNeed(campaign, 'item:water', 'คลังเต็ม').needs[0];
		expect(needCloseState(need.qty_target, 100, 0, need.status, campaign.status)).toBe('closed');
	});

	it('a closed campaign closes every need, whatever the stock', () => {
		expect(needCloseState(100, 10, 10, 'open', 'closed')).toBe('closed');
		expect(needCloseState(100, 200, 0, 'open', 'closed')).toBe('closed');
		expect(needCloseState(100, 10, 10, 'closed', 'closed')).toBe('closed');
	});

	it('reopening with stock already at target lands on reached, not open', () => {
		const campaign = createCampaign(
			{ title: 'น้ำ', needs: [{ item_id: 'item:water', qty_target: 100, unit: 'bottle' }] },
			ctx
		);
		const reopened = reopenNeed(forceCutOffNeed(campaign, 'item:water', 'คลังเต็ม'), 'item:water');
		const need = reopened.needs[0];
		expect(needCloseState(need.qty_target, '100', '0', need.status, reopened.status)).toBe(
			'reached'
		);
	});

	it('decimal quantity strings and float residue', () => {
		expect(needCloseState('1.5', '1', '0.5', 'open', 'open')).toBe('reached');
		expect(needCloseState('1.5', '1', '0.49', 'open', 'open')).toBe('open');
		let noisySum = 0;
		for (let i = 0; i < 10; i++) noisySum += 0.1;
		expect(needCloseState(1, noisySum, 0, 'open', 'open')).toBe('reached');
		expect(needCloseState('0', '0', '0', 'open', 'open')).toBe('reached');
	});

	it.each([
		[100, 40, 50, 'open', 'open'],
		[100, 50, 50, 'open', 'open'],
		[100, 10, 10, 'closed', 'open'],
		[100, 150, 0, 'closed', 'open'],
		[100, 200, 0, 'open', 'closed'],
		['1.5', '1', '0.49', 'open', 'open'],
		['1.5', '1', '0.5', 'open', 'open'],
		['0', '0', '0', 'open', 'open']
	] as const)('A10b — isNeedCutOff(%s, %s, %s, %s, %s) is "not open"', (t, h, r, n, c) => {
		expect(isNeedCutOff(t, h, r, n, c)).toBe(needCloseState(t, h, r, n, c) !== 'open');
	});

	it('deriveNeedAvailability carries close_state next to is_cut_off', () => {
		const campaign = createCampaign(
			{
				title: 'ของยังชีพ',
				needs: [
					{ item_id: 'item:water', qty_target: 100, unit: 'bottle', status: 'open' },
					{ item_id: 'item:rice', qty_target: 20, unit: 'kg', status: 'open' },
					{ item_id: 'item:soap', qty_target: 50, unit: 'piece', status: 'closed' }
				]
			},
			ctx
		);
		const ledgers = [
			createStockLedger(
				{
					item_id: 'item:water',
					qty: 30,
					unit: 'ขวด',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			),
			createStockLedger(
				{
					item_id: 'item:rice',
					qty: 25,
					unit: 'kg',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			)
		];
		const byItem = new Map(
			deriveNeedAvailability(campaign, [], ledgers).map((a) => [a.item_id, a])
		);
		expect(byItem.get('item:water')?.close_state).toBe('open');
		expect(byItem.get('item:rice')?.close_state).toBe('reached');
		expect(byItem.get('item:soap')?.close_state).toBe('closed');
		for (const avail of byItem.values()) {
			expect(avail.is_cut_off).toBe(avail.close_state !== 'open');
		}
	});
});

describe('deriveNeedAvailability', () => {
	it('correctly maps campaign needs to their availability status', () => {
		const campaign = createCampaign(
			{
				title: 'ของยังชีพ',
				needs: [
					{ item_id: 'item:water', qty_target: 100, unit: 'bottle', status: 'open' },
					{ item_id: 'item:rice', qty_target: 50, unit: 'kg', status: 'open' }
				]
			},
			ctx
		);

		const stockLedgers = [
			createStockLedger(
				{
					item_id: 'item:water',
					qty: 30,
					unit: 'ขวด',
					reason: 'receive',
					ref_id: 'distribution_log:fixture'
				},
				ctx
			)
		];

		const donations: Donation[] = [
			{
				...declaredItemsDonation(),
				campaign_id: campaign._id,
				status: 'declared',
				items: [{ item_id: 'item:water', qty: '40', unit: 'ขวด' }]
			}
		];

		const availability = deriveNeedAvailability(campaign, donations, stockLedgers);
		expect(availability).toHaveLength(2);

		const waterAvail = availability.find((a) => a.item_id === 'item:water');
		expect(waterAvail).toBeDefined();
		expect(waterAvail?.qty_on_hand).toBe('30');
		expect(waterAvail?.qty_reserved).toBe('40');
		expect(waterAvail?.qty_remaining).toBe('30');
		expect(waterAvail?.is_cut_off).toBe(false);

		const riceAvail = availability.find((a) => a.item_id === 'item:rice');
		expect(riceAvail).toBeDefined();
		expect(riceAvail?.qty_on_hand).toBe('0');
		expect(riceAvail?.qty_reserved).toBe('0');
		expect(riceAvail?.qty_remaining).toBe('50');
		expect(riceAvail?.is_cut_off).toBe(false);
	});

	it('offers nothing more on a need staff closed by hand', () => {
		const campaign = createCampaign(
			{
				title: 'ของยังชีพ',
				needs: [{ item_id: 'item:rice', qty_target: 50, unit: 'kg', status: 'closed' }]
			},
			ctx
		);

		const [rice] = deriveNeedAvailability(campaign, [], []);

		expect(rice.is_cut_off).toBe(true);
		expect(rice.qty_remaining).toBe('0');
	});

	it('offers nothing on any need once the whole campaign is closed', () => {
		const campaign = {
			...createCampaign(
				{
					title: 'ของยังชีพ',
					needs: [{ item_id: 'item:rice', qty_target: 50, unit: 'kg' }]
				},
				ctx
			),
			status: 'closed' as const
		};

		const [rice] = deriveNeedAvailability(campaign, [], []);

		expect(rice.is_cut_off).toBe(true);
		expect(rice.qty_remaining).toBe('0');
	});
});

describe('createReceiveEntry', () => {
	it('maps sources to correct reasons, each with the ref_id its reason requires', () => {
		// The ref_id column is not decoration: CR-055 R2 pairs each reason with the
		// kind of doc it may point at, and R9 makes this schema reject a mismatch.
		const cases = [
			{ source: 'donation', reason: 'donation', ref_id: DONATION_REF },
			{ source: 'transfer_in', reason: 'transfer_in', ref_id: 'stock_transfer:01JFIXTUREXFER' },
			{ source: 'manual', reason: 'adjust', ref_id: null }
		] as const;

		for (const { source, reason, ref_id } of cases) {
			const entry = createReceiveEntry(
				{
					item_id: 'item:rice',
					qty: 5,
					unit: 'kg',
					source: source as ReceiveSource,
					ref_id
				},
				ctx
			);
			expect(entry.reason).toBe(reason);
			expect(entry.ref_id).toBe(ref_id);
		}
	});

	it('rejects zero quantity', () => {
		expect(() =>
			createReceiveEntry(
				{
					item_id: 'item:rice',
					qty: 0,
					unit: 'kg',
					source: 'donation',
					ref_id: DONATION_REF
				},
				ctx
			)
		).toThrow();
	});

	it('rejects negative quantity', () => {
		expect(() =>
			createReceiveEntry(
				{
					item_id: 'item:rice',
					qty: -5,
					unit: 'kg',
					source: 'donation',
					ref_id: DONATION_REF
				},
				ctx
			)
		).toThrow();
	});

	it('accepts optional lot.expiry and lot.note', () => {
		const entry = createReceiveEntry(
			{
				item_id: 'item:rice',
				qty: 10,
				unit: 'kg',
				source: 'donation',
				ref_id: DONATION_REF,
				lot: {
					expiry: '2026-12-31T00:00:00Z',
					note: 'Zone A'
				},
				occurred_at: '2026-09-26T08:00:00.000Z'
			},
			ctx
		);
		expect(entry.lot).toEqual({
			expiry: '2026-12-31T00:00:00Z',
			note: 'Zone A',
			produced_at: '2026-09-26T08:00:00.000Z'
		});
	});

	it('defaults produced_at when lot is omitted on receive', () => {
		const entry = createReceiveEntry(
			{
				item_id: 'item:rice',
				qty: 10,
				unit: 'kg',
				source: 'donation',
				ref_id: DONATION_REF,
				occurred_at: '2026-09-26T08:00:00.000Z'
			},
			ctx
		);
		expect(entry.lot).toEqual({ produced_at: '2026-09-26T08:00:00.000Z' });
	});

	it('permits missing lot.expiry for perishable items (validation is deferred to UI layer)', () => {
		// INVARIANT: caller (UI) must enforce perishable -> lot.expiry required.
		// Domain layer doesn't have SupplyItem catalog access to check if it's perishable.
		// We explicitly verify that the domain layer allows it.
		const entry = createReceiveEntry(
			{
				item_id: 'item:milk', // Pretend milk is perishable
				qty: 5,
				unit: 'ขวด',
				source: 'donation',
				ref_id: DONATION_REF,
				occurred_at: '2026-09-26T08:00:00.000Z'
				// missing lot.expiry
			},
			ctx
		);
		expect(entry.lot).toEqual({ produced_at: '2026-09-26T08:00:00.000Z' });
	});
});

describe('createDistributeEntry', () => {
	it('creates valid distribute entry with negative qty and distribute reason', () => {
		const entry = createDistributeEntry(
			{
				item_id: 'item:water',
				qty: 5,
				unit: 'ขวด',
				ref_id: 'requisition_ticket:TICKET1',
				lot_ref: 'stock_ledger:LOT1',
				note: 'Zone B'
			},
			ctx
		);

		expect(entry.type).toBe('stock_ledger');
		expect(entry.item_id).toBe('item:water');
		expect(entry.qty).toBe('-5'); // Must be negative
		expect(entry.reason).toBe('distribute');
		expect(entry.ref_id).toBe('requisition_ticket:TICKET1');
		expect(entry.lot_ref).toBe('stock_ledger:LOT1');
		expect(entry.lot).toEqual({ note: 'Zone B' });
		expect(entry.shelter_code).toBe(ctx.shelterCode);
	});

	it('keeps a note-bearing entry on an explicit deterministic ID', () => {
		const entry = createDistributeEntry(
			{
				item_id: 'item:rice',
				qty: 10,
				unit: 'kg',
				ref_id: 'requisition_ticket:TICKET1',
				lot_ref: 'stock_ledger:LOT1',
				note: 'ครัวกลาง'
			},
			ctx,
			'DETERMINISTIC-OUT'
		);

		expect(entry.qty).toBe('-10');
		expect(entry._id).toBe('stock_ledger:DETERMINISTIC-OUT');
		expect(entry.lot).toEqual({ note: 'ครัวกลาง' });
	});

	describe('AC-E1 / FR-E1: a direct issue must name its destination', () => {
		const base = {
			item_id: 'item:rice',
			qty: '2',
			unit: 'kg',
			ref_id: 'requisition_ticket:direct-01JTEST',
			lot_ref: 'stock_ledger:LOT1'
		};

		it('rejects a missing note', () => {
			const result = distributeInputSchema.safeParse(base);
			expect(result.success).toBe(false);
			// @ts-expect-error -- `note` is required, so the compiler rejects this input too
			expect(() => createDistributeEntry(base, ctx)).toThrow();
		});

		it.each(['', '   ', '\t\n'])('rejects a blank note %j', (note) => {
			expect(distributeInputSchema.safeParse({ ...base, note }).success).toBe(false);
			expect(() => createDistributeEntry({ ...base, note }, ctx)).toThrow();
		});

		it('rejects a note longer than 100 characters but accepts exactly 100', () => {
			expect(distributeInputSchema.safeParse({ ...base, note: 'ก'.repeat(101) }).success).toBe(
				false
			);
			expect(distributeInputSchema.safeParse({ ...base, note: 'ก'.repeat(100) }).success).toBe(
				true
			);
		});

		it('trims the destination before storing it in lot.note', () => {
			const entry = createDistributeEntry({ ...base, note: '  โซน A  ' }, ctx);
			expect(entry.lot).toEqual({ note: 'โซน A' });
		});
	});

	it('FR-E4: a legacy distribute row without a note still projects', () => {
		const inbound = createReceiveEntry(
			{
				item_id: 'item:rice',
				qty: '10',
				unit: 'kg',
				source: 'donation',
				ref_id: DONATION_REF,
				occurred_at: '2026-01-01T00:00:00Z'
			},
			ctx,
			'LEGACY-IN'
		);
		const legacyOut = createStockLedger(
			{
				item_id: 'item:rice',
				qty: '-4',
				unit: 'kg',
				reason: 'distribute',
				ref_id: 'requisition_ticket:OLD',
				lot_ref: inbound.lot_ref!,
				occurred_at: '2026-01-02T00:00:00Z'
			},
			ctx,
			'LEGACY-OUT'
		);
		expect(legacyOut.lot).toBeUndefined();
		expect(projectStockLotBalances([inbound, legacyOut])[0]).toMatchObject({ qty: '6' });
	});

	it('rejects zero or negative quantity inputs', () => {
		expect(() =>
			createDistributeEntry(
				{
					note: 'ครัวกลาง',
					item_id: 'item:water',
					qty: 0,
					unit: 'ขวด',
					ref_id: 'requisition_ticket:TICKET1',
					lot_ref: 'stock_ledger:LOT1'
				},
				ctx
			)
		).toThrow();

		expect(() =>
			createDistributeEntry(
				{
					note: 'ครัวกลาง',
					item_id: 'item:water',
					qty: -5,
					unit: 'ขวด',
					ref_id: 'requisition_ticket:TICKET1',
					lot_ref: 'stock_ledger:LOT1'
				},
				ctx
			)
		).toThrow();
	});

	it('rejects null or wrong-prefix ref_id and requires lot_ref', () => {
		const base = { item_id: 'item:water', qty: '1', unit: 'ขวด', note: 'ครัวกลาง' };
		expect(
			distributeInputSchema.safeParse({
				...base,
				ref_id: null,
				lot_ref: 'stock_ledger:LOT1'
			}).success
		).toBe(false);
		expect(() =>
			createDistributeEntry({ ...base, ref_id: 'donation:X', lot_ref: 'stock_ledger:LOT1' }, ctx)
		).toThrow();
		expect(
			distributeInputSchema.safeParse({ ...base, ref_id: 'distribution_batch:BATCH1' }).success
		).toBe(false);
	});
});

describe('createDistributionReturnEntry', () => {
	it('creates a positive return preserving batch, lot, and deterministic ID', () => {
		const entry = createDistributionReturnEntry(
			{
				item_id: 'item:blanket',
				qty: '2.5',
				unit: 'ผืน',
				ref_id: 'distribution_batch:BATCH1',
				lot_ref: 'stock_ledger:LOT1'
			},
			ctx,
			'DETERMINISTIC-RETURN'
		);
		expect(entry._id).toBe('stock_ledger:DETERMINISTIC-RETURN');
		expect(entry.reason).toBe('distribution_return');
		expect(entry.qty).toBe('2.5');
		expect(entry.ref_id).toBe('distribution_batch:BATCH1');
		expect(entry.lot_ref).toBe('stock_ledger:LOT1');
	});

	it('accepts a requisition ticket return and refuses a direct issue (CR-208)', () => {
		const input = {
			item_id: 'item:blanket',
			qty: '2',
			unit: 'ผืน',
			lot_ref: 'stock_ledger:LOT1'
		};
		expect(
			createDistributionReturnEntry({ ...input, ref_id: 'requisition_ticket:T1' }, ctx).ref_id
		).toBe('requisition_ticket:T1');
		expect(() =>
			createDistributionReturnEntry({ ...input, ref_id: 'requisition_ticket:direct-T1' }, ctx)
		).toThrow();
	});

	it('rejects wrong ref prefixes and missing lot identity', () => {
		const base = { item_id: 'item:blanket', qty: '1', unit: 'ผืน' };
		expect(
			distributionReturnInputSchema.safeParse({
				...base,
				ref_id: 'donation:X',
				lot_ref: 'stock_ledger:LOT1'
			}).success
		).toBe(false);
		expect(
			distributionReturnInputSchema.safeParse({
				...base,
				ref_id: 'distribution_batch:BATCH1'
			}).success
		).toBe(false);
		expect(
			distributionReturnInputSchema.safeParse({
				...base,
				qty: '-1',
				ref_id: 'distribution_batch:BATCH1',
				lot_ref: 'stock_ledger:LOT1'
			}).success
		).toBe(false);
	});
});

const DISPATCH_INFO = { driver_name: 'สมชาย ใจดี', vehicle_plate: 'กข 1234 เชียงราย' };

/** A `requested` transfer from SH001 to SH002 — the starting point of every transition test. */
function requestedTransfer() {
	return createTransfer(
		{
			from_shelter: 'SH001',
			to_shelter: 'SH002',
			items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
		},
		ctx
	);
}

describe('Inter-shelter Transfers', () => {
	it('creates and dispatches a transfer', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		expect(t.status).toBe('requested');

		const { transfer: shipped, ledgers } = dispatchTransfer(t, ctx, DISPATCH_INFO);
		expect(shipped.status).toBe('shipped');
		expect(shipped.timeline.shipped).toBeDefined();
		expect(ledgers).toHaveLength(1);
		expect(ledgers[0].qty).toBe('-100'); // outbound
		expect(ledgers[0].reason).toBe('transfer_out');
	});

	it('receives a transfer completely', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		const { transfer: shipped } = dispatchTransfer(t, ctx, DISPATCH_INFO);

		const { transfer: received, ledgers } = receiveTransfer(
			shipped,
			[{ item_id: 'item:rice', qty: 100 }],
			ctx
		);

		expect(received.status).toBe('received');
		expect(received.items[0].received_qty).toBe('100');
		expect(ledgers).toHaveLength(1);
		expect(ledgers[0].qty).toBe('100');
		expect(ledgers[0].reason).toBe('transfer_in');
	});

	it('handles partial receipt (loss in transit)', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		const { transfer: shipped } = dispatchTransfer(t, ctx, DISPATCH_INFO);

		// Receiver only gets 85
		const { transfer: received, ledgers } = receiveTransfer(
			shipped,
			[{ item_id: 'item:rice', qty: 85 }],
			ctx
		);

		expect(received.status).toBe('received');
		expect(received.items[0].received_qty).toBe('85');
		expect(ledgers).toHaveLength(1);
		expect(ledgers[0].qty).toBe('85'); // Only 85 added to inventory
		expect(ledgers[0].reason).toBe('transfer_in');
	});

	it('handles zero receipt (complete loss)', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		const { transfer: shipped } = dispatchTransfer(t, ctx, DISPATCH_INFO);

		// Receiver gets 0
		const { transfer: received, ledgers } = receiveTransfer(
			shipped,
			[{ item_id: 'item:rice', qty: 0 }],
			ctx
		);

		expect(received.status).toBe('received');
		expect(received.items[0].received_qty).toBe('0');
		expect(ledgers).toHaveLength(0); // No ledger entry since nothing was added
	});

	it('rejects dispatching a transfer that is not requested', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		const { transfer: shipped } = dispatchTransfer(t, ctx, DISPATCH_INFO);
		expect(() => dispatchTransfer(shipped, ctx, DISPATCH_INFO)).toThrow();
	});

	it('rejects receiving a transfer that has not shipped', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		expect(() => receiveTransfer(t, [{ item_id: 'item:rice', qty: 100 }], ctx)).toThrow();
	});

	it('rejects receiving more than the dispatched quantity (over-receipt)', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		const { transfer: shipped } = dispatchTransfer(t, ctx, DISPATCH_INFO);

		expect(() => receiveTransfer(shipped, [{ item_id: 'item:rice', qty: 150 }], ctx)).toThrow(
			/exceeds dispatched quantity/
		);
	});

	it('keeps decimal qty exact through dispatch and receive (CR-038)', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: '0.2', unit: 'kg' }]
			},
			ctx
		);
		expect(t.items[0].qty).toBe('0.2');

		const { transfer: shipped, ledgers: out } = dispatchTransfer(t, ctx, DISPATCH_INFO);
		expect(out[0].qty).toBe('-0.2');

		// Partial receipt (0.1 of the 0.2 dispatched) — received qty can never exceed dispatched.
		const { ledgers: incoming } = receiveTransfer(
			shipped,
			[{ item_id: 'item:rice', qty: '0.1' }],
			ctx
		);
		expect(incoming[0].qty).toBe('0.1');

		// The float trap CR-038 exists to close: -0.2 + 0.1 must not drift off of -0.1
		expect(stockBalance([out[0], incoming[0]])).toEqual(new Map([['item:rice', '-0.1']]));
	});

	it('records a discrepancy reason via notes on partial receipt', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		const { transfer: shipped } = dispatchTransfer(t, ctx, DISPATCH_INFO);

		const { transfer: received } = receiveTransfer(
			shipped,
			[{ item_id: 'item:rice', qty: 85 }],
			ctx,
			'15kg damaged in transit'
		);

		expect(received.notes).toBe('15kg damaged in transit');
	});

	it('cancels a requested transfer with no ledger impact', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);

		const { transfer: cancelled } = cancelTransfer(t, { cancel_reason: 'ผู้รับแจ้งยกเลิก' });
		expect(cancelled.status).toBe('cancelled');
	});

	it('rejects cancelling a transfer that has already shipped', () => {
		const t = createTransfer(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			ctx
		);
		const { transfer: shipped } = dispatchTransfer(t, ctx, DISPATCH_INFO);
		expect(() => cancelTransfer(shipped, { cancel_reason: 'ผู้รับแจ้งยกเลิก' })).toThrow();
	});

	// ---------------------------------------------------------------- CR-089

	it('stamps schema_v 3 on a new transfer', () => {
		expect(requestedTransfer().schema_v).toBe(3);
	});

	it('records driver and plate when dispatching (FR-01, FR-02)', () => {
		const { transfer: shipped } = dispatchTransfer(requestedTransfer(), ctx, DISPATCH_INFO);
		expect(shipped.driver_name).toBe('สมชาย ใจดี');
		expect(shipped.vehicle_plate).toBe('กข 1234 เชียงราย');
	});

	it.each([
		['missing driver', { driver_name: '', vehicle_plate: 'กข 1234' }],
		['missing plate', { driver_name: 'สมชาย', vehicle_plate: '' }],
		['whitespace only', { driver_name: '   ', vehicle_plate: '   ' }]
	])('rejects dispatch with %s (FR-01)', (_label, info) => {
		expect(() => dispatchTransfer(requestedTransfer(), ctx, info)).toThrow();
	});

	it('writes no ledger when dispatch is rejected for a missing driver (FR-01)', () => {
		// The guard must run before the ledger rows are built, otherwise stock is deducted for a
		// transfer that never shipped.
		let ledgers: unknown[] | undefined;
		try {
			({ ledgers } = dispatchTransfer(requestedTransfer(), ctx, {
				driver_name: '',
				vehicle_plate: ''
			}));
		} catch {
			// expected
		}
		expect(ledgers).toBeUndefined();
	});

	it('requires a reason to cancel (FR-03)', () => {
		expect(() => cancelTransfer(requestedTransfer(), { cancel_reason: '  ' })).toThrow();
		const { transfer } = cancelTransfer(requestedTransfer(), { cancel_reason: 'ของไม่พร้อม' });
		expect(transfer.cancel_reason).toBe('ของไม่พร้อม');
	});

	it('disputes a requested transfer and stamps the timeline (FR-04, FR-11)', () => {
		const { transfer } = disputeTransfer(requestedTransfer(), ctx, {
			dispute_reason: 'รอตรวจสอบยอดก่อน'
		});
		expect(transfer.status).toBe('disputed');
		expect(transfer.dispute_reason).toBe('รอตรวจสอบยอดก่อน');
		expect(transfer.timeline.disputed?.by).toBe(ctx.createdBy);
		expect(transfer.timeline.disputed?.at).toBeTruthy();
	});

	it('requires a reason to dispute (FR-04)', () => {
		expect(() => disputeTransfer(requestedTransfer(), ctx, { dispute_reason: '' })).toThrow();
	});

	it('resumes a disputed transfer and keeps the last hold on record (FR-05, FR-11)', () => {
		const { transfer: held } = disputeTransfer(requestedTransfer(), ctx, {
			dispute_reason: 'รอตรวจสอบยอดก่อน'
		});
		const { transfer: resumed } = resumeTransfer(held);

		expect(resumed.status).toBe('requested');
		expect(resumed.dispute_reason).toBe('รอตรวจสอบยอดก่อน');
		expect(resumed.timeline.disputed).toEqual(held.timeline.disputed);
	});

	it('overwrites the previous hold when disputed a second time (FR-05, FR-11)', () => {
		const { transfer: first } = disputeTransfer(requestedTransfer(), ctx, {
			dispute_reason: 'รอบแรก'
		});
		const { transfer: resumed } = resumeTransfer(first);
		const { transfer: second } = disputeTransfer(resumed, ctx, { dispute_reason: 'รอบสอง' });

		expect(second.dispute_reason).toBe('รอบสอง');
		// One entry, not a history — the timeline holds the latest dispute only.
		expect(Object.keys(second.timeline).sort()).toEqual(['disputed', 'requested']);
	});

	it('lets a disputed transfer out only back to requested (FR-07)', () => {
		const { transfer: held } = disputeTransfer(requestedTransfer(), ctx, {
			dispute_reason: 'ระงับไว้ก่อน'
		});

		expect(() => dispatchTransfer(held, ctx, DISPATCH_INFO)).toThrow();
		expect(() => cancelTransfer(held, { cancel_reason: 'ยกเลิก' })).toThrow();
		expect(() => receiveTransfer(held, [], ctx)).toThrow();
		expect(resumeTransfer(held).transfer.status).toBe('requested');
	});

	it('rejects disputing a transfer that is not requested (FR-07)', () => {
		const { transfer: shipped } = dispatchTransfer(requestedTransfer(), ctx, DISPATCH_INFO);
		expect(() => disputeTransfer(shipped, ctx, { dispute_reason: 'สาย' })).toThrow();
	});

	it('rejects resuming a transfer that is not disputed (FR-07)', () => {
		expect(() => resumeTransfer(requestedTransfer())).toThrow();
	});
});

// CR-052 §1.6 — a manual cut-off stops donors mid-flow while the target is still
// short, so the reason is what the audit trail and the transparency report are built
// from. Enforced in the domain, not the dialog, so no caller can skip it.
describe('forceCutOffNeed + reopenNeed (T-22 manual force cut-off)', () => {
	const campaign = () =>
		createCampaign(
			{
				title: 'ของใช้จำเป็น',
				needs: [
					{ item_id: 'item:water', qty_target: 100, unit: 'bottle' },
					{ item_id: 'item:rice', qty_target: 50, unit: 'kg' }
				]
			},
			ctx
		);

	it('refuses an empty reason', () => {
		expect(() => forceCutOffNeed(campaign(), 'item:water', '')).toThrow(/reason/i);
	});

	it('refuses a whitespace-only reason', () => {
		expect(() => forceCutOffNeed(campaign(), 'item:water', '     ')).toThrow(/reason/i);
	});

	it('closes only the named need when a reason is given', () => {
		const closed = forceCutOffNeed(campaign(), 'item:water', 'พื้นที่คลังเต็ม');
		expect(closed.needs.find((n) => n.item_id === 'item:water')?.status).toBe('closed');
		expect(closed.needs.find((n) => n.item_id === 'item:rice')?.status).toBe('open');
	});

	it('does not mutate the campaign it was handed', () => {
		const original = campaign();
		forceCutOffNeed(original, 'item:water', 'พื้นที่คลังเต็ม');
		expect(original.needs.find((n) => n.item_id === 'item:water')?.status).toBe('open');
	});

	it('rejects an item the campaign does not ask for', () => {
		expect(() => forceCutOffNeed(campaign(), 'item:soap', 'พื้นที่คลังเต็ม')).toThrow(/item:soap/);
	});

	it('a closed need cuts off regardless of how far the target still is', () => {
		const closed = forceCutOffNeed(campaign(), 'item:water', 'พื้นที่คลังเต็ม');
		const need = closed.needs.find((n) => n.item_id === 'item:water');
		expect(isNeedCutOff(need!.qty_target, '0', '0', need!.status, closed.status)).toBe(true);
	});

	it('reopens without demanding a reason', () => {
		const closed = forceCutOffNeed(campaign(), 'item:water', 'พื้นที่คลังเต็ม');
		const reopened = reopenNeed(closed, 'item:water');
		expect(reopened.needs.find((n) => n.item_id === 'item:water')?.status).toBe('open');
		expect(reopened.needs.find((n) => n.item_id === 'item:rice')?.status).toBe('open');
	});
});

// CR-052 moves a public booking through pending_review → verifying before it becomes
// stock. Every quota/cut-off reader has to treat those as still owed to the shelter,
// or the board reopens a need the donor is already on their way to fill.
describe('donation statuses that still owe the shelter goods (CR-052)', () => {
	it('counts declared, pending_review and verifying as outstanding', () => {
		expect(isDonationOutstanding('declared')).toBe(true);
		expect(isDonationOutstanding('pending_review')).toBe(true);
		expect(isDonationOutstanding('verifying')).toBe(true);
	});

	it('does not count statuses whose goods will never arrive here', () => {
		expect(isDonationOutstanding('received')).toBe(false);
		expect(isDonationOutstanding('redirected')).toBe(false);
		expect(isDonationOutstanding('rejected')).toBe(false);
		expect(isDonationOutstanding('expired')).toBe(false);
		expect(isDonationOutstanding('cancelled')).toBe(false);
	});

	it('reserves quota for a pending_review booking', () => {
		const reserved = calculateReserved(
			[
				{
					...declaredItemsDonation(),
					status: 'pending_review',
					items: [{ item_id: 'item:rice', qty: '10', unit: 'kg' }]
				}
			],
			[]
		);
		expect(reserved.get('item:rice')).toBe('10');
	});

	it('releases quota once a booking is redirected or rejected', () => {
		for (const status of ['redirected', 'rejected'] as const) {
			const reserved = calculateReserved(
				[
					{
						...declaredItemsDonation(),
						status,
						items: [{ item_id: 'item:rice', qty: '10', unit: 'kg' }]
					}
				],
				[]
			);
			expect(reserved.get('item:rice')).toBeUndefined();
		}
	});

	it('offers a verifying booking to the receive form and drops a redirected one', () => {
		const verifying = {
			...declaredItemsDonation(),
			_id: 'donation:A',
			status: 'verifying' as const
		};
		const redirected = {
			...declaredItemsDonation(),
			_id: 'donation:B',
			status: 'redirected' as const
		};
		expect(keyableDonations([verifying, redirected], []).map((d) => d._id)).toEqual(['donation:A']);
	});

	it('walks the CR-052 review chain forward only', () => {
		expect(canTransitionDonation('declared', 'pending_review')).toBe(true);
		expect(canTransitionDonation('pending_review', 'verifying')).toBe(true);
		expect(canTransitionDonation('verifying', 'received')).toBe(true);
		expect(canTransitionDonation('pending_review', 'redirected')).toBe(true);
		expect(canTransitionDonation('pending_review', 'rejected')).toBe(true);

		// Staff open the boxes at the counter, and that is where the expired tin or the
		// wrong size turns up — so a delivery can still be turned away while `verifying`.
		expect(canTransitionDonation('verifying', 'rejected')).toBe(true);
		expect(canTransitionDonation('verifying', 'redirected')).toBe(true);

		// Approving does not stop the clock: a donor who never turns up still lapses,
		// and the worker's expiry job writes exactly this transition (quota/expiry.py).
		expect(canTransitionDonation('verifying', 'expired')).toBe(true);

		// CR-174 FR-21 — the donor adds a typed-in line to a booking that has its QR; the
		// booking goes back to review until staff decide that line.
		expect(canTransitionDonation('verifying', 'pending_review')).toBe(true);

		// No skipping the review step, and nothing comes back out of a terminal status.
		expect(canTransitionDonation('pending_review', 'received')).toBe(false);
		expect(canTransitionDonation('received', 'verifying')).toBe(false);
		expect(canTransitionDonation('rejected', 'pending_review')).toBe(false);
	});
});

// CR-088 — lot_no / storage_zone on `stock_ledger.lot` (schema.md §2.1)
describe('lot numbering (CR-088)', () => {
	const aug25 = new Date('2026-08-25T05:00:00Z'); // noon in Bangkok

	it('stamps YYMMDD in Asia/Bangkok, zero-padded', () => {
		expect(lotDateStamp(aug25)).toBe('260825');
		expect(lotDateStamp(new Date('2026-01-03T05:00:00Z'))).toBe('260103');
	});

	it('rolls the day at 00:00 Bangkok (17:00Z), whatever the host TZ (#1310)', () => {
		expect(lotDateStamp(new Date('2026-11-10T16:59:59Z'))).toBe('261110');
		expect(lotDateStamp(new Date('2026-11-10T17:30:00Z'))).toBe('261111');
	});

	it('builds consecutive numbers from the first sequence, padded to 3 digits (AC-2, AC-7)', () => {
		expect(buildLotNos(aug25, 1, 2)).toEqual(['L-260825-001', 'L-260825-002']);
		expect(buildLotNos(aug25, 8, 3)).toEqual(['L-260825-008', 'L-260825-009', 'L-260825-010']);
	});

	it('returns nothing for a zero or negative count', () => {
		expect(buildLotNos(aug25, 1, 0)).toEqual([]);
		expect(buildLotNos(aug25, 1, -2)).toEqual([]);
	});

	it('rolls past 999 without truncating (label stays readable, no wrap)', () => {
		expect(buildLotNos(aug25, 999, 2)).toEqual(['L-260825-999', 'L-260825-1000']);
		for (const lot of buildLotNos(aug25, 1, 5)) expect(lot).toMatch(LOT_NO_PATTERN);
	});

	it('derives the counter _id from the day stamp (CR-244 FR-1)', () => {
		expect(lotCounterId('261102')).toBe('lot_counter:L-261102');
	});

	it('computes the new counter value as last + count (FR-4)', () => {
		expect(nextCounterLast(7, 3)).toBe(10);
		expect(nextCounterLast(0, 1)).toBe(1);
	});

	it('maxLotSeq takes the highest sequence of the SAME day, ignoring junk (FR-6)', () => {
		const rows = [
			'L-260825-001',
			'L-260825-007',
			'L-260824-099',
			'L-260826-050',
			'L-260825-abc',
			'x',
			''
		];
		expect(maxLotSeq(rows, '260825')).toBe(7);
		expect(maxLotSeq([], '260825')).toBe(0);
		expect(maxLotSeq(['L-260825-1000'], '260825')).toBe(1000);
	});

	it('accepts a well-formed lot_no and a storage_zone', () => {
		const parsed = stockLotSchema.parse({
			lot_no: 'L-260825-001',
			storage_zone: '  A-01  ',
			expiry: '2026-12-01'
		});
		expect(parsed.lot_no).toBe('L-260825-001');
		expect(parsed.storage_zone).toBe('A-01');
	});

	it('rejects a lot_no that is not L-YYMMDD-XXX', () => {
		expect(() => stockLotSchema.parse({ lot_no: 'LOT-1' })).toThrow();
		expect(() => stockLotSchema.parse({ lot_no: 'L-260825-1' })).toThrow();
		expect(() => stockLotSchema.parse({ lot_no: 'L-260825-12' })).toThrow();
		expect(() => stockLotSchema.parse({ lot_no: 'L-260825-12a' })).toThrow();
		expect(() => stockLotSchema.parse({ lot_no: 'L-26825-001' })).toThrow();
	});

	it('accepts a 4-digit sequence past 999 (FR-3)', () => {
		expect(stockLotSchema.parse({ lot_no: 'L-260825-1000' }).lot_no).toBe('L-260825-1000');
		expect(stockLotSchema.parse({ lot_no: 'L-260825-999' }).lot_no).toBe('L-260825-999');
	});

	it('carries the lot through createStockLedger onto the persisted doc', () => {
		const ctx = { shelterCode: 'SH001', createdBy: 'staff01' };
		const entry = createStockLedger(
			{
				item_id: 'item:rice',
				qty: 5,
				unit: 'kg',
				reason: 'donation',
				ref_id: 'donation:123',
				lot: { lot_no: 'L-260825-001', storage_zone: 'A-01' },
				occurred_at: '2026-08-25T10:00:00.000Z'
			},
			ctx
		);
		expect(entry.lot).toEqual({
			lot_no: 'L-260825-001',
			storage_zone: 'A-01',
			produced_at: '2026-08-25T10:00:00.000Z'
		});
		expect(entry.schema_v).toBe(7);
		expect(parseStockLedger(entry)).toEqual(entry);
	});
});

// The needs board renders ONE ROW PER NEED, so an edit has to name the item it is
// for. The first version of the edit form always wrote `needs[0]`, which rewrote a
// different item than the row the user clicked on any multi-need campaign.
describe('editNeed (needs board edit)', () => {
	const campaign = () =>
		createCampaign(
			{
				title: 'ของใช้จำเป็น',
				needs: [
					{ item_id: 'item:water', qty_target: 100, unit: 'bottle' },
					{ item_id: 'item:rice', qty_target: 50, unit: 'kg' }
				]
			},
			ctx
		);

	it('changes only the named need', () => {
		const edited = editNeed(campaign(), 'item:rice', { qty_target: '80', unit: 'bag' });
		expect(edited.needs.find((n) => n.item_id === 'item:rice')).toMatchObject({
			qty_target: '80',
			unit: 'bag'
		});
		expect(edited.needs.find((n) => n.item_id === 'item:water')).toMatchObject({
			qty_target: '100',
			unit: 'bottle'
		});
	});

	it('keeps the unit when the caller sends none', () => {
		const edited = editNeed(campaign(), 'item:rice', { qty_target: '80' });
		expect(edited.needs.find((n) => n.item_id === 'item:rice')?.unit).toBe('kg');
	});

	it('leaves a hand-closed need closed — reopening is reopenNeed, with its own audit', () => {
		const closed = forceCutOffNeed(campaign(), 'item:rice', 'คลังเต็ม');
		const edited = editNeed(closed, 'item:rice', { qty_target: '999' });
		expect(edited.needs.find((n) => n.item_id === 'item:rice')?.status).toBe('closed');
	});

	it('refuses a target of zero or less, and an item the campaign does not ask for', () => {
		expect(() => editNeed(campaign(), 'item:rice', { qty_target: '0' })).toThrow();
		expect(() => editNeed(campaign(), 'item:rice', { qty_target: '-5' })).toThrow();
		expect(() => editNeed(campaign(), 'item:soap', { qty_target: '10' })).toThrow(/item:soap/);
	});

	it('does not mutate the campaign it was handed', () => {
		const original = campaign();
		editNeed(original, 'item:rice', { qty_target: '80' });
		expect(original.needs.find((n) => n.item_id === 'item:rice')?.qty_target).toBe('50');
	});
});

// `donation_campaign.notes` is the only place the board form's urgency/category
// survive (§2.4 has no field for either). Create and edit therefore have to share
// one encoder — an edit that rebuilt the string by hand silently downgraded every
// campaign to "normal" and dropped its category.
describe('campaign notes encode/decode', () => {
	it('round-trips urgency, category and description', () => {
		for (const urgency of ['critical', 'important', 'normal'] as const) {
			const notes = buildCampaignNotes({ urgency, category: 'อาหาร', description: 'ต้องการด่วน' });
			expect(parseCampaignNotes(notes)).toEqual({
				urgency,
				category: 'อาหาร',
				description: 'ต้องการด่วน'
			});
		}
	});

	it('round-trips a description on its own', () => {
		const notes = buildCampaignNotes({ description: 'ผู้ป่วยติดเตียง 3 ราย' });
		expect(parseCampaignNotes(notes)).toEqual({
			urgency: 'normal',
			description: 'ผู้ป่วยติดเตียง 3 ราย'
		});
	});

	it('falls back to the warehouse line when there is no description', () => {
		expect(buildCampaignNotes({ location: 'คลัง EOC' })).toBe('ประกาศสำหรับคลัง: คลัง EOC');
	});

	it('reads a blank or plain note as normal urgency', () => {
		expect(parseCampaignNotes('')).toEqual({ urgency: 'normal' });
		expect(parseCampaignNotes(null)).toEqual({ urgency: 'normal' });
		expect(parseCampaignNotes('คลังช่วยเหลือภัยพิบัติ EOC')).toEqual({
			urgency: 'normal',
			description: 'คลังช่วยเหลือภัยพิบัติ EOC'
		});
	});

	it('drops the placeholder category the create form shows before an item is picked', () => {
		expect(buildCampaignNotes({ category: 'ถูกกำหนดอัตโนมัติ', description: 'x' })).toBe('x');
	});

	// The create form had an image URL box whose value was never submitted — staff
	// typed a link and it vanished on save. It rides in `notes` like urgency and
	// category do, so the edit form has to read it back or the next save drops it.
	it('round-trips an image URL alongside everything else', () => {
		const notes = buildCampaignNotes({
			urgency: 'critical',
			category: 'อาหาร',
			imageUrl: 'https://example.com/rice.png',
			description: 'ข้าวสารสำหรับครัวกลาง'
		});
		expect(parseCampaignNotes(notes)).toEqual({
			urgency: 'critical',
			category: 'อาหาร',
			imageUrl: 'https://example.com/rice.png',
			description: 'ข้าวสารสำหรับครัวกลาง'
		});
	});

	it('round-trips an image URL with no category and no description', () => {
		const notes = buildCampaignNotes({ imageUrl: 'https://example.com/a.png' });
		expect(parseCampaignNotes(notes)).toEqual({
			urgency: 'normal',
			imageUrl: 'https://example.com/a.png'
		});
	});

	// A campaign saved before the image part existed must still parse — its whole
	// note is the description, not a half-read image tag.
	it('reads a note written before the image part existed', () => {
		expect(parseCampaignNotes('[ด่วน] หมวด: อาหาร ต้องการด่วน')).toEqual({
			urgency: 'critical',
			category: 'อาหาร',
			description: 'ต้องการด่วน'
		});
	});

	// A URL with whitespace cannot be read back as one token, so it is not written
	// at all rather than corrupting the description on the next edit.
	it('refuses to encode an image URL containing whitespace', () => {
		const notes = buildCampaignNotes({
			imageUrl: 'https://x.test/a b.png',
			description: 'ปลากระป๋อง'
		});
		expect(notes).toBe('ปลากระป๋อง');
		expect(parseCampaignNotes(notes)).toEqual({ urgency: 'normal', description: 'ปลากระป๋อง' });
	});

	// The edit form seeds from `parseCampaignNotes` and saves through
	// `buildCampaignNotes`; a value that does not survive that loop is lost on the
	// second save even though the first one looked fine.
	it('survives a parse → build → parse edit cycle', () => {
		const first = buildCampaignNotes({
			urgency: 'important',
			category: 'ยา',
			imageUrl: 'https://example.com/kit.png',
			description: 'ชุดปฐมพยาบาล'
		});
		const reparsed = parseCampaignNotes(first);
		expect(buildCampaignNotes(reparsed)).toBe(first);
	});
});

// The donor board is keyed per ITEM, not per campaign (schema.md §2.4 / T-60), so a
// second campaign for the same thing does not appear as a second card — it raises the
// number on the existing one. Staff filed a campaign, could not find it on `/donate`,
// and reported it missing; the board row now says how many campaigns are being merged.
describe('publicItemAggregate (what the donor board really shows)', () => {
	const campaign = (id: string, qty: number, over: Partial<DonationCampaign> = {}) => ({
		...createCampaign(
			{
				title: `ประกาศ ${id}`,
				needs: [{ item_id: 'item:water', qty_target: qty, unit: 'bottle' }]
			},
			ctx
		),
		_id: `donation_campaign:${id}`,
		...over
	});

	it('sums every open campaign asking for the item', () => {
		const result = publicItemAggregate([campaign('a', 100), campaign('b', 999)], 'item:water');
		expect(result).toEqual({ campaignCount: 2, totalTarget: '1099' });
	});

	it('counts nothing for an item no campaign asks for', () => {
		expect(publicItemAggregate([campaign('a', 100)], 'item:rice')).toEqual({
			campaignCount: 0,
			totalTarget: '0'
		});
	});

	it('leaves out what the public projection leaves out', () => {
		const closedCampaign = campaign('closed', 50, { status: 'closed' });
		const hidden = campaign('hidden', 50, { visible_on_home: false });
		const closedNeed = createCampaign(
			{
				title: 'need ปิดเอง',
				needs: [{ item_id: 'item:water', qty_target: 50, unit: 'bottle' }]
			},
			ctx
		);
		const withClosedNeed = forceCutOffNeed(closedNeed, 'item:water', 'คลังเต็ม');

		const result = publicItemAggregate(
			[campaign('open', 100), closedCampaign, hidden, withClosedNeed],
			'item:water'
		);
		expect(result).toEqual({ campaignCount: 1, totalTarget: '100' });
	});
});

describe('new inbound physical-lot identity (CR-059)', () => {
	it('self-references createReceiveEntry and donation receipt rows', () => {
		const received = createReceiveEntry(
			{
				item_id: 'item:rice',
				qty: '5',
				unit: 'kg',
				source: 'manual',
				ref_id: null
			},
			ctx,
			'RECEIVE-LOT'
		);
		const donation = keyDonationReceipt(
			declaredItemsDonation(),
			[{ item_id: 'item:rice', qty: '5', unit: 'kg' }],
			ctx
		)[0];

		expect(received.lot_ref).toBe(received._id);
		expect(donation.lot_ref).toBe(donation._id);
	});

	it('self-references a positive adjustment because it creates a new inbound lot', () => {
		const adjusted = createAdjustEntry(
			{ item_id: 'item:rice', qty: '2', unit: 'kg', adjust_reason: 'found', ref_id: null },
			ctx
		);
		expect(adjusted.lot_ref).toBe(adjusted._id);
	});

	it('continues parsing a legacy ledger without lot_ref', () => {
		const modern = createStockLedger(
			{
				item_id: 'item:rice',
				qty: '5',
				unit: 'kg',
				reason: 'receive',
				ref_id: 'distribution_log:fixture'
			},
			ctx
		);
		const legacy = { ...modern };
		delete legacy.lot_ref;
		expect(parseStockLedger({ ...legacy, schema_v: 4 }).lot_ref).toBeUndefined();
	});
});

describe('projectStockLotBalances', () => {
	const inbound = (
		id: string,
		qty: string,
		occurredAt: string,
		lot: { lot_no?: string; expiry?: string } = {},
		lotRef?: string
	) => {
		const modern = createStockLedger(
			{
				item_id: 'item:rice',
				qty,
				unit: 'kg',
				reason: 'receive',
				ref_id: 'distribution_log:fixture',
				lot,
				occurred_at: occurredAt
			},
			ctx,
			id
		);
		return lotRef === undefined ? modern : { ...modern, lot_ref: lotRef };
	};

	const legacyInbound = (
		id: string,
		qty: string,
		occurredAt: string,
		lot: { lot_no?: string; expiry?: string } = {}
	) => {
		const legacy = { ...inbound(id, qty, occurredAt, lot) };
		delete legacy.lot_ref;
		return legacy;
	};

	const legacyOutbound = (id: string, qty: string, occurredAt: string) => ({
		...legacyInbound(id, '1', occurredAt),
		qty: `-${qty}`,
		reason: 'distribute' as const,
		ref_id: null,
		lot: undefined
	});

	it('uses explicit modern lot_ref and legacy inbound self-ID virtual references', () => {
		const modern = inbound('MODERN', '5', '2026-01-01T00:00:00Z');
		const legacy = legacyInbound('LEGACY', '3', '2026-01-02T00:00:00Z');
		const balances = projectStockLotBalances([modern, legacy]);
		expect(balances.map((lot) => [lot.lot_ref, lot.qty])).toEqual([
			['stock_ledger:LEGACY', '3'],
			['stock_ledger:MODERN', '5']
		]);
	});

	it('keeps duplicate lot_no labels as distinct physical lots', () => {
		const balances = projectStockLotBalances([
			legacyInbound('A', '2', '2026-01-01T00:00:00Z', { lot_no: 'L-260101-001' }),
			legacyInbound('B', '3', '2026-01-02T00:00:00Z', { lot_no: 'L-260101-001' })
		]);
		expect(balances).toHaveLength(2);
		expect(new Set(balances.map((lot) => lot.lot_ref))).toEqual(
			new Set(['stock_ledger:A', 'stock_ledger:B'])
		);
	});

	it('allocates historical unlotted outbound FEFO before FIFO', () => {
		const balances = projectStockLotBalances([
			legacyInbound('LATE-EXPIRY', '5', '2026-01-01T00:00:00Z', { expiry: '2026-12-01' }),
			legacyInbound('EARLY-EXPIRY', '4', '2026-01-02T00:00:00Z', { expiry: '2026-06-01' }),
			legacyOutbound('OUT', '6', '2026-02-01T00:00:00Z')
		]);
		expect(balances.find((lot) => lot.lot_ref.endsWith('EARLY-EXPIRY'))?.qty).toBe('0');
		expect(balances.find((lot) => lot.lot_ref.endsWith('LATE-EXPIRY'))?.qty).toBe('3');
	});

	it('uses FIFO received time and ID as FEFO tie-breakers', () => {
		const balances = projectStockLotBalances([
			legacyInbound('B', '2', '2026-01-01T00:00:00Z', { expiry: '2026-06-01' }),
			legacyInbound('A', '2', '2026-01-01T00:00:00Z', { expiry: '2026-06-01' }),
			legacyInbound('OLDER', '2', '2025-12-01T00:00:00Z', { expiry: '2026-06-01' }),
			legacyOutbound('OUT', '3', '2026-02-01T00:00:00Z')
		]);
		expect(balances.find((lot) => lot.lot_ref.endsWith('OLDER'))?.qty).toBe('0');
		expect(balances.find((lot) => lot.lot_ref.endsWith('A'))?.qty).toBe('1');
		expect(balances.find((lot) => lot.lot_ref.endsWith('B'))?.qty).toBe('2');
	});

	it('replays a legacy outbound FEFO-then-FIFO, ignoring the weighted issue priority (CR-143 §A)', () => {
		// Old no-expiry lot sat in stock longest; the weighted ranking would issue it
		// first, but legacy replay must keep drawing the expiring lot first.
		const noExpiry = legacyInbound('OLD', '5', '2026-01-01T00:00:00Z');
		const expiring = legacyInbound('EXP', '5', '2026-09-01T00:00:00Z', { expiry: '2027-06-01' });
		const out = legacyOutbound('OUT', '3', '2026-10-01T00:00:00Z');
		const balances = projectStockLotBalances([noExpiry, expiring, out]);
		expect(balances.find((lot) => lot.lot_ref === 'stock_ledger:EXP')?.qty).toBe('2');
		expect(balances.find((lot) => lot.lot_ref === 'stock_ledger:OLD')?.qty).toBe('5');
	});

	it('deducts an explicit outbound from only its physical lot', () => {
		const a = inbound('A', '5', '2026-01-01T00:00:00Z');
		const b = inbound('B', '5', '2026-01-01T00:00:00Z');
		const out = createDistributeEntry(
			{
				note: 'ครัวกลาง',
				item_id: 'item:rice',
				qty: '3',
				unit: 'kg',
				ref_id: 'requisition_ticket:TICKET1',
				lot_ref: b.lot_ref!
			},
			ctx,
			'OUT'
		);
		const balances = projectStockLotBalances([a, b, out]);
		expect(balances.find((lot) => lot.lot_ref === a.lot_ref)?.qty).toBe('5');
		expect(balances.find((lot) => lot.lot_ref === b.lot_ref)?.qty).toBe('2');
	});

	it('returns stock to the same physical lot without creating a new lot identity', () => {
		const source = inbound('A', '5', '2026-01-01T00:00:00Z');
		const out = createDistributeEntry(
			{
				note: 'ครัวกลาง',
				item_id: 'item:rice',
				qty: '3',
				unit: 'kg',
				ref_id: 'requisition_ticket:TICKET1',
				lot_ref: source.lot_ref!,
				occurred_at: '2026-02-01T00:00:00Z'
			},
			ctx,
			'OUT-RETURN'
		);
		const returned = createDistributionReturnEntry(
			{
				item_id: 'item:rice',
				qty: '1',
				unit: 'kg',
				ref_id: 'distribution_batch:BATCH1',
				lot_ref: source.lot_ref!,
				occurred_at: '2026-03-01T00:00:00Z'
			},
			ctx,
			'RETURN'
		);
		const balances = projectStockLotBalances([source, out, returned]);
		expect(balances).toHaveLength(1);
		expect(balances[0]).toMatchObject({ lot_ref: source.lot_ref, qty: '3' });
	});

	it('projects matching canonical units through dispatch and return without a lot-integrity error', () => {
		const source = createStockLedger(
			{
				item_id: 'item:blanket',
				qty: '10',
				unit: 'piece',
				reason: 'receive',
				ref_id: 'distribution_log:fixture',
				occurred_at: '2026-01-01T00:00:00Z'
			},
			ctx,
			'PIECE-IN'
		);
		const dispatched = createDistributeEntry(
			{
				note: 'ครัวกลาง',
				item_id: 'item:blanket',
				qty: '1',
				unit: 'piece',
				ref_id: 'requisition_ticket:fixture',
				lot_ref: source.lot_ref!,
				occurred_at: '2026-01-02T00:00:00Z'
			},
			ctx,
			'PIECE-OUT'
		);
		const returned = createDistributionReturnEntry(
			{
				item_id: 'item:blanket',
				qty: '1',
				unit: 'piece',
				ref_id: 'distribution_batch:fixture',
				lot_ref: source.lot_ref!,
				occurred_at: '2026-01-03T00:00:00Z'
			},
			ctx,
			'PIECE-RETURN'
		);

		expect(projectStockLotBalances([source, dispatched, returned])).toMatchObject([
			{ item_id: 'item:blanket', unit: 'piece', qty: '10' }
		]);
	});

	it('attaches the shortfall of a legacy outbound row to the last lot it consumed (#855)', () => {
		const balances = projectStockLotBalances([
			legacyInbound('A', '2', '2026-01-01T00:00:00Z'),
			legacyOutbound('OUT', '3', '2026-02-01T00:00:00Z')
		]);
		expect(balances).toHaveLength(1);
		expect(balances[0].qty).toBe('-1');
		expect(isNegativeLot(balances[0])).toBe(true);
	});

	it('lets a lot_ref outbound row overdraw its lot without clamping (#855)', () => {
		const a = inbound('A', '5', '2026-01-01T00:00:00Z');
		const b = inbound('B', '9', '2026-01-02T00:00:00Z');
		const out = createDistributeEntry(
			{
				note: 'x',
				item_id: 'item:rice',
				qty: '8',
				unit: 'kg',
				ref_id: 'requisition_ticket:TICKET1',
				lot_ref: a.lot_ref!,
				occurred_at: '2026-02-01T00:00:00Z'
			},
			ctx,
			'OUT-OVER'
		);
		const balances = projectStockLotBalances([a, b, out]);
		expect(balances.find((l) => l.lot_ref === a.lot_ref)?.qty).toBe('-3');
		expect(balances.find((l) => l.lot_ref === b.lot_ref)?.qty).toBe('9');
		expect(negativeLots(balances).map((l) => l.lot_ref)).toEqual([a.lot_ref]);
	});

	it('still fails closed when a legacy outbound has no lot to consume', () => {
		expect(() =>
			projectStockLotBalances([legacyOutbound('OUT', '3', '2026-02-01T00:00:00Z')])
		).toThrow(StockLotIntegrityError);
	});

	it('still fails closed for an outbound naming an unknown lot', () => {
		const a = inbound('A', '5', '2026-02-01T00:00:00Z');
		const out = { ...legacyOutbound('OUT', '1', '2026-01-01T00:00:00Z'), lot_ref: a.lot_ref };
		expect(() => projectStockLotBalances([a, out])).toThrow(StockLotIntegrityError);
	});

	it('usableStockByItem counts a negative lot as 0, never netting it (#855)', () => {
		const a = inbound('A', '5', '2026-01-01T00:00:00Z');
		const b = inbound('B', '10', '2026-01-02T00:00:00Z');
		const out = createDistributeEntry(
			{
				note: 'x',
				item_id: 'item:rice',
				qty: '8',
				unit: 'kg',
				ref_id: 'requisition_ticket:TICKET1',
				lot_ref: a.lot_ref!,
				occurred_at: '2026-02-01T00:00:00Z'
			},
			ctx,
			'OUT-OVER'
		);
		expect(stockBalance([a, b, out]).get('item:rice')).toBe('7');
		expect(usableStockByItem([a, b, out]).get('item:rice')).toBe('10');
	});

	it('usableStockByItem never offers a negative total for an item it cannot project (CR-216 FR-9b)', () => {
		const out = legacyOutbound('OUT', '3', '2026-02-01T00:00:00Z');
		expect(stockBalance([out]).get(out.item_id)).toBe('-3');
		expect(usableStockByItem([out]).get(out.item_id)).toBe('0');
	});

	it('negativeLotSummary splits usable stock from the overdrawn lots (CR-216 FR-6a)', () => {
		expect(negativeLotSummary([{ qty: '-3' }, { qty: '10' }])).toEqual({
			usable: '10',
			negative: '-3'
		});
		expect(negativeLotSummary([{ qty: '-1' }, { qty: '-2' }, { qty: '0' }])).toEqual({
			usable: '0',
			negative: '-3'
		});
		expect(negativeLotSummary([{ qty: '4' }, { qty: '0' }])).toBeNull();
	});

	it('projectLotsByItem reports a negative lot as a lot, not as a broken item', () => {
		const a = inbound('A', '2', '2026-01-01T00:00:00Z');
		const out = legacyOutbound('OUT', '3', '2026-02-01T00:00:00Z');
		const { lots, brokenItemIds } = projectLotsByItem([a, out]);
		expect(brokenItemIds).toEqual([]);
		expect(lots.map((l) => l.qty)).toEqual(['-1']);
	});
});

describe('sortStockLotsByConsumptionOrder', () => {
	// Fixed clock so the weighted score is deterministic (CR-143 §A, FR-A5).
	const NOW = Date.parse('2026-10-02T00:00:00Z');
	const lotAt = (ref: string, receivedAt: string, expiry?: string) => ({
		lot_ref: `stock_ledger:${ref}`,
		item_id: 'item:water',
		unit: 'bottle',
		qty: '10',
		...(expiry ? { lot: { expiry } } : {}),
		received_at: receivedAt
	});

	it('weights expiry and days in stock instead of always putting no-expiry lots last', () => {
		const lots = [
			// no expiry, 273 days in stock: (365 - 273) - 136.5 = -44.5
			lotAt('NO-EXPIRY', '2026-01-02T00:00:00Z'),
			// 2026-12-31 is 90 days away, 272 days in stock: 90 - 136 = -46 -> before NO-EXPIRY
			lotAt('LATER', '2026-01-03T00:00:00Z', '2026-12-31'),
			// expires in 28 days (not urgent): 28 - 135.5 = -107.5 -> first
			lotAt('SOONER', '2026-01-04T00:00:00Z', '2026-10-30')
		];
		expect(sortStockLotsByConsumptionOrder(lots, undefined, NOW).map((l) => l.lot_ref)).toEqual([
			'stock_ledger:SOONER',
			'stock_ledger:LATER',
			'stock_ledger:NO-EXPIRY'
		]);
	});

	it('lets a long-stored no-expiry lot go before a barely-stored lot with a far expiry (AC-A2)', () => {
		const lots = [
			lotAt('D', '2026-09-27T00:00:00Z', '2027-11-06'),
			lotAt('C', '2026-03-16T00:00:00Z')
		];
		expect(sortStockLotsByConsumptionOrder(lots, undefined, NOW).map((l) => l.lot_ref)).toEqual([
			'stock_ledger:C',
			'stock_ledger:D'
		]);
	});

	it('uses received_at FIFO and lot_ref as tie-breakers when the score matches', () => {
		const lots = [
			lotAt('B', '2026-06-02T00:00:00Z', '2027-06-30'),
			lotAt('A', '2026-06-02T00:00:00Z', '2027-06-30'),
			lotAt('EARLIER-RECEIPT', '2026-06-01T00:00:00Z', '2027-06-30')
		];
		expect(sortStockLotsByConsumptionOrder(lots, undefined, NOW).map((l) => l.lot_ref)).toEqual([
			'stock_ledger:EARLIER-RECEIPT',
			'stock_ledger:A',
			'stock_ledger:B'
		]);
	});

	it('reads shelf life and storage type from itemsById', () => {
		const lots = [
			lotAt('DRY', '2026-09-30T00:00:00Z'),
			{ ...lotAt('MILK', '2026-09-30T00:00:00Z'), item_id: 'item:milk' }
		];
		const itemsById = new Map([['item:milk', { storage_type: 'CHILLED' }]]);
		expect(sortStockLotsByConsumptionOrder(lots, itemsById, NOW).map((l) => l.lot_ref)).toEqual([
			'stock_ledger:MILK',
			'stock_ledger:DRY'
		]);
	});
});

// CR-143 §B — batch receive, domain half.
describe('keyDonationReceipt with pinned ids (CR-143 FR-B4a)', () => {
	const donation = (): Donation => ({ ...declaredItemsDonation(), _id: 'donation:D1' });
	const lines = [
		{ item_id: 'item:rice', qty: '8', unit: 'kg' },
		{ item_id: 'item:water', qty: '5', unit: 'ขวด' }
	];

	it('uses the supplied ids, index-aligned, and still points rows at the donation', () => {
		const rows = keyDonationReceipt(donation(), lines, ctx, [
			'stock_ledger:AAAAAAAAAAAAAAAAAAAAAAAAAA',
			'stock_ledger:BBBBBBBBBBBBBBBBBBBBBBBBBB'
		]);
		expect(rows.map((r) => r._id)).toEqual([
			'stock_ledger:AAAAAAAAAAAAAAAAAAAAAAAAAA',
			'stock_ledger:BBBBBBBBBBBBBBBBBBBBBBBBBB'
		]);
		expect(rows.every((r) => r.reason === 'donation' && r.ref_id === 'donation:D1')).toBe(true);
		// a new inbound lot self-references its own (pinned) _id
		expect(rows[0].lot_ref).toBe(rows[0]._id);
	});

	it('refuses ids that do not line up with the lines', () => {
		expect(() => keyDonationReceipt(donation(), lines, ctx, ['stock_ledger:A'])).toThrow(/line up/);
	});
});

describe('completeDonationReceipt (CR-143 FR-B4b / FR-B8)', () => {
	it('moves every outstanding status to received, pending_review included', () => {
		for (const status of ['declared', 'pending_review', 'verifying'] as const) {
			const done = completeDonationReceipt({ ...declaredItemsDonation(), status });
			expect(done.status).toBe('received');
			expect(done.received_at).not.toBeNull();
		}
	});

	it('is a no-op on a donation that is already received', () => {
		const received = receiveDonation(declaredItemsDonation());
		expect(completeDonationReceipt(received)).toBe(received);
	});

	it('refuses the terminal statuses that never reach the shelf', () => {
		for (const status of ['expired', 'cancelled', 'rejected', 'redirected'] as const) {
			expect(() => completeDonationReceipt({ ...declaredItemsDonation(), status })).toThrow(
				/Cannot receive/
			);
		}
	});

	// CR-206 FR-MP-24a — such a booking closes from its point receipts, not whole.
	it('refuses a booking whose lines name a drop-off point', () => {
		const donation = declaredItemsDonation();
		const split = {
			...donation,
			items: donation.items!.map((item, i) =>
				i === 0 ? { ...item, drop_off_point_id: 'sp-gym' } : item
			)
		};
		expect(() => completeDonationReceipt(split)).toThrow('ใบนี้แยกส่งหลายจุด — รับที่หน้าสแกน');
	});

	it('refuses a booking a drop-off point already recorded, even once received', () => {
		const receipt = {
			point_id: null,
			line_nos: [0],
			received_at: '2026-10-28T02:00:00.000Z',
			received_by: 'staff',
			audit_id: 'audit:X',
			ledger_ids: [],
			items: []
		};
		for (const status of ['verifying', 'received'] as const) {
			expect(() =>
				completeDonationReceipt({
					...declaredItemsDonation(),
					status,
					point_receipts: [receipt]
				})
			).toThrow(/แยกส่งหลายจุด/);
		}
	});

	it('still closes a booking whose lines name no point', () => {
		const donation = declaredItemsDonation();
		const unsplit = {
			...donation,
			items: donation.items!.map((item) => ({ ...item, drop_off_point_id: null })),
			point_receipts: []
		};
		expect(completeDonationReceipt(unsplit).status).toBe('received');
	});
});

describe('batch receive in progress (CR-143 FR-B7 / FR-B9)', () => {
	const threeLineDonation = (status: Donation['status'] = 'declared'): Donation => ({
		...declaredItemsDonation(),
		_id: 'donation:D1',
		status,
		items: [
			{ item_id: 'item:rice', qty: '10', unit: 'kg' },
			{ item_id: 'item:water', qty: '20', unit: 'ขวด' },
			{ item_id: 'item:oil', qty: '6', unit: 'ขวด' }
		]
	});
	const row = (item_id: string, qty: string, ref_id = 'donation:D1') =>
		createStockLedger({ item_id, qty, unit: 'kg', reason: 'donation', ref_id }, ctx);

	it('recordedDonationQty sums donation rows per donation and item', () => {
		const recorded = recordedDonationQty([
			row('item:rice', '4'),
			row('item:rice', '3'),
			row('item:water', '20'),
			row('item:rice', '9', 'donation:OTHER'),
			createStockLedger(
				{ item_id: 'item:rice', qty: '99', unit: 'kg', reason: 'adjust', adjust_reason: 'found' },
				ctx
			)
		]);
		expect(recorded.get('donation:D1')?.get('item:rice')).toBe('7');
		expect(recorded.get('donation:D1')?.get('item:water')).toBe('20');
		expect(recorded.get('donation:OTHER')?.get('item:rice')).toBe('9');
		expect(recorded.size).toBe(2);
	});

	it('AC-B6: reserved drops by what is already in the ledger, so nothing is counted twice', () => {
		const donation = threeLineDonation('verifying');
		// 2 of 3 lines recorded: rice 10, water 20; oil still owed
		const ledger = [row('item:rice', '10'), row('item:water', '20')];

		const reserved = calculateReserved([donation], ledger);
		expect(reserved.get('item:rice')).toBeUndefined();
		expect(reserved.get('item:water')).toBeUndefined();
		expect(reserved.get('item:oil')).toBe('6');

		// on-hand + reserved of a recorded item is its declared qty once, not twice
		const onHand = stockBalance(ledger);
		const covered = (id: string) => Number(onHand.get(id) ?? '0') + Number(reserved.get(id) ?? '0');
		expect(covered('item:rice')).toBe(10);
		expect(covered('item:water')).toBe(20);
		expect(covered('item:oil')).toBe(6);
	});

	it('keeps only the unrecorded remainder of a partly recorded line reserved', () => {
		const reserved = calculateReserved([threeLineDonation()], [row('item:rice', '4')]);
		expect(reserved.get('item:rice')).toBe('6');
	});

	it('does not reserve below zero when more was recorded than declared', () => {
		const reserved = calculateReserved([threeLineDonation()], [row('item:rice', '12')]);
		expect(reserved.get('item:rice')).toBeUndefined();
	});

	it('skips non-positive item lines before summing duplicate item_id lines', () => {
		const donation: Donation = {
			...threeLineDonation(),
			items: [
				{ item_id: 'item:rice', qty: '10', unit: 'kg' },
				{ item_id: 'item:rice', qty: '-5', unit: 'kg' },
				{ item_id: 'item:rice', qty: '0', unit: 'kg' }
			]
		};
		const reserved = calculateReserved([donation], []);
		expect(reserved.get('item:rice')).toBe('10');
	});

	it('does not touch another donation that shares the item', () => {
		const other: Donation = { ...threeLineDonation(), _id: 'donation:OTHER' };
		const reserved = calculateReserved([threeLineDonation(), other], [row('item:rice', '10')]);
		expect(reserved.get('item:rice')).toBe('10');
	});

	it('AC-B2 / FR-B6: a shortfall is not reserved once the donation is received', () => {
		// 8 of the 10 rice arrived and the donation closed: the missing 2 are released
		const received = { ...threeLineDonation(), status: 'received' as const };
		const ledger = [row('item:rice', '8'), row('item:water', '20'), row('item:oil', '6')];
		expect(calculateReserved([received], ledger).get('item:rice')).toBeUndefined();
	});

	it('keeps an interrupted batch in the picker, and drops a finished one', () => {
		const partial = threeLineDonation('verifying');
		const finished = { ...threeLineDonation('received'), _id: 'donation:DONE' };
		const ledger = [row('item:rice', '10'), row('item:rice', '10', 'donation:DONE')];
		expect(keyableDonations([partial, finished], ledger).map((d) => d._id)).toEqual([
			'donation:D1'
		]);
	});
});

describe('matchesStatusFilter', () => {
	it.each([
		// state, showOnHome, all, showing, hidden, reached, closed
		['open', true, true, true, false, false, false],
		['open', false, true, false, true, false, false],
		['reached', true, true, false, false, true, false],
		['reached', false, true, false, false, true, false],
		['closed', true, true, false, false, false, true],
		['closed', false, true, false, false, false, true]
	] as const)(
		'filters %s / showOnHome=%s',
		(state, show, all, showing, hidden, reached, closed) => {
			expect(matchesStatusFilter(state, show, 'all')).toBe(all);
			expect(matchesStatusFilter(state, show, 'showing')).toBe(showing);
			expect(matchesStatusFilter(state, show, 'hidden')).toBe(hidden);
			expect(matchesStatusFilter(state, show, 'reached')).toBe(reached);
			expect(matchesStatusFilter(state, show, 'closed')).toBe(closed);
		}
	);
});

// Staff-assigned drop-off point (CR-206 A2 FR-AP-1, 4, 4b).
describe('campaign need drop_off_point_id', () => {
	const make = (point?: string | null) =>
		createCampaign(
			{
				title: 'ข้าว',
				needs: [
					{
						item_id: 'item:rice',
						qty_target: 10,
						unit: 'kg',
						...(point === undefined ? {} : { drop_off_point_id: point })
					}
				]
			},
			ctx
		);

	it('writes schema_v 4 and the chosen point', () => {
		const c = make('p-gym');
		expect(c.schema_v).toBe(4);
		expect(c.needs[0].drop_off_point_id).toBe('p-gym');
	});

	it('writes null explicitly, never omits the key, when there is no point', () => {
		for (const c of [make(), make(null)]) {
			expect(c.needs[0]).toHaveProperty('drop_off_point_id', null);
		}
	});

	it('refuses an empty-string point', () => {
		expect(() => make('')).toThrow();
	});

	it('editNeed sets, changes and clears the point only when the patch carries it', () => {
		const set = editNeed(make(null), 'item:rice', { qty_target: '10', drop_off_point_id: 'p-med' });
		expect(set.needs[0].drop_off_point_id).toBe('p-med');
		expect(
			editNeed(set, 'item:rice', { qty_target: '10', drop_off_point_id: null }).needs[0]
				.drop_off_point_id
		).toBeNull();
		expect(editNeed(set, 'item:rice', { qty_target: '12' }).needs[0].drop_off_point_id).toBe(
			'p-med'
		);
	});

	it('reads a v3 need without the key as no point', () => {
		const v3 = { ...make(), schema_v: 3 } as DonationCampaign;
		delete (v3.needs[0] as { drop_off_point_id?: string | null }).drop_off_point_id;
		expect(v3.needs[0].drop_off_point_id ?? null).toBeNull();
		const edited = editNeed(v3, 'item:rice', { qty_target: '10', drop_off_point_id: 'p-gym' });
		expect(edited.needs[0].drop_off_point_id).toBe('p-gym');
	});
});

describe('lot seed query (CR-244 FR-6)', () => {
	it('builds one prefix-range _find body for the day', () => {
		expect(lotSeedFindBody('261102')).toEqual({
			selector: {
				type: 'stock_ledger',
				'lot.lot_no': { $gte: 'L-261102-', $lt: 'L-261102-￰' }
			},
			fields: ['lot.lot_no'],
			limit: 10_000
		});
	});

	it('parses the highest sequence of the day from the rows', () => {
		const rows = [
			{ lot: { lot_no: 'L-261102-003' } },
			{ lot: {} },
			{},
			{ lot: { lot_no: 'L-261101-009' } }
		];
		expect(parseLotSeedMax(rows, '261102')).toBe(3);
		expect(parseLotSeedMax([], '261102')).toBe(0);
	});

	it('LOT_NO_PATTERN: 3 digits, or 4+ without a leading zero', () => {
		for (const ok of ['L-261102-001', 'L-261102-999', 'L-261102-1000', 'L-261102-12345'])
			expect(LOT_NO_PATTERN.test(ok)).toBe(true);
		for (const bad of ['L-261102-01', 'L-261102-0011', 'L-261102-0100', 'L-261102-1x'])
			expect(LOT_NO_PATTERN.test(bad)).toBe(false);
	});
});
