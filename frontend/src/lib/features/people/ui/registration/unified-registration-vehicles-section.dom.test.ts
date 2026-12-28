// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import UnifiedRegistrationVehiclesSection from './unified-registration-vehicles-section.svelte';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

let instance: ReturnType<typeof mount> | null = null;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

const radios = () => [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
const press = (target: HTMLElement, key: string) =>
	target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const flushObserver = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('UnifiedRegistrationVehiclesSection — wizard answer', () => {
	it('selects the answer with the arrow keys and keeps one tab stop', async () => {
		instance = mount(UnifiedRegistrationVehiclesSection, {
			target: document.body,
			props: { vehicles: [], assetDescription: '', variant: 'wizard' }
		});
		flushSync();
		const [no, yes] = radios();
		expect([no.tabIndex, yes.tabIndex]).toEqual([0, -1]);

		no.focus();
		press(no, 'ArrowRight');
		flushSync();
		expect(document.activeElement).toBe(yes);
		expect(yes.getAttribute('aria-checked')).toBe('true');
		await flushObserver();
		expect([no.tabIndex, yes.tabIndex]).toEqual([-1, 0]);
		expect(document.querySelector('[data-testid="wizard-vehicle-row"]')).toBeNull();
		expect(document.getElementById('family-assets')).not.toBeNull();

		press(yes, 'ArrowLeft');
		flushSync();
		expect(document.activeElement).toBe(no);
		expect(no.getAttribute('aria-checked')).toBe('true');
	});
});
