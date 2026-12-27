import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from './$types';

const couch = vi.hoisted(() => ({
	roles: [] as string[],
	name: 'somchai' as string | null,
	/** Docs by `_id` prefix, or an HTTP status for a read that fails. */
	reads: {} as Record<string, unknown[] | number>
}));

vi.mock('$lib/server/couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/couch-admin')>()),
	adminRaw: vi.fn(async (path: string) => {
		const prefix = /startkey="([a-z_]+:)"/.exec(path)?.[1] ?? '';
		const found = couch.reads[prefix] ?? [];
		return typeof found === 'number'
			? { status: found, data: null }
			: { status: 200, data: { rows: found.map((doc) => ({ doc })) } };
	})
}));
vi.mock('$lib/server/shelters.admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/shelters.admin')>()),
	findMasterByCode: vi.fn(async () => undefined)
}));

const { GET } = await import('./+server');
const { adminRaw } = await import('$lib/server/couch-admin');
const { findMasterByCode } = await import('$lib/server/shelters.admin');

const get = (query = 'from=2026-12-05&to=2026-12-11') =>
	GET({
		params: { code: 'SH001' },
		request: new Request('http://localhost/', { headers: { cookie: 'AuthSession=x' } }),
		url: new URL(`http://localhost/?${query}`)
	} as unknown as RequestEvent) as Promise<Response>;

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-12-11T15:00:00+07:00'), toFake: ['Date'] });
	couch.name = 'somchai';
	couch.roles = ['shelter:SH001', 'shelter_manager', 'shelter_manager:SH001'];
	couch.reads = {};
	vi.mocked(adminRaw).mockClear();
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => Response.json({ userCtx: { name: couch.name, roles: couch.roles } }))
	);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('GET /api/back-office/shelter/[code]/dashboard/donations', () => {
	it('answers the manager of the shelter, uncached and without the stored hashes', async () => {
		couch.reads['donation:'] = [
			{
				_id: 'donation:1',
				type: 'donation',
				channel: 'public',
				kind: 'items',
				status: 'verifying',
				booking_ref: 'DN-1',
				donor: { name: 'สมชาย ใจดี', phone: '0812344021', phone_hash: 'HASH-P' },
				tracking_token_hash: 'HASH-T',
				declared_at: '2026-12-10T03:00:00.000Z',
				received_at: null,
				items: [{ free_text: 'ผ้าห่ม', qty: '3', unit: 'ผืน', review_status: 'approved' }],
				logistics: {
					delivery_method: 'self_dropoff',
					slot: { date: '2026-12-12', from: '09:00', to: '11:00' }
				}
			}
		];
		const res = await get();
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('no-store');
		const body = await res.text();
		expect(body).not.toContain('HASH-');
		expect(JSON.parse(body)).toMatchObject({
			shelterCode: 'SH001',
			range: { from: '2026-12-05', to: '2026-12-11' },
			upcoming: [{ ref: 'DN-1', donorPhone: '0812344021' }],
			statuses: { awaiting: 1 }
		});
	});

	it('still names a point that stopped taking donations after the booking', async () => {
		vi.mocked(findMasterByCode).mockResolvedValueOnce({
			common_areas: {
				sub_storage: [{ id: 'A', name: ' โรงยิม ', types: [], accepts_donations: false }]
			}
		} as never);
		couch.reads['donation:'] = [
			{
				_id: 'donation:1',
				type: 'donation',
				channel: 'public',
				status: 'verifying',
				donor: { name: 'ก', phone: '0812344021' },
				declared_at: '2026-12-10T03:00:00.000Z',
				items: [
					{
						free_text: 'ผ้าห่ม',
						qty: '3',
						unit: 'ผืน',
						review_status: 'approved',
						drop_off_point_id: 'A'
					}
				],
				logistics: { slot: { date: '2026-12-12', from: '09:00', to: '11:00' } }
			}
		];
		expect(await (await get()).json()).toMatchObject({ upcoming: [{ points: ['โรงยิม'] }] });
	});

	it('answers a system admin', async () => {
		couch.roles = ['system_admin'];
		expect((await get()).status).toBe(200);
	});

	it.each([
		['staff of the shelter', ['shelter:SH001', 'warehouse_staff', 'warehouse_staff:SH001']],
		[
			'the manager of another shelter',
			['shelter:SH002', 'shelter_manager', 'shelter_manager:SH002']
		]
	])('refuses %s before reading anything', async (_who, roles) => {
		couch.roles = roles;
		expect((await get()).status).toBe(403);
		expect(adminRaw).not.toHaveBeenCalled();
	});

	it('refuses an anonymous caller', async () => {
		couch.name = null;
		couch.roles = [];
		expect((await get()).status).toBe(401);
	});

	it.each(['donation:', 'donation_campaign:', 'stock_ledger:'])(
		'fails rather than counting zero when %s cannot be read',
		async (prefix) => {
			couch.reads[prefix] = 500;
			const res = await get();
			expect(res.status).toBe(500);
			expect(await res.json()).toMatchObject({ error: { code: 'INTERNAL' } });
		}
	);

	it.each([
		'',
		'from=2026-12-05',
		'from=2026-12-11&to=2026-12-05',
		'from=2026-02-30&to=2026-03-01',
		'from=2020-01-01&to=2026-12-11'
	])('refuses the range "%s"', async (query) => {
		const res = await get(query);
		expect(res.status).toBe(422);
		expect(adminRaw).not.toHaveBeenCalled();
	});
});
