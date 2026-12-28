// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee, Household } from '../../domain/people';
import EvacueeProfileHeader from './evacuee-profile-header.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/features/images', () => ({
	imageRepository: () => ({ getThumbnailUrl: async () => null })
}));

const evacuee = {
	_id: 'evacuee:test-123',
	first_name: 'Anna',
	last_name: 'Schmidt',
	gender: 'female',
	age: 40,
	phone: '089-111-2233',
	photo: null,
	current_stay: { status: 'active', zone: 'A', since: '2026-09-02T10:00:00.000Z' },
	household_id: 'household:hh1'
} as unknown as Evacuee;

const household = { _id: 'household:hh1', label: 'HH-0142', head_evacuee_id: null } as Household;
const statusInfo = { label: 'Checked in', shortLabel: 'Checked in', colorClass: '', dotClass: '' };

let instance: ReturnType<typeof mount> | null = null;

async function renderHeader(
	overrides: Partial<{
		household: Household | null;
		readonly: boolean;
		evacuee: Evacuee;
		fullProfileHref: string | null;
	}> = {}
) {
	langState.current = 'en';
	const handlers = { onOpenPhoto: vi.fn(), onOpenQr: vi.fn(), onOpenActions: vi.fn() };
	instance = mount(EvacueeProfileHeader, {
		target: document.body,
		props: {
			evacuee,
			household,
			statusInfo,
			zoneText: 'Zone A',
			readonly: false,
			fullProfileHref: '/back-office/evacuee-management/edit/evacuee/e1',
			...overrides,
			...handlers
		}
	});
	flushSync();
	await tick();
	return handlers;
}

const button = (name: string) =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
		(b) => b.textContent?.includes(name) || b.getAttribute('aria-label') === name
	);

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	langState.current = 'th';
});

describe('EvacueeProfileHeader', () => {
	it('shows name, status, household role and the meta row', async () => {
		await renderHeader();
		const text = document.body.textContent ?? '';

		expect(document.body.querySelector('h1')?.textContent).toContain('Anna');
		expect(text).toContain('Checked in');
		expect(text).toContain('Household member');
		expect(text).toContain('089-111-2233');
		expect(text).toContain('Zone A');
		expect(text).toContain('HH-0142');
	});

	it('labels the household head as head of household', async () => {
		await renderHeader({ household: { ...household, head_evacuee_id: evacuee._id } as Household });

		expect(document.body.textContent).toContain('Head of household');
	});

	it('opens the QR, actions and photo handlers from their buttons', async () => {
		const { onOpenPhoto, onOpenQr, onOpenActions } = await renderHeader();

		button('Evacuee QR')!.click();
		button('Actions')!.click();
		button('Edit profile photo')!.click();

		expect(onOpenQr).toHaveBeenCalledOnce();
		expect(onOpenActions).toHaveBeenCalledOnce();
		expect(onOpenPhoto).toHaveBeenCalledOnce();
	});

	it('read-only hides QR, actions and photo editing', async () => {
		await renderHeader({ readonly: true });

		expect(button('Evacuee QR')).toBeUndefined();
		expect(button('Actions')).toBeUndefined();
		expect(button('Edit profile photo')).toBeUndefined();
		expect(button('View full record')).toBeDefined();
	});

	it('read-only hides the full-record button when already on the full record', async () => {
		await renderHeader({ readonly: true, fullProfileHref: null });

		expect(button('View full record')).toBeUndefined();
	});
});
