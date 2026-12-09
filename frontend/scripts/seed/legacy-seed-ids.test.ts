import { describe, expect, it, vi } from 'vitest';
import { assertNoLegacySeedEvacuees, legacyEvacueePrefix, type CouchGet } from './legacy-seed-ids';

describe('legacyEvacueePrefix', () => {
	it('builds the pre-#1678 evacuee id prefix, optionally per shelter', () => {
		expect(legacyEvacueePrefix('seed-st')).toBe('evacuee:seed-st:');
		expect(legacyEvacueePrefix('seed-bulk', 'SH001')).toBe('evacuee:seed-bulk:sh001:');
	});
});

describe('assertNoLegacySeedEvacuees (#1678)', () => {
	const prefix = 'evacuee:seed-st:';

	it('passes when no old seed evacuee exists, asking for one row of that prefix only', async () => {
		const req = vi.fn<CouchGet>(async () => ({ status: 200, data: { rows: [] } }));
		await expect(
			assertNoLegacySeedEvacuees('shelter_sh001', prefix, 'pnpm unseed', req)
		).resolves.toBeUndefined();
		const path = req.mock.calls[0][1];
		expect(path.startsWith('/shelter_sh001/_all_docs?')).toBe(true);
		expect(decodeURIComponent(path)).toContain('startkey="evacuee:seed-st:"');
		expect(path).toContain('limit=1');
	});

	it('passes when the shelter DB does not exist yet', async () => {
		const req = vi.fn(async () => ({ status: 404, data: null }));
		await expect(
			assertNoLegacySeedEvacuees('shelter_sh009', prefix, 'pnpm unseed', req)
		).resolves.toBeUndefined();
	});

	it('stops with the unseed command when old seed evacuees are present', async () => {
		const req = vi.fn(async () => ({
			status: 200,
			data: { rows: [{ id: 'evacuee:seed-st:sh001:0000' }] }
		}));
		await expect(
			assertNoLegacySeedEvacuees('shelter_sh001', prefix, 'pnpm unseed --confirm', req)
		).rejects.toThrow(/old seed ids.*pnpm unseed --confirm/);
	});

	it('fails loudly instead of seeding when CouchDB cannot be read', async () => {
		const req = vi.fn(async () => ({ status: 500, data: null }));
		await expect(
			assertNoLegacySeedEvacuees('shelter_sh001', prefix, 'pnpm unseed', req)
		).rejects.toThrow(/HTTP 500/);
	});
});
