import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET } from './+server';
import { adminRaw, requireShelterScopeOrSA } from '$lib/server/couch-admin';
import { fetchDocs } from '$lib/server/donation-docs';
import type { RequestEvent } from './$types';

vi.mock('$lib/server/couch-admin', () => ({
	requireShelterScopeOrSA: vi.fn(),
	adminRaw: vi.fn()
}));
vi.mock('$lib/server/donation-docs', () => ({ fetchDocs: vi.fn() }));
vi.mock('$lib/server/donation-intake', () => ({
	listShelterCodes: vi.fn(async () => ['SH001', 'SH002']),
	shelterDb: (code: string) => `shelter_${code.toLowerCase()}`
}));

const PAGE = 200;

function event(searchParams: Record<string, string> = {}): RequestEvent {
	const url = new URL('http://localhost/api/back-office/stock/incoming');
	for (const [k, v] of Object.entries(searchParams)) url.searchParams.set(k, v);
	return {
		request: { headers: { get: (k: string) => (k.toLowerCase() === 'cookie' ? 'c' : null) } },
		url
	} as unknown as RequestEvent;
}

const warehouse = (shelterCode = 'SH001') => ({
	name: 'w',
	roles: ['warehouse_staff', `shelter:${shelterCode}`],
	isSA: false,
	shelterCode
});
const sa = { name: 'sa', roles: ['system_admin'], isSA: true, shelterCode: null };

const transferDoc = (n: number, to = 'SH001') => ({
	_id: `stock_transfer:T${n}`,
	type: 'stock_transfer',
	status: 'shipped',
	to_shelter: to,
	items: [{ item_id: 'item_master:rice', qty: '1', unit: 'kg' }],
	timeline: {
		requested: { at: '2026-11-01T00:00:00Z', by: 'a' },
		shipped: { at: '2026-11-05T03:00:00Z', by: 'b' }
	},
	// must never be echoed back
	driver_name: 'SECRET DRIVER',
	vehicle_plate: 'กข 1234'
});

const donationDoc = {
	_id: 'donation:D1',
	type: 'donation',
	kind: 'items',
	status: 'verifying',
	booking_ref: 'DN-000001',
	donor: { name: 'SECRET DONOR', phone: '0812345678', phone_hash: 'h', email: 'a@b.c' },
	logistics: {
		delivery_method: 'self_dropoff',
		vehicle_plate: 'SECRET PLATE',
		slot: { date: '2026-11-10', from: '09:00', to: '10:00' }
	},
	items: [
		{ item_id: 'item_master:rice', qty: '2', unit: 'sack', review_status: 'approved' },
		{ free_text: 'blankets', qty: '5', unit: 'pcs', review_status: 'approved' }
	]
};

function mockCouch(transfers: unknown[], donations: unknown[] = [donationDoc]) {
	vi.mocked(fetchDocs).mockImplementation((async (db: string, prefix: string) => {
		if (prefix === 'item_master:' && db === 'catalog')
			return [
				{
					_id: 'item_master:rice',
					base_unit: 'kg',
					conversions: [{ uom_name: 'sack', multiplier: '25' }]
				}
			];
		return [];
	}) as never);
	vi.mocked(adminRaw).mockImplementation((async (path: string, _m: string, body?: unknown) => {
		if (path === '/shelter_sh001/_find') {
			const { selector } = body as { selector: { status: string } };
			const docs = (donations as { status?: string }[]).filter((d) => d.status === selector.status);
			return { status: 200, data: { docs } };
		}
		if (path !== '/central_ops/_find') return { status: 404, data: {} };
		const { bookmark } = (body ?? {}) as { bookmark?: string };
		const start = bookmark ? Number(bookmark) : 0;
		const docs = transfers.slice(start, start + PAGE);
		return { status: 200, data: { docs, bookmark: String(start + PAGE) } };
	}) as never);
}

type Item = { item_id: string; qty: string; row_count: number; rows: Record<string, unknown>[] };
const allRows = (body: { items: Item[] }) => body.items.flatMap((i) => i.rows);

const callsTo = (path: string) => vi.mocked(adminRaw).mock.calls.filter(([p]) => p === path);

describe('GET /api/back-office/stock/incoming', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('refuses a caller without the warehouse side (403)', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
			name: 'r',
			roles: ['registration_staff', 'shelter:SH001'],
			isSA: false,
			shelterCode: 'SH001'
		});
		expect((await GET(event())).status).toBe(403);
	});

	it('refuses donation_staff (not on the warehouse gate)', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
			name: 'd',
			roles: ['donation_staff', 'shelter:SH001'],
			isSA: false,
			shelterCode: 'SH001'
		});
		expect((await GET(event())).status).toBe(403);
	});

	it("refuses another shelter's code for a non-SA caller", async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		mockCouch([]);
		const res = await GET(event({ shelter_code: 'SH002' }));
		expect(res.status).toBe(403);
		expect(adminRaw).not.toHaveBeenCalled();
	});

	it('checks the warehouse capability in the requested shelter, not any shelter (#477)', async () => {
		// warehouse_staff in SH002 only; registration_staff in SH001.
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
			name: 'w',
			roles: ['registration_staff', 'shelter:SH001', 'warehouse_staff', 'shelter:SH002'],
			isSA: false,
			shelterCode: 'SH001'
		});
		mockCouch([]);
		expect((await GET(event({ shelter_code: 'SH001' }))).status).toBe(403);
		expect(adminRaw).not.toHaveBeenCalled();
	});

	it('rejects a malformed shelter_code', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(sa);
		expect((await GET(event({ shelter_code: '../x' }))).status).toBe(400);
	});

	it('returns per-item totals and the unmatched count for the own shelter, scoped to to_shelter server-side', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		mockCouch([transferDoc(1)]);
		const res = await GET(event());
		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.items).toHaveLength(1);
		expect(body.items[0]).toMatchObject({
			item_id: 'item_master:rice',
			qty: '51',
			row_count: 2,
			earliest_date: '2026-11-05'
		});
		expect(allRows(body).map((r) => [r.source, r.qty])).toEqual([
			['transfer', '1'],
			['donation', '50']
		]);
		expect(body.unmatched_count).toBe(1);
		expect(body).not.toHaveProperty('unmatched');

		const sent = callsTo('/central_ops/_find')[0];
		expect(sent[2]).toMatchObject({
			selector: { type: 'stock_transfer', to_shelter: 'SH001', status: 'shipped' }
		});
	});

	it('never leaks donor or driver PII', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		mockCouch([transferDoc(1)]);
		const text = await (await GET(event())).text();
		for (const secret of ['SECRET', '0812345678', 'a@b.c', 'กข 1234']) {
			expect(text).not.toContain(secret);
		}
		const body = JSON.parse(text);
		expect(Object.keys(body).sort()).toEqual(['items', 'unmatched_count']);
		for (const item of body.items) {
			expect(Object.keys(item).sort()).toEqual([
				'earliest_date',
				'item_id',
				'qty',
				'row_count',
				'rows'
			]);
		}
		const allowed = new Set([
			'source',
			'ref',
			'doc_id',
			'item_id',
			'qty',
			'date',
			'overdue',
			'shelter_code'
		]);
		for (const r of allRows(body)) {
			for (const k of Object.keys(r)) expect(allowed.has(k)).toBe(true);
		}
	});

	it('reads every page of shipped transfers (450 > the old 50 cap)', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		const transfers = Array.from({ length: 450 }, (_, i) => transferDoc(i));
		mockCouch(transfers);
		const body = await (await GET(event())).json();
		// 450 transfers + the one donation line, all rice: one item, every row counted
		expect(body.items[0]).toMatchObject({ qty: '500', row_count: 451 });
		const calls = callsTo('/central_ops/_find');
		expect(calls).toHaveLength(3);
		expect(calls[1][2]).toMatchObject({ bookmark: '200' });
		expect(calls[2][2]).toMatchObject({ bookmark: '400' });
	});

	it('SA without shelter_code fans donations out per shelter and reads transfers once, unfiltered by to_shelter', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(sa);
		mockCouch([transferDoc(1, 'SH002')]);
		const body = await (await GET(event())).json();
		const donationReads = vi
			.mocked(adminRaw)
			.mock.calls.map(([p]) => p)
			.filter((p) => p.startsWith('/shelter_'));
		expect([...new Set(donationReads)].sort()).toEqual([
			'/shelter_sh001/_find',
			'/shelter_sh002/_find'
		]);
		expect(callsTo('/central_ops/_find')).toHaveLength(1);
		const selector = (callsTo('/central_ops/_find')[0][2] as { selector: Record<string, unknown> })
			.selector;
		expect(selector).toEqual({ type: 'stock_transfer', status: 'shipped' });
		expect(allRows(body).find((r) => r.source === 'transfer')?.shelter_code).toBe('SH002');
	});

	it('lets SA name one shelter', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(sa);
		mockCouch([]);
		const res = await GET(event({ shelter_code: 'SH001' }));
		expect(res.status).toBe(200);
		expect(callsTo('/central_ops/_find')[0][2]).toMatchObject({
			selector: { to_shelter: 'SH001' }
		});
	});

	it('surfaces a central_ops read failure as 502', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		mockCouch([]);
		vi.mocked(adminRaw).mockResolvedValue({ status: 500, data: {} } as never);
		expect((await GET(event())).status).toBe(502);
	});

	it('asks CouchDB for open donations only, never closed ones (#1280)', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		mockCouch([]);
		await GET(event());
		const bodies = callsTo('/shelter_sh001/_find').map(
			([, , b]) => b as { selector: Record<string, unknown>; fields: string[] }
		);
		// one equality query per open status, so the (type, status) index range is exact
		expect(bodies.map((b) => b.selector)).toEqual([
			{ type: 'donation', status: 'declared' },
			{ type: 'donation', status: 'pending_review' },
			{ type: 'donation', status: 'verifying' }
		]);
		const { fields } = bodies[0];
		expect(fields).not.toContain('donor');
		expect(fields).not.toContain('logistics');
		expect(fetchDocs).not.toHaveBeenCalledWith(expect.anything(), 'donation:');
	});

	it('reads every page of open donations', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		mockCouch([]);
		const page = (n: number, from: number) =>
			Array.from({ length: n }, (_, i) => ({ ...donationDoc, _id: `donation:P${from + i}` }));
		const base = vi.mocked(adminRaw).getMockImplementation()!;
		vi.mocked(adminRaw).mockImplementation((async (path: string, m: string, body?: unknown) => {
			if (path !== '/shelter_sh001/_find') return base(path, m as never, body as never);
			const { bookmark, selector } = body as { bookmark?: string; selector: { status: string } };
			if (selector.status !== 'verifying') return { status: 200, data: { docs: [] } };
			return bookmark
				? { status: 200, data: { docs: page(3, 500), bookmark: 'b2' } }
				: { status: 200, data: { docs: page(500, 0), bookmark: 'b1' } };
		}) as never);
		const res = await (await GET(event())).json();
		expect(res.items[0].row_count).toBe(503);
		expect(callsTo('/shelter_sh001/_find')).toHaveLength(4);
	});

	it('surfaces a shelter donation read failure as 502', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		mockCouch([]);
		const base = vi.mocked(adminRaw).getMockImplementation()!;
		vi.mocked(adminRaw).mockImplementation((async (path: string, m: string, body?: unknown) =>
			path === '/shelter_sh001/_find'
				? { status: 500, data: {} }
				: base(path, m as never, body as never)) as never);
		expect((await GET(event())).status).toBe(502);
	});

	it('sends at most 20 rows per item while the total covers every booking (#1280)', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue(warehouse('SH001'));
		const donations = Array.from({ length: 30 }, (_, i) => ({
			...donationDoc,
			_id: `donation:N${i}`,
			booking_ref: `DN-${String(i).padStart(3, '0')}`,
			items: [{ item_id: 'item_master:rice', qty: '1', unit: 'kg', review_status: 'approved' }]
		}));
		mockCouch([], donations);
		const body = await (await GET(event())).json();
		expect(body.items).toHaveLength(1);
		expect(body.items[0]).toMatchObject({ qty: '30', row_count: 30 });
		expect(body.items[0].rows).toHaveLength(20);
	});
});
