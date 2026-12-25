import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHELTER_VIEW_MANIFEST } from '$lib/features/shelters/domain/view-manifest';
import { ANY_LEDGER_FILTER, buildMovementCountQueries } from '../domain/ledger-query';
import { OperationsRemoteRepository } from './operations.remote';

/** Answers by the end of the request path; the last one given wins. */
type Answer = { status?: number; body: unknown };
let answers: Record<string, Answer>;
let requests: { method: string; path: string; body: Record<string, unknown> | null }[];

beforeEach(() => {
	answers = {};
	requests = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string | URL, init?: RequestInit) => {
			const path = String(url);
			requests.push({
				method: init?.method ?? 'GET',
				path,
				body: init?.body ? JSON.parse(String(init.body)) : null
			});
			const key = Object.keys(answers).find((end) => path.endsWith(end));
			const { status = 200, body } = key ? answers[key] : { status: 404, body: {} };
			return new Response(JSON.stringify(body), {
				status,
				headers: { 'Content-Type': 'application/json' }
			});
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

const repo = () => new OperationsRemoteRepository('shelter_sh004');
const row = (n: number) => ({
	_id: `stock_ledger:${n}`,
	type: 'stock_ledger',
	item_id: 'item:1',
	qty: '1',
	unit: 'kg',
	reason: 'receive',
	occurred_at: '2026-12-25T03:00:00.000Z',
	created_by: 'sa01'
});
const DESIGN = '/_design/app';
const VIEW = '/_design/app/_view/stock_ledger_movements/queries';
const deployed = (version = SHELTER_VIEW_MANIFEST.version) => ({
	body: { tent_view: { version } }
});

describe('ledger page reads', () => {
	it('is one _find on the date index and keeps the bookmark', async () => {
		answers['/_find'] = { body: { docs: [row(1), row(2)], bookmark: 'b2' } };
		const page = await repo().findLedgerPage(ANY_LEDGER_FILTER, { limit: 50 });
		expect(page).toMatchObject({ rowCount: 2, bookmark: 'b2' });
		expect(page.entries.map((e) => e._id)).toEqual(['stock_ledger:1', 'stock_ledger:2']);
		expect(requests).toHaveLength(1);
		expect(requests[0].body).toMatchObject({
			use_index: 'stock-ledger-by-occurred-at',
			limit: 50
		});
	});

	it('never keeps the bookmark of an empty answer: "nil" would start over', async () => {
		answers['/_find'] = { body: { docs: [], bookmark: 'nil' } };
		expect(await repo().findLedgerPage(ANY_LEDGER_FILTER, { limit: 50 })).toEqual({
			entries: [],
			rowCount: 0,
			bookmark: null
		});
		expect((await repo().findLedgerBookmark(ANY_LEDGER_FILTER, 50)).bookmark).toBeNull();
	});

	it('asks for ids only when looking up a bookmark', async () => {
		answers['/_find'] = { body: { docs: [{ _id: 'stock_ledger:1' }], bookmark: 'b1' } };
		expect(await repo().findLedgerBookmark(ANY_LEDGER_FILTER, 100)).toEqual({
			rowCount: 1,
			bookmark: 'b1'
		});
		expect(requests[0].body).toMatchObject({ fields: ['_id'], limit: 100 });
	});

	it('fails when the index is not there', async () => {
		answers['/_find'] = { status: 400, body: { error: 'no_usable_index' } };
		await expect(repo().findLedgerPage(ANY_LEDGER_FILTER, { limit: 50 })).rejects.toThrow();
	});
});

describe('movement counts', () => {
	const range = { from: '2026-12-25', to: '2026-12-25' };
	const empty = () => ({
		body: { results: buildMovementCountQueries(range).map(() => ({ rows: [] })) }
	});

	it('come from one request to the view', async () => {
		answers = { [DESIGN]: deployed(), [VIEW]: empty() };
		const counts = await repo().countLedgerMovements(range);
		expect(counts?.groups.in).toBe(0);
		const viewReads = requests.filter((r) => r.path.endsWith(VIEW));
		expect(viewReads).toHaveLength(1);
		expect(viewReads[0]).toMatchObject({
			method: 'POST',
			body: { queries: buildMovementCountQueries(range) }
		});
	});

	it.each([
		['the view is missing', { [DESIGN]: deployed() }],
		['the design document is missing', {}],
		['the view is an older version', { [DESIGN]: deployed(14), [VIEW]: empty() }]
	])('are unknown, not zero, when %s', async (_name, given) => {
		answers = given;
		expect(await repo().countLedgerMovements(range)).toBeNull();
		expect(await repo().listSelfPurchasedItemIds()).toBeNull();
	});

	it('fail when CouchDB refuses the query', async () => {
		answers = { [DESIGN]: deployed(), [VIEW]: { status: 400, body: { error: 'bad' } } };
		await expect(repo().countLedgerMovements(range)).rejects.toThrow();
	});

	it('list the items that ever had a self-purchased lot', async () => {
		const rows = ['item:1', 'item:2'].map((id) => ({
			key: ['self_purchased', 'item', id],
			value: 3
		}));
		answers = { [DESIGN]: deployed(), [VIEW]: { body: { results: [{ rows }] } } };
		expect(await repo().listSelfPurchasedItemIds()).toEqual(['item:1', 'item:2']);
	});
});

it('keeps a donor name out of the URL', async () => {
	answers['/_view/donation_received_by_name'] = { body: { rows: [] } };
	await repo().readAppView('donation_received_by_name', { startkey: ['ป้าแดง', {}] });
	expect(requests[0].path).not.toContain(encodeURIComponent('ป้าแดง'));
	expect(requests[0]).toMatchObject({ method: 'POST', body: { startkey: ['ป้าแดง', {}] } });
});
