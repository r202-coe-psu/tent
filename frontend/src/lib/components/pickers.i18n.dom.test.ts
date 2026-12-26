// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import TimePicker from './time-picker.svelte';
import DatePicker from './date-picker.svelte';
import { DateRangePicker } from './ui/date-picker';

let instance: ReturnType<typeof mount> | null = null;

function show(component: typeof TimePicker | typeof DatePicker, language: 'th' | 'en', value = '') {
	langState.current = language;
	instance = mount(component as typeof TimePicker, { target: document.body, props: { value } });
	flushSync();
	return document.body.textContent ?? '';
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	langState.current = 'th';
});

describe('TimePicker', () => {
	it('shows its default placeholder in the selected language', () => {
		expect(show(TimePicker, 'en')).toContain('Select time');
	});

	it('keeps the Thai default placeholder when the language is TH', () => {
		expect(show(TimePicker, 'th')).toContain('เลือกเวลา');
	});

	it('labels the hour and minute dropdowns in English when the language is EN', () => {
		show(TimePicker, 'en');
		document.body.querySelector('button')!.click();
		flushSync();
		const text = document.body.textContent ?? '';
		expect(text).toContain('Hour');
		expect(text).toContain('Minute');
		expect(text).not.toContain('ชั่วโมง');
	});

	it('labels the hour and minute dropdowns in Thai when the language is TH', () => {
		show(TimePicker, 'th');
		document.body.querySelector('button')!.click();
		flushSync();
		const text = document.body.textContent ?? '';
		expect(text).toContain('ชั่วโมง');
		expect(text).toContain('นาที');
	});

	it('describes the trigger with the chosen time, which a label would otherwise hide', () => {
		show(TimePicker, 'th', '08:05');
		const id = document.body.querySelector('button')!.getAttribute('aria-describedby')!;
		expect(document.getElementById(id)?.textContent).toBe('08:05');
	});
});

describe('DatePicker', () => {
	it('shows its default placeholder in the selected language', () => {
		expect(show(DatePicker, 'en')).toContain('Select date');
	});

	it('keeps the Thai default placeholder when the language is TH', () => {
		expect(show(DatePicker, 'th')).toContain('เลือกวันที่');
	});

	it.each(['th', 'en'] as const)('shows the chosen day in พ.ศ. when the language is %s', (lang) => {
		const text = show(DatePicker, lang, '2026-09-05');
		expect(text).toContain('5/9/2569');
		expect(text).not.toContain('2026');
	});

	it.each([
		['th', 'กันยายน'],
		['en', 'September']
	] as const)('heads the calendar with a พ.ศ. year when the language is %s', (lang, month) => {
		show(DatePicker, lang, '2026-09-05');
		document.body.querySelector('button')!.click();
		flushSync();
		const heading = document.body.querySelector('[data-calendar-header]')?.textContent ?? '';
		expect(heading).toContain(month);
		expect(heading).toContain('2569');
		expect(heading).not.toContain('2026');
	});
});

describe('DateRangePicker', () => {
	it.each([
		['both days', '2026-12-01', '2026-12-07', '1/12/2569 – 7/12/2569'],
		['a range across years', '2025-12-30', '2026-01-02', '30/12/2568 – 2/1/2569'],
		['only the start day', '2026-12-01', '', '1/12/2569 – …']
	])('shows %s in พ.ศ. on the button', (_case, from, to, label) => {
		instance = mount(DateRangePicker, { target: document.body, props: { from, to } });
		flushSync();
		expect(document.body.querySelector('button')?.textContent?.trim()).toBe(label);
	});
});
