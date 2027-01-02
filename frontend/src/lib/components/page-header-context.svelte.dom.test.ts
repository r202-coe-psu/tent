// @vitest-environment happy-dom
import { flushSync } from 'svelte';
import { expect, it } from 'vitest';
import { PageHeaderState } from './page-header-context.svelte';

it('keeps a claim made in the same update as the previous page releases', () => {
	const header = new PageHeaderState();
	let oldPageShown = $state(true);
	const stop = $effect.root(() => {
		$effect(() => {
			if (oldPageShown) return header.claimTitle();
		});
	});
	flushSync();

	const releaseNewPage = header.claimTitle();
	oldPageShown = false;
	flushSync();
	expect(header.titleClaimed).toBe(true);

	releaseNewPage();
	expect(header.titleClaimed).toBe(false);
	stop();
});
