import type { Attachment } from 'svelte/attachments';

export type RadioState = { checked: boolean; disabled: boolean };

const NEXT_KEYS = new Set(['ArrowDown', 'ArrowRight']);
const PREV_KEYS = new Set(['ArrowUp', 'ArrowLeft']);

export function nextEnabledIndex(
	disabled: readonly boolean[],
	current: number,
	step: 1 | -1
): number {
	const count = disabled.length;
	if (count === 0) return -1;
	const start = current < 0 ? (step > 0 ? -1 : 0) : current;
	for (let offset = 1; offset <= count; offset += 1) {
		const index = (((start + step * offset) % count) + count) % count;
		if (!disabled[index]) return index;
	}
	return -1;
}

export function rovingTabStopIndex(radios: readonly RadioState[]): number {
	const checked = radios.findIndex((radio) => radio.checked && !radio.disabled);
	if (checked >= 0) return checked;
	return radios.findIndex((radio) => !radio.disabled);
}

export function radioStepForKey(key: string): 1 | -1 | null {
	if (NEXT_KEYS.has(key)) return 1;
	if (PREV_KEYS.has(key)) return -1;
	return null;
}

function radiosIn(group: HTMLElement): HTMLElement[] {
	return [...group.querySelectorAll<HTMLElement>('[role="radio"]')].filter(
		(radio) => radio.closest('[role="radiogroup"]') === group
	);
}

function radioState(radio: HTMLElement): RadioState {
	return {
		checked: radio.getAttribute('aria-checked') === 'true',
		disabled: radio.hasAttribute('disabled') || radio.getAttribute('aria-disabled') === 'true'
	};
}

export const radioGroupKeyboard: Attachment<HTMLElement> = (group) => {
	const sync = () => {
		const radios = radiosIn(group);
		const stop = rovingTabStopIndex(radios.map(radioState));
		radios.forEach((radio, index) => {
			const value = index === stop ? '0' : '-1';
			if (radio.getAttribute('tabindex') !== value) radio.setAttribute('tabindex', value);
		});
	};

	const onkeydown = (event: KeyboardEvent) => {
		const step = radioStepForKey(event.key);
		if (step === null || event.altKey || event.ctrlKey || event.metaKey) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		const current = target?.closest<HTMLElement>('[role="radio"]');
		if (!current) return;
		const radios = radiosIn(group);
		const from = radios.indexOf(current);
		if (from < 0) return;
		event.preventDefault();
		const to = nextEnabledIndex(
			radios.map((radio) => radioState(radio).disabled),
			from,
			step
		);
		if (to < 0 || to === from) return;
		const next = radios[to];
		next.focus();
		next.click();
	};

	sync();
	const observer = new MutationObserver(sync);
	observer.observe(group, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ['aria-checked', 'disabled', 'aria-disabled', 'role']
	});
	group.addEventListener('keydown', onkeydown);

	return () => {
		observer.disconnect();
		group.removeEventListener('keydown', onkeydown);
	};
};
