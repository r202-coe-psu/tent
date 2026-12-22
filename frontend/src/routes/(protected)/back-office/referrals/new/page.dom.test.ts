// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { goto } from '$app/navigation';
import { pageEnv } from './__fixtures__/page-env.svelte';
import type { ReferralCreateOption, ReferralCreateStep } from '$lib/features/referrals';

vi.mock('$app/navigation', () => ({
	goto: vi.fn(() => Promise.resolve()),
	afterNavigate: vi.fn()
}));
vi.mock('$app/state', async () => {
	const { pageEnv } = await import('./__fixtures__/page-env.svelte');
	return {
		page: { url: new URL('http://localhost/back-office/referrals/new') },
		navigating: {
			get to() {
				return pageEnv.navigatingTo;
			}
		}
	};
});
vi.mock('$lib/features/referrals', async (importActual) => {
	const actual = await importActual<typeof import('$lib/features/referrals')>();
	const Stub = (await import('./__fixtures__/component-stub.svelte')).default;
	const { pageEnv } = await import('./__fixtures__/page-env.svelte');
	return {
		...actual,
		ReferralTypePicker: Stub,
		M5ReferralCreate: Stub,
		ReferralCreateForm: Stub,
		ReferralBatchCards: Stub,
		useIntegrationStatus: () => ({
			get data() {
				return pageEnv.m5State ? { m5: { state: pageEnv.m5State } } : undefined;
			},
			get isError() {
				return pageEnv.statusFailed;
			}
		})
	};
});

const Page = (await import('./+page.svelte')).default;

const pick = (selected: ReferralCreateOption | null): ReferralCreateStep => ({
	kind: 'pick',
	options: ['m5', 'tracking', 'transfer'],
	selected
});

let instance: ReturnType<typeof mount> | null = null;

async function render(step: ReferralCreateStep) {
	pageEnv.step = step;
	const data = {
		get step() {
			return pageEnv.step;
		}
	};
	instance = mount(Page, { target: document.body, props: { data, params: {} } as never });
	await settle();
}

const testId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

async function settle() {
	await tick();
	flushSync();
}

beforeEach(() => {
	pageEnv.navigatingTo = null;
	pageEnv.m5State = undefined;
	pageEnv.statusFailed = false;
});

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

describe('/back-office/referrals/new — default card (CR-274 D-8, AC-8a)', () => {
	it('waits for the M5 status before opening any card', async () => {
		await render(pick(null));
		expect(goto).not.toHaveBeenCalled();
	});

	it('opens the M5 card when the gate is ready, replacing the history entry', async () => {
		await render(pick(null));
		pageEnv.m5State = 'ready';
		await settle();

		expect(goto).toHaveBeenCalledOnce();
		expect(goto).toHaveBeenCalledWith('/back-office/referrals/new?task=hospital&dispatch_mode=m5', {
			replaceState: true,
			noScroll: true
		});
	});

	it('opens the tracking card when M5 is down', async () => {
		await render(pick(null));
		pageEnv.m5State = 'central_unreachable';
		await settle();

		expect(goto).toHaveBeenCalledWith(
			'/back-office/referrals/new?task=hospital&dispatch_mode=tracking',
			expect.anything()
		);
	});

	it('opens the tracking card when the status check itself fails', async () => {
		await render(pick(null));
		pageEnv.statusFailed = true;
		await settle();

		expect(goto).toHaveBeenCalledWith(
			'/back-office/referrals/new?task=hospital&dispatch_mode=tracking',
			expect.anything()
		);
	});

	it('does not override a navigation already under way (a card the user clicked)', async () => {
		await render(pick(null));
		pageEnv.navigatingTo = {
			url: new URL('http://localhost/back-office/referrals/new?task=transfer')
		};
		pageEnv.m5State = 'ready';
		await settle();

		expect(goto).not.toHaveBeenCalled();
	});

	it('opens the default only once', async () => {
		await render(pick(null));
		pageEnv.m5State = 'central_unreachable';
		await settle();
		pageEnv.m5State = 'ready';
		await settle();

		expect(goto).toHaveBeenCalledOnce();
	});

	it('opens the default again when the same mount comes back to a bare /new', async () => {
		await render(pick(null));
		pageEnv.m5State = 'ready';
		await settle();
		// The goto landed: the reused page instance now shows the M5 card.
		pageEnv.step = pick('m5');
		await settle();
		// A link or redirect back to /new with nothing picked.
		pageEnv.step = pick(null);
		await settle();

		expect(goto).toHaveBeenCalledTimes(2);
		expect(goto).toHaveBeenLastCalledWith(
			'/back-office/referrals/new?task=hospital&dispatch_mode=m5',
			expect.anything()
		);
	});

	it('leaves a card picked in the URL alone', async () => {
		await render(pick('transfer'));
		pageEnv.m5State = 'ready';
		await settle();

		expect(goto).not.toHaveBeenCalled();
		expect(testId('form-capacity')).not.toBeNull();
		expect(testId('picker')?.dataset.selected).toBe('transfer');
	});
});

describe('/back-office/referrals/new — a create where nothing was created', () => {
	it('shows the failures above the card that made them', async () => {
		await render(pick('tracking'));
		(testId('form-medical-emergency')?.querySelector('button') as HTMLButtonElement).click();
		await settle();

		expect(testId('batch-cards')?.dataset.failed).toBe('form-medical-emergency-ev');
		expect(goto).not.toHaveBeenCalled();
	});

	it('hides them once the user moves to another card', async () => {
		await render(pick('tracking'));
		(testId('form-medical-emergency')?.querySelector('button') as HTMLButtonElement).click();
		await settle();

		pageEnv.step = pick('transfer');
		await settle();

		expect(testId('batch-cards')).toBeNull();
		expect(testId('form-capacity')).not.toBeNull();
	});
});
