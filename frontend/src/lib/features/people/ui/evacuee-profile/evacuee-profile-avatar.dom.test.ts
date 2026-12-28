// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import Harness from './__fixtures__/evacuee-avatar-harness.svelte';

const urls: Record<string, string> = { a: 'blob:photo-a', b: 'blob:photo-b' };
vi.mock('$lib/features/images', () => ({
	imageRepository: () => ({ getThumbnailUrl: async (id: string) => urls[id] ?? null })
}));

let instance: ReturnType<typeof mount> | null = null;

async function settle() {
	await tick();
	flushSync();
	await tick();
	flushSync();
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.restoreAllMocks();
});

describe('EvacueeProfileAvatar', () => {
	it('never leaves the <img> on an object URL that was already revoked when the photo changes', async () => {
		const revoked: { url: string; shown: string | null }[] = [];
		vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
			revoked.push({ url, shown: document.body.querySelector('img')?.getAttribute('src') ?? null });
		});
		const harness = mount(Harness, { target: document.body, props: { initial: 'a' } });
		instance = harness;
		await settle();
		expect(document.body.querySelector('img')?.getAttribute('src')).toBe('blob:photo-a');

		harness.setPhoto('b');
		await settle();

		expect(revoked).toHaveLength(1);
		expect(revoked[0]!.url).toBe('blob:photo-a');
		expect(revoked[0]!.shown).not.toBe('blob:photo-a');
		expect(document.body.querySelector('img')?.getAttribute('src')).toBe('blob:photo-b');
	});
});
