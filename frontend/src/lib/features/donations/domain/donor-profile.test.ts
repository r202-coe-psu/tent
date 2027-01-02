import { describe, expect, it } from 'vitest';
import type { PublicDonationDoc } from './public-donation';
import {
	countDonorSlips,
	donorNames,
	donorSlipGroup,
	EMPTY_ITEM_FILTER,
	EMPTY_SLIP_FILTER,
	filterDonorSlips,
	formatDonorPhone,
	hasDonorProfile,
	incomingDonorSlips,
	isDonorSlipOverdue,
	toDonorProfile,
	totalDonorItems,
	waitingSlipItems
} from './donor-profile';

const doc = (id: string, over: Record<string, unknown> = {}): PublicDonationDoc =>
	({
		_id: `donation:${id}`,
		type: 'donation',
		channel: 'public',
		status: 'verifying',
		shelter_code: 'SH001',
		booking_ref: `DN-${id}`,
		donor: { name: 'สมชาย ใจดี', phone: '0812345678', phone_hash: 'hash-secret' },
		items: [{ free_text: 'ข้าวสาร', qty: '10', unit: 'kg' }],
		tracking_token_hash: 'token-secret',
		declared_at: '2026-12-01T03:00:00.000Z',
		...over
	}) as unknown as PublicDonationDoc;

const NAMES = {
	shelterName: (code: string) => ({ SH001: 'ศูนย์ ก', SH002: 'ศูนย์ ข' })[code],
	itemName: (_code: string, id: string) => (id === 'item_master:soap' ? 'สบู่' : undefined)
};
const slips = (...docs: PublicDonationDoc[]) => toDonorProfile(docs, NAMES).slips;

describe('hasDonorProfile', () => {
	it('needs a phone number behind the hash', () => {
		expect(hasDonorProfile(doc('1'))).toBe(true);
		// A counter walk-in without a number stores a random hash.
		const noPhone = { name: 'ก', phone: null, phone_hash: 'random' };
		expect(hasDonorProfile(doc('2', { channel: 'walk_in', donor: noPhone }))).toBe(false);
	});

	it('keeps a public booking whose number retention removed, and refuses m6', () => {
		expect(hasDonorProfile(doc('1', { donor: { phone: null, phone_hash: 'h' } }))).toBe(true);
		expect(hasDonorProfile(doc('2', { channel: 'm6' }))).toBe(false);
	});
});

describe('toDonorProfile', () => {
	it('lists newest first with shelter names and the newest known contact, no hashes, no m6', () => {
		const profile = toDonorProfile(
			[
				doc('1', {
					donor: {
						name: 'ร้านใจดี',
						phone: '0812345678',
						phone_hash: 'hash-secret',
						email: 'a@b.co'
					}
				}),
				doc('2', { shelter_code: 'SH002', declared_at: '2026-12-05T03:00:00.000Z' }),
				doc('3', { channel: 'm6' })
			],
			NAMES
		);
		expect(profile.slips.map((s) => [s.donation_id, s.shelter_name])).toEqual([
			['donation:2', 'ศูนย์ ข'],
			['donation:1', 'ศูนย์ ก']
		]);
		expect(profile).toMatchObject({ phone: '0812345678', email: 'a@b.co' });
		expect(donorNames(profile.slips)).toEqual([
			{ value: 'สมชาย ใจดี', count: 1 },
			{ value: 'ร้านใจดี', count: 1 }
		]);
		expect(JSON.stringify(profile)).not.toContain('secret');
	});

	it('uses the counted quantity once received, and the offered one for a line turned away', () => {
		const [slip] = slips(
			doc('1', {
				status: 'received',
				items: [
					{ item_id: 'item_master:soap', qty: '40', unit: 'bar' },
					{ free_text: 'ยา', qty: '10', unit: 'box' }
				],
				received_summary: {
					items: [
						{ item_id: 'item_master:soap', qty: '38' },
						{ free_text: 'ยา', qty: '0', unit: 'box', rejected: true }
					]
				}
			})
		);
		expect(slip.lines).toEqual([
			{ item_id: 'item_master:soap', name: 'สบู่', qty: '38', unit: 'bar', outcome: 'received' },
			{ name: 'ยา', qty: '10', unit: 'box', outcome: 'refused' }
		]);
	});
});

describe('two lines of the same item (PR #1794 review)', () => {
	const rice = (qty: string, over: object = {}) => ({
		free_text: 'ข้าวสาร',
		qty,
		unit: 'kg',
		...over
	});
	const refusedLine = rice('0', { rejected: true });
	const twoLines = (over: object) => slips(doc('1', { items: [rice('10'), rice('5')], ...over }));
	const receipt = (line_no: number, line: object) => ({
		point_id: `p${line_no}`,
		line_nos: [line_no],
		items: [{ line_no, ...line }]
	});
	const totals = (list: ReturnType<typeof slips>) =>
		totalDonorItems(list, EMPTY_ITEM_FILTER, 'item').map(({ received, waiting, refused }) => ({
			received,
			waiting,
			refused
		}));

	it('counts what a drop-off point received while the slip is still open', () => {
		const list = twoLines({ point_receipts: [receipt(1, rice('5'))] });
		expect(totals(list)).toEqual([{ received: '5', waiting: '10', refused: '0' }]);
		expect(waitingSlipItems(list[0], (u) => u)).toBe('ข้าวสาร 10 kg');
		// The slip itself is open until every line has a result.
		expect(countDonorSlips(list)).toMatchObject({ waiting: 1, received: 0 });
	});

	it('counts what a drop-off point turned away at the quantity offered', () => {
		const list = twoLines({ point_receipts: [receipt(0, refusedLine)] });
		expect(totals(list)).toEqual([{ received: '0', waiting: '5', refused: '10' }]);
	});

	it('adds up the receipts of several points, and leaves no remainder of a short count', () => {
		const list = slips(
			doc('1', {
				items: [rice('10'), rice('5'), rice('2')],
				point_receipts: [receipt(1, rice('4')), receipt(0, refusedLine)]
			})
		);
		expect(totals(list)).toEqual([{ received: '4', waiting: '2', refused: '10' }]);
	});

	it.each([
		['first', [refusedLine, rice('5')], { received: '5', waiting: '0', refused: '10' }],
		['last', [rice('10'), refusedLine], { received: '10', waiting: '0', refused: '5' }]
	])('takes the refused quantity from the %s line itself once closed', (_, items, expected) => {
		expect(totals(twoLines({ status: 'received', received_summary: { items } }))).toEqual([
			expected
		]);
	});

	it("keeps the donor's words for a line staff matched, and a line counted off the ticket", () => {
		const soap = { item_id: 'item_master:soap', qty: '5', unit: 'kg' };
		const [open] = twoLines({ point_receipts: [receipt(1, soap)] });
		expect(open.lines[1]).toMatchObject({ name: 'ข้าวสาร', outcome: 'received' });
		const [closed] = twoLines({
			status: 'received',
			received_summary: { items: [rice('10'), rice('5'), soap] }
		});
		expect(closed.lines[2]).toMatchObject({ name: 'สบู่', qty: '5', outcome: 'received' });
	});
});

it('the four groups add up over all 8 statuses (AC-5)', () => {
	const statuses = [
		'declared',
		'pending_review',
		'verifying',
		'received',
		'redirected',
		'rejected',
		'expired',
		'cancelled'
	];
	const counts = countDonorSlips(slips(...statuses.map((status, i) => doc(`${i}`, { status }))));
	expect(counts).toEqual({ total: 8, received: 1, waiting: 3, refused: 1, closed: 3 });
	expect(donorSlipGroup('redirected')).toBe('closed');
});

describe('incomingDonorSlips', () => {
	const slot = (date: string) => ({ logistics: { slot: { date, from: '09:00', to: '10:00' } } });

	it('puts the soonest first and a slip without an appointment last', () => {
		const list = incomingDonorSlips(
			slips(
				doc('none'),
				doc('late', slot('2026-12-28')),
				doc('eta', { logistics: { eta: '2026-12-25T03:00:00.000Z' } }),
				doc('soon', slot('2026-12-23')),
				doc('done', { status: 'received', ...slot('2026-12-01') })
			)
		);
		expect(list.map((s) => s.booking_ref)).toEqual(['DN-soon', 'DN-eta', 'DN-late', 'DN-none']);
	});

	it('is overdue only after the window closed, in Bangkok time', () => {
		const [slip] = slips(doc('1', slot('2026-12-23')));
		expect(isDonorSlipOverdue(slip, new Date('2026-12-23T10:00:00+07:00'))).toBe(false);
		expect(isDonorSlipOverdue(slip, new Date('2026-12-23T10:01:00+07:00'))).toBe(true);
		const [received] = slips(doc('2', { status: 'received', ...slot('2026-12-23') }));
		expect(isDonorSlipOverdue(received, new Date('2027-01-01T00:00:00Z'))).toBe(false);
	});
});

it('filterDonorSlips matches ref, item, status group, delivery and Bangkok days', () => {
	const all = slips(
		doc('1', { declared_at: '2026-11-30T18:00:00.000Z', logistics: { delivery_method: 'parcel' } }),
		doc('2', { status: 'received', shelter_code: 'SH002', items: [{ free_text: 'น้ำ', qty: '1' }] })
	);
	const refs = (over: object) =>
		filterDonorSlips(all, { ...EMPTY_SLIP_FILTER, ...over }).map((s) => s.booking_ref);
	expect(refs({})).toHaveLength(2);
	expect(refs({ text: 'dn-1' })).toEqual(['DN-1']);
	expect(refs({ text: 'น้ำ' })).toEqual(['DN-2']);
	expect(refs({ shelter: 'SH002', group: 'received' })).toEqual(['DN-2']);
	expect(refs({ delivery: 'parcel' })).toEqual(['DN-1']);
	// 18:00Z on 30 Nov is already 1 Dec in Bangkok.
	expect(refs({ from: '2026-12-01', to: '2026-12-01' })).toHaveLength(2);
	expect(refs({ to: '2026-11-30' })).toEqual([]);
});

describe('totalDonorItems', () => {
	const all = slips(
		doc('1', { status: 'received', items: [{ free_text: 'ข้าวสาร', qty: '0.1', unit: 'kg' }] }),
		doc('2', { shelter_code: 'SH002', items: [{ free_text: 'ข้าวสาร', qty: '0.2', unit: 'kg' }] }),
		doc('3', { status: 'received', items: [{ free_text: 'ข้าวสาร', qty: '0.2', unit: 'kg' }] }),
		doc('4', { items: [{ free_text: 'ข้าวสาร', qty: '3', unit: 'bag' }] }),
		doc('5', { status: 'cancelled', items: [{ free_text: 'ผ้าห่ม', qty: '9', unit: 'pcs' }] })
	);

	it('adds per item and unit, never across units, and leaves out slips closed without goods', () => {
		const rows = totalDonorItems(all, EMPTY_ITEM_FILTER, 'item');
		expect(rows.map((r) => [r.unit, r.received, r.waiting, r.shelters.length])).toEqual([
			['bag', '0', '3', 1],
			['kg', '0.3', '0.2', 2]
		]);
	});

	it('splits by shelter, and the filters pick the lines behind the numbers', () => {
		expect(totalDonorItems(all, EMPTY_ITEM_FILTER, 'shelter')).toHaveLength(3);
		const only = totalDonorItems(all, { text: '', shelter: 'SH002', outcome: 'waiting' }, 'item');
		expect(only.map((r) => [r.waiting, r.received])).toEqual([['0.2', '0']]);
	});
});

it('formatDonorPhone groups 10 digits and leaves anything else as stored', () => {
	expect(formatDonorPhone('0812345678')).toBe('081-234-5678');
	expect(formatDonorPhone('074-1')).toBe('074-1');
});
