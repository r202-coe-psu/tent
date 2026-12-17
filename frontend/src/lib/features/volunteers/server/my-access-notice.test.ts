import { describe, expect, it } from 'vitest';
import { readMyAccessNotice } from './my-access-notice';
import type { GrantEnding } from './volunteer-access-grant';

const shelters = async () => [
	{ code: 'SH001', name: 'ศูนย์หนึ่ง' },
	{ code: 'SH002', name: 'ศูนย์สอง' }
];

function endingsBy(table: Record<string, GrantEnding | Error | undefined>) {
	return async (code: string, names: readonly string[]) => {
		const hit = table[code];
		if (hit instanceof Error) throw hit;
		return new Map(hit ? [[names[0], hit]] : []);
	};
}

const ending = (at: string, reason: GrantEnding['reason'] = 'expired'): GrantEnding => ({
	role: 'kitchen_staff',
	reason,
	at,
	by: 'worker'
});

describe('readMyAccessNotice (#1077)', () => {
	it('says none for an account whose grant never ended (never given one, or self-signup)', async () => {
		expect(await readMyAccessNotice('vol', { shelters, endings: endingsBy({}) })).toEqual({
			kind: 'none'
		});
	});

	it('names the newest ending across shelters', async () => {
		const notice = await readMyAccessNotice('vol', {
			shelters,
			endings: endingsBy({
				SH001: ending('2026-11-01T00:00:00.000Z'),
				SH002: ending('2026-11-20T00:00:00.000Z', 'revoked')
			})
		});
		expect(notice).toEqual({
			kind: 'ended',
			shelter_code: 'SH002',
			shelter_name: 'ศูนย์สอง',
			role: 'kitchen_staff',
			reason: 'revoked',
			ended_at: '2026-11-20T00:00:00.000Z'
		});
	});

	it('does not let one unreadable shelter hide an ending in another', async () => {
		const notice = await readMyAccessNotice('vol', {
			shelters,
			endings: endingsBy({ SH001: new Error('down'), SH002: ending('2026-11-20T00:00:00.000Z') })
		});
		expect(notice).toMatchObject({ kind: 'ended', shelter_code: 'SH002', reason: 'expired' });
	});

	it('says none when the audits of every shelter cannot be read (draft CR A3-4)', async () => {
		const down = new Error('down');
		expect(
			await readMyAccessNotice('vol', {
				shelters,
				endings: endingsBy({ SH001: down, SH002: down })
			})
		).toEqual({ kind: 'none' });
	});
});
