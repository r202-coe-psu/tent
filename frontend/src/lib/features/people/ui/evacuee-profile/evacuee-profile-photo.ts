/**
 * Store a new profile photo and point the profile at it. If the profile patch fails after the image
 * doc was written, the new image is deleted (best effort) so it is not left orphaned; the patch
 * error is what the caller sees.
 */
export async function replaceProfilePhoto<Image extends { _id: string }>(deps: {
	upload: () => Promise<Image>;
	patch: (photoId: string) => Promise<unknown>;
	discard: (image: Image) => Promise<unknown>;
}): Promise<void> {
	const image = await deps.upload();
	try {
		await deps.patch(image._id);
	} catch (err) {
		await deps.discard(image).catch(() => {});
		throw err;
	}
}
