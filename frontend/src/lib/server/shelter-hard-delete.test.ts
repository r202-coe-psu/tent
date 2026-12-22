import { beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown> & { _id: string; _rev?: string };

const m = vi.hoisted(() => ({
	registry: new Map<string, Record<string, unknown>>(),
	kiosk: [] as { _id: string; _rev: string; type: string; shelter_code: string }[],
	dbs: new Set<string>(),
	calls: [] as string[],
	failDbDelete: false,
	stripShelterFromAllUsers: vi.fn(),
	countUsersHoldingShelter: vi.fn(),
	removeSecurityMemberRoles: vi.fn()
}));

vi.mock('./user-service', () => ({
	stripShelterFromAllUsers: m.stripShelterFromAllUsers,
	countUsersHoldingShelter: m.countUsersHoldingShelter
}));

vi.mock('./shelters.admin', async () => {
	const { isShelterDeleted, isShelterTombstone } = await import('$lib/features/shelters/server');
	return {
		SHELTER_REGISTRY_DB: 'registry',
		nowIso: () => '2026-12-18T01:00:00.000Z',
		removeSecurityMemberRoles: m.removeSecurityMemberRoles,
		findMasterByCode: async (code: string, options: { includeDeleted?: unknown } = {}) => {
			const doc = [...m.registry.values()].find((d) => d.code === code);
			if (!doc) return null;
			if (options.includeDeleted === 'all') return structuredClone(doc);
			if (isShelterTombstone(doc)) return null;
			if (isShelterDeleted(doc) && options.includeDeleted !== 'soft') return null;
			return structuredClone(doc);
		}
	};
});

vi.mock('./couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('./couch-admin')>()),
	adminRaw: async (path: string, method: string, body?: unknown) => {
		m.calls.push(`${method} ${path}`);
		if (method === 'DELETE' && path.startsWith('/shelter_')) {
			if (m.failDbDelete) return { status: 500, data: {} };
			const existed = m.dbs.delete(path.slice(1));
			return { status: existed ? 200 : 404, data: {} };
		}
		if (path === '/registry/_find') {
			const { selector } = body as { selector: { type: string; shelter_code: string } };
			const docs = m.kiosk
				.filter((d) => d.type === selector.type && d.shelter_code === selector.shelter_code)
				.map(({ _id, _rev }) => ({ _id, _rev }));
			return { status: 200, data: { docs } };
		}
		if (path === '/registry/_bulk_docs') {
			const { docs } = body as { docs: { _id: string }[] };
			m.kiosk = m.kiosk.filter((k) => !docs.some((d) => d._id === k._id));
			return { status: 201, data: docs.map((d) => ({ id: d._id, ok: true })) };
		}
		if (method === 'PUT' && path.startsWith('/registry/')) {
			const doc = body as Doc;
			const current = m.registry.get(doc._id);
			if (current?._rev !== doc._rev) return { status: 409, data: {} };
			m.registry.set(doc._id, { ...doc, _rev: '9-z' });
			return { status: 201, data: { ok: true } };
		}
		throw new Error(`unexpected ${method} ${path}`);
	}
}));

import {
	hardDeleteShelter,
	previewShelterHardDelete,
	hardDeleteAuditReason
} from './shelter-hard-delete';

const softDeleted = {
	_id: 'shelter:01J',
	_rev: '3-a',
	type: 'shelter',
	schema_v: 13,
	code: 'SH010',
	name: 'ศูนย์วัดใหม่',
	operation_status: 'closed',
	capacity: 100,
	zones: [{ id: 'z1' }],
	deleted_at: '2026-12-10T00:00:00.000Z',
	deleted_by: 'sa1'
};

function seed(doc: Record<string, unknown> = softDeleted) {
	m.registry.set(doc._id as string, structuredClone(doc));
}

async function statusOf(p: Promise<unknown>): Promise<number> {
	try {
		await p;
		return 200;
	} catch (e) {
		const err = e as { status?: number; code?: string };
		if (typeof err.status === 'number') return err.status;
		return { NOT_FOUND: 404, CONFLICT: 409, INTERNAL: 500 }[err.code ?? ''] ?? -1;
	}
}

beforeEach(() => {
	m.registry.clear();
	m.kiosk = [
		{ _id: 'kiosk_banner:1', _rev: '1-a', type: 'kiosk_banner', shelter_code: 'SH010' },
		{ _id: 'kiosk_banner_group:1', _rev: '1-a', type: 'kiosk_banner_group', shelter_code: 'SH010' },
		{ _id: 'kiosk_banner:2', _rev: '1-a', type: 'kiosk_banner', shelter_code: 'SH011' }
	];
	m.dbs = new Set(['shelter_sh010', 'shelter_sh011']);
	m.calls = [];
	m.failDbDelete = false;
	m.stripShelterFromAllUsers.mockReset().mockResolvedValue(2);
	m.countUsersHoldingShelter.mockReset().mockResolvedValue(2);
	m.removeSecurityMemberRoles.mockReset().mockResolvedValue('removed');
});

describe('hardDeleteShelter gates (CR-277 FR-10)', () => {
	it('404 for an unknown shelter', async () => {
		expect(await statusOf(hardDeleteShelter('SH404', 'sa2', 'SH404'))).toBe(404);
	});

	it('409 for a shelter that is not soft-deleted, and touches nothing', async () => {
		seed({ ...softDeleted, deleted_at: null, deleted_by: null });
		expect(await statusOf(hardDeleteShelter('SH010', 'sa2', 'SH010'))).toBe(409);
		expect(m.stripShelterFromAllUsers).not.toHaveBeenCalled();
		expect(m.calls).toEqual([]);
	});

	it('400 when confirm_code is not the code, and touches nothing', async () => {
		seed();
		for (const wrong of ['SH011', '', undefined, 10]) {
			expect(await statusOf(hardDeleteShelter('SH010', 'sa2', wrong))).toBe(400);
		}
		expect(m.stripShelterFromAllUsers).not.toHaveBeenCalled();
		expect(m.calls).toEqual([]);
	});

	it('404 once it is a tombstone', async () => {
		seed();
		await hardDeleteShelter('SH010', 'sa2', 'SH010');
		expect(await statusOf(hardDeleteShelter('SH010', 'sa2', 'SH010'))).toBe(404);
		expect(await statusOf(previewShelterHardDelete('SH010'))).toBe(404);
	});
});

describe('hardDeleteShelter steps (CR-277 FR-14)', () => {
	it('runs every step in order and leaves only the tombstone', async () => {
		seed();
		const result = await hardDeleteShelter('SH010', 'sa2', ' sh010 ');

		expect(result.steps.map((s) => [s.step, s.status])).toEqual([
			['users', 'ok'],
			['catalog-security', 'ok'],
			['shelter-db', 'ok'],
			['kiosk-banners', 'ok'],
			['registry-tombstone', 'ok']
		]);
		expect(result.users_stripped).toBe(2);
		expect(m.stripShelterFromAllUsers).toHaveBeenCalledWith('SH010');
		expect(m.removeSecurityMemberRoles).toHaveBeenCalledWith('catalog', ['shelter:SH010']);
		expect(m.dbs.has('shelter_sh010')).toBe(false);
		expect(m.dbs.has('shelter_sh011')).toBe(true);
		expect(m.kiosk.map((k) => k._id)).toEqual(['kiosk_banner:2']);

		const tombstone = m.registry.get('shelter:01J')!;
		expect(Object.keys(tombstone).sort()).toEqual(
			[
				'_id',
				'_rev',
				'type',
				'code',
				'name',
				'deleted_at',
				'deleted_by',
				'hard_deleted_at',
				'hard_deleted_by',
				'schema_v'
			].sort()
		);
		expect(tombstone).toMatchObject({
			code: 'SH010',
			name: 'ศูนย์วัดใหม่',
			hard_deleted_at: '2026-12-18T01:00:00.000Z',
			hard_deleted_by: 'sa2'
		});
		expect(hardDeleteAuditReason(result)).toContain('ถอดสิทธิ์ผู้ใช้ 2 คน');
	});

	it('stops at a failing step, keeps the shelter soft-deleted, and a retry finishes', async () => {
		seed();
		m.failDbDelete = true;
		let failed: unknown;
		try {
			await hardDeleteShelter('SH010', 'sa2', 'SH010');
		} catch (e) {
			failed = e;
		}
		const steps = (failed as { result: { steps: { step: string; status: string }[] } }).result
			.steps;
		expect(steps.map((s) => [s.step, s.status])).toEqual([
			['users', 'ok'],
			['catalog-security', 'ok'],
			['shelter-db', 'failed']
		]);
		expect(hardDeleteAuditReason((failed as { result: never }).result)).toMatch(
			/^ลบถาวรไม่สำเร็จ \(ล้มที่ขั้น shelter-db\) — ถอดสิทธิ์ผู้ใช้ 2 คน · users:ok\(2\)/
		);
		// Not a tombstone: still on the deleted page, the SA can press again.
		expect(m.registry.get('shelter:01J')).toMatchObject({ capacity: 100, deleted_by: 'sa1' });
		expect(m.kiosk).toHaveLength(3);
		expect((await previewShelterHardDelete('SH010')).user_count).toBe(2);

		m.failDbDelete = false;
		m.stripShelterFromAllUsers.mockResolvedValue(0);
		const retry = await hardDeleteShelter('SH010', 'sa2', 'SH010');
		expect(retry.steps.every((s) => s.status === 'ok')).toBe(true);
		expect(m.registry.get('shelter:01J')).toHaveProperty('hard_deleted_at');
	});

	it('treats an already-dropped database as done', async () => {
		seed();
		m.dbs.delete('shelter_sh010');
		const result = await hardDeleteShelter('SH010', 'sa2', 'SH010');
		expect(result.steps.find((s) => s.step === 'shelter-db')?.status).toBe('ok');
	});
});
