import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
	TransferServerRepository,
	TransferServerRepositoryError
} from './transfer.server-repository';
import type { StockTransfer } from '../domain/operations';
import { toTransferLine } from '../domain/transfer-line';

const adminRaw = vi.fn();

vi.mock('$lib/server/couch-admin', () => ({
	adminRaw: (...args: unknown[]) => adminRaw(...args)
}));

const TRANSFER_ID = 'stock_transfer:01TRANSFER0000000000000000';

/** CR-089 FR-01 — every dispatch must name a driver and plate. */
const DISPATCH_OPTS = { driver_name: 'สมชาย ใจดี', vehicle_plate: 'กข 1234 เชียงราย' };

function requestedTransfer(overrides: Partial<StockTransfer> = {}): StockTransfer {
	return {
		_id: TRANSFER_ID,
		_rev: '1-abc',
		type: 'stock_transfer',
		schema_v: 2,
		shelter_code: 'SH001',
		created_at: '2026-08-22T05:00:00.000Z',
		updated_at: '2026-08-22T05:00:00.000Z',
		created_by: 'Staff A',
		from_shelter: 'SH001',
		to_shelter: 'SH002',
		items: [{ item_id: 'item:rice', qty: '100', unit: 'kg' }],
		status: 'requested',
		timeline: { requested: { at: '2026-08-22T05:00:00.000Z', by: 'Staff A' } },
		...overrides
	} as StockTransfer;
}

function isFindWithField(
	body: unknown,
	field: string
): body is { selector: Record<string, unknown> } {
	return (
		!!body &&
		typeof body === 'object' &&
		'selector' in body &&
		!!(body as { selector?: Record<string, unknown> }).selector &&
		field in (body as { selector: Record<string, unknown> }).selector
	);
}

describe('TransferServerRepository', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('creates a transfer doc in central_ops', async () => {
		adminRaw.mockImplementation(async (path: string, method: string) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded.startsWith('/catalog/_all_docs')) {
				return {
					status: 200,
					data: {
						rows: [
							{
								doc: {
									_id: 'unit_of_measure:kg',
									type: 'unit_of_measure',
									code: 'kg',
									deactivated: false
								}
							},
							{ doc: { _id: 'item:rice', type: 'item', unit: 'kg' } }
						]
					}
				};
			}
			if (method === 'PUT' && decoded.startsWith('/central_ops/stock_transfer:')) {
				return { status: 201, data: { ok: true, id: 'x', rev: '1-new' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		const doc = await repo.create(
			{
				from_shelter: 'SH001',
				to_shelter: 'SH002',
				items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
			},
			{ shelterCode: 'SH001', createdBy: 'Staff A' }
		);

		expect(doc.status).toBe('requested');
		expect(doc._rev).toBe('1-new');
	});

	describe('packaging units (#1223)', () => {
		const rice = {
			_id: 'item:rice',
			type: 'item_master',
			base_unit: 'kg',
			conversions: [{ uom_name: 'bag', multiplier: '5' }]
		};

		function mockCatalogAndPut(putBodies: unknown[]) {
			adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
				const decoded = decodeURIComponent(path);
				if (method === 'GET' && decoded.startsWith('/catalog/_all_docs')) {
					return {
						status: 200,
						data: {
							rows: [
								{
									doc: {
										_id: 'unit_of_measure:kg',
										type: 'unit_of_measure',
										code: 'kg',
										deactivated: false
									}
								},
								{
									doc: {
										_id: 'unit_of_measure:bag',
										type: 'unit_of_measure',
										code: 'bag',
										deactivated: false
									}
								},
								{ doc: rice }
							]
						}
					};
				}
				if (method === 'PUT' && decoded.startsWith('/central_ops/stock_transfer:')) {
					putBodies.push(body);
					return { status: 201, data: { ok: true, id: 'x', rev: '1-new' } };
				}
				return { status: 200, data: {} };
			});
		}

		it('accepts the base-unit line a "2 bag" selection converts to and stores it in kg', async () => {
			const putBodies: unknown[] = [];
			mockCatalogAndPut(putBodies);

			const repo = new TransferServerRepository('central_ops', 'SH001');
			const line = toTransferLine(rice, { item_id: 'item:rice', qty: '2', unit: 'bag' });
			const doc = await repo.create(
				{ from_shelter: 'SH001', to_shelter: 'SH002', items: [line] },
				{ shelterCode: 'SH001', createdBy: 'Staff A' }
			);

			expect(doc.items).toEqual([{ item_id: 'item:rice', qty: '10', unit: 'kg' }]);
			expect(putBodies).toHaveLength(1);
		});

		it('rejects a packaging-unit line sent unconverted, with no transfer written', async () => {
			const putBodies: unknown[] = [];
			mockCatalogAndPut(putBodies);

			const repo = new TransferServerRepository('central_ops', 'SH001');
			await expect(
				repo.create(
					{
						from_shelter: 'SH001',
						to_shelter: 'SH002',
						items: [{ item_id: 'item:rice', qty: '2', unit: 'bag' }]
					},
					{ shelterCode: 'SH001', createdBy: 'Staff A' }
				)
			).rejects.toThrow(/Unit mismatch for item item:rice: expected kg, got bag/);
			expect(putBodies).toHaveLength(0);
		});
	});

	it('lists transfers scoped to the context shelter via $or', async () => {
		let capturedBody: unknown;
		adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
			if (method === 'POST' && String(path).endsWith('/_find')) {
				capturedBody = body;
				return { status: 200, data: { docs: [] } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH002');
		await repo.list();

		expect(capturedBody).toMatchObject({
			selector: {
				type: 'stock_transfer',
				$or: [{ from_shelter: 'SH002' }, { to_shelter: 'SH002' }]
			}
		});
	});

	it('reads exactly the asked ids, still scoped to the shelter and not capped at 50 (#811)', async () => {
		let capturedBody: unknown;
		adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
			if (method === 'POST' && String(path).endsWith('/_find')) {
				capturedBody = body;
				return { status: 200, data: { docs: [] } };
			}
			return { status: 200, data: {} };
		});
		const ids = Array.from({ length: 50 }, (_, i) => `stock_transfer:01OLD${i}`);

		const repo = new TransferServerRepository('central_ops', 'SH001');
		await repo.list({ ids, limit: 10 });

		expect(capturedBody).toMatchObject({
			selector: {
				type: 'stock_transfer',
				$or: [{ from_shelter: 'SH001' }, { to_shelter: 'SH001' }],
				_id: { $in: ids }
			},
			limit: 50
		});
	});

	it('returns null for a missing transfer', async () => {
		adminRaw.mockImplementation(async (_path: string, method: string) => {
			if (method === 'GET') return { status: 404, data: { error: 'not_found' } };
			return { status: 200, data: {} };
		});
		const repo = new TransferServerRepository('central_ops', 'SH001');
		expect(await repo.get(TRANSFER_ID)).toBeNull();
	});

	it('rejects a transition for a transfer that does not exist (404)', async () => {
		adminRaw.mockImplementation(async (_path: string, method: string) => {
			if (method === 'GET') return { status: 404, data: { error: 'not_found' } };
			return { status: 200, data: {} };
		});
		const repo = new TransferServerRepository('central_ops', 'SH001');
		await expect(
			repo.transition(TRANSFER_ID, 'shipped', 'Staff A', 'SH001', DISPATCH_OPTS)
		).rejects.toMatchObject({ status: 404 });
	});

	it('rejects dispatch from a shelter that is not the source (403)', async () => {
		const doc = requestedTransfer();
		adminRaw.mockImplementation(async (path: string, method: string) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH999');
		await expect(
			repo.transition(TRANSFER_ID, 'shipped', 'Staff B', 'SH999', DISPATCH_OPTS)
		).rejects.toMatchObject({ status: 403 });
	});

	it('rejects dispatch when source stock is insufficient (422)', async () => {
		const doc = requestedTransfer();
		adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			// `ref_id` is checked first — it's unique to the ledgerAlreadyWritten idempotency
			// query, whereas `item_id` is present on both that query and the balance-check query
			// below (see the "dispatches" test further down for the same distinction).
			if (
				method === 'POST' &&
				decoded === '/shelter_sh001/_find' &&
				isFindWithField(body, 'ref_id')
			) {
				return { status: 200, data: { docs: [] } }; // not written yet — sufficiency still applies
			}
			if (
				method === 'POST' &&
				decoded === '/shelter_sh001/_find' &&
				isFindWithField(body, 'item_id')
			) {
				// on-hand: only 10kg rice, transfer requests 100kg
				return {
					status: 200,
					data: {
						docs: [{ type: 'stock_ledger', item_id: 'item:rice', qty: '10', reason: 'receive' }]
					}
				};
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		await expect(
			repo.transition(TRANSFER_ID, 'shipped', 'Staff A', 'SH001', DISPATCH_OPTS)
		).rejects.toMatchObject({ status: 422 });
	});

	describe('stock check on a ledger longer than one page (#1738)', () => {
		type LedgerQuery = { selector: { item_id: unknown }; limit: number; bookmark?: string };
		const INCOMPLETE = {
			status: 500,
			message: expect.stringContaining('อ่านประวัติสต็อกได้ไม่ครบ')
		};

		const ledgerRow = (qty: string, itemId = 'item:rice') => ({
			type: 'stock_ledger',
			item_id: itemId,
			qty,
			reason: 'receive'
		});

		/** Answers the balance `_find` with `findLedger`'s response and records every write. */
		function mockCouch(
			findLedger: (query: LedgerQuery) => { status: number; data: unknown },
			transfer = requestedTransfer()
		) {
			const writes: string[] = [];
			adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
				const decoded = decodeURIComponent(path);
				if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
					return { status: 200, data: transfer };
				}
				if (method === 'POST' && decoded === '/shelter_sh001/_find') {
					if (isFindWithField(body, 'ref_id')) return { status: 200, data: { docs: [] } };
					return findLedger(body as LedgerQuery);
				}
				if (method === 'PUT' && decoded !== '/central_ops') {
					writes.push(decoded);
					return { status: 201, data: { ok: true, id: 'x', rev: '2-shipped' } };
				}
				return { status: 200, data: {} };
			});
			return writes;
		}

		function pagedLedger(rows: { item_id: string }[]) {
			return ({ selector, limit, bookmark }: LedgerQuery) => {
				const start = Number(bookmark ?? 0);
				const docs = rows
					.filter((row) => row.item_id === selector.item_id)
					.slice(start, start + limit);
				return {
					status: 200,
					data: { docs, bookmark: docs.length ? String(start + docs.length) : 'nil' }
				};
			};
		}

		const dispatch = () =>
			new TransferServerRepository('central_ops', 'SH001').transition(
				TRANSFER_ID,
				'shipped',
				'Staff A',
				'SH001',
				DISPATCH_OPTS
			);

		it('rejects when an issue past row 10,000 leaves too little stock', async () => {
			const rows = [...Array.from({ length: 10_000 }, () => ledgerRow('1')), ledgerRow('-9950')];
			const writes = mockCouch(pagedLedger(rows));

			await expect(dispatch()).rejects.toMatchObject({ status: 422 });
			expect(writes).toEqual([]);
		});

		it('dispatches when the receipt that covers the transfer is past row 10,000', async () => {
			const rows = [
				...Array.from({ length: 10_000 }, (_, i) => ledgerRow(i % 2 ? '-1' : '1')),
				ledgerRow('100')
			];
			const writes = mockCouch(pagedLedger(rows));

			await expect(dispatch()).resolves.toMatchObject({ status: 'shipped' });
			expect(writes.some((path) => path.startsWith('/shelter_sh001/stock_ledger:'))).toBe(true);
		});

		it.each([
			['the bookmark stops moving', () => 'stuck'],
			['a full page has no bookmark', () => undefined],
			['the ledger never ends', (page: number) => `b${page}`]
		])('refuses to dispatch, writing nothing, when %s', async (_case, bookmarkOf) => {
			let page = 0;
			const writes = mockCouch(({ limit }) => ({
				status: 200,
				data: {
					docs: Array.from({ length: limit }, () => ledgerRow('1')),
					bookmark: bookmarkOf(++page)
				}
			}));

			await expect(dispatch()).rejects.toMatchObject(INCOMPLETE);
			expect(writes).toEqual([]);
		});

		it.each([
			[
				'times out',
				() => {
					throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
				}
			],
			['returns an error status', () => ({ status: 503, data: { error: 'unavailable' } })],
			['has no docs', () => ({ status: 200, data: { error: 'timeout' } })],
			['has an unreadable body', () => ({ status: 200, data: null })]
		])('refuses to dispatch, writing nothing, when the second page %s', async (_case, page2) => {
			// Page 1 alone covers the transfer, so a check that settled for it would dispatch.
			const firstPage = pagedLedger(Array.from({ length: 1500 }, () => ledgerRow('1')));
			const writes = mockCouch((query) => (query.bookmark ? page2() : firstPage(query)));

			const error = await dispatch().catch((e: unknown) => e);
			expect(error).toBeInstanceOf(TransferServerRepositoryError);
			expect(error).toMatchObject(INCOMPLETE);
			expect(writes).toEqual([]);
		});

		const twoItems = (second: string) =>
			requestedTransfer({
				items: [
					{ item_id: 'item:rice', qty: '100', unit: 'kg' },
					{ item_id: second, qty: '100', unit: 'kg' }
				]
			});

		it('reads each item with an equality selector and checks every item', async () => {
			const selectors: unknown[] = [];
			const find = pagedLedger([ledgerRow('100'), ledgerRow('99', 'item:fish')]);
			const writes = mockCouch((query) => {
				selectors.push(query.selector.item_id);
				return find(query);
			}, twoItems('item:fish'));

			await expect(dispatch()).rejects.toMatchObject({
				status: 422,
				message: expect.stringContaining('item:fish')
			});
			expect(selectors).toEqual(['item:rice', 'item:fish']);
			expect(writes).toEqual([]);
		});

		it('does not count stock twice when two lines name the same item', async () => {
			const writes = mockCouch(pagedLedger([ledgerRow('60')]), twoItems('item:rice'));

			await expect(dispatch()).rejects.toMatchObject({ status: 422 });
			expect(writes).toEqual([]);
		});
	});

	it('dispatches: writes transfer_out ledger to the source shelter and updates central status', async () => {
		const doc = requestedTransfer();
		const putCalls: { path: string; body: unknown }[] = [];
		adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			// `ref_id` is checked first — it's unique to the ledgerAlreadyWritten idempotency
			// query, whereas `item_id` is present on both that query (post-fix) and the
			// balance-check query below.
			if (
				method === 'POST' &&
				decoded === '/shelter_sh001/_find' &&
				isFindWithField(body, 'ref_id')
			) {
				return { status: 200, data: { docs: [] } }; // not written yet
			}
			if (
				method === 'POST' &&
				decoded === '/shelter_sh001/_find' &&
				isFindWithField(body, 'item_id')
			) {
				return {
					status: 200,
					data: {
						docs: [{ type: 'stock_ledger', item_id: 'item:rice', qty: '500', reason: 'receive' }]
					}
				};
			}
			if (method === 'PUT') {
				putCalls.push({ path: decoded, body });
				return { status: 201, data: { ok: true, id: 'x', rev: '2-shipped' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		const result = await repo.transition(TRANSFER_ID, 'shipped', 'Staff A', 'SH001', DISPATCH_OPTS);

		expect(result.status).toBe('shipped');
		expect(result._rev).toBe('2-shipped');

		const ledgerPut = putCalls.find((c) => c.path.startsWith('/shelter_sh001/stock_ledger:'));
		expect(ledgerPut).toBeTruthy();
		expect(ledgerPut?.body).toMatchObject({ reason: 'transfer_out', qty: '-100' });

		const centralPut = putCalls.find((c) => c.path === `/central_ops/${TRANSFER_ID}`);
		expect(centralPut).toBeTruthy();
	});

	describe('dispatch safety on a small in-memory CouchDB', () => {
		type Row = { _id: string; item_id: string; qty: string; ref_id?: string; reason: string };
		type Query = { selector: { item_id?: string; ref_id?: string; reason?: string } };

		/** Holds the ledger and the transfer; `fail` can break one request like a real outage. */
		function fakeCouch(transfer: StockTransfer, stock: Record<string, string>) {
			const ledger: Row[] = Object.entries(stock).map(([item_id, qty], i) => ({
				_id: `stock_ledger:in${i}`,
				type: 'stock_ledger',
				item_id,
				qty,
				reason: 'receive'
			}));
			const state = {
				transfer,
				ledger,
				fail: undefined as
					| ((
							path: string,
							method: string,
							query?: Query
					  ) => { status: number; data: unknown } | void)
					| undefined,
				out: () => ledger.filter((r) => r.reason === 'transfer_out').map((r) => [r.item_id, r.qty])
			};
			adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
				const decoded = decodeURIComponent(path);
				const failure = state.fail?.(decoded, method, body as Query);
				if (failure) return failure;
				if (decoded.startsWith('/catalog/_all_docs')) {
					const docs: Record<string, unknown> = {
						'item:rice': { _id: 'item:rice', type: 'item', name: 'ข้าวสาร' },
						'unit_of_measure:kg': {
							_id: 'unit_of_measure:kg',
							type: 'unit_of_measure',
							code: 'kg',
							label_th: 'กิโลกรัม',
							label_en: 'kg'
						}
					};
					const { keys } = body as { keys: string[] };
					return {
						status: 200,
						data: {
							rows: keys.map((key) =>
								docs[key] ? { key, doc: docs[key] } : { key, error: 'not_found' }
							)
						}
					};
				}
				if (decoded === `/central_ops/${TRANSFER_ID}`) {
					if (method === 'GET') return { status: 200, data: state.transfer };
					state.transfer = body as StockTransfer;
					return { status: 201, data: { ok: true, id: TRANSFER_ID, rev: '2-b' } };
				}
				if (decoded.endsWith('/_find') && decoded.startsWith('/shelter_')) {
					const { selector } = body as Query;
					const docs = ledger.filter(
						(r) =>
							r.item_id === selector.item_id &&
							(!selector.ref_id || (r.ref_id === selector.ref_id && r.reason === selector.reason))
					);
					return { status: 200, data: { docs, bookmark: 'nil' } };
				}
				if (method === 'PUT' && decoded.startsWith('/shelter_')) {
					ledger.push(body as Row);
					return { status: 201, data: { ok: true, id: 'x', rev: '1-a' } };
				}
				return { status: 200, data: {} };
			});
			return state;
		}

		const dispatch = () =>
			new TransferServerRepository('central_ops', 'SH001').transition(
				TRANSFER_ID,
				'shipped',
				'Staff A',
				'SH001',
				DISPATCH_OPTS
			);
		const twoLines = (first: string, second: string) =>
			requestedTransfer({
				items: [
					{ item_id: 'item:rice', qty: first, unit: 'kg' },
					{ item_id: 'item:rice', qty: second, unit: 'kg' }
				]
			});

		it.each([
			['returns an error status', () => ({ status: 503, data: { error: 'unavailable' } })],
			['has no docs', () => ({ status: 200, data: null })],
			[
				'times out',
				() => {
					throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
				}
			]
		])(
			'deducts stock once when a retry cannot tell whether it was deducted: the check %s',
			async (_case, brokenCheck) => {
				const couch = fakeCouch(requestedTransfer(), { 'item:rice': '500' });
				couch.fail = (path, method) =>
					method === 'PUT' && path === `/central_ops/${TRANSFER_ID}`
						? { status: 500, data: {} }
						: undefined;
				await expect(dispatch()).rejects.toMatchObject({ status: 500 });

				couch.fail = (_path, _method, query) =>
					query?.selector?.ref_id ? brokenCheck() : undefined;
				const error = await dispatch().catch((e: unknown) => e);
				expect(error).toBeInstanceOf(TransferServerRepositoryError);
				expect(error).toMatchObject({ status: 500 });

				couch.fail = undefined;
				await expect(dispatch()).resolves.toMatchObject({ status: 'shipped' });
				expect(couch.out()).toEqual([['item:rice', '-100']]);
			}
		);

		it('refuses when the lines of one item together exceed its stock', async () => {
			const couch = fakeCouch(twoLines('60', '60'), { 'item:rice': '100' });

			await expect(dispatch()).rejects.toMatchObject({ status: 422 });
			expect(couch.out()).toEqual([]);
			expect(couch.transfer.status).toBe('requested');
		});

		it('deducts the sum of the lines of one item', async () => {
			const couch = fakeCouch(twoLines('60', '40'), { 'item:rice': '100' });

			await expect(dispatch()).resolves.toMatchObject({ status: 'shipped' });
			expect(couch.out()).toEqual([['item:rice', '-100']]);
		});

		it('names the item and unit in Thai when stock is short', async () => {
			fakeCouch(requestedTransfer(), { 'item:rice': '50' });

			await expect(dispatch()).rejects.toMatchObject({
				status: 422,
				message: 'ข้าวสารมีไม่พอ: ขอโอน 100 กิโลกรัม คงเหลือ 50 กิโลกรัม'
			});
		});

		it('still refuses short stock when the item name cannot be read', async () => {
			const couch = fakeCouch(requestedTransfer(), { 'item:rice': '50' });
			couch.fail = (path) => {
				if (path.startsWith('/catalog/')) throw new TypeError('fetch failed');
			};

			await expect(dispatch()).rejects.toMatchObject({
				status: 422,
				message: expect.stringContaining('item:rice')
			});
			expect(couch.out()).toEqual([]);
		});
	});

	it('skips the ledger write on retry when it was already written (idempotency)', async () => {
		const doc = requestedTransfer();
		const ledgerPuts: unknown[] = [];
		adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			if (
				method === 'POST' &&
				decoded === '/shelter_sh001/_find' &&
				isFindWithField(body, 'item_id')
			) {
				return {
					status: 200,
					data: {
						docs: [{ type: 'stock_ledger', item_id: 'item:rice', qty: '500', reason: 'receive' }]
					}
				};
			}
			if (
				method === 'POST' &&
				decoded === '/shelter_sh001/_find' &&
				isFindWithField(body, 'ref_id')
			) {
				// already written by a prior attempt before a 409 forced a retry
				return { status: 200, data: { docs: [{ _id: 'stock_ledger:existing' }] } };
			}
			if (method === 'PUT' && decoded.startsWith('/shelter_sh001/stock_ledger:')) {
				ledgerPuts.push(body);
				return { status: 201, data: { ok: true, id: 'x', rev: '1-a' } };
			}
			if (method === 'PUT' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 201, data: { ok: true, id: 'x', rev: '2-shipped' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		await repo.transition(TRANSFER_ID, 'shipped', 'Staff A', 'SH001', DISPATCH_OPTS);

		expect(ledgerPuts).toHaveLength(0);
	});

	it('does not re-check stock sufficiency for a retry whose ledger already reduced the balance to exactly zero', async () => {
		// Regression test: a prior attempt wrote the transfer_out ledger (100kg dispatched,
		// draining stock to 0) but the final central_ops PUT failed (e.g. a 409), forcing a
		// retry. The retry's `assertSufficientStock` must not see the now-zero live balance and
		// wrongly reject an already-committed dispatch as "insufficient stock".
		const doc = requestedTransfer();
		const centralPuts: unknown[] = [];
		adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			if (
				method === 'POST' &&
				decoded === '/shelter_sh001/_find' &&
				isFindWithField(body, 'ref_id')
			) {
				// already written by the prior attempt
				return { status: 200, data: { docs: [{ _id: 'stock_ledger:existing' }] } };
			}
			if (
				method === 'POST' &&
				decoded === '/shelter_sh001/_find' &&
				isFindWithField(body, 'item_id')
			) {
				// live balance already reflects the prior attempt's ledger write: 100 in, 100 out
				return {
					status: 200,
					data: {
						docs: [
							{ type: 'stock_ledger', item_id: 'item:rice', qty: '100', reason: 'receive' },
							{ type: 'stock_ledger', item_id: 'item:rice', qty: '-100', reason: 'transfer_out' }
						]
					}
				};
			}
			if (method === 'PUT' && decoded === `/central_ops/${TRANSFER_ID}`) {
				centralPuts.push(body);
				return { status: 201, data: { ok: true, id: 'x', rev: '2-shipped' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		const result = await repo.transition(TRANSFER_ID, 'shipped', 'Staff A', 'SH001', DISPATCH_OPTS);

		expect(result.status).toBe('shipped');
		expect(centralPuts).toHaveLength(1);
	});

	it('dispatches a multi-item transfer: writes a ledger entry for every item, not just the first', async () => {
		const doc = requestedTransfer({
			items: [
				{ item_id: 'item:rice', qty: '50', unit: 'kg' },
				{ item_id: 'item:beans', qty: '30', unit: 'kg' }
			]
		});
		const writtenLedgers: { item_id: unknown; ref_id: unknown; reason: unknown }[] = [];
		adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			if (method === 'POST' && decoded === '/shelter_sh001/_find') {
				const selector = (body as { selector: Record<string, unknown> }).selector;
				if ('ref_id' in selector) {
					// idempotency check — reflect what has actually been PUT so far, keyed on
					// item_id too, so item A's write can't shadow item B's check.
					const match = writtenLedgers.some(
						(l) =>
							l.ref_id === selector.ref_id &&
							l.item_id === selector.item_id &&
							l.reason === selector.reason
					);
					return { status: 200, data: { docs: match ? [{ _id: 'stock_ledger:existing' }] : [] } };
				}
				// balance check — plenty of stock for both items
				return {
					status: 200,
					data: {
						docs: [
							{ type: 'stock_ledger', item_id: 'item:rice', qty: '500', reason: 'receive' },
							{ type: 'stock_ledger', item_id: 'item:beans', qty: '500', reason: 'receive' }
						]
					}
				};
			}
			if (method === 'PUT' && decoded.startsWith('/shelter_sh001/stock_ledger:')) {
				const ledger = body as { item_id: unknown; ref_id: unknown; reason: unknown };
				writtenLedgers.push({
					item_id: ledger.item_id,
					ref_id: ledger.ref_id,
					reason: ledger.reason
				});
				return { status: 201, data: { ok: true, id: 'x', rev: '1-a' } };
			}
			if (method === 'PUT' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 201, data: { ok: true, id: 'x', rev: '2-shipped' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		await repo.transition(TRANSFER_ID, 'shipped', 'Staff A', 'SH001', DISPATCH_OPTS);

		expect(writtenLedgers).toHaveLength(2);
		expect(writtenLedgers.map((l) => l.item_id).sort()).toEqual(['item:beans', 'item:rice']);
	});

	it('receives: writes transfer_in ledger to the destination shelter', async () => {
		const doc = requestedTransfer({
			status: 'shipped',
			timeline: {
				requested: { at: '2026-08-22T05:00:00.000Z', by: 'Staff A' },
				shipped: { at: '2026-08-22T06:00:00.000Z', by: 'Staff A' }
			}
		});
		const putCalls: { path: string; body: unknown }[] = [];
		adminRaw.mockImplementation(async (path: string, method: string, body?: unknown) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			if (method === 'POST' && decoded === '/shelter_sh002/_find') {
				return { status: 200, data: { docs: [] } };
			}
			if (method === 'PUT') {
				putCalls.push({ path: decoded, body });
				return { status: 201, data: { ok: true, id: 'x', rev: '3-received' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH002');
		const result = await repo.transition(TRANSFER_ID, 'received', 'Staff C', 'SH002', {
			receivedItems: [{ item_id: 'item:rice', qty: 100 }]
		});

		expect(result.status).toBe('received');
		const ledgerPut = putCalls.find((c) => c.path.startsWith('/shelter_sh002/stock_ledger:'));
		expect(ledgerPut?.body).toMatchObject({ reason: 'transfer_in', qty: '100' });
	});

	it('cancels a requested transfer with no ledger writes', async () => {
		const doc = requestedTransfer();
		const putPaths: string[] = [];
		adminRaw.mockImplementation(async (path: string, method: string) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			if (method === 'PUT') {
				putPaths.push(decoded);
				return { status: 201, data: { ok: true, id: 'x', rev: '2-cancelled' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		const result = await repo.transition(TRANSFER_ID, 'cancelled', 'Staff A', 'SH001', {
			cancel_reason: 'ของไม่พร้อมส่ง'
		});

		expect(result.status).toBe('cancelled');
		expect(putPaths).toEqual([`/central_ops/${TRANSFER_ID}`]);
	});

	it('rejects a dispatch that arrives without a driver or plate (CR-089 FR-01)', async () => {
		const doc = requestedTransfer();
		const putPaths: string[] = [];
		adminRaw.mockImplementation(async (path: string, method: string) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			if (method === 'PUT') {
				putPaths.push(decoded);
				return { status: 201, data: { ok: true, id: 'x', rev: '2-x' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		await expect(repo.transition(TRANSFER_ID, 'shipped', 'Staff A', 'SH001')).rejects.toThrow();

		// Nothing may be written — neither the status nor a stock deduction (CR-089 FR-01).
		expect(putPaths).toEqual([]);
	});

	it('disputes a requested transfer with no ledger writes (CR-089 FR-04)', async () => {
		const doc = requestedTransfer();
		const putPaths: string[] = [];
		adminRaw.mockImplementation(async (path: string, method: string) => {
			const decoded = decodeURIComponent(path);
			if (method === 'GET' && decoded === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			if (method === 'PUT') {
				putPaths.push(decoded);
				return { status: 201, data: { ok: true, id: 'x', rev: '2-disputed' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		const result = await repo.transition(TRANSFER_ID, 'disputed', 'Staff A', 'SH001', {
			dispute_reason: 'รอตรวจสอบยอดก่อน'
		});

		expect(result.status).toBe('disputed');
		expect(result.dispute_reason).toBe('รอตรวจสอบยอดก่อน');
		expect(result.timeline.disputed?.by).toBe('Staff A');
		expect(putPaths).toEqual([`/central_ops/${TRANSFER_ID}`]);
	});

	it('refuses a dispute driven by the destination shelter (CR-089 FR-06)', async () => {
		const doc = requestedTransfer();
		adminRaw.mockImplementation(async (path: string, method: string) => {
			if (method === 'GET' && decodeURIComponent(path) === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH002');
		await expect(
			repo.transition(TRANSFER_ID, 'disputed', 'Staff C', 'SH002', {
				dispute_reason: 'ไม่เห็นด้วย'
			})
		).rejects.toMatchObject({ status: 403 });
	});

	it('resumes a disputed transfer back to requested (CR-089 FR-05)', async () => {
		const doc = requestedTransfer({
			status: 'disputed',
			dispute_reason: 'รอตรวจสอบยอดก่อน',
			timeline: {
				requested: { at: '2026-08-22T05:00:00.000Z', by: 'Staff A' },
				disputed: { at: '2026-08-22T06:00:00.000Z', by: 'Staff A' }
			}
		});
		adminRaw.mockImplementation(async (path: string, method: string) => {
			if (method === 'GET' && decodeURIComponent(path) === `/central_ops/${TRANSFER_ID}`) {
				return { status: 200, data: doc };
			}
			if (method === 'PUT') return { status: 201, data: { ok: true, id: 'x', rev: '3-resumed' } };
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		const result = await repo.transition(TRANSFER_ID, 'requested', 'Staff A', 'SH001');

		expect(result.status).toBe('requested');
		// The last hold stays on record after resuming (CR-089 FR-05, FR-11).
		expect(result.dispute_reason).toBe('รอตรวจสอบยอดก่อน');
		expect(result.timeline.disputed?.at).toBe('2026-08-22T06:00:00.000Z');
	});

	it('surfaces a non-2xx PUT as TransferServerRepositoryError', async () => {
		adminRaw.mockImplementation(async (path: string, method: string) => {
			if (method === 'PUT' && decodeURIComponent(path).startsWith('/central_ops/stock_transfer:')) {
				return { status: 500, data: { error: 'boom' } };
			}
			return { status: 200, data: {} };
		});

		const repo = new TransferServerRepository('central_ops', 'SH001');
		await expect(
			repo.create(
				{
					from_shelter: 'SH001',
					to_shelter: 'SH002',
					items: [{ item_id: 'item:rice', qty: 100, unit: 'kg' }]
				},
				{ shelterCode: 'SH001', createdBy: 'Staff A' }
			)
		).rejects.toBeInstanceOf(TransferServerRepositoryError);
	});
});
