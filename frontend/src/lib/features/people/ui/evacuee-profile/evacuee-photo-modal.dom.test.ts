// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import EvacuePhotoModal from './evacuee-photo-modal.svelte';

vi.mock('$lib/features/images', () => ({
	imageRepository: () => ({ getThumbnailUrl: async () => null })
}));

let instance: ReturnType<typeof mount> | null = null;

async function renderModal(hasPhoto: boolean) {
	const photoId = hasPhoto ? 'image:1' : null;
	langState.current = 'en';
	const handlers = { onClose: vi.fn(), onPick: vi.fn(), onRemove: vi.fn() };
	instance = mount(EvacuePhotoModal, {
		target: document.body,
		props: { show: true, name: 'Anna Schmidt', photoId, saving: false, ...handlers }
	});
	flushSync();
	await tick();
	return handlers;
}

const byText = (text: string) =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		b.textContent?.includes(text)
	);

afterEach(async () => {
	if (instance) unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
	langState.current = 'th';
});

describe('EvacuePhotoModal', () => {
	it('offers upload and remove when a photo exists', async () => {
		await renderModal(true);

		expect(byText('Take a new photo')).toBeUndefined();
		expect(byText('Upload from device')).toBeDefined();
		expect(byText('Remove photo')).toBeDefined();
	});

	it('hides remove when there is no photo', async () => {
		await renderModal(false);

		expect(byText('Remove photo')).toBeUndefined();
	});

	it('reports a file chosen from the device', async () => {
		const { onPick } = await renderModal(false);
		const file = new File(['x'], 'me.jpg', { type: 'image/jpeg' });
		const input = document.body.querySelector<HTMLInputElement>(
			'input[type="file"]:not([capture])'
		)!;
		Object.defineProperty(input, 'files', { value: [file] });

		input.dispatchEvent(new Event('change', { bubbles: true }));

		expect(onPick).toHaveBeenCalledWith(file);
	});

	it('offers a single upload button and no camera capture input', async () => {
		await renderModal(false);

		expect(document.body.querySelector('input[type="file"][capture]')).toBeNull();
		expect(document.body.querySelectorAll('input[type="file"]')).toHaveLength(1);
	});

	it('asks for confirmation before removing, then reports remove', async () => {
		const { onRemove } = await renderModal(true);

		byText('Remove photo')!.click();
		flushSync();

		expect(onRemove).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain('Remove this profile photo?');

		byText('Yes, remove it')!.click();

		expect(onRemove).toHaveBeenCalledOnce();
	});

	it('goes back to the normal actions when the removal is declined', async () => {
		const { onRemove } = await renderModal(true);

		byText('Remove photo')!.click();
		flushSync();
		byText('Keep it')!.click();
		flushSync();

		expect(onRemove).not.toHaveBeenCalled();
		expect(document.body.textContent).not.toContain('Remove this profile photo?');
		expect(byText('Upload from device')).toBeDefined();
	});

	it('shows a saving indicator and locks the actions while the photo is being saved', async () => {
		langState.current = 'en';
		instance = mount(EvacuePhotoModal, {
			target: document.body,
			props: {
				show: true,
				name: 'Anna Schmidt',
				photoId: 'image:1',
				saving: true,
				onClose: vi.fn(),
				onPick: vi.fn(),
				onRemove: vi.fn()
			}
		});
		flushSync();
		await tick();

		expect(document.body.querySelector('[role="status"]')?.textContent).toContain('Saving photo');
		expect(byText('Upload from device')?.disabled).toBe(true);
		expect(byText('Remove photo')?.disabled).toBe(true);
	});
});
