// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { blankUnifiedMember, type UnifiedMemberWithMeta } from '../../domain/unified-registration';
import UnifiedRegistrationMemberCard from './unified-registration-member-card.svelte';

vi.mock('svelte-sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}));

let instance: ReturnType<typeof mount> | null = null;

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

function renderCard(member: UnifiedMemberWithMeta, openParts: string[] = []) {
	instance = mount(UnifiedRegistrationMemberCard, {
		target: document.body,
		props: { member, index: 1, channel: 'onsite', layout: 'chips', openParts }
	});
	flushSync();
}

const chip = (label: string) =>
	[...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
		(button) => button.textContent?.trim() === label
	)!;

async function click(button: HTMLButtonElement) {
	button.click();
	await tick();
	flushSync();
}

const IDENTITY = 'เลขบัตร / ปีเกิด / ศาสนา';
const EMERGENCY = 'ผู้ติดต่อฉุกเฉิน';
const SPECIAL_NEEDS = 'ความต้องการพิเศษ';
const ZONE = 'โซนที่ต้องการ';

describe('UnifiedRegistrationMemberCard — chip parts', () => {
	it('opens and closes an empty part in one click each', async () => {
		renderCard(blankUnifiedMember());
		expect(chip(EMERGENCY).getAttribute('aria-pressed')).toBe('false');
		expect(document.getElementById('member-1-emergency-name')).toBeNull();

		await click(chip(EMERGENCY));
		expect(chip(EMERGENCY).getAttribute('aria-pressed')).toBe('true');
		expect(document.getElementById('member-1-emergency-name')).not.toBeNull();

		await click(chip(EMERGENCY));
		expect(chip(EMERGENCY).getAttribute('aria-pressed')).toBe('false');
		expect(document.getElementById('member-1-emergency-name')).toBeNull();
	});

	it('shows identity details filled without an ID number and keeps the chip pressed', async () => {
		renderCard({ ...blankUnifiedMember(), birth_year: 2530 });
		const identity = chip(IDENTITY);
		expect(identity.getAttribute('aria-pressed')).toBe('true');
		expect(identity.disabled).toBe(true);
		expect(document.getElementById('member-1-birth-year')).not.toBeNull();

		await click(identity);
		expect(chip(IDENTITY).getAttribute('aria-pressed')).toBe('true');
		expect(document.getElementById('member-1-birth-year')).not.toBeNull();
	});

	it('treats an ID number as identity data that stays shown', () => {
		renderCard({
			...blankUnifiedMember(),
			person_id: { cardType: 'national_id', number: '1101700230701' }
		});
		expect(chip(IDENTITY).getAttribute('aria-pressed')).toBe('true');
		expect(chip(IDENTITY).disabled).toBe(true);
		expect(document.getElementById('member-1-birth-year')).not.toBeNull();
	});

	it('opens parts that already hold draft data', () => {
		renderCard({
			...blankUnifiedMember(),
			special_needs: ['wheelchair'],
			preferred_zone: 'Z1',
			emergency_contact: { name: 'สมศรี', phone: '', relation: '' }
		});
		for (const label of [SPECIAL_NEEDS, ZONE, EMERGENCY]) {
			expect(chip(label).getAttribute('aria-pressed')).toBe('true');
			expect(chip(label).disabled).toBe(true);
		}
		expect(chip(IDENTITY).getAttribute('aria-pressed')).toBe('false');
	});

	it('keeps a part shown after its data is cleared, then closes it in one click', async () => {
		renderCard({
			...blankUnifiedMember(),
			emergency_contact: { name: 'สมศรี', phone: '', relation: '' }
		});
		await tick();
		const input = document.getElementById('member-1-emergency-name') as HTMLInputElement;
		input.value = '';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
		flushSync();

		expect(document.getElementById('member-1-emergency-name')).not.toBeNull();
		expect(chip(EMERGENCY).getAttribute('aria-pressed')).toBe('true');
		expect(chip(EMERGENCY).disabled).toBe(false);

		await click(chip(EMERGENCY));
		expect(chip(EMERGENCY).getAttribute('aria-pressed')).toBe('false');
		expect(document.getElementById('member-1-emergency-name')).toBeNull();
	});

	it('closes a part opened from saved preferences in one click', async () => {
		renderCard(blankUnifiedMember(), ['identity']);
		expect(chip(IDENTITY).getAttribute('aria-pressed')).toBe('true');

		await click(chip(IDENTITY));
		expect(chip(IDENTITY).getAttribute('aria-pressed')).toBe('false');
		expect(document.getElementById('member-1-birth-year')).toBeNull();
	});
});
