// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';

const opened = vi.hoisted(() => vi.fn());
vi.mock('$lib/features/people', () => ({
	HouseholdProfileView: (_anchor: unknown, props: { householdId: string }) => {
		opened(props.householdId);
	}
}));

import Page from './+page.svelte';

let instance: ReturnType<typeof mount> | null = null;

afterEach(() => {
	if (instance) void unmount(instance);
	instance = null;
});

it('starts over when the address moves to another family, so no open window carries across', () => {
	const route = new SvelteMap([['id', 'household:a']]);
	const props = {
		get data() {
			return { id: route.get('id')! };
		},
		params: { id: 'a' }
	};
	instance = mount(Page, { target: document.body, props: props as never });
	flushSync();
	route.set('id', 'household:b');
	flushSync();
	expect(opened.mock.calls).toEqual([['household:a'], ['household:b']]);
});
