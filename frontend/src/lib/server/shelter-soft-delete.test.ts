import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShelterMaster } from '$lib/features/shelters/server';

const m = vi.hoisted(() => ({
	findMasterByCode: vi.fn(),
	listShelterMasters: vi.fn(),
	updateMaster: vi.fn(),
	previewShelterClose: vi.fn(),
	getActiveJob: vi.fn(),
	getDisplayNames: vi.fn()
}));

vi.mock('./shelters.admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('./shelters.admin')>()),
	findMasterByCode: m.findMasterByCode,
	listShelterMasters: m.listShelterMasters,
	updateMaster: m.updateMaster,
	nowIso: () => '2026-12-14T05:00:00.000Z'
}));
vi.mock('./shelter-close', () => ({ previewShelterClose: m.previewShelterClose }));
vi.mock('./shelter-close-job-runtime', () => ({
	adminCouchReq: vi.fn(),
	getShelterCloseStore: () => ({ getActiveJob: m.getActiveJob })
}));
vi.mock('./user-service', () => ({ getDisplayNames: m.getDisplayNames }));

import {
	listDeletedShelters,
	restoreShelter,
	ShelterHasOccupantsError,
	softDeleteShelter
} from './shelter-soft-delete';

const shelter = (over: Record<string, unknown> = {}) =>
	({
		_id: 'shelter:01',
		_rev: '1-a',
		type: 'shelter',
		schema_v: 13,
		code: 'SH009',
		name: 'ศูนย์ทดสอบ',
		site_kind: 'evacuation_center',
		operation_status: 'standby',
		zones: [],
		created_at: '2026-01-01T00:00:00Z',
		updated_at: '2026-01-01T00:00:00Z',
		...over
	}) as unknown as ShelterMaster;

/** Runs the mutator against `current` the way `updateMaster` does and returns the written doc. */
function updateMasterRuns(current: ShelterMaster) {
	m.updateMaster.mockImplementation(async (_code, _actor, mutator) => {
		const { patch } = await mutator(current);
		const after = { ...current, ...patch };
		return { id: current._id, rev: '2-b', before: current, after };
	});
}

beforeEach(() => {
	for (const fn of Object.values(m)) fn.mockReset();
	m.getActiveJob.mockResolvedValue(null);
	m.previewShelterClose.mockResolvedValue({ total: 0, by_status: {} });
	m.getDisplayNames.mockResolvedValue(new Map([['sa01', 'ผู้ดูแลระบบ']]));
});

describe('softDeleteShelter (CR-277 FR-2, FR-7, FR-8)', () => {
	it('stamps deleted_at / deleted_by only — operation_status and closed_at untouched', async () => {
		const current = shelter({ operation_status: 'closed', closed_at: '2026-12-01T00:00:00Z' });
		m.findMasterByCode.mockResolvedValue(current);
		updateMasterRuns(current);

		const { after } = await softDeleteShelter('SH009', 'sa01');

		expect(m.findMasterByCode).toHaveBeenCalledWith('SH009', { includeDeleted: 'soft' });
		const [, actor, mutator, options] = m.updateMaster.mock.calls[0];
		expect(actor).toBe('sa01');
		expect(options).toEqual({ includeDeleted: 'soft' });
		expect((await mutator(current)).patch).toEqual({
			deleted_at: '2026-12-14T05:00:00.000Z',
			deleted_by: 'sa01'
		});
		expect(after).toMatchObject({ operation_status: 'closed', closed_at: '2026-12-01T00:00:00Z' });
	});

	it('409 with counts by status when people are still in the shelter, and writes nothing', async () => {
		m.findMasterByCode.mockResolvedValue(shelter());
		m.previewShelterClose.mockResolvedValue({ total: 3, by_status: { active: 2, arriving: 1 } });

		const err = await softDeleteShelter('SH009', 'sa01').catch((e) => e);

		expect(err).toBeInstanceOf(ShelterHasOccupantsError);
		expect(err).toMatchObject({
			code: 'CONFLICT',
			message: 'ศูนย์นี้ยังมีผู้พักพิงอยู่ กรุณาปิดศูนย์ก่อนลบ',
			total: 3,
			by_status: { active: 2, arriving: 1 }
		});
		expect(m.updateMaster).not.toHaveBeenCalled();
	});

	it('409 for a shelter already soft-deleted', async () => {
		m.findMasterByCode.mockResolvedValue(shelter({ deleted_at: '2026-12-13T00:00:00.000Z' }));
		await expect(softDeleteShelter('SH009', 'sa01')).rejects.toMatchObject({ code: 'CONFLICT' });
		expect(m.updateMaster).not.toHaveBeenCalled();
	});

	it('409 while a close job is still running (CR-243)', async () => {
		m.findMasterByCode.mockResolvedValue(shelter());
		m.getActiveJob.mockResolvedValue({ job_ulid: 'J1', status: 'running' });
		await expect(softDeleteShelter('SH009', 'sa01')).rejects.toMatchObject({
			code: 'CONFLICT',
			message: 'กำลังปิดศูนย์อยู่ ลบศูนย์ไม่ได้ในขณะนี้'
		});
		expect(m.previewShelterClose).not.toHaveBeenCalled();
		expect(m.updateMaster).not.toHaveBeenCalled();
	});

	it('404 for an unknown shelter (a tombstone is not returned by the soft lookup)', async () => {
		m.findMasterByCode.mockResolvedValue(null);
		await expect(softDeleteShelter('SH404', 'sa01')).rejects.toMatchObject({ code: 'NOT_FOUND' });
	});

	it('a concurrent soft delete seen on the MVCC retry is a 409, not a second stamp', async () => {
		m.findMasterByCode.mockResolvedValue(shelter());
		updateMasterRuns(shelter({ deleted_at: '2026-12-14T04:59:59.000Z', deleted_by: 'sa02' }));
		await expect(softDeleteShelter('SH009', 'sa01')).rejects.toMatchObject({ code: 'CONFLICT' });
	});
});

describe('restoreShelter (CR-277 FR-9)', () => {
	it('clears deleted_at / deleted_by and keeps the previous operation_status', async () => {
		const current = shelter({
			operation_status: 'active',
			deleted_at: '2026-12-13T00:00:00.000Z',
			deleted_by: 'sa01'
		});
		m.findMasterByCode.mockResolvedValue(current);
		updateMasterRuns(current);

		const { after } = await restoreShelter('SH009', 'sa02');

		expect(after).toMatchObject({ operation_status: 'active', deleted_at: null, deleted_by: null });
		expect(m.updateMaster.mock.calls[0][3]).toEqual({ includeDeleted: 'soft' });
	});

	it('409 for a shelter that is not deleted', async () => {
		m.findMasterByCode.mockResolvedValue(shelter());
		await expect(restoreShelter('SH009', 'sa01')).rejects.toMatchObject({
			code: 'CONFLICT',
			message: 'ศูนย์นี้ยังไม่ถูกลบ'
		});
		expect(m.updateMaster).not.toHaveBeenCalled();
	});

	it('409 "ศูนย์นี้ถูกลบถาวรแล้ว" for a tombstone — nothing to restore', async () => {
		m.findMasterByCode.mockResolvedValue({
			_id: 'shelter:01',
			type: 'shelter',
			code: 'SH009',
			name: 'ศูนย์ทดสอบ',
			deleted_at: '2026-12-01T00:00:00.000Z',
			hard_deleted_at: '2026-12-10T00:00:00.000Z'
		});
		await expect(restoreShelter('SH009', 'sa01')).rejects.toMatchObject({
			code: 'CONFLICT',
			message: 'ศูนย์นี้ถูกลบถาวรแล้ว'
		});
		expect(m.findMasterByCode).toHaveBeenCalledWith('SH009', { includeDeleted: 'all' });
		expect(m.updateMaster).not.toHaveBeenCalled();
	});

	it('404 for an unknown shelter', async () => {
		m.findMasterByCode.mockResolvedValue(null);
		await expect(restoreShelter('SH404', 'sa01')).rejects.toMatchObject({ code: 'NOT_FOUND' });
	});
});

describe('listDeletedShelters (CR-277 FR-20)', () => {
	it('lists soft-deleted shelters only, newest first, with the deleter display name', async () => {
		m.listShelterMasters.mockResolvedValue([
			shelter({ code: 'SH001', name: 'ปกติ' }),
			shelter({
				code: 'SH002',
				name: 'เก่า',
				deleted_at: '2026-12-01T00:00:00.000Z',
				deleted_by: 'sa01'
			}),
			shelter({
				code: 'SH003',
				name: 'ใหม่',
				deleted_at: '2026-12-10T00:00:00.000Z',
				deleted_by: 'gone'
			})
		]);

		const rows = await listDeletedShelters();

		expect(m.listShelterMasters).toHaveBeenCalledWith({ includeDeleted: 'soft' });
		expect(rows.map((r) => r.code)).toEqual(['SH003', 'SH002']);
		expect(rows[0]).toMatchObject({ deleted_by: 'gone', deleted_by_name: 'gone' });
		expect(rows[1]).toMatchObject({
			deleted_at: '2026-12-01T00:00:00.000Z',
			deleted_by: 'sa01',
			deleted_by_name: 'ผู้ดูแลระบบ',
			operation_status: 'standby'
		});
	});
});
