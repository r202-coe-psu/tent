// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import EvacuePhotoModal from './evacuee-photo-modal.svelte';

vi.mock('$lib/features/images', () => ({
	imageRepository: () => ({ getThumbnailUrl: async () => null })
}));

let instance: ReturnType<typeof mount> | null = null;

function chooseFile() {
	const file = new File(['x'], 'me.jpg', { type: 'image/jpeg' });
	const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
	Object.defineProperty(input, 'files', { value: [file], configurable: true });
	input.dispatchEvent(new Event('change', { bubbles: true }));
	flushSync();
	return file;
}

/** happy-dom decodes no images: report the size the browser would. */
function decodeAs(width: number, height: number) {
	const img = document.body.querySelector<HTMLImageElement>('img[src^="blob:"]')!;
	Object.defineProperty(img, 'naturalWidth', { value: width });
	Object.defineProperty(img, 'naturalHeight', { value: height });
	img.dispatchEvent(new Event('load'));
	flushSync();
}

async function renderModal(hasPhoto: boolean) {
	const photoId = hasPhoto ? 'image:1' : null;
	langState.current = 'en';
	const handlers = {
		onClose: vi.fn(),
		onPick: vi.fn(async () => true),
		onRemove: vi.fn(async () => true)
	};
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

	it('crops the chosen file before reporting it, then returns to the photo', async () => {
		const { onPick, onClose } = await renderModal(false);
		const file = chooseFile();
		expect(onPick).not.toHaveBeenCalled();
		expect(byText('Use this photo')?.disabled).toBe(true);

		decodeAs(4000, 3000);
		byText('Use this photo')!.click();

		expect(onPick).toHaveBeenCalledExactlyOnceWith(file, { x: 500, y: 0, size: 3000 });
		await vi.waitFor(() => expect(byText('Upload from device')).toBeDefined());
		expect(onClose).not.toHaveBeenCalled();
	});

	it('moves the crop with the arrow keys and by dragging', async () => {
		// happy-dom has no layout: a 300px frame over a 3000px crop is 10 source pixels per pixel.
		const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
		try {
			const { onPick } = await renderModal(false);
			const file = chooseFile();
			decodeAs(4000, 3000);
			const frame = document.body.querySelector<HTMLButtonElement>('button.touch-none')!;
			frame.setPointerCapture = () => {};
			const pointer = (type: string, clientX: number, init: PointerEventInit = {}) => {
				frame.dispatchEvent(
					new PointerEvent(type, { clientX, clientY: 0, isPrimary: true, bubbles: true, ...init })
				);
				flushSync();
			};

			frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
			flushSync();
			// A right click is not a drag.
			pointer('pointerdown', 100, { button: 2 });
			pointer('pointermove', 0);
			pointer('pointerdown', 100);
			pointer('pointermove', 90);
			// A second finger lifting leaves the first one dragging.
			pointer('pointerup', 0, { isPrimary: false });
			pointer('pointermove', 80);
			// The system took the gesture away: no pointerup follows.
			pointer('lostpointercapture', 80);
			pointer('pointermove', 0);
			byText('Use this photo')!.click();

			// Starts at x 500; the key moves it 100 and the drag 200.
			expect(onPick).toHaveBeenCalledExactlyOnceWith(file, { x: 800, y: 0, size: 3000 });
		} finally {
			width.mockRestore();
		}
	});

	it('returns to the photo when the file decodes to an empty image', async () => {
		await renderModal(false);
		chooseFile();
		decodeAs(0, 0);

		expect(byText('Upload from device')).toBeDefined();
	});

	it('keeps the crop on screen when saving fails, so it can be retried', async () => {
		const { onPick } = await renderModal(false);
		onPick.mockResolvedValue(false);
		chooseFile();
		decodeAs(800, 800);

		byText('Use this photo')!.click();
		await tick();
		flushSync();

		expect(byText('Use this photo')).toBeDefined();
	});

	it('goes back without saving', async () => {
		const { onPick } = await renderModal(false);
		chooseFile();
		byText('Back')!.click();
		flushSync();

		expect(onPick).not.toHaveBeenCalled();
		expect(byText('Upload from device')).toBeDefined();
	});

	it('returns to the photo when the browser cannot open the file', async () => {
		await renderModal(false);
		chooseFile();
		document.body.querySelector('img[src^="blob:"]')!.dispatchEvent(new Event('error'));
		flushSync();

		expect(byText('Upload from device')).toBeDefined();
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
				onPick: vi.fn(async () => true),
				onRemove: vi.fn(async () => true)
			}
		});
		flushSync();
		await tick();

		expect(document.body.querySelector('[role="status"]')?.textContent).toContain('Saving photo');
		expect(byText('Upload from device')?.disabled).toBe(true);
		expect(byText('Remove photo')?.disabled).toBe(true);
	});
});
