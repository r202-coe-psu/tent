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
	it('offers camera, upload and remove when a photo exists', async () => {
		await renderModal(true);

		expect(byText('Take a new photo')).toBeDefined();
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

	it('reports a photo taken with the camera input', async () => {
		const { onPick } = await renderModal(false);
		const file = new File(['x'], 'cam.jpg', { type: 'image/jpeg' });
		const input = document.body.querySelector<HTMLInputElement>('input[type="file"][capture]')!;
		Object.defineProperty(input, 'files', { value: [file] });

		input.dispatchEvent(new Event('change', { bubbles: true }));

		expect(onPick).toHaveBeenCalledWith(file);
	});

	it('reports remove', async () => {
		const { onRemove } = await renderModal(true);

		byText('Remove photo')!.click();

		expect(onRemove).toHaveBeenCalledOnce();
	});
});
