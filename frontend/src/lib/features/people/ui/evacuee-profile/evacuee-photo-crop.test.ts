import { describe, expect, it } from 'vitest';
import { clampCropView, initialCropView, maxCropZoom, toCropRect } from './evacuee-photo-crop';

const landscape = { width: 4000, height: 3000 };

describe('evacuee photo crop', () => {
	it('starts on the largest centred square', () => {
		expect(toCropRect(landscape, initialCropView(landscape))).toEqual({
			x: 500,
			y: 0,
			size: 3000
		});
	});

	it('zooms around the chosen centre', () => {
		expect(toCropRect(landscape, { zoom: 2, cx: 1000, cy: 1200 })).toEqual({
			x: 250,
			y: 450,
			size: 1500
		});
	});

	it('keeps the frame inside the image', () => {
		expect(clampCropView(landscape, { zoom: 2, cx: -50, cy: 9999 })).toEqual({
			zoom: 2,
			cx: 750,
			cy: 2250
		});
	});

	it('never zooms in past the 200px thumbnail', () => {
		expect(maxCropZoom(landscape)).toBe(4);
		expect(maxCropZoom({ width: 500, height: 400 })).toBe(2);
		expect(maxCropZoom({ width: 150, height: 120 })).toBe(1);
	});

	it('stays within bounds for odd sizes', () => {
		const image = { width: 1001, height: 777 };
		const rect = toCropRect(image, { zoom: 1.7, cx: 1001, cy: 777 });
		expect(rect.x + rect.size).toBeLessThanOrEqual(image.width);
		expect(rect.y + rect.size).toBeLessThanOrEqual(image.height);
	});
});
