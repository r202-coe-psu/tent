// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { createPetCard } from './unified-registration-pets';
import UnifiedRegistrationPetsSection from './unified-registration-pets-section.svelte';

vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('$lib/features/images', () => ({
	useSaveImage: () => ({ mutateAsync: vi.fn() })
}));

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

describe('UnifiedRegistrationPetsSection — wizard', () => {
	it('selects the pets answer with the arrow keys', async () => {
		instance = mount(UnifiedRegistrationPetsSection, {
			target: document.body,
			props: { petItems: [], variant: 'wizard', channel: 'public' }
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

		press(yes, 'ArrowRight');
		flushSync();
		expect(document.activeElement).toBe(no);
		expect(no.getAttribute('aria-checked')).toBe('true');
	});

	it('does not move onto "yes" when the shelter takes no pets', () => {
		instance = mount(UnifiedRegistrationPetsSection, {
			target: document.body,
			props: {
				petItems: [],
				variant: 'wizard',
				channel: 'public',
				petsNotAllowedNotice: 'ศูนย์นี้ไม่รับสัตว์เลี้ยง'
			}
		});
		flushSync();
		const [no, yes] = radios();
		expect(yes.disabled).toBe(true);
		expect([no.tabIndex, yes.tabIndex]).toEqual([0, -1]);

		no.focus();
		press(no, 'ArrowRight');
		flushSync();
		expect(document.activeElement).toBe(no);
		expect(yes.getAttribute('aria-checked')).toBe('false');
	});

	it('labels the pet name and details fields', () => {
		const pet = createPetCard('dog', 7);
		instance = mount(UnifiedRegistrationPetsSection, {
			target: document.body,
			props: {
				petItems: [pet],
				variant: 'wizard',
				channel: 'public',
				editingPetId: pet.id,
				pageOpen: true
			}
		});
		flushSync();
		const name = document.getElementById(`pet-name-${pet.id}`);
		const details = document.getElementById(`pet-details-${pet.id}`);
		expect(name?.tagName).toBe('INPUT');
		expect(details?.tagName).toBe('TEXTAREA');
		expect(document.querySelector(`label[for="pet-name-${pet.id}"]`)).not.toBeNull();
		expect(document.querySelector(`label[for="pet-details-${pet.id}"]`)).not.toBeNull();
	});
});
