import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TicketHistoryQuery } from '../../domain/food-supplies';
import { DistributionLogRemoteRepository } from './distribution-log.repository';

let answer: { status?: number; body: unknown };
let requests: { method: string; path: string; body: Record<string, unknown> }[];

beforeEach(() => {
	requests = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string | URL, init?: RequestInit) => {
			requests.push({
				method: init?.method ?? 'GET',
				path: String(url).replace(/^.*\/shelter_sh004/, ''),
				body: JSON.parse(String(init?.body ?? '{}'))
			});
			return new Response(JSON.stringify(answer.body), {
				status: answer.status ?? 200,
				headers: { 'Content-Type': 'application/json' }
			});
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

const T = 'requisition_ticket:01J00000000000000000000000';
const repo = () => new DistributionLogRemoteRepository('SH004');
const query: TicketHistoryQuery = { ticketId: T, filter: 'all', search: null };
const row = (n: number, extra: object = {}) => ({
	_id: `distribution_log:${String(n).padStart(26, '0')}`,
	item_id: 'item:rice',
	qty: '1',
	recipient_type: 'evacuee',
	recipient_id: `evacuee:${n}`,
	status: 'fulfilled',
	is_returnable: false,
	is_override: false,
	distributed_at: '2026-12-25T05:00:00.000Z',
	...extra
});
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1));

describe('findTicketHistoryPage', () => {
	it('is one _find, and a full page points at the next one', async () => {
		answer = { body: { docs: rows(20), bookmark: 'b20' } };
		const page = await repo().findTicketHistoryPage(query, 'b0');
		expect(page).toMatchObject({ rowCount: 20, bookmark: 'b20' });
		expect(page.rows).toHaveLength(20);
		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({
			method: 'POST',
			path: '/_find',
			body: { limit: 20, bookmark: 'b0' }
		});
	});

	it('ends at a short page, whatever bookmark comes with it', async () => {
		answer = { body: { docs: rows(19), bookmark: 'b19' } };
		expect((await repo().findTicketHistoryPage(query)).bookmark).toBeNull();
		answer = { body: { docs: [], bookmark: 'nil' } };
		expect(await repo().findTicketHistoryPage(query)).toEqual({
			rows: [],
			rowCount: 0,
			bookmark: null
		});
	});

	it('skips a malformed row without taking the page for the last one', async () => {
		answer = { body: { docs: [...rows(19), row(20, { qty: 'many' })], bookmark: 'b20' } };
		const page = await repo().findTicketHistoryPage(query);
		expect(page.rows).toHaveLength(19);
		expect(page).toMatchObject({ rowCount: 20, bookmark: 'b20' });
	});

	it('fails when the index is not there', async () => {
		answer = { status: 400, body: { error: 'no_usable_index' } };
		await expect(repo().findTicketHistoryPage(query)).rejects.toThrow();
	});
});

describe('ticket numbers', () => {
	const COUNTS = '/_design/app/_view/distribution_log_by_ticket';
	const TOTALS = '/_design/app/_view/distribution_log_by_ticket_item';

	it('come from one request each, and only for this ticket', async () => {
		answer = { body: { rows: [{ key: [T, 'all'], value: 2 }] } };
		expect((await repo().countTicketHistory(T)).chips.all).toBe(2);
		answer = { body: { rows: [{ key: [T, 'person', 'evacuee', 'evacuee:1'], value: 9 }] } };
		expect(await repo().countTicketRecipients(T)).toBe(1);
		answer = { body: { rows: [{ key: [T, 'item:rice'], value: 25000 }] } };
		expect(await repo().sumTicketItems(T)).toEqual({ 'item:rice': '2.5' });
		expect(requests.map(({ path, body }) => [path, body])).toEqual([
			[COUNTS, { startkey: [T], endkey: [T, {}], group_level: 2 }],
			[COUNTS, { startkey: [T, 'person'], endkey: [T, 'person', {}], group_level: 4 }],
			[TOTALS, { startkey: [T], endkey: [T, {}], group_level: 2 }]
		]);
	});

	it('are an error, never zero, when the view is not deployed', async () => {
		answer = { status: 404, body: { error: 'not_found', reason: 'missing_named_view' } };
		await expect(repo().countTicketHistory(T)).rejects.toThrow();
		await expect(repo().countTicketRecipients(T)).rejects.toThrow();
		await expect(repo().sumTicketItems(T)).rejects.toThrow();
	});
});
