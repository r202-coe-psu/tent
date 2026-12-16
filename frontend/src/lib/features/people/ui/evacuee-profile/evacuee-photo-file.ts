/** Profile photo types the canvas compressor can decode (no SVG). */
export const PROFILE_PHOTO_TYPES = [
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/heic',
	'image/heif'
] as const;

/** Larger files risk running a shared tablet out of memory while decoding into a canvas. */
export const PROFILE_PHOTO_MAX_BYTES = 10 * 1024 * 1024;

/** Fallback when the browser reports no MIME type (common for HEIC/HEIF outside Safari). */
const PROFILE_PHOTO_EXT = /\.(jpe?g|png|webp|heic|heif)$/i;

/** Why a picked file cannot become a profile photo, or `null` when it can. */
export function profilePhotoProblem(
	file: Pick<File, 'type' | 'size'> & { name?: string }
): 'type' | 'size' | null {
	const mime = file.type.toLowerCase();
	const typeOk = mime
		? (PROFILE_PHOTO_TYPES as readonly string[]).includes(mime)
		: PROFILE_PHOTO_EXT.test(file.name ?? '');
	if (!typeOk) return 'type';
	if (file.size > PROFILE_PHOTO_MAX_BYTES) return 'size';
	return null;
}
