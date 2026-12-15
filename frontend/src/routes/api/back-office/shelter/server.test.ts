import { describe, it, expect, beforeEach, vi } from 'vitest';
import { error } from '@sveltejs/kit';

// POST (provision a shelter) must accept the app `system_admin` role as well as
// Couch `_admin` — the system-management UI admits both via isSystemAdmin.
vi.mock('$lib/server/couch-admin', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/couch-admin')>();
	return {
		...actual,
		requireAdmin: vi.fn().mockRejectedValue(new Error('requireAdmin must not gate POST')),
		requireSystemAdmin: vi.fn(),
		requireShelterScopeOrSA: vi.fn()
	};
});
vi.mock('$lib/server/shelters.admin', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/server/shelters.admin')>();
	return { ...actual, listShelterMasters: vi.fn() };
});
vi.mock('$lib/features/shelters/server/provisioner', () => ({
	provisionShelter: vi.fn()
}));
const recordAuditedWrite = vi.hoisted(() =>
	vi.fn<(write: unknown) => Promise<boolean>>(async () => true)
);
vi.mock('$lib/server/audit-log', () => ({ recordAuditedWrite }));
vi.mock('$lib/server/master-data-server', () => ({
	readMasterDoc: vi.fn()
}));

import { GET, POST } from './+server';
import { requireShelterScopeOrSA, requireSystemAdmin } from '$lib/server/couch-admin';
import { listShelterMasters } from '$lib/server/shelters.admin';
import { provisionShelter } from '$lib/features/shelters/server/provisioner';
import { readMasterDoc } from '$lib/server/master-data-server';
import type { MasterData } from '$lib/features/master-data/domain';

const saMock = vi.mocked(requireSystemAdmin);
const provisionMock = vi.mocked(provisionShelter);
const readMasterDocMock = vi.mocked(readMasterDoc);

const siteKindDoc = {
	items: [
		{ code: 'evacuation_center', status: 'active' },
		{ code: 'host_house', status: 'active' },
		{ code: 'field_hospital', status: 'inactive' }
	]
} as unknown as MasterData;

const newShelter = {
	name: 'ศูนย์ทดสอบ',
	site_kind: 'host_house',
	capacity: 10,
	facilities: {},
	common_areas: {},
	utilities: {},
	risk: {},
	zones: [{ code: 'Z1', name: 'โซนปกติ', capacity: 10, is_default: true }]
};

function callPOST(body: unknown = {}) {
	const request = new Request('http://localhost/api/back-office/shelter', {
		method: 'POST',
		headers: { cookie: 'AuthSession=abc', 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	return POST({ request } as unknown as Parameters<typeof POST>[0]);
}

beforeEach(() => {
	saMock.mockReset().mockResolvedValue({
		name: 'sa',
		roles: ['system_admin'],
		isSA: true,
		shelterCode: null
	});
	provisionMock.mockReset();
	readMasterDocMock.mockReset().mockResolvedValue(siteKindDoc);
});

describe('POST /api/back-office/shelter', () => {
	it('authorizes via requireSystemAdmin so an app system_admin can provision', async () => {
		await callPOST({});
		expect(saMock).toHaveBeenCalledWith('AuthSession=abc');
	});

	it('rejects a non-admin caller with 403 before provisioning', async () => {
		saMock.mockImplementationOnce(async () => error(403, 'System admin privileges required'));
		await expect(callPOST({})).rejects.toMatchObject({ status: 403 });
		expect(provisionMock).not.toHaveBeenCalled();
	});

	it('records one shelter.created for the provisioned shelter (CR-259 FR-24)', async () => {
		recordAuditedWrite.mockClear();
		provisionMock.mockResolvedValue({ code: 'SH009' } as never);

		await callPOST(newShelter);

		expect(recordAuditedWrite).toHaveBeenCalledTimes(1);
		expect(recordAuditedWrite.mock.calls[0][0]).toMatchObject({
			event: 'shelter.created',
			action: 'create',
			entityType: 'shelter'
		});
	});

	it('records nothing when the caller is refused', async () => {
		recordAuditedWrite.mockClear();
		saMock.mockImplementationOnce(async () => error(403, 'System admin privileges required'));

		await expect(callPOST({})).rejects.toMatchObject({ status: 403 });

		expect(recordAuditedWrite).not.toHaveBeenCalled();
	});
});

describe('POST /api/back-office/shelter — capacity is the sum of open zones', () => {
	it('provisions with capacity = sum of the open zones, ignoring the body value', async () => {
		provisionMock.mockResolvedValue({} as never);
		const res = await callPOST({
			...newShelter,
			capacity: 999,
			zones: [
				{ code: 'Z1', name: 'โซนปกติ', capacity: 80, is_default: true },
				{ code: 'Z2', name: 'ผู้เปราะบาง', capacity: 40, type: 'vulnerable' },
				{ code: 'Z3', name: 'ลาน', capacity: 30, status: 'closed' }
			]
		});
		expect(res.status).toBe(200);
		expect(provisionMock.mock.calls[0][0]).toMatchObject({ capacity: 120 });
	});

	it('rejects an internal shelter whose zones are all closed, even with a capacity in the body', async () => {
		provisionMock.mockClear();
		const res = await callPOST({
			...newShelter,
			capacity: 100,
			zones: [{ code: 'Z1', name: 'ลาน', capacity: 30, status: 'closed' }]
		});
		expect(res.status).toBe(422);
		expect((await res.json()).error.message).toContain('โซนที่เปิด');
		expect(provisionMock).not.toHaveBeenCalled();
	});

	it('accepts an internal shelter sent without a capacity — the zones give it', async () => {
		provisionMock.mockResolvedValue({} as never);
		provisionMock.mockClear();
		const body: Record<string, unknown> = {
			...newShelter,
			zones: [{ code: 'Z1', name: 'โซนปกติ', capacity: 45, is_default: true }]
		};
		delete body.capacity;
		const res = await callPOST(body);
		expect(res.status).toBe(200);
		expect(provisionMock.mock.calls[0][0]).toMatchObject({ capacity: 45 });
	});

	it('answers a malformed zone list with a 422, not a 500', async () => {
		provisionMock.mockClear();
		const res = await callPOST({ ...newShelter, zones: [null] });
		expect(res.status).toBe(422);
		expect(provisionMock).not.toHaveBeenCalled();
	});

	it('rejects an internal shelter without any zone', async () => {
		provisionMock.mockClear();
		const res = await callPOST({ ...newShelter, zones: [] });
		expect(res.status).toBe(422);
		expect((await res.json()).error.message).toContain('โซน');
		expect(provisionMock).not.toHaveBeenCalled();
	});
});

describe('POST /api/back-office/shelter — site_kind (CR-198 FR-7)', () => {
	it('provisions a shelter whose site_kind is an active master code', async () => {
		provisionMock.mockResolvedValue({} as never);
		const res = await callPOST(newShelter);
		expect(res.status).toBe(200);
		expect(readMasterDocMock).toHaveBeenCalledWith('site_kind');
		expect(provisionMock).toHaveBeenCalledTimes(1);
	});

	it.each(['field_hospital', 'not_in_master'])('rejects %s without provisioning', async (kind) => {
		const res = await callPOST({ ...newShelter, site_kind: kind });
		expect(res.status).toBe(422);
		expect((await res.json()).error.message).toContain('ประเภทศูนย์');
		expect(provisionMock).not.toHaveBeenCalled();
	});

	it('rejects every kind when the master doc does not exist', async () => {
		readMasterDocMock.mockResolvedValue(null);
		const res = await callPOST(newShelter);
		expect(res.status).toBe(422);
		expect(provisionMock).not.toHaveBeenCalled();
	});
});

describe('POST /api/back-office/shelter — external shelter (CR-252)', () => {
	const external = {
		name: 'ศูนย์ภายนอก',
		site_kind: 'evacuation_center',
		is_external: true,
		operation_status: 'unknown',
		facilities: {},
		common_areas: {},
		utilities: {},
		risk: {},
		zones: []
	};

	it('creates an external shelter without capacity or url (system_admin only route)', async () => {
		provisionMock.mockResolvedValue({} as never);
		const res = await callPOST(external);
		expect(res.status).toBe(200);
		expect(provisionMock.mock.calls[0][0]).toMatchObject({
			is_external: true,
			external_url: null,
			operation_status: 'unknown'
		});
	});

	it('a non-admin never reaches provisioning', async () => {
		saMock.mockImplementationOnce(async () => error(403, 'System admin privileges required'));
		await expect(callPOST(external)).rejects.toMatchObject({ status: 403 });
		expect(provisionMock).not.toHaveBeenCalled();
	});

	it.each(['standby', 'active', 'closed'])('422 for an external shelter at %s', async (status) => {
		const res = await callPOST({ ...external, operation_status: status });
		expect(res.status).toBe(422);
		expect(provisionMock).not.toHaveBeenCalled();
	});

	it('422 for a regular shelter at unknown', async () => {
		const res = await callPOST({ ...newShelter, operation_status: 'unknown' });
		expect(res.status).toBe(422);
	});

	it('a regular shelter without capacity takes it from its zones instead of a 422', async () => {
		provisionMock.mockResolvedValue({} as never);
		const noCapacity: Partial<typeof newShelter> = { ...newShelter };
		delete noCapacity.capacity;
		const res = await callPOST(noCapacity);
		expect(res.status).toBe(200);
		expect(provisionMock.mock.calls.at(-1)?.[0]).toMatchObject({ capacity: 10 });
	});

	it.each(['http://x.example', 'javascript:alert(1)', 'ftp://x.example'])(
		'422 for external_url %s',
		async (url) => {
			const res = await callPOST({ ...external, external_url: url });
			expect(res.status).toBe(422);
		}
	);

	it('accepts an https url', async () => {
		provisionMock.mockResolvedValue({} as never);
		const res = await callPOST({ ...external, external_url: 'https://other.example/s/1' });
		expect(res.status).toBe(200);
	});
});

describe('GET /api/back-office/shelter — visibility (#477)', () => {
	const masters = ['SH001', 'SH002', 'SH003'].map((code) => ({ code, name: code }));

	async function callGET(roles: string[], isSA = false) {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
			name: 'u',
			roles,
			isSA,
			shelterCode: roles.find((r) => r.startsWith('shelter:'))?.slice(8) ?? null
		});
		vi.mocked(listShelterMasters).mockResolvedValue(masters as never);
		const request = new Request('http://localhost/api/back-office/shelter', {
			headers: { cookie: 'AuthSession=abc' }
		});
		const res = await GET({ request } as unknown as Parameters<typeof GET>[0]);
		return ((await res.json()) as { code: string }[]).map((s) => s.code);
	}

	it('returns every shelter a multi-shelter user holds, so they can switch', async () => {
		expect(await callGET(['shelter:SH001', 'shelter:SH002', 'SH002:shelter_manager'])).toEqual([
			'SH001',
			'SH002'
		]);
	});

	it('returns only the one shelter of a single-shelter user', async () => {
		expect(await callGET(['shelter:SH003', 'warehouse_staff'])).toEqual(['SH003']);
	});

	it('returns every shelter to a system admin', async () => {
		expect(await callGET(['system_admin'], true)).toEqual(['SH001', 'SH002', 'SH003']);
	});
});

describe('GET /api/back-office/shelter — parking points (#1352)', () => {
	it('returns parking_points, defaulting to [] for a schema_v 9 doc without the field', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
			name: 'sa',
			roles: ['system_admin'],
			isSA: true,
			shelterCode: null
		});
		const pin = {
			id: '01J0000000000000000000000A',
			name: 'ลานจอดรถ',
			note: null,
			lat: null,
			lng: null,
			vehicles: []
		};
		vi.mocked(listShelterMasters).mockResolvedValueOnce([
			{ code: 'SH001', name: 'ศูนย์ 1', schema_v: 9 },
			{ code: 'SH002', name: 'ศูนย์ 2', schema_v: 11, parking_points: [pin] }
		] as never);
		const request = new Request('http://localhost/api/back-office/shelter', {
			headers: { cookie: 'AuthSession=abc' }
		});
		const res = await GET({ request } as unknown as Parameters<typeof GET>[0]);
		const rows = (await res.json()) as { code: string; parking_points: unknown }[];
		expect(rows.find((r) => r.code === 'SH001')?.parking_points).toEqual([]);
		expect(rows.find((r) => r.code === 'SH002')?.parking_points).toEqual([pin]);
	});
});

describe('/api/back-office/shelter — name_short / operating_org / delivery_note (schema_v 12)', () => {
	it('POST passes the values to provisioning, trimmed', async () => {
		provisionMock.mockResolvedValue({} as never);
		const res = await callPOST({
			...newShelter,
			name_short: ' รร.หาดใหญ่วิทยาลัย ',
			operating_org: 'เทศบาลนครหาดใหญ่',
			delivery_note: 'รถบรรทุกเกิน 6 ล้อเข้าไม่ได้'
		});
		expect(res.status).toBe(200);
		expect(provisionMock.mock.calls[0][0]).toMatchObject({
			name_short: 'รร.หาดใหญ่วิทยาลัย',
			operating_org: 'เทศบาลนครหาดใหญ่',
			delivery_note: 'รถบรรทุกเกิน 6 ล้อเข้าไม่ได้'
		});
	});

	it('POST accepts them on an external shelter', async () => {
		provisionMock.mockResolvedValue({} as never);
		const res = await callPOST({
			name: 'ศูนย์ภายนอก',
			site_kind: 'evacuation_center',
			is_external: true,
			operation_status: 'unknown',
			facilities: {},
			common_areas: {},
			utilities: {},
			risk: {},
			zones: [],
			name_short: 'ศูนย์ภายนอก ก',
			operating_org: 'อบจ.สงขลา'
		});
		expect(res.status).toBe(200);
		expect(provisionMock.mock.calls[0][0]).toMatchObject({
			name_short: 'ศูนย์ภายนอก ก',
			operating_org: 'อบจ.สงขลา'
		});
	});

	it('POST without the fields provisions a doc without them (no default)', async () => {
		provisionMock.mockResolvedValue({} as never);
		await callPOST(newShelter);
		const input = provisionMock.mock.calls[0][0];
		expect('name_short' in input).toBe(false);
		expect('operating_org' in input).toBe(false);
		expect('delivery_note' in input).toBe(false);
	});

	it('POST answers 422 for an operating_org over 200 characters', async () => {
		const res = await callPOST({ ...newShelter, operating_org: 'ก'.repeat(201) });
		expect(res.status).toBe(422);
		expect(provisionMock).not.toHaveBeenCalled();
	});

	it('GET list returns the stored values, null when absent', async () => {
		vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
			name: 'sa',
			roles: ['system_admin'],
			isSA: true,
			shelterCode: null
		});
		vi.mocked(listShelterMasters).mockResolvedValueOnce([
			{ code: 'SH001', name: 'ศูนย์ 1', schema_v: 11 },
			{
				code: 'SH002',
				name: 'ศูนย์ 2',
				schema_v: 12,
				name_short: 'ศ.2',
				operating_org: 'เทศบาลนครหาดใหญ่',
				delivery_note: 'รถบรรทุกเกิน 6 ล้อเข้าไม่ได้'
			}
		] as never);
		const request = new Request('http://localhost/api/back-office/shelter', {
			headers: { cookie: 'AuthSession=abc' }
		});
		const res = await GET({ request } as unknown as Parameters<typeof GET>[0]);
		const rows = (await res.json()) as Record<string, unknown>[];
		expect(rows.find((r) => r.code === 'SH001')).toMatchObject({
			name_short: null,
			operating_org: null,
			delivery_note: null
		});
		expect(rows.find((r) => r.code === 'SH002')).toMatchObject({
			name_short: 'ศ.2',
			operating_org: 'เทศบาลนครหาดใหญ่',
			delivery_note: 'รถบรรทุกเกิน 6 ล้อเข้าไม่ได้'
		});
	});
});
