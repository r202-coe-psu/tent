// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import VolunteerStatPills, { type PeopleStatFilter } from './volunteer-stat-pills.svelte';

let instance: ReturnType<typeof mount> | null = null;
afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

function render(pending: number | null, selected: PeopleStatFilter = 'all') {
	const state = $state({ selected });
	instance = mount(VolunteerStatPills, {
		target: document.body,
		props: {
			total: 22,
			pending,
			ready: pending === null ? null : 22 - pending,
			get selected() {
				return state.selected;
			},
			set selected(v: PeopleStatFilter) {
				state.selected = v;
			}
		}
	});
	flushSync();
	return state;
}

const tabs = () => [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim();

describe('VolunteerStatPills as tabs (#1520)', () => {
	it('is a tab list of all / waiting for review / ready, each with its head count', () => {
		render(4);
		expect(document.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe(
			'กลุ่มรายชื่ออาสา'
		);
		expect(tabs().map(text)).toEqual(['ทั้งหมด 22 คน', 'รอตรวจอาสา 4 คน', 'พร้อมปฏิบัติงาน 18 คน']);
	});

	it('selects one tab and moves the selection on click', () => {
		const state = render(4);
		expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
		tabs()[1].click();
		flushSync();
		expect(state.selected).toBe('pending');
		expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
	});

	it('marks the waiting count amber only when someone is waiting', () => {
		render(4);
		expect(tabs()[1].querySelector('span')?.className).toContain('bg-amber-500');
		unmount(instance!);
		instance = null;
		document.body.innerHTML = '';
		render(0);
		expect(tabs()[1].querySelector('span')?.className).not.toContain('bg-amber-500');
	});

	it('shows an unknown count as a dash, not 0', () => {
		render(null);
		expect(tabs().map(text)).toEqual(['ทั้งหมด 22 คน', 'รอตรวจอาสา — คน', 'พร้อมปฏิบัติงาน — คน']);
	});
});
