// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import VolunteerApprovalChips, { type ApprovalChip } from './volunteer-approval-chips.svelte';

let instance: ReturnType<typeof mount> | null = null;
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

function render(counts: { countAll: number | null } = { countAll: 4 }) {
	const state = $state({ selected: 'all' as ApprovalChip });
	instance = mount(VolunteerApprovalChips, {
		target: document.body,
		props: {
			countAll: counts.countAll,
			countIdentity: 4,
			countSkillCert: 2,
			get selected() {
				return state.selected;
			},
			set selected(v: ApprovalChip) {
				state.selected = v;
			}
		}
	});
	flushSync();
	return state;
}

const chips = () => [
	...document.querySelectorAll<HTMLButtonElement>('[data-testid="people-approval-chips"] button')
];
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim();

describe('VolunteerApprovalChips (#1520)', () => {
	it('lists what needs checking with counts, as a named group without the old "กรองย่อย:" tag', () => {
		render();
		const group = document.querySelector('[data-testid="people-approval-chips"]')!;
		expect(group.getAttribute('role')).toBe('group');
		expect(group.textContent).not.toContain('กรองย่อย');
		expect(chips().map(text)).toEqual([
			'ต้องตรวจทั้งหมด (4)',
			'รอยืนยันตัวตน (4)',
			'รอตรวจใบรับรองทักษะ (2)',
			'รอเข้ากะ (0)'
		]);
	});

	it('cannot pick a chip with nothing in it', () => {
		render();
		expect(chips()[3].disabled).toBe(true);
	});

	it('presses one chip and moves the choice on click', () => {
		const state = render();
		chips()[2].click();
		flushSync();
		expect(state.selected).toBe('skill_cert');
		expect(chips().map((c) => c.getAttribute('aria-pressed'))).toEqual([
			'false',
			'false',
			'true',
			'false'
		]);
	});

	it('shows an unknown count as a dash, not 0, and keeps the chip usable', () => {
		render({ countAll: null });
		expect(text(chips()[0])).toBe('ต้องตรวจทั้งหมด (—)');
		expect(chips()[0].disabled).toBe(false);
	});
});
