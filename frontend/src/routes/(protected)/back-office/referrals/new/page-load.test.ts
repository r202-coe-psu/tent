import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isRedirect } from '@sveltejs/kit';

const auth = vi.hoisted(() => ({ user: null as { roles: string[] } | null }));
vi.mock('$lib/stores/auth.svelte', () => ({ authStore: auth }));
vi.mock('$lib/db/shelter', () => ({ getShelterCode: () => 'SH001' }));

import { load } from './+page';

const SM = ['shelter:SH001', 'SH001:shelter_manager'];
const MEDICAL = ['shelter:SH001', 'SH001:medical_staff'];

type Outcome =
	{ redirect: { status: number; location: string } } | { data: Awaited<ReturnType<typeof load>> };

async function open(search: string, roles: string[]): Promise<Outcome> {
	auth.user = { roles };
	const parent = vi.fn(async () => ({}));
	try {
		const data = await load({
			parent,
			url: new URL(`http://localhost/back-office/referrals/new${search}`)
		} as unknown as Parameters<typeof load>[0]);
		expect(parent).toHaveBeenCalled();
		return { data };
	} catch (e) {
		if (isRedirect(e)) return { redirect: { status: e.status, location: e.location } };
		throw e;
	}
}

// CR-274 §1, FR-1, FR-13, FR-15, AC-1, AC-2: the picked card lives in the URL; the load steers it.
describe('/back-office/referrals/new load (CR-274 §1)', () => {
	beforeEach(() => {
		auth.user = null;
	});

	const ALL = ['m5', 'tracking', 'transfer'];

	it('shows SM the three cards, M5 first, with nothing picked', async () => {
		expect(await open('', SM)).toEqual({
			data: { step: { kind: 'pick', options: ALL, selected: null } }
		});
	});

	it.each([
		['?task=hospital&dispatch_mode=m5', 'm5'],
		['?task=hospital&dispatch_mode=tracking', 'tracking'],
		['?task=transfer', 'transfer']
	])('keeps SM on the card %s picks (refresh stays put)', async (search, selected) => {
		expect(await open(search, SM)).toEqual({
			data: { step: { kind: 'pick', options: ALL, selected } }
		});
	});

	it('opens M5 for an old ?task=hospital link', async () => {
		expect(await open('?task=hospital', SM)).toEqual({
			redirect: {
				status: 307,
				location: '/back-office/referrals/new?task=hospital&dispatch_mode=m5'
			}
		});
	});

	it.each([
		'?task=resource',
		'?task=hospital&dispatch_mode=phone',
		'?task=transfer&dispatch_mode=m5'
	])('sends SM back to the bare page for %s', async (search) => {
		expect(await open(search, SM)).toEqual({
			redirect: { status: 307, location: '/back-office/referrals/new' }
		});
	});

	it('shows medical_staff only the hospital cards and refuses transfer (FR-13, AC-2)', async () => {
		expect(await open('', MEDICAL)).toEqual({
			data: { step: { kind: 'pick', options: ['m5', 'tracking'], selected: null } }
		});
		expect(await open('?task=transfer', MEDICAL)).toEqual({
			redirect: { status: 307, location: '/back-office/referrals/new' }
		});
	});
});
