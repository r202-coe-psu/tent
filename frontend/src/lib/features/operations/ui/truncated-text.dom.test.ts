// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import TruncatedText from './truncated-text.svelte';

let component: ReturnType<typeof mount> | null = null;

function render(text: string): HTMLElement {
	const target = document.createElement('div');
	document.body.append(target);
	component = mount(TruncatedText, { target, props: { text } });
	flushSync();
	return target;
}

/** happy-dom has no layout: fake the line's widths so it reads as cut off (or not). */
function fakeWidths(scrollWidth: number, clientWidth: number) {
	vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth);
	vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
}

afterEach(() => {
	if (component) unmount(component);
	component = null;
	document.body.innerHTML = '';
	vi.restoreAllMocks();
});

describe('TruncatedText', () => {
	it('renders plain text with no button while the line fits', () => {
		fakeWidths(100, 100);
		const target = render('ศูนย์ A → ศูนย์ B');
		expect(target.textContent).toContain('ศูนย์ A → ศูนย์ B');
		expect(target.querySelector('button')).toBeNull();
	});

	it('becomes a focusable tooltip trigger once the line is cut off', () => {
		fakeWidths(240, 100);
		const target = render('ศูนย์พักพิงชื่อยาวมาก → อีกศูนย์ชื่อยาวมาก');
		const button = target.querySelector('button');
		expect(button).not.toBeNull();
		expect(button!.textContent).toContain('ศูนย์พักพิงชื่อยาวมาก');
		expect(button!.tabIndex).toBe(0);
	});
});
