import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServiceRequestError } from '$lib/api/service';
import {
	getShelter,
	listDeletedShelters,
	restoreShelter,
	ShelterDeleteBlockedError,
	softDeleteShelter
} from './shelters.api';

const fetchMock = vi.fn();

function respond(status: number, body: unknown) {
	fetchMock.mockResolvedValueOnce(
		new Response(JSON.stringify(body), {
			status,
			headers: { 'content-type': 'application/json' }
		})
	);
}

describe('shelter soft delete client (CR-277)', () => {
	vi.stubGlobal('fetch', fetchMock);
	afterEach(() => fetchMock.mockReset());

	it('posts the soft delete and returns the body', async () => {
		respond(200, { ok: true, code: 'SH001', deleted_at: '2026-12-14T00:00:00Z', deleted_by: 'sa' });
		await expect(softDeleteShelter('SH 1')).resolves.toMatchObject({ ok: true });
		expect(fetchMock).toHaveBeenCalledWith(
			'/api/back-office/shelter/SH%201/delete',
			expect.objectContaining({ method: 'POST', credentials: 'include' })
		);
	});

	it('turns the occupants 409 into ShelterDeleteBlockedError with the counts (FR-23)', async () => {
		respond(409, {
			error: { code: 'CONFLICT', message: 'ศูนย์นี้ยังมีผู้พักพิงอยู่ กรุณาปิดศูนย์ก่อนลบ' },
			total: 3,
			by_status: { checked_in: 2, pre_registered: 1 }
		});
		const err = await softDeleteShelter('SH001').catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ShelterDeleteBlockedError);
		expect(err).toMatchObject({ total: 3, by_status: { checked_in: 2, pre_registered: 1 } });
	});

	it('keeps any other failure a ServiceRequestError with its status', async () => {
		respond(409, { error: { code: 'CONFLICT', message: 'ศูนย์นี้ถูกลบแล้ว' } });
		const err = await softDeleteShelter('SH001').catch((e: unknown) => e);
		expect(err).toBeInstanceOf(ServiceRequestError);
		expect(err).not.toBeInstanceOf(ShelterDeleteBlockedError);
		expect(err).toMatchObject({ status: 409, message: 'ศูนย์นี้ถูกลบแล้ว' });
	});

	it('posts restore, lists deleted shelters and reads a deleted one with include_deleted', async () => {
		respond(200, { ok: true, code: 'SH001', operation_status: 'closed' });
		await restoreShelter('SH001');
		expect(fetchMock.mock.calls[0][0]).toBe('/api/back-office/shelter/SH001/restore');
		expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' });

		respond(200, []);
		await listDeletedShelters();
		expect(fetchMock.mock.calls[1][0]).toBe('/api/back-office/shelter/deleted');

		respond(200, { code: 'SH001' });
		await getShelter('SH001', { includeDeleted: true });
		expect(fetchMock.mock.calls[2][0]).toBe('/api/back-office/shelter/SH001?include_deleted=1');

		respond(200, { code: 'SH001' });
		await getShelter('SH001');
		expect(fetchMock.mock.calls[3][0]).toBe('/api/back-office/shelter/SH001');
	});
});
