// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import FilterField from './filter-field.svelte';

let instance: ReturnType<typeof mount> | null = null;
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('FilterField (#1063)', () => {
	it('names the control by the label above it plus its own value', () => {
		const children = createRawSnippet<[{ id: string; 'aria-labelledby': string }]>((field) => ({
			render: () =>
				`<button id="${field().id}" aria-labelledby="${field()['aria-labelledby']}">ทั้งหมด</button>`
		}));
		instance = mount(FilterField, { target: document.body, props: { label: 'สถานะ', children } });
		flushSync();

		const button = document.querySelector('button')!;
		const label = document.querySelector('label')!;
		expect(label.textContent?.trim()).toBe('สถานะ');
		expect(label.htmlFor).toBe(button.id);
		expect(button.getAttribute('aria-labelledby')).toBe(`${label.id} ${button.id}`);
	});
});
