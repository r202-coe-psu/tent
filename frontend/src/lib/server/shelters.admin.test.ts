import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const adminRawMock = vi.hoisted(() => vi.fn());

vi.mock('./couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('./couch-admin')>()),
	adminRaw: adminRawMock
}));

import {
	buildSecurityMutationLock,
	deployDonationReceivedMangoIndex,
	deployRoleGrantAuditMangoIndex,
	deployStockLedgerOccurredAtMangoIndex,
	deployVolunteerMangoIndexes,
	findMasterByCode,
	findMasterByName,
	listShelterMasters,
	STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX,
	updateMaster
} from './shelters.admin';
import { registrySheltersPath } from './registry-design';

describe('buildSecurityMutationLock', () => {
	it('writes a regular CouchDB type field instead of the reserved _type member', () => {
		const lock = buildSecurityMutationLock({
			id: 'shelter_security_lock%3ASH001',
			ownerId: 'security:test',
			resource: 'SH001',
			leaseUntil: '2026-09-20T00:00:30.000Z',
			rev: '3-old'
		});

		expect(lock).toMatchObject({
			_id: 'shelter_security_lock%3ASH001',
			type: 'shelter_security_mutation_lock',
			_rev: '3-old'
		});
		expect(lock).not.toHaveProperty('_type');
	});
});

describe('updateMaster closed_at (CR-183 FR-14/FR-15)', () => {
	const STAMP = '2026-09-01T00:00:00.000Z';
	const NOW = '2026-10-25T00:00:00.000Z';

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(NOW));
		adminRawMock.mockReset();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	async function update(current: Record<string, unknown>, patch: Record<string, unknown>) {
		const doc = { _id: 'shelter:01', _rev: '1-a', schema_v: 3, code: 'SH001', ...current };
		adminRawMock.mockReset();
		adminRawMock.mockImplementation(async (_path: string, method: string) =>
			method === 'GET'
				? { status: 200, data: { rows: [{ doc }] } }
				: { status: 201, data: { id: doc._id, rev: '2-b' } }
		);
		await updateMaster('SH001', 'sm.user', () => ({ patch }));
		const put = adminRawMock.mock.calls.find(([, method]) => method === 'PUT');
		return put?.[2] as Record<string, unknown>;
	}

	it('clears closed_at when an import duplicate-update moves a closed shelter to open', async () => {
		const written = await update(
			{ operation_status: 'closed', closed_at: STAMP },
			{ operation_status: 'open', capacity: 250 }
		);
		expect(written.closed_at).toBeNull();
		expect(written.capacity).toBe(250);
	});

	it('leaves closed_at unchanged when the update keeps the shelter closed', async () => {
		const written = await update(
			{ operation_status: 'closed', closed_at: STAMP },
			{ operation_status: 'closed', capacity: 250 }
		);
		expect(written.closed_at).toBe(STAMP);
	});

	it('leaves closed_at unchanged when the patch does not touch the status', async () => {
		const written = await update({ operation_status: 'closed', closed_at: STAMP }, { zones: [] });
		expect(written.closed_at).toBe(STAMP);
	});

	it('stamps closed_at when the status becomes closed', async () => {
		const written = await update({ operation_status: 'open' }, { operation_status: 'closed' });
		expect(written.closed_at).toBe(NOW);
	});

	it('ignores a closed_at carried in the patch', async () => {
		const forged = '2020-01-01T00:00:00.000Z';
		const written = await update(
			{ operation_status: 'open' },
			{ operation_status: 'closed', closed_at: forged }
		);
		expect(written.closed_at).toBe(NOW);
		const kept = await update(
			{ operation_status: 'closed', closed_at: STAMP },
			{ closed_at: forged }
		);
		expect(kept.closed_at).toBe(STAMP);
	});
});

describe('deployDonationReceivedMangoIndex (#821)', () => {
	beforeEach(() => adminRawMock.mockReset());

	it('creates the list, phone, booking-ref and ledger lot-number indexes on the shelter database', async () => {
		adminRawMock.mockResolvedValue({ status: 200, data: { result: 'created' } });

		await deployDonationReceivedMangoIndex('shelter_sh001');

		const posted = adminRawMock.mock.calls.map(([path, method, body]) => ({
			path,
			method,
			ddoc: body.ddoc,
			name: body.name,
			fields: body.index.fields
		}));
		expect(posted).toEqual([
			{
				path: '/shelter_sh001/_index',
				method: 'POST',
				ddoc: 'donation-received-list',
				name: 'donation-received-by-received-at',
				fields: [{ type: 'desc' }, { status: 'desc' }, { received_at: 'desc' }, { _id: 'desc' }]
			},
			{
				path: '/shelter_sh001/_index',
				method: 'POST',
				ddoc: 'donation-received-phone',
				name: 'donation-received-phone',
				fields: ['type', 'status', 'donor.phone_hash', 'received_at']
			},
			{
				path: '/shelter_sh001/_index',
				method: 'POST',
				ddoc: 'donation-booking-ref',
				name: 'donation-booking-ref',
				fields: ['type', 'booking_ref']
			},
			{
				path: '/shelter_sh001/_index',
				method: 'POST',
				ddoc: 'stock-ledger-lot-no',
				name: 'stock-ledger-lot-no',
				fields: ['type', 'lot.lot_no']
			}
		]);
	});

	it('fails, naming the index, when CouchDB refuses one', async () => {
		adminRawMock
			.mockResolvedValueOnce({ status: 200, data: { result: 'exists' } })
			.mockResolvedValueOnce({ status: 500, data: { reason: 'boom' } });

		await expect(deployDonationReceivedMangoIndex('shelter_sh001')).rejects.toThrow(
			'donation-received-phone'
		);
	});
});

describe('deployRoleGrantAuditMangoIndex (CR-221)', () => {
	beforeEach(() => adminRawMock.mockReset());

	it('posts the audit-by-target index to the shelter database', async () => {
		adminRawMock.mockResolvedValue({ status: 200, data: { result: 'created' } });
		await deployRoleGrantAuditMangoIndex('shelter_sh001');
		expect(adminRawMock).toHaveBeenCalledWith(
			'/shelter_sh001/_index',
			'POST',
			expect.objectContaining({
				ddoc: 'role-grant-audit-target',
				name: 'role-grant-audit-by-target',
				index: { fields: ['type', 'target_id', 'reason'] }
			})
		);
	});

	it('fails, naming the index, when CouchDB refuses it', async () => {
		adminRawMock.mockResolvedValue({ status: 500, data: { reason: 'boom' } });
		await expect(deployRoleGrantAuditMangoIndex('shelter_sh001')).rejects.toThrow(
			'role-grant-audit-by-target'
		);
	});
});

describe('deployStockLedgerOccurredAtMangoIndex (CR-281)', () => {
	beforeEach(() => adminRawMock.mockReset());

	it('posts the movements index to the shelter database', async () => {
		adminRawMock.mockResolvedValue({ status: 200, data: { result: 'created' } });
		await deployStockLedgerOccurredAtMangoIndex('shelter_sh001');
		expect(adminRawMock).toHaveBeenCalledExactlyOnceWith(
			'/shelter_sh001/_index',
			'POST',
			STOCK_LEDGER_OCCURRED_AT_MANGO_INDEX
		);
	});

	it('fails, naming the index, when CouchDB refuses it', async () => {
		adminRawMock.mockResolvedValue({ status: 500, data: { reason: 'boom' } });
		await expect(deployStockLedgerOccurredAtMangoIndex('shelter_sh001')).rejects.toThrow(
			'stock-ledger-by-occurred-at'
		);
	});
});

describe('deployVolunteerMangoIndexes', () => {
	beforeEach(() => adminRawMock.mockReset());

	it('posts every volunteer index to the shelter database', async () => {
		adminRawMock.mockResolvedValue({ status: 200, data: { result: 'created' } });
		await deployVolunteerMangoIndexes('shelter_sh001');
		expect(adminRawMock).toHaveBeenCalledWith(
			'/shelter_sh001/_index',
			'POST',
			expect.objectContaining({
				ddoc: 'volunteer-type-date',
				name: 'volunteer-type-date',
				index: { fields: ['type', 'date'] }
			})
		);
		expect(adminRawMock).toHaveBeenCalledTimes(5);
	});

	it('fails, naming the index, when CouchDB refuses it', async () => {
		adminRawMock.mockResolvedValue({ status: 500, data: { reason: 'boom' } });
		await expect(deployVolunteerMangoIndexes('shelter_sh001')).rejects.toThrow(
			'volunteer-type-date'
		);
	});
});

describe('updateMaster actor (CR-259 FR-6)', () => {
	const NOW = '2026-11-17T03:00:00.000Z';

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(NOW));
		adminRawMock.mockReset();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	async function update(current: Record<string, unknown>, patch: Record<string, unknown>) {
		const doc = {
			_id: 'shelter:01',
			_rev: '1-a',
			schema_v: 11,
			code: 'SH001',
			updated_at: '2026-01-01T00:00:00.000Z',
			...current
		};
		adminRawMock.mockImplementation(async (_path: string, method: string) =>
			method === 'GET'
				? { status: 200, data: { rows: [{ doc }] } }
				: { status: 201, data: { id: doc._id, rev: '2-b' } }
		);
		await updateMaster('SH001', 'sm.user', () => ({ patch }));
		const put = adminRawMock.mock.calls.find(([, method]) => method === 'PUT');
		return put?.[2] as Record<string, unknown>;
	}

	it('stamps updated_by and updated_at on every write', async () => {
		const written = await update({ created_by: 'sa.admin' }, { capacity: 150 });
		expect(written).toMatchObject({
			created_by: 'sa.admin',
			updated_by: 'sm.user',
			updated_at: NOW,
			capacity: 150
		});
	});

	it('ignores created_by and updated_by sent in the patch', async () => {
		const written = await update(
			{ created_by: 'sa.admin' },
			{ created_by: 'mallory', updated_by: 'mallory' }
		);
		expect(written.created_by).toBe('sa.admin');
		expect(written.updated_by).toBe('sm.user');
	});

	it('does not invent a creator for a shelter saved before actors were recorded', async () => {
		const written = await update({}, { capacity: 120 });
		expect(written.created_by).toBeUndefined();
		expect(written.updated_by).toBe('sm.user');
	});
});

describe('listShelterMasters public visibility (#1515)', () => {
	beforeEach(() => adminRawMock.mockReset());

	const findBodies = () =>
		adminRawMock.mock.calls
			.filter(([path]) => path === '/registry/_find')
			.map(([, , body]) => body as { selector: Record<string, unknown>; bookmark?: string });

	it('asks CouchDB for the hidden shelters only', async () => {
		adminRawMock.mockResolvedValue({ status: 200, data: { docs: [{ code: 'SH004' }] } });
		await expect(listShelterMasters({ publicVisibility: 'hidden' })).resolves.toEqual([
			{ code: 'SH004' }
		]);
		expect(findBodies()[0].selector).toMatchObject({ 'feature_flags.public_visible': false });
	});

	it('counts a shelter with no flag as shown on public', async () => {
		adminRawMock.mockResolvedValue({ status: 200, data: { docs: [] } });
		await listShelterMasters({ publicVisibility: 'visible' });
		expect(findBodies()[0].selector.$or).toEqual([
			{ 'feature_flags.public_visible': { $exists: false } },
			{ 'feature_flags.public_visible': { $ne: false } }
		]);
	});

	it('follows the bookmark until a short page', async () => {
		const full = Array.from({ length: 500 }, (_, i) => ({ code: `SH${i}` }));
		adminRawMock
			.mockResolvedValueOnce({ status: 200, data: { docs: full, bookmark: 'b1' } })
			.mockResolvedValueOnce({ status: 200, data: { docs: [{ code: 'LAST' }], bookmark: 'b2' } });
		const out = await listShelterMasters({ publicVisibility: 'visible' });
		expect(out).toHaveLength(501);
		expect(findBodies().map((b) => b.bookmark)).toEqual([undefined, 'b1']);
	});

	it('reads every master through _all_docs when no visibility is asked for', async () => {
		adminRawMock.mockResolvedValue({ status: 200, data: { rows: [] } });
		await listShelterMasters();
		expect(adminRawMock).toHaveBeenCalledWith(registrySheltersPath(), 'GET');
	});

	it('leaves a deleted shelter out of both visibility filters (CR-277 FR-4)', async () => {
		const live = { _id: 'shelter:01', code: 'SH001' };
		const soft = { _id: 'shelter:02', code: 'SH002', deleted_at: '2026-12-14T00:00:00.000Z' };
		const tombstone = {
			_id: 'shelter:03',
			code: 'SH003',
			deleted_at: '2026-12-01T00:00:00.000Z',
			hard_deleted_at: '2026-12-10T00:00:00.000Z'
		};
		adminRawMock.mockResolvedValue({ status: 200, data: { docs: [live, soft, tombstone] } });
		for (const publicVisibility of ['visible', 'hidden'] as const) {
			const codes = (await listShelterMasters({ publicVisibility })).map((m) => m.code);
			expect(codes).toEqual(['SH001']);
		}
		const withSoft = await listShelterMasters({
			publicVisibility: 'hidden',
			includeDeleted: 'soft'
		});
		expect(withSoft.map((m) => m.code)).toEqual(['SH001', 'SH002']);
	});

	it('still follows the bookmark when a full page is mostly deleted shelters', async () => {
		const deleted = { deleted_at: '2026-12-14T00:00:00.000Z' };
		const full = Array.from({ length: 500 }, (_, i) => ({ code: `SH${i}`, ...deleted }));
		adminRawMock
			.mockResolvedValueOnce({ status: 200, data: { docs: full, bookmark: 'b1' } })
			.mockResolvedValueOnce({ status: 200, data: { docs: [{ code: 'LIVE' }], bookmark: 'b2' } });
		const out = await listShelterMasters({ publicVisibility: 'visible' });
		expect(out.map((m) => m.code)).toEqual(['LIVE']);
		expect(findBodies()).toHaveLength(2);
	});
});

describe('deleted shelters in registry reads (CR-277 FR-4, FR-11, FR-13)', () => {
	const live = { _id: 'shelter:01', type: 'shelter', code: 'SH001', name: 'ศูนย์ A' };
	const soft = {
		_id: 'shelter:02',
		type: 'shelter',
		code: 'SH002',
		name: 'ศูนย์ B',
		deleted_at: '2026-12-14T00:00:00.000Z',
		deleted_by: 'sa01'
	};
	const tombstone = {
		_id: 'shelter:03',
		type: 'shelter',
		code: 'SH003',
		name: 'ศูนย์ B',
		deleted_at: '2026-12-01T00:00:00.000Z',
		hard_deleted_at: '2026-12-10T00:00:00.000Z',
		schema_v: 13
	};

	beforeEach(() => adminRawMock.mockReset());

	function registryAllDocs(...docs: Record<string, unknown>[]) {
		adminRawMock.mockResolvedValue({
			status: 200,
			data: { rows: docs.map((doc) => ({ id: doc._id, doc })) }
		});
	}

	function viewRows(...docs: Record<string, unknown>[]) {
		adminRawMock.mockResolvedValue({ status: 200, data: { rows: docs.map((doc) => ({ doc })) } });
	}

	it('listShelterMasters leaves soft-deleted shelters and tombstones out by default', async () => {
		registryAllDocs(live, soft, tombstone);
		expect((await listShelterMasters()).map((m) => m.code)).toEqual(['SH001']);
	});

	it("listShelterMasters({ includeDeleted: 'soft' }) keeps soft-deleted ones but never a tombstone", async () => {
		registryAllDocs(live, soft, tombstone);
		const codes = (await listShelterMasters({ includeDeleted: 'soft' })).map((m) => m.code);
		expect(codes).toEqual(['SH001', 'SH002']);
	});

	it('findMasterByCode answers a deleted shelter like a missing one unless asked for', async () => {
		viewRows(soft);
		expect(await findMasterByCode('SH002')).toBeNull();
		expect(await findMasterByCode('SH002', { includeDeleted: 'soft' })).toMatchObject({
			code: 'SH002'
		});
	});

	it("findMasterByCode returns a tombstone only with includeDeleted 'all' (codes are never reused)", async () => {
		viewRows(tombstone);
		expect(await findMasterByCode('SH003')).toBeNull();
		expect(await findMasterByCode('SH003', { includeDeleted: 'soft' })).toBeNull();
		expect(await findMasterByCode('SH003', { includeDeleted: 'all' })).toMatchObject({
			code: 'SH003'
		});
	});

	it('findMasterByName: a soft-deleted shelter keeps its name reserved, a tombstone frees it', async () => {
		viewRows(tombstone, soft);
		expect(await findMasterByName('ศูนย์ B')).toMatchObject({ code: 'SH002' });
		viewRows(tombstone);
		expect(await findMasterByName('ศูนย์ B')).toBeNull();
		const [path] = adminRawMock.mock.calls.at(-1) ?? [];
		expect(path).not.toContain('limit=1');
	});

	it('updateMaster answers 404 for a deleted shelter (PATCH / zones / storage points)', async () => {
		viewRows(soft);
		await expect(updateMaster('SH002', 'sm.user', () => ({ patch: {} }))).rejects.toMatchObject({
			code: 'NOT_FOUND'
		});
		expect(adminRawMock.mock.calls.some(([, method]) => method === 'PUT')).toBe(false);
	});
});
