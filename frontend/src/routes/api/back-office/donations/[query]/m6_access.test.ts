import { describe, it, expect, vi, beforeEach } from 'vitest';
import { adminRaw, requireShelterScopeOrSA } from '$lib/server/couch-admin';
import { GET as getOne, POST as receive } from './+server';
import { POST as approve } from './approve/+server';
import { GET as audit } from './audit/+server';
import { POST as close } from './close/+server';
import { POST as contact } from './contact/+server';
import { POST as redirect } from './redirect/+server';
import { POST as reject } from './reject/+server';

vi.mock('$lib/server/couch-admin', () => ({
	adminRaw: vi.fn(),
	requireShelterScopeOrSA: vi.fn()
}));

/**
 * CR-274 FR-16 / AC-6b — a central-warehouse (`m6`) donation is handled by SA, SM,
 * warehouse_staff and donation_staff (decision sync 2026-12-15) of its own shelter only. Every
 * route under `[query]/**` answers 403 to anyone else (supply_coordinator, another shelter's
 * staff) and writes nothing.
 */
const donation = (channel: string, shelter_code = 'SH001') => ({
	_id: `donation:${channel}-1`,
	_rev: '1-a',
	type: 'donation',
	status: 'declared',
	channel,
	shelter_code,
	items: [{ item_id: 'item:water', qty: '10', unit: 'ขวด' }],
	tracking_token_hash: 'h'
});

const handlers = {
	'GET [query]': getOne,
	'POST [query]': receive,
	approve,
	audit,
	close,
	contact,
	redirect,
	reject
} as const;

function mockCouch(doc: ReturnType<typeof donation>) {
	vi.mocked(adminRaw).mockImplementation(async (path: string, method: string) => {
		if (method === 'GET' && path.includes('/registry/')) {
			return {
				status: 200,
				data: {
					rows: ['SH001', 'SH002'].map((code) => ({ id: `shelter:${code}`, doc: { code } }))
				}
			};
		}
		if (method === 'GET' && path.includes('donation:')) {
			return { status: 200, data: { rows: [{ doc }] } };
		}
		return { status: 404, data: {} };
	});
}

const as = (cap: string) =>
	vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
		name: 'u',
		roles: ['shelter:SH001', `SH001:${cap}`],
		isSA: false,
		shelterCode: 'SH001'
	});

const call = (handler: (typeof handlers)[keyof typeof handlers], query: string) =>
	(handler as (e: unknown) => Promise<Response>)({
		params: { query },
		url: new URL(`http://localhost/api/back-office/donations/${query}`),
		request: {
			headers: { get: () => 'session-cookie' },
			json: async () => ({ expected_rev: '1-a' })
		}
	});

const writes = () =>
	vi
		.mocked(adminRaw)
		.mock.calls.filter(([path, method]) => method === 'PUT' || String(path).includes('_bulk_docs'));

// donation_staff handles m6 donations on the "บริจาค" page (decision sync 2026-12-15, widens D-2a).
describe('m6 donations under [query]/** (CR-274 FR-16, AC-6b)', () => {
	beforeEach(() => vi.resetAllMocks());

	for (const [name, handler] of Object.entries(handlers)) {
		it(`${name}: donation_staff of the shelter is not refused an m6 donation`, async () => {
			as('donation_staff');
			mockCouch(donation('m6'));
			const res = await call(handler, 'donation:m6-1');
			expect(res.status).not.toBe(403);
		});

		it(`${name}: 403 and nothing written for supply_coordinator on an m6 donation`, async () => {
			as('supply_coordinator');
			mockCouch(donation('m6'));
			const res = await call(handler, 'donation:m6-1');
			expect(res.status).toBe(403);
			expect(writes()).toEqual([]);
		});
	}

	it.each(['warehouse_staff', 'shelter_manager', 'donation_staff'])(
		'%s opens an m6 donation',
		async (cap) => {
			as(cap);
			mockCouch(donation('m6'));
			expect((await call(getOne, 'donation:m6-1')).status).toBe(200);
			expect((await call(audit, 'donation:m6-1')).status).toBe(200);
		}
	);

	// Passes authorizeDonation (warehouse_staff in SH001), so only isInCallerScope can refuse:
	// the m6 donation's own shelter is checked, not the caller's first one.
	describe('a caller of several shelters (isInCallerScope)', () => {
		const multi = (other: string) =>
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'u',
				roles: ['shelter:SH001', 'SH001:warehouse_staff', 'shelter:SH002', `SH002:${other}`],
				isSA: false,
				shelterCode: 'SH001'
			});

		for (const [name, handler] of Object.entries(handlers)) {
			it(`${name}: 403 and nothing written on an m6 donation of the shelter where they are supply_coordinator`, async () => {
				multi('supply_coordinator');
				mockCouch(donation('m6', 'SH002'));
				const res = await call(handler, 'donation:m6-1');
				expect(res.status).toBe(403);
				expect(writes()).toEqual([]);
			});
		}

		it('opens an m6 donation of the other shelter where they are donation_staff', async () => {
			multi('donation_staff');
			mockCouch(donation('m6', 'SH002'));
			expect((await call(getOne, 'donation:m6-1')).status).toBe(200);
		});

		it('opens an m6 donation of their warehouse_staff shelter', async () => {
			multi('supply_coordinator');
			mockCouch(donation('m6', 'SH001'));
			expect((await call(getOne, 'donation:m6-1')).status).toBe(200);
		});
	});

	it('donation_staff still opens a donation of another channel', async () => {
		as('donation_staff');
		mockCouch(donation('walk_in'));
		expect((await call(getOne, 'donation:walk_in-1')).status).toBe(200);
	});
});
