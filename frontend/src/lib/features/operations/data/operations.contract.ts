import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthorContext } from '$lib/db/model';
import { ulid } from '$lib/db/ulid';
import { catalogRepository } from '$lib/features/catalog';
import { homeStaff, HOME, systemAdmin, type ContractAccount } from '$lib/testing/contract/accounts';
import { storedDoc } from '$lib/testing/contract/couch';
import { signIn } from '$lib/testing/contract/session';
import { createWalkInDonation, type StockLedger } from '../domain/operations';
import { OperationsRemoteRepository } from './operations.remote';

const warehouse = homeStaff.warehouse_staff;
const donationDesk = homeStaff.donation_staff;
const by = ({ name }: ContractAccount): AuthorContext => ({
	shelterCode: HOME.code,
	createdBy: name
});
const ctx = by(warehouse);
const ticketRef = () => `requisition_ticket:${ulid()}`;

describe('stock', () => {
	const repo = new OperationsRemoteRepository(HOME.db);
	let item_id: string;

	const receive = (qty: number) =>
		repo.receiveStock({ item_id, qty, unit: 'kg', source: 'manual', ref_id: null }, ctx);
	const distribute = (lot: StockLedger, qty: number) =>
		repo.distributeStock(
			{ item_id, qty, unit: 'kg', ref_id: ticketRef(), lot_ref: lot._id, note: 'โซน A' },
			ctx
		);
	const balance = async () => (await repo.getBalance()).get(item_id);

	// A new item for every case, so balances start at nothing.
	beforeEach(async () => {
		await signIn(systemAdmin);
		const item = await catalogRepository().createItemMaster(
			{
				name: `ข้าวสาร ${ulid()}`,
				base_unit: 'kg',
				type_class: 'CONSUMABLE',
				distribution_type: 'recurring'
			},
			{ shelterCode: '', createdBy: systemAdmin.name }
		);
		item_id = item._id;
		await signIn(warehouse);
	});

	it('receives, hands out and corrects stock, one ledger row each', async () => {
		const lot = await receive(50);
		expect(await storedDoc(HOME.db, lot._id)).toEqual({ ...lot, updated_by: warehouse.name });

		await distribute(lot, 20);
		await repo.adjustStock(
			{ item_id, qty: -5, unit: 'kg', adjust_reason: 'damaged', lot_ref: lot._id },
			ctx
		);
		expect(await balance()).toBe('25');
		expect((await repo.listLedgerByItem(item_id)).map((row) => row.qty).sort()).toEqual([
			'-20',
			'-5',
			'50'
		]);
		// A finished hand-out leaves no stock held back.
		const claims = await repo.listLotReservationClaims();
		expect(claims.filter((claim) => claim.item_id === item_id)).toEqual([]);
	});

	it('refuses to hand out more than is left and writes nothing', async () => {
		const lot = await receive(10);
		await expect(distribute(lot, 15)).rejects.toThrow('Insufficient stock');
		expect(await repo.listLedgerByItem(item_id)).toHaveLength(1);
	});

	it('never hands out the same goods twice when two desks take the last of a lot', async () => {
		const lot = await receive(10);
		const outcomes = await Promise.allSettled([distribute(lot, 7), distribute(lot, 7)]);
		expect(outcomes.map((o) => o.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(await balance()).toBe('3');
	});

	it('gives each of several receipts at once its own lot number', async () => {
		const lots = await Promise.all(
			[1, 2, 3].map((qty) =>
				repo.receiveStock({ item_id, qty, unit: 'kg', source: 'manual', ref_id: null }, ctx, {
					issueLotNo: true
				})
			)
		);
		const numbers = lots.map((l) => l.lot?.lot_no);
		expect(new Set(numbers).size).toBe(3);
		for (const no of numbers) expect(no).toMatch(/^L-\d{6}-\d{3}$/);
	});

	describe('donations', () => {
		const deskCtx = by(donationDesk);
		const walkIn = () => ({
			donor: { name: 'ผู้ใจบุญ', phone: '0812345678', phone_hash: 'hash' },
			kind: 'items' as const,
			items: [{ item_id, qty: 10, unit: 'kg' }],
			campaign_id: null,
			tracking_token_hash: ulid()
		});

		beforeEach(() => signIn(donationDesk));

		it('takes a walk-in donation into stock', async () => {
			const { donation, entry } = await repo.receiveWalkInDonation(
				walkIn(),
				{ item_id, qty: 10, unit: 'kg', source: 'donation', ref_id: null },
				deskCtx
			);
			expect(await storedDoc(HOME.db, donation._id)).toMatchObject({ channel: 'walk_in' });
			expect(await storedDoc(HOME.db, entry._id)).toMatchObject({
				reason: 'donation',
				ref_id: donation._id
			});
			expect(await balance()).toBe('10');
		});

		it('counts a booking once however many times it is received', async () => {
			const booked = await repo.createDonation(createWalkInDonation(walkIn(), deskCtx));
			const counted = [{ line_no: 0, item_id, qty: '8', unit: 'kg' }];
			expect(await repo.receiveDonationBatch(booked, counted, deskCtx)).toMatchObject({
				received: true,
				rowsComplete: true
			});
			expect(await repo.receiveDonationBatch(booked, counted, deskCtx)).toMatchObject({
				received: true
			});
			expect(await balance()).toBe('8');
			expect(await storedDoc(HOME.db, booked._id)).toMatchObject({
				status: 'received',
				received_summary: { shortfalls: [{ item_id, declared: '10', counted: '8', short: '2' }] }
			});
		});
	});
});
