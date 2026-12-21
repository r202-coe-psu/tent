// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import RegistrationWizardRowBadge from './registration-wizard-row-badge.svelte';
import { forgetPhotoPreview, recallPhotoPreview } from './registration-photo-preview';

const thumbnail = vi.hoisted(() => ({
	count: 0,
	pending: [] as (() => void)[],
	deferred: false
}));

vi.mock('$lib/features/images', () => ({
	imageRepository: () => ({
		getThumbnailUrl: vi.fn(() => {
			thumbnail.count += 1;
			const url = `blob:thumb-${thumbnail.count}`;
			if (!thumbnail.deferred) return Promise.resolve(url);
			return new Promise<string>((resolve) => thumbnail.pending.push(() => resolve(url)));
		})
	})
}));

const PHOTO_ID = 'image:member-1';
let instance: ReturnType<typeof mount> | null = null;
let revoke: ReturnType<typeof vi.spyOn<typeof URL, 'revokeObjectURL'>>;

beforeEach(() => {
	thumbnail.count = 0;
	thumbnail.pending = [];
	thumbnail.deferred = false;
	revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	forgetPhotoPreview(PHOTO_ID);
	document.body.innerHTML = '';
	vi.restoreAllMocks();
});

function renderBadge() {
	instance = mount(RegistrationWizardRowBadge, {
		target: document.body,
		props: { number: 1, photoId: PHOTO_ID, mode: 'onsite-couch' }
	});
	flushSync();
}

async function settle() {
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 0));
	flushSync();
}

const thumbSrc = () =>
	document.querySelector<HTMLImageElement>('[data-testid="wizard-row-thumb"]')?.getAttribute('src');

describe('RegistrationWizardRowBadge — photo preview', () => {
	it('reuses one cached thumbnail URL across remounts', async () => {
		renderBadge();
		await settle();
		expect(thumbSrc()).toBe('blob:thumb-1');
		expect(recallPhotoPreview(PHOTO_ID)).toBe('blob:thumb-1');

		unmount(instance!);
		renderBadge();
		await settle();

		expect(thumbSrc()).toBe('blob:thumb-1');
		expect(thumbnail.count).toBe(1);
		expect(revoke).not.toHaveBeenCalled();
	});

	it('revokes a thumbnail URL that resolves after the badge is gone', async () => {
		thumbnail.deferred = true;
		renderBadge();
		await tick();
		unmount(instance!);
		instance = null;

		thumbnail.pending.forEach((resolve) => resolve());
		await settle();

		expect(revoke).toHaveBeenCalledWith('blob:thumb-1');
		expect(recallPhotoPreview(PHOTO_ID)).toBeNull();
	});
});
