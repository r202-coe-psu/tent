import { describe, expect, it } from 'vitest';
import { isRedirect } from '@sveltejs/kit';
import { load as listLoad } from './+page';
import { load as batchLoad } from './[id]/+page';
import { load as newLoad } from './new/+page';

/** Run a `load` and return the redirect it throws, or `null` when it does not redirect. */
async function redirectOf(
	run: () => unknown
): Promise<{ status: number; location: string } | null> {
	try {
		await run();
		return null;
	} catch (e) {
		if (isRedirect(e)) return { status: e.status, location: e.location };
		throw e;
	}
}

type BatchEvent = Parameters<typeof batchLoad>[0];

// CR-274 FR-6 / AC-4: the OneData M5 routes are redirects only.
describe('legacy OneData M5 routes redirect into the referral pages (CR-274 FR-6)', () => {
	it('the M5 list goes to the hospital referrals on the m5 channel (D-11)', async () => {
		expect(await redirectOf(() => listLoad())).toEqual({
			status: 308,
			location: '/back-office/referrals?referral_type=medical-emergency&dispatch_mode=m5'
		});
	});

	it('the M5 create form goes to the hospital task with the m5 channel', async () => {
		expect(await redirectOf(() => newLoad())).toEqual({
			status: 308,
			location: '/back-office/referrals/new?task=hospital&dispatch_mode=m5'
		});
	});

	it('the M5 batch page goes to the one batch URL with the same id, encoded (FR-5, D-3)', async () => {
		expect(
			await redirectOf(() =>
				batchLoad({ params: { id: 'referral:01ABC' } } as unknown as BatchEvent)
			)
		).toEqual({
			status: 308,
			location: '/back-office/referrals/referral%3A01ABC/batch'
		});
	});
});
