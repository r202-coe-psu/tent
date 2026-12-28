import type { CropRect } from '$lib/utils/image-compress';

/** Thumbnail edge (CR-054): a smaller crop would have to be enlarged to fill it. */
const MIN_CROP_PX = 200;
const MAX_ZOOM = 4;

export interface ImageSize {
	width: number;
	height: number;
}

/** What the square frame shows: `zoom` 1 fits the short edge; the centre is in natural pixels. */
export interface CropView {
	zoom: number;
	cx: number;
	cy: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const shortEdge = ({ width, height }: ImageSize) => Math.min(width, height);

export const initialCropView = ({ width, height }: ImageSize): CropView => ({
	zoom: 1,
	cx: width / 2,
	cy: height / 2
});

export const maxCropZoom = (image: ImageSize): number =>
	clamp(shortEdge(image) / MIN_CROP_PX, 1, MAX_ZOOM);

export const cropSize = (image: ImageSize, zoom: number): number => shortEdge(image) / zoom;

/** Keeps the zoom in range and the frame inside the image. */
export function clampCropView(image: ImageSize, view: CropView): CropView {
	const zoom = clamp(view.zoom, 1, maxCropZoom(image));
	const half = cropSize(image, zoom) / 2;
	return {
		zoom,
		cx: clamp(view.cx, half, image.width - half),
		cy: clamp(view.cy, half, image.height - half)
	};
}

/** The view as whole source pixels, never reaching past the image edge. */
export function toCropRect(image: ImageSize, view: CropView): CropRect {
	const { zoom, cx, cy } = clampCropView(image, view);
	const exact = cropSize(image, zoom);
	const size = Math.floor(exact);
	return {
		x: clamp(Math.round(cx - exact / 2), 0, image.width - size),
		y: clamp(Math.round(cy - exact / 2), 0, image.height - size),
		size
	};
}
