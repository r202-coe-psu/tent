import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const adminRawMock = vi.hoisted(() => vi.fn());

vi.mock('./couch-admin', async (importOriginal) => ({
	...(await importOriginal<typeof import('./couch-admin')>()),
	adminRaw: adminRawMock
}));

import {
	recordAudit,
	recordAuditedWrite,
	recordAuditedWrites,
	recordProxiedWrite
} from './audit-log';

const input = {
	actor: 'sm.user',
	module: 'facility' as const,
	action: 'update' as const,
	event: 'shelter.updated',
	entity: { type: 'shelter', id: 'SH001', label: 'ศูนย์ A' },
	shelterCode: 'SH001'
};

beforeEach(() => {
	vi.useFakeTimers({ shouldAdvanceTime: true });
	adminRawMock.mockReset();
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('recordAudit', () => {
	it('writes a shelter-bound event into that shelter database', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: { ok: true } });
		expect(await recordAudit(input)).toBe(true);
		expect(adminRawMock).toHaveBeenCalledTimes(1);
		const [path, method, doc] = adminRawMock.mock.calls[0];
		expect(method).toBe('PUT');
		expect(path).toMatch(/^\/shelter_sh001\/audit%3A[0-9A-Z]{26}$/);
		expect(doc).toMatchObject({
			type: 'audit',
			schema_v: 2,
			shelter_code: 'SH001',
			created_by: 'sm.user',
			event: 'shelter.updated',
			target_type: 'shelter',
			target_id: 'SH001',
			target_label: 'ศูนย์ A',
			source: 'bff'
		});
	});

	it('writes an event bound to no shelter into audit_log, without a shelter_code', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: { ok: true } });
		await recordAudit({ ...input, shelterCode: null });
		expect(adminRawMock).toHaveBeenCalledTimes(1);
		const [path, , doc] = adminRawMock.mock.calls[0];
		expect(path).toMatch(/^\/audit_log\/audit%3A[0-9A-Z]{26}$/);
		expect(doc).not.toHaveProperty('shelter_code');
	});

	it('retries with the same _id and treats 409 as already written', async () => {
		adminRawMock
			.mockResolvedValueOnce({ status: 500, data: null })
			.mockResolvedValueOnce({ status: 409, data: null });
		expect(await recordAudit(input)).toBe(true);
		expect(adminRawMock.mock.calls[0][0]).toBe(adminRawMock.mock.calls[1][0]);
	});

	it('gives up without throwing and logs the event when every attempt fails', async () => {
		adminRawMock.mockRejectedValue(new Error('down'));
		expect(await recordAudit(input)).toBe(false);
		expect(adminRawMock).toHaveBeenCalledTimes(3);
		expect(console.error).toHaveBeenCalled();
	});

	it('stops at once on a permanent rejection instead of retrying', async () => {
		adminRawMock.mockResolvedValue({ status: 403, data: {} });

		await recordAudit(input);

		expect(adminRawMock).toHaveBeenCalledTimes(1);
	});

	it('keeps retrying a throttled write', async () => {
		adminRawMock.mockResolvedValue({ status: 429, data: {} });

		await recordAudit(input);

		expect(adminRawMock).toHaveBeenCalledTimes(3);
	});

	it('stops at once when the database does not exist', async () => {
		adminRawMock.mockResolvedValue({ status: 404, data: { error: 'not_found' } });
		expect(await recordAudit(input)).toBe(false);
		expect(adminRawMock).toHaveBeenCalledTimes(1);
	});
});

describe('recordAuditedWrites', () => {
	it('writes one entry per database', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: {} });
		await recordAuditedWrites(
			{
				actor: 'sa',
				module: 'system',
				event: 'user.created',
				action: 'create',
				entityType: 'user',
				entityId: 'somchai'
			},
			['SH001', 'SH002', null]
		);
		expect(adminRawMock.mock.calls.map(([path]) => String(path).split('/')[1])).toEqual([
			'shelter_sh001',
			'shelter_sh002',
			'audit_log'
		]);
		expect(adminRawMock.mock.calls[0][2]).toMatchObject({ action: 'created' });
	});
});

describe('recordAuditedWrite', () => {
	it('stores the field-level changes of an update', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: {} });
		await recordAuditedWrite({
			actor: 'sm.user',
			module: 'facility',
			event: 'shelter.updated',
			action: 'update',
			entityType: 'shelter',
			entityId: 'SH001',
			shelterCode: 'SH001',
			before: { capacity: 120, contact: { phone: '081' } },
			after: { capacity: 150, contact: { phone: '089' } }
		});
		expect(adminRawMock.mock.calls[0][2].changes).toEqual([
			{ field: 'capacity', from: 120, to: 150 },
			{ field: 'contact', from: { phone: '081' }, to: { phone: '089' } }
		]);
	});
});

describe('recordAuditedWrite module and masking', () => {
	const write = {
		actor: 'sa',
		module: 'system' as const,
		event: 'user.updated',
		action: 'update' as const,
		entityType: 'user' as const,
		entityId: 'somchai',
		shelterCode: null
	};

	it('stores the module of the write', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: {} });
		await recordAuditedWrite({ ...write, before: { active: true }, after: { active: false } });
		expect(adminRawMock.mock.calls[0][2]).toMatchObject({ module: 'system' });
	});

	it('records a credential by name only', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: {} });
		await recordAuditedWrite({
			...write,
			before: { password: 'a' },
			after: { password: 'b' }
		});
		expect(adminRawMock.mock.calls[0][2].changes).toEqual([{ field: 'password', masked: true }]);
	});

	it('writes nothing for an unchanged record when only a change is worth an entry', async () => {
		expect(
			await recordAuditedWrite({
				...write,
				before: { active: true },
				after: { active: true },
				onlyWhenChanged: true
			})
		).toBe(false);
		expect(adminRawMock).not.toHaveBeenCalled();
	});
});

describe('recordProxiedWrite', () => {
	it('records only a successful upstream write, with the id from its body', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: {} });
		const base = {
			actor: 'sa',
			module: 'system' as const,
			event: 'api_key.created',
			action: 'create' as const,
			entityType: 'api_key' as const,
			shelterCode: null
		};
		await recordProxiedWrite(new Response('{}', { status: 500 }), base);
		expect(adminRawMock).not.toHaveBeenCalled();
		const ok = new Response(JSON.stringify({ id: 'key-1', name: 'EOC' }), { status: 201 });
		await recordProxiedWrite(ok, base);
		expect(adminRawMock.mock.calls[0][2]).toMatchObject({
			target_type: 'api_key',
			target_id: 'key-1',
			target_label: 'EOC'
		});
		expect(await ok.json()).toEqual({ id: 'key-1', name: 'EOC' });
	});

	it("keeps the caller's own entityId and label over the upstream body", async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: {} });
		const ok = new Response(JSON.stringify({ id: 'ignored', name: 'ignored' }), { status: 200 });

		await recordProxiedWrite(ok, {
			actor: 'sa',
			module: 'system',
			event: 'thirdparty_client.revoked',
			action: 'status_change',
			entityType: 'thirdparty_client',
			entityId: 'client-9',
			label: 'พันธมิตร ก',
			shelterCode: null
		});

		expect(adminRawMock.mock.calls[0][2]).toMatchObject({
			target_type: 'thirdparty_client',
			target_id: 'client-9',
			target_label: 'พันธมิตร ก'
		});
	});

	it('reads the label from a name nested under key or client', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: {} });

		await recordProxiedWrite(
			new Response(JSON.stringify({ key: { id: 'k-1', name: 'EOC key' } }), { status: 200 }),
			{
				actor: 'sa',
				module: 'system',
				event: 'api_key.revoked',
				action: 'status_change',
				entityType: 'api_key',
				entityId: 'k-1',
				shelterCode: null
			}
		);

		expect(adminRawMock.mock.calls[0][2]).toMatchObject({ target_label: 'EOC key' });
	});

	it('writes nothing when a successful upstream body carries no id', async () => {
		adminRawMock.mockResolvedValue({ status: 201, data: {} });

		await recordProxiedWrite(new Response(JSON.stringify({ ok: true }), { status: 200 }), {
			actor: 'sa',
			module: 'system',
			event: 'api_key.revoked',
			action: 'status_change',
			entityType: 'api_key',
			shelterCode: null
		});

		expect(adminRawMock).not.toHaveBeenCalled();
	});
});
