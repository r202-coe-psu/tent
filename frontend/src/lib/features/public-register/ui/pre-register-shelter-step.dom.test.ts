// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { listPublicShelters, toPublicShelterCard } from '$lib/features/public-portal';
import PreRegisterShelterStep from './pre-register-shelter-step.svelte';

vi.mock('$lib/features/public-portal', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/public-portal')>()),
	listPublicShelters: vi.fn()
}));
vi.mock('../data/public-register.api', () => ({
	fetchShelterOccupancy: vi.fn(async () => ({}))
}));

const shelterItem = (code: string, name: string, status = 'open') => ({
	code,
	name,
	status,
	capacity: 100,
	accepts_pre_registration: true
});

let instance: ReturnType<typeof mount> | null = null;

beforeEach(() => {
	vi.mocked(listPublicShelters).mockResolvedValue({
		shelters: [
			shelterItem('SH-A', 'ศูนย์อัลฟา'),
			shelterItem('SH-B', 'ศูนย์บราโว', 'full'),
			shelterItem('SH-C', 'ศูนย์ชาร์ลี')
		]
	} as unknown as Awaited<ReturnType<typeof listPublicShelters>>);
});

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	vi.clearAllMocks();
});

const radios = () => [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
const searchInput = () => document.querySelector<HTMLInputElement>('input[role="combobox"]');
const press = (target: HTMLElement, key: string) =>
	target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('PreRegisterShelterStep', () => {
	it('calls onclear and opens the search when the chosen shelter is removed', async () => {
		const onclear = vi.fn();
		const selected = { ...toPublicShelterCard(shelterItem('SH-A', 'ศูนย์อัลฟา')), available: null };
		instance = mount(PreRegisterShelterStep, {
			target: document.body,
			props: { choice: 'specific', selected, onpick: vi.fn(), onunassigned: vi.fn(), onclear }
		});
		flushSync();
		expect(document.querySelector('[data-testid="shelter-picked"]')).not.toBeNull();

		document.querySelector<HTMLButtonElement>('[data-testid="shelter-change"]')!.click();
		flushSync();

		expect(onclear).toHaveBeenCalledOnce();
		expect(document.querySelector('[data-testid="shelter-picked"]')).toBeNull();
		await vi.waitFor(() => expect(document.activeElement).toBe(searchInput()));
	});

	it('moves between the two shelter choices with the arrow keys', () => {
		const onunassigned = vi.fn();
		instance = mount(PreRegisterShelterStep, {
			target: document.body,
			props: { choice: 'unassigned', selected: null, onpick: vi.fn(), onunassigned }
		});
		flushSync();
		const [unassigned, specific] = radios();
		expect(unassigned.tabIndex).toBe(0);
		expect(specific.tabIndex).toBe(-1);

		unassigned.focus();
		press(unassigned, 'ArrowDown');
		flushSync();
		expect(document.activeElement).toBe(specific);
		expect(specific.getAttribute('aria-checked')).toBe('true');

		press(specific, 'ArrowUp');
		flushSync();
		expect(document.activeElement).toBe(unassigned);
		expect(unassigned.getAttribute('aria-checked')).toBe('true');
		expect(onunassigned).toHaveBeenCalledOnce();
	});

	it('skips full shelters when walking the search results with the arrow keys', async () => {
		const onpick = vi.fn();
		instance = mount(PreRegisterShelterStep, {
			target: document.body,
			props: { choice: 'specific', selected: null, onpick, onunassigned: vi.fn() }
		});
		flushSync();
		const input = searchInput()!;
		input.value = 'ศูนย์';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();

		await vi.waitFor(() => expect(document.querySelectorAll('[role="option"]')).toHaveLength(3), {
			timeout: 3000
		});
		const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
		expect(options[1].getAttribute('aria-disabled')).toBe('true');

		press(input, 'ArrowDown');
		flushSync();
		expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);
		press(input, 'ArrowDown');
		flushSync();
		expect(input.getAttribute('aria-activedescendant')).toBe(options[2].id);
		press(input, 'ArrowDown');
		flushSync();
		expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);
		press(input, 'ArrowUp');
		flushSync();
		expect(input.getAttribute('aria-activedescendant')).toBe(options[2].id);

		press(input, 'Enter');
		expect(onpick).toHaveBeenCalledWith(expect.objectContaining({ code: 'SH-C' }));
	});

	it('drops the highlighted shelter when the nearby list arrives for a new location', async () => {
		let reply: PositionCallback | undefined;
		vi.stubGlobal('navigator', {
			...navigator,
			geolocation: {
				getCurrentPosition: (ok: PositionCallback) => {
					reply = ok;
				}
			}
		});
		instance = mount(PreRegisterShelterStep, {
			target: document.body,
			props: { choice: 'specific', selected: null, onpick: vi.fn(), onunassigned: vi.fn() }
		});
		flushSync();
		radios()[1].click();
		flushSync();
		expect(reply).toBeDefined();
		await vi.waitFor(
			() => expect(document.querySelectorAll('[role="option"]')).not.toHaveLength(0),
			{
				timeout: 3000
			}
		);
		const input = searchInput()!;
		press(input, 'ArrowDown');
		flushSync();
		expect(input.getAttribute('aria-activedescendant')).not.toBeNull();

		let release: (() => void) | undefined;
		const pending = listPublicShelters({});
		vi.mocked(listPublicShelters).mockImplementationOnce(
			() => new Promise((done) => (release = () => done(pending)))
		);
		reply?.({ coords: { latitude: 7, longitude: 100 } } as GeolocationPosition);
		flushSync();
		press(input, 'ArrowDown');
		flushSync();
		expect(input.getAttribute('aria-activedescendant')).not.toBeNull();

		release?.();
		await vi.waitFor(() => expect(input.getAttribute('aria-activedescendant')).toBeNull(), {
			timeout: 3000
		});
		vi.unstubAllGlobals();
	});
});
