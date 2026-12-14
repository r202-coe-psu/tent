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
 * CR-274 FR-16 / AC-6b — a central-warehouse (`m6`) donation is handled by SA, SM and
 * warehouse_staff of its shelter only. Every route under `[query]/**` answers 403 to anyone
 * else and writes nothing; other channels keep the Donation row's audience (donation_staff).
 */
const donation = (channel: string) => ({
	_id: `donation:${channel}-1`,
	_rev: '1-a',
	type: 'donation',
	status: 'declared',
	channel,
	shelter_code: 'SH001',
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
			return { status: 200, data: { rows: [{ id: 'shelter:SH001', doc: { code: 'SH001' } }] } };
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

describe('m6 donations under [query]/** (CR-274 FR-16, AC-6b)', () => {
	beforeEach(() => vi.resetAllMocks());

	for (const [name, handler] of Object.entries(handlers)) {
		it(`${name}: 403 and nothing written for donation_staff on an m6 donation`, async () => {
			as('donation_staff');
			mockCouch(donation('m6'));
			const res = await call(handler, 'donation:m6-1');
			expect(res.status).toBe(403);
			expect(writes()).toEqual([]);
		});
	}

	it('supply_coordinator is refused an m6 donation too (exact warehouse_staff, M6 D2)', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
			name: 'u',
			roles: ['shelter:SH001', 'SH001:supply_coordinator', 'SH001:donation_staff'],
			isSA: false,
			shelterCode: 'SH001'
		});
		mockCouch(donation('m6'));
		expect((await call(getOne, 'donation:m6-1')).status).toBe(403);
	});

	it.each(['warehouse_staff', 'shelter_manager'])('%s opens an m6 donation', async (cap) => {
		as(cap);
		mockCouch(donation('m6'));
		expect((await call(getOne, 'donation:m6-1')).status).toBe(200);
		expect((await call(audit, 'donation:m6-1')).status).toBe(200);
	});

	it('donation_staff still opens a donation of another channel', async () => {
		as('donation_staff');
		mockCouch(donation('walk_in'));
		expect((await call(getOne, 'donation:walk_in-1')).status).toBe(200);
	});
});
