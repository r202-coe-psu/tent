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

// CR-274 §1, FR-1, FR-13, FR-15, AC-1, AC-2: the step lives in the URL; the load steers it.
describe('/back-office/referrals/new load (CR-274 §1)', () => {
	beforeEach(() => {
		auth.user = null;
	});

	it('shows SM the two task cards', async () => {
		expect(await open('', SM)).toEqual({
			data: { step: { kind: 'task', tasks: ['hospital', 'transfer'] }, multiTask: true }
		});
	});

	it.each([
		['?task=hospital', { kind: 'channel' }],
		['?task=hospital&dispatch_mode=m5', { kind: 'form', task: 'hospital', channel: 'm5' }],
		[
			'?task=hospital&dispatch_mode=tracking',
			{ kind: 'form', task: 'hospital', channel: 'tracking' }
		],
		['?task=transfer', { kind: 'form', task: 'transfer' }]
	])('keeps SM on the step %s asks for (refresh stays put)', async (search, step) => {
		expect(await open(search, SM)).toEqual({ data: { step, multiTask: true } });
	});

	it.each([
		'?task=resource',
		'?task=hospital&dispatch_mode=phone',
		'?task=transfer&dispatch_mode=m5'
	])('sends SM back to the task step for %s', async (search) => {
		expect(await open(search, SM)).toEqual({
			redirect: { status: 307, location: '/back-office/referrals/new' }
		});
	});

	it('skips medical_staff past the single card and refuses transfer (FR-13, AC-2)', async () => {
		const hospital = {
			redirect: { status: 307, location: '/back-office/referrals/new?task=hospital' }
		};
		expect(await open('', MEDICAL)).toEqual(hospital);
		expect(await open('?task=transfer', MEDICAL)).toEqual(hospital);
		expect(await open('?task=hospital', MEDICAL)).toEqual({
			data: { step: { kind: 'channel' }, multiTask: false }
		});
	});
});
