import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as route from './+server';
import { adminRaw, requireShelterScopeOrSA } from '$lib/server/couch-admin';

const { POST } = route;
type PostEvent = Parameters<typeof POST>[0];
type Doc = Record<string, unknown> & { _id: string; shelter_code: string };

vi.mock('$lib/server/couch-admin', () => ({
	adminRaw: vi.fn(),
	requireShelterScopeOrSA: vi.fn()
}));

const donation = (id: string, shelter: string, over: Record<string, unknown> = {}): Doc => ({
	_id: `donation:${id}`,
	type: 'donation',
	channel: 'walk_in',
	status: 'received',
	shelter_code: shelter,
	booking_ref: `DN-${id}`,
	donor: {
		name: 'สมชาย ใจดี',
		phone: '0812345678',
		phone_hash: 'hash-secret',
		email: 'somchai@example.com'
	},
	items: [{ item_id: 'item_master:rice', qty: '1', unit: 'kg' }],
	logistics: { delivery_method: 'self_dropoff', vehicle_plate: 'กข 1234' },
	tracking_token_hash: 'token-secret',
	declared_at: '2026-12-01T03:00:00.000Z',
	...over
});

type FindBody = {
	selector: Record<string, unknown>;
	limit: number;
	bookmark?: string;
	allow_fallback: boolean;
};

function mockCouch(
	docs: Doc[],
	opts: { find?: Record<string, { status: number; data: unknown }>; auditFails?: string } = {}
) {
	vi.mocked(adminRaw).mockImplementation((path: string, method: string, body?: unknown) => {
		const db = path.split('/')[1];
		const own = docs.filter((d) => `shelter_${d.shelter_code.toLowerCase()}` === db);
		const answer = (data: unknown, status = 200) => Promise.resolve({ status, data });
		if (db === 'registry') {
			return answer({
				rows: ['SH001', 'SH002'].map((code) => ({
					id: `shelter:${code}`,
					doc: { code, name: `ศูนย์ ${code.at(-1)}` }
				}))
			});
		}
		if (path.endsWith('/_find')) {
			if (opts.find?.[db]) return Promise.resolve(opts.find[db]);
			const { selector, limit, bookmark } = body as FindBody;
			const hits = own.filter(
				(d) => (d.donor as { phone_hash?: string }).phone_hash === selector['donor.phone_hash']
			);
			const start = Number(bookmark ?? 0);
			return answer({ docs: hits.slice(start, start + limit), bookmark: String(start + limit) });
		}
		if (path.endsWith('/_bulk_docs')) {
			return db === opts.auditFails
				? answer([{ error: 'forbidden' }], 201)
				: answer([{ ok: true }]);
		}
		if (method === 'POST' && path.includes('/_all_docs')) {
			const { keys } = body as { keys: string[] };
			return answer({
				rows: db === 'catalog' ? keys.map((id) => ({ id, doc: { name: 'ข้าวสาร' } })) : []
			});
		}
		return answer({ rows: own.map((doc) => ({ doc })) });
	});
}

const post = (query = 'DN-1') =>
	POST({
		params: { query },
		request: { headers: { get: () => 'session-cookie' } }
	} as unknown as PostEvent);

const asCaller = (roles: string[], isSA = false) =>
	vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
		name: 'warehouse01',
		roles,
		isSA,
		shelterCode: isSA ? null : 'SH001'
	});

const calls = (suffix: string) =>
	vi.mocked(adminRaw).mock.calls.filter(([path]) => String(path).endsWith(suffix));
const audits = () =>
	calls('/_bulk_docs').flatMap(
		([, , body]) => (body as { docs: Array<Record<string, unknown>> }).docs
	);

describe('POST /api/back-office/donations/[query]/donor-profile (#1749)', () => {
	beforeEach(() => {
		vi.resetAllMocks();
		asCaller(['shelter:SH001', 'warehouse_staff']);
	});

	it('exports POST only', () => {
		expect(Object.keys(route).filter((k) => /^[A-Z]+$/.test(k))).toEqual(['POST']);
	});

	it('answers the profile in full, uncached and without any hash (AC-6)', async () => {
		mockCouch([donation('1', 'SH001')]);
		const res = await post();
		expect(res.status).toBe(200);
		expect(res.headers.get('Cache-Control')).toBe('no-store');
		const text = await res.text();
		expect(text).not.toContain('secret');
		expect(JSON.parse(text).profile).toMatchObject({
			phone: '0812345678',
			email: 'somchai@example.com',
			slips: [{ shelter_name: 'ศูนย์ 1', vehicle_plate: 'กข 1234', lines: [{ name: 'ข้าวสาร' }] }]
		});
	});

	it('names an item only a drop-off point receipt refers to', async () => {
		const matched = { line_no: 0, item_id: 'item_master:matched', qty: '1', unit: 'kg' };
		mockCouch([
			donation('1', 'SH001', {
				status: 'verifying',
				point_receipts: [{ point_id: 'p1', line_nos: [0], items: [matched] }]
			})
		]);
		const { profile } = await (await post()).json();
		expect(profile.slips[0].lines).toMatchObject([{ name: 'ข้าวสาร', outcome: 'received' }]);
	});

	it('never reads or shows a shelter outside the caller scope (AC-2)', async () => {
		mockCouch([donation('1', 'SH001'), donation('2', 'SH002')]);
		const { profile } = await (await post()).json();
		expect(profile.slips.map((s: { booking_ref: string }) => s.booking_ref)).toEqual(['DN-1']);
		expect(calls('/shelter_sh002/_find')).toHaveLength(0);
		expect((await post('DN-2')).status).toBe(403);
	});

	it('shows a system admin every shelter and audits each one, without the contact', async () => {
		asCaller([], true);
		mockCouch([donation('1', 'SH001'), donation('2', 'SH002')]);
		expect((await (await post()).json()).profile.slips).toHaveLength(2);
		expect(audits().map((a) => [a.shelter_code, a.target_id, a.reason, a.created_by])).toEqual([
			['SH002', 'donation:2', 'donor_profile_view', 'warehouse01'],
			['SH001', 'donation:1', 'donor_profile_view', 'warehouse01']
		]);
		expect(JSON.stringify(audits())).not.toMatch(/0812345678|สมชาย|secret/);
	});

	it('fails closed when one audit row is not stored (AC-3)', async () => {
		asCaller([], true);
		mockCouch([donation('1', 'SH001'), donation('2', 'SH002')], { auditFails: 'shelter_sh002' });
		const res = await post();
		expect(res.status).toBe(503);
		expect(await res.text()).not.toMatch(/0812345678|สมชาย|somchai|กข 1234/);
	});

	it('has no profile for a donation without a number, or an m6 delivery (AC-1)', async () => {
		const noPhone = { name: 'ก', phone: null, phone_hash: 'random-1' };
		mockCouch([
			donation('1', 'SH001', { donor: noPhone }),
			donation('2', 'SH001', { channel: 'm6' })
		]);
		for (const ref of ['DN-1', 'DN-2']) {
			const res = await post(ref);
			expect(res.status).toBe(404);
			expect((await res.json()).error_code).toBe('NO_DONOR_PROFILE');
		}
		expect(audits()).toHaveLength(0);
	});

	it('follows the bookmark past the first page (AC-4)', async () => {
		mockCouch(Array.from({ length: 250 }, (_, i) => donation(`${i + 1}`, 'SH001')));
		expect((await (await post()).json()).profile.slips).toHaveLength(250);
		expect(calls('/_find')).toHaveLength(2);
		expect((calls('/_find')[0][2] as FindBody).allow_fallback).toBe(false);
	});

	it.each([
		[400, { error: 'invalid_index' }, 503],
		[400, { error: 'no_usable_index' }, 503],
		[500, { error: 'boom' }, 502]
	])('refuses a partial profile when a shelter answers %i', async (status, data, expected) => {
		asCaller([], true);
		mockCouch([donation('1', 'SH001')], { find: { shelter_sh002: { status, data } } });
		const res = await post();
		expect(res.status).toBe(expected);
		expect(await res.text()).not.toContain('0812345678');
	});
});
