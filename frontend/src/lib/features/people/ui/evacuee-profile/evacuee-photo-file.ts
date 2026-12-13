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

/** Why a picked file cannot become a profile photo, or `null` when it can. */
export function profilePhotoProblem(file: Pick<File, 'type' | 'size'>): 'type' | 'size' | null {
	if (!(PROFILE_PHOTO_TYPES as readonly string[]).includes(file.type.toLowerCase())) return 'type';
	if (file.size > PROFILE_PHOTO_MAX_BYTES) return 'size';
	return null;
}
