import { describe, expect, it, vi } from 'vitest';
import { replaceProfilePhoto } from './evacuee-profile-photo';

const image = { _id: 'image:1', _rev: '1-a' };

describe('replaceProfilePhoto', () => {
	it('uploads, points the profile at the new image and keeps it', async () => {
		const patch = vi.fn(async () => {});
		const discard = vi.fn(async () => {});

		await replaceProfilePhoto({ upload: async () => image, patch, discard });

		expect(patch).toHaveBeenCalledWith('image:1');
		expect(discard).not.toHaveBeenCalled();
	});

	it('deletes the orphan image and rethrows when the profile patch fails', async () => {
		const failure = new Error('409');
		const discard = vi.fn(async () => {});

		await expect(
			replaceProfilePhoto({
				upload: async () => image,
				patch: async () => {
					throw failure;
				},
				discard
			})
		).rejects.toBe(failure);
		expect(discard).toHaveBeenCalledWith(image);
	});

	it('still surfaces the patch error when the cleanup itself fails', async () => {
		const failure = new Error('patch failed');

		await expect(
			replaceProfilePhoto({
				upload: async () => image,
				patch: async () => {
					throw failure;
				},
				discard: async () => {
					throw new Error('cleanup failed');
				}
			})
		).rejects.toBe(failure);
	});

	it('does not patch when the upload fails', async () => {
		const patch = vi.fn(async () => {});

		await expect(
			replaceProfilePhoto({
				upload: async () => {
					throw new Error('upload failed');
				},
				patch,
				discard: async () => {}
			})
		).rejects.toThrow('upload failed');
		expect(patch).not.toHaveBeenCalled();
	});
});
