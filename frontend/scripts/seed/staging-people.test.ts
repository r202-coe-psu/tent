import { describe, expect, it, vi } from 'vitest';
import { ulid } from '$lib/db/ulid';
import { seedEvacueeId } from './seed-ulid';
import { alreadySeeded, STAGING_UNSEED_HINT } from './staging-people';

/** One shelter DB holding `ids`, answering `_all_docs` key-range reads like CouchDB (inclusive). */
function fakeDb(ids: string[]) {
	return vi.fn(async (_method: 'GET', path: string) => {
		const q = new URLSearchParams(path.split('?')[1]);
		const start = JSON.parse(q.get('startkey') ?? '""') as string;
		const end = JSON.parse(q.get('endkey') ?? '""') as string;
		const rows = ids.filter((id) => id >= start && id <= end).map((id) => ({ id }));
		return { status: 200, data: { rows } };
	});
}

describe('alreadySeeded (#1678)', () => {
	it('is true once a staging seed evacuee exists in the shelter DB', async () => {
		const req = fakeDb([seedEvacueeId('staging', 'SH001', 0), 'shelter:sh001']);
		await expect(alreadySeeded('shelter_sh001', req)).resolves.toBe(true);
	});

	it('ignores people registered through the app and the bulk volume', async () => {
		const req = fakeDb([`evacuee:${ulid()}`, seedEvacueeId('bulk', 'SH001', 0)]);
		await expect(alreadySeeded('shelter_sh001', req)).resolves.toBe(false);
	});

	it('does not count pre-#1678 prefixed evacuees as the new staging volume', async () => {
		const req = fakeDb(['evacuee:seed-st:sh001:0000']);
		await expect(alreadySeeded('shelter_sh001', req)).resolves.toBe(false);
	});

	it('is false when the shelter DB cannot be read', async () => {
		const req = vi.fn(async () => ({ status: 404, data: null }));
		await expect(alreadySeeded('shelter_sh009', req)).resolves.toBe(false);
	});
});

describe('STAGING_UNSEED_HINT', () => {
	it('names both the pnpm and the docker way to clear an old volume', () => {
		expect(STAGING_UNSEED_HINT).toContain('pnpm unseed --confirm');
		expect(STAGING_UNSEED_HINT).toContain('docker compose');
	});
});
