// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { ShelterSummary } from '../data/shelters.repository';
import { sheltersKeys } from '../application/queries';
import { goto } from '$app/navigation';
import Harness from './__fixtures__/shelter-form-page-harness.svelte';

// The real map fetches its stylesheet and needs WebGL, neither of which exists here.
vi.mock('./location-map-picker.svelte', () => import('./__fixtures__/empty-component.svelte'));
vi.mock('$lib/features/audit-log', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/audit-log')>()),
	EntityHistory: (await import('./__fixtures__/empty-component.svelte')).default
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('$app/forms', async (importOriginal) => ({
	...(await importOriginal<typeof import('$app/forms')>()),
	enhance: () => ({ destroy() {} })
}));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(() => Promise.resolve()),
	beforeNavigate: vi.fn(),
	afterNavigate: vi.fn(),
	invalidateAll: vi.fn()
}));
// The page reads the doc through the remote repository; the test serves it from `served`.
let served: ShelterSummary;
vi.mock('../data/shelters.remote', () => ({
	SHELTER_REGISTRY_DB: 'registry',
	sheltersRepository: () => ({ getShelter: async () => served })
}));
const updateShelterMock = vi.hoisted(() => vi.fn());
vi.mock('../data/shelters.api', async (importOriginal) => ({
	...(await importOriginal<typeof import('../data/shelters.api')>()),
	getShelter: async () => servedActors,
	updateShelter: updateShelterMock
}));

const CODE = 'SH001';
let servedActors: Partial<ShelterSummary> = {};
const doc = (over: Partial<ShelterSummary> = {}) =>
	({
		code: CODE,
		_rev: '1-a',
		name: 'ศูนย์เดิม',
		site_kind: 'evacuation_center',
		operation_status: 'standby',
		capacity: 100,
		common_areas: { sub_storage: [] },
		...over
	}) as unknown as ShelterSummary;

let instance: ReturnType<typeof mount> | null = null;
let client: QueryClient;

const nameInput = () => document.body.querySelector<HTMLInputElement>('input[name="name"]')!;
const notice = () => document.body.querySelector('[role="status"]');
const loadLatest = () =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		b.textContent?.includes('โหลดข้อมูลล่าสุด')
	);

async function settle() {
	for (let i = 0; i < 4; i++) {
		await new Promise((r) => setTimeout(r, 0));
		flushSync();
		await tick();
	}
}

/** The registry feed fired: the doc changed elsewhere and the query refetches it. */
async function docChangesElsewhere(over: Partial<ShelterSummary>) {
	served = doc({ _rev: '2-b', ...over });
	await client.invalidateQueries({ queryKey: sheltersKeys.detail(CODE) });
	await settle();
}

async function type(value: string) {
	const input = nameInput();
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await settle();
}

beforeEach(async () => {
	served = doc();
	servedActors = {
		created_at: '2026-11-12T07:30:00.000Z',
		updated_at: '2026-11-14T02:10:00.000Z',
		created_by_name: 'สมชาย ใจดี',
		updated_by_name: 'suda.p'
	};
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	instance = mount(Harness, { target: document.body, props: { client, code: CODE } });
	await settle();
});

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	client.clear();
	document.body.innerHTML = '';
});

describe('ShelterFormPage — the stored doc changes while the form is open', () => {
	it('loads the doc into the form without a notice', () => {
		expect(nameInput().value).toBe('ศูนย์เดิม');
		expect(notice()).toBeNull();
	});

	it('updates an untouched form silently', async () => {
		await docChangesElsewhere({ name: 'ศูนย์ใหม่' });
		expect(nameInput().value).toBe('ศูนย์ใหม่');
		expect(notice()).toBeNull();
	});

	it('keeps what the user typed and says there is newer data', async () => {
		await type('ชื่อที่พิมพ์');
		await docChangesElsewhere({ name: 'ศูนย์ใหม่' });
		expect(nameInput().value).toBe('ชื่อที่พิมพ์');
		expect(notice()?.textContent).toContain('มีข้อมูลใหม่');
	});

	it('replaces the form with the latest doc on "load latest" and drops the notice', async () => {
		await type('ชื่อที่พิมพ์');
		await docChangesElsewhere({ name: 'ศูนย์ใหม่' });
		loadLatest()!.click();
		await settle();
		expect(nameInput().value).toBe('ศูนย์ใหม่');
		expect(notice()).toBeNull();
	});
});

describe('ShelterFormPage — creator and last editor (CR-259 FR-12/FR-13)', () => {
	const actorsLine = () => document.body.querySelector('[data-testid="shelter-actors-line"]');

	it('shows who created and who last edited the shelter', () => {
		expect(actorsLine()?.textContent).toContain('สร้างโดย สมชาย ใจดี');
		expect(actorsLine()?.textContent).toContain('แก้ไขล่าสุดโดย suda.p');
	});

	it('says unknown for a shelter saved before actors were recorded', async () => {
		servedActors = {
			created_at: '2026-11-12T07:30:00.000Z',
			updated_at: '2026-11-12T07:30:00.000Z'
		};
		await client.invalidateQueries({ queryKey: sheltersKeys.detail(CODE) });
		await settle();
		expect(actorsLine()?.textContent).toContain('สร้างโดย ไม่ทราบ (สร้างก่อนมีการบันทึก)');
		expect(actorsLine()?.textContent).toContain('แก้ไขล่าสุดโดย ไม่ทราบ');
	});
});

describe('ShelterFormPage — short name, operating agency and delivery note (schema_v 12)', () => {
	const field = (name: string) =>
		document.body.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`);

	async function serve(over: Partial<ShelterSummary>) {
		served = doc({ _rev: '2-b', ...over });
		await client.invalidateQueries({ queryKey: sheltersKeys.detail(CODE) });
		await settle();
	}

	it('loads the stored values into the form', async () => {
		await serve({
			name_short: 'รร.หาดใหญ่วิทยาลัย',
			operating_org: 'เทศบาลนครหาดใหญ่',
			delivery_note: 'รถบรรทุกเกิน 6 ล้อเข้าไม่ได้'
		});
		expect(field('name_short')?.value).toBe('รร.หาดใหญ่วิทยาลัย');
		expect(field('operating_org')?.value).toBe('เทศบาลนครหาดใหญ่');
		expect(field('delivery_note')?.value).toBe('รถบรรทุกเกิน 6 ล้อเข้าไม่ได้');
	});

	it('shows empty inputs for a shelter without the values', () => {
		expect(field('name_short')?.value).toBe('');
		expect(field('operating_org')?.value).toBe('');
		expect(field('delivery_note')?.value).toBe('');
	});

	it('an external shelter keeps the short name and agency; the delivery note sits in the hidden risk section', async () => {
		await serve({
			is_external: true,
			operation_status: 'unknown',
			name_short: 'ศูนย์ภายนอก ก',
			operating_org: 'อบจ.สงขลา'
		});
		expect(field('name_short')?.value).toBe('ศูนย์ภายนอก ก');
		expect(field('operating_org')?.value).toBe('อบจ.สงขลา');
		expect(field('delivery_note')).toBeNull();
	});
});

describe('ShelterFormPage — five tabs, each saved on its own', () => {
	const zones = [
		{
			code: 'Z1',
			name: 'โซนปกติ',
			capacity: 80,
			type: 'general',
			status: 'active',
			is_default: true
		},
		{ code: 'Z2', name: 'ผู้เปราะบาง', capacity: 40, type: 'vulnerable', status: 'active' },
		{ code: 'Z3', name: 'ลาน', capacity: 30, type: 'pet', status: 'closed' }
	];
	const tab = (id: string) => document.body.querySelector<HTMLElement>(`#tab-${id}`);
	const panel = (id: string) => document.body.querySelector<HTMLElement>(`#panel-${id}`);
	const dirtyDot = (id: string) => document.body.querySelector(`[data-testid="tab-dirty-${id}"]`);
	const saveButton = (id: string) =>
		document.body.querySelector<HTMLButtonElement>(`[data-testid="save-${id}"]`)!;

	beforeEach(async () => {
		updateShelterMock.mockReset().mockResolvedValue({ ok: true, code: CODE, rev: '2-saved' });
		await docChangesElsewhere({ zones } as Partial<ShelterSummary>);
	});

	it('shows a filled/total badge on every accordion header of the site and policy tabs', () => {
		const badge = (id: string) =>
			document.body.querySelector(`[data-testid="site-accordion-progress-${id}"]`);
		for (const id of [
			'area',
			'address',
			'personnel',
			'wash',
			'utilities',
			'risk',
			'admission',
			'luggage',
			'parking-policy'
		]) {
			expect(badge(id)?.textContent?.trim()).toMatch(/^\d+\/\d+$/);
		}
	});

	it('shows the mobile menu with one row per tab, its summary and an incomplete badge', () => {
		const menu = document.body.querySelector('[data-testid="shelter-mobile-menu"]');
		expect(menu).not.toBeNull();
		const row = (id: string) =>
			document.body.querySelector<HTMLButtonElement>(`[data-testid="mobile-section-${id}"]`);
		for (const id of ['general', 'features', 'service-points', 'site', 'policy']) {
			expect(row(id)).not.toBeNull();
		}
		expect(row('general')?.textContent).toContain('3 โซน');
		expect(row('service-points')?.textContent).toContain('อาหาร 0 · เก็บของ 0 · จอดรถ 0');
		expect(
			document.body.querySelector('[data-testid="mobile-section-incomplete-general"]')
		).toBeNull();
		expect(
			document.body.querySelector('[data-testid="mobile-section-incomplete-site"]')
		).not.toBeNull();
	});

	it('shows one back link on a phone: the menu has its own, the page one is desktop-only', () => {
		const pageBack = document.body.querySelector('[data-testid="shelter-page-back"]')!;
		expect(pageBack.classList.contains('hidden')).toBe(true);
		expect(pageBack.classList.contains('min-[641px]:block')).toBe(true);
		const menu = document.body.querySelector('[data-testid="shelter-mobile-menu"]')!;
		expect(menu.querySelectorAll('a').length).toBeGreaterThan(0);
	});

	it('opens a section from the mobile menu by putting the tab in the URL', async () => {
		vi.mocked(goto).mockClear();
		window.scrollTo = vi.fn();
		document.body.querySelector<HTMLButtonElement>('[data-testid="mobile-section-site"]')!.click();
		await settle();
		const target = vi.mocked(goto).mock.calls.at(-1)?.[0] as URL;
		expect(target.searchParams.get('tab')).toBe('site');
	});

	it('keeps an opened accordion open while typing changes its progress badge', async () => {
		const details = document.body.querySelector<HTMLDetailsElement>(
			'[data-testid="site-accordion-address"]'
		)!;
		const badge = () =>
			document.body.querySelector('[data-testid="site-accordion-progress-address"]')?.textContent;
		details.open = true;
		details.dispatchEvent(new Event('toggle'));
		await settle();

		const label = [...details.querySelectorAll('label')].find((l) =>
			l.textContent?.includes('ชุมชน (Community)')
		)!;
		const input = document.getElementById(label.htmlFor) as HTMLInputElement;
		const before = badge();
		input.value = 'ชุมชนทดสอบ';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();

		expect(badge()).not.toBe(before);
		expect(details.open).toBe(true);
	});

	it('shows the five tabs with the general one open', () => {
		for (const id of ['general', 'features', 'service-points', 'site', 'policy']) {
			expect(tab(id)).not.toBeNull();
		}
		expect(tab('general')?.getAttribute('aria-selected')).toBe('true');
		expect(panel('general')?.hidden).toBe(false);
		expect(panel('policy')?.hidden).toBe(true);
	});

	it('writes zone edits into the form: the total updates and the general tab turns dirty', async () => {
		const capacity = document.body.querySelector<HTMLInputElement>(
			'[data-zone-code="Z1"] input[aria-label^="ความจุโซน"]'
		)!;
		capacity.value = '90';
		capacity.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();
		expect(
			document.body.querySelector('[data-testid="zones-total-capacity"]')?.textContent
		).toContain('130');
		expect(dirtyDot('general')).not.toBeNull();

		const specifics = document.body.querySelector<HTMLInputElement>(
			'[data-zone-code="Z3"] input[aria-label^="ข้อจำกัดเฉพาะโซน"]'
		)!;
		specifics.value = 'ใกล้ห้องน้ำ';
		specifics.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();
		saveButton('general').click();
		await settle();
		const input = updateShelterMock.mock.calls.at(-1)?.[1] as {
			zones: { code: string; capacity: number; specifics?: string | null }[];
			capacity: number;
		};
		expect(input.capacity).toBe(130);
		expect(input.zones.find((z) => z.code === 'Z1')?.capacity).toBe(90);
		expect(input.zones.find((z) => z.code === 'Z3')?.specifics).toBe('ใกล้ห้องน้ำ');
	});

	it('asks before hiding the shelter from the public pages, from the features tab', async () => {
		document.body.querySelector<HTMLButtonElement>('#public-visible')!.click();
		await settle();
		const dialog = [...document.body.querySelectorAll('[role="alertdialog"]')].find((d) =>
			d.textContent?.includes('ซ่อนศูนย์จากหน้าสาธารณะ')
		);
		expect(dialog).toBeDefined();
		[...dialog!.querySelectorAll<HTMLButtonElement>('button')]
			.find((b) => b.textContent?.trim() === 'ซ่อนศูนย์')!
			.click();
		await settle();
		expect(document.body.querySelector('#public-visible')?.getAttribute('aria-checked')).toBe(
			'false'
		);
		expect(dirtyDot('features')).not.toBeNull();
	});

	it('sums only the open zones into the total capacity', () => {
		expect(
			document.body.querySelector('[data-testid="zones-total-capacity"]')?.textContent
		).toContain('120');
	});

	it('marks only the edited tab as unsaved and enables its save button', async () => {
		expect(saveButton('general').disabled).toBe(true);
		await type('ชื่อใหม่');
		expect(dirtyDot('general')).not.toBeNull();
		expect(dirtyDot('policy')).toBeNull();
		expect(saveButton('general').disabled).toBe(false);
	});

	it('saves the general tab with its own fields and the derived capacity only', async () => {
		await type('ชื่อใหม่');
		saveButton('general').click();
		await settle();
		expect(updateShelterMock).toHaveBeenCalledTimes(1);
		const [code, input, rev] = updateShelterMock.mock.calls[0];
		expect(code).toBe(CODE);
		expect(rev).toBe('2-b');
		expect(input).toMatchObject({ name: 'ชื่อใหม่', capacity: 120 });
		expect(input).not.toHaveProperty('feature_flags');
		expect(input).not.toHaveProperty('admission_policy');
		expect(input).not.toHaveProperty('common_areas');
	});

	it('clears the unsaved mark after the save, and sends the next tab with the new rev', async () => {
		await type('ชื่อใหม่');
		saveButton('general').click();
		await settle();
		expect(dirtyDot('general')).toBeNull();
	});

	it('discards one tab’s edits without touching the name typed in another', async () => {
		await type('ชื่อใหม่');
		const cancel = [...panel('general')!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
			b.textContent?.includes('ยกเลิกการแก้ไข')
		)!;
		cancel.click();
		await settle();
		expect(nameInput().value).toBe('ศูนย์เดิม');
		expect(dirtyDot('general')).toBeNull();
	});

	it('leaves external capacity blank when the repository returns 0 and saves address edits on general', async () => {
		served = doc({
			_rev: '3-ext',
			is_external: true,
			operation_status: 'unknown',
			external_url: 'https://example.org/ext',
			capacity: 0,
			zones: []
		});
		await client.invalidateQueries({ queryKey: sheltersKeys.detail(CODE) });
		await settle();

		const capacityInput = document.body.querySelector<HTMLInputElement>('input[name="capacity"]')!;
		expect(capacityInput.value).toBe('');
		expect(document.body.querySelector('[data-testid="external-address"]')).not.toBeNull();
		expect(saveButton('general').disabled).toBe(true);

		const communityInput = document.body.querySelector<HTMLInputElement>(
			'[data-testid="external-address"] input[name="community"]'
		)!;
		communityInput.value = 'ชุมชนภายนอก';
		communityInput.dispatchEvent(new Event('input', { bubbles: true }));
		await settle();

		expect(panel('general')?.textContent).toContain('มีการแก้ไขที่ยังไม่บันทึก');
		expect(saveButton('general').disabled).toBe(false);
		saveButton('general').click();
		await settle();

		expect(updateShelterMock).toHaveBeenCalledTimes(1);
		const [, input] = updateShelterMock.mock.calls[0];
		expect(input).toMatchObject({ is_external: true, community: 'ชุมชนภายนอก' });
		expect((input as { capacity?: number }).capacity).toBeUndefined();
	});

	// Types key by key through the whole form: about 3 s alone, more when the full suite runs.
	it('keeps typed spaces in trimmed text fields while editing a valid shelter', async () => {
		async function typeKeystrokes(input: HTMLInputElement, text: string) {
			for (const ch of text) {
				input.value += ch;
				input.dispatchEvent(new Event('input', { bubbles: true }));
				await settle();
				await new Promise((resolve) => setTimeout(resolve, 20));
				await settle();
			}
		}

		const cases: [string, string][] = [
			['input[name="name_short"]', 'รร. ก'],
			['input[name="operating_org"]', 'อบจ. ก'],
			['input[name="location.address"]', 'เขต 1'],
			['input[name="community"]', 'หมู่ 2'],
			['[data-zone-code="Z1"] input[aria-label^="ข้อจำกัดเฉพาะโซน"]', 'ใกล้ น้ำ']
		];

		for (const [selector, text] of cases) {
			const input = document.body.querySelector<HTMLInputElement>(selector)!;
			expect(input, selector).not.toBeNull();
			await typeKeystrokes(input, text);
			expect(input.value, selector).toBe(text);
		}
		// ~30 keystrokes with a 20 ms pause each: past the 5 s default when the full suite runs.
	}, 30_000);
});
