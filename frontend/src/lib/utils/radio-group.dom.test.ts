import { afterEach, describe, expect, it } from 'vitest';
import { radioGroupKeyboard } from './radio-group';

let detach: (() => void) | void;

afterEach(() => {
	detach?.();
	detach = undefined;
	document.body.innerHTML = '';
});

function setup(options: { checked?: number; disabled?: number[] } = {}) {
	const group = document.createElement('div');
	group.setAttribute('role', 'radiogroup');
	const radios = ['a', 'b', 'c'].map((value, index) => {
		const radio = document.createElement('button');
		radio.type = 'button';
		radio.setAttribute('role', 'radio');
		radio.dataset.value = value;
		radio.setAttribute('aria-checked', String(options.checked === index));
		radio.disabled = options.disabled?.includes(index) ?? false;
		radio.addEventListener('click', () => {
			for (const other of radios) other.setAttribute('aria-checked', String(other === radio));
		});
		group.append(radio);
		return radio;
	});
	document.body.append(group);
	detach = radioGroupKeyboard(group);
	return { group, radios };
}

const tabIndexes = (radios: HTMLElement[]) => radios.map((radio) => radio.getAttribute('tabindex'));

const press = (target: HTMLElement, key: string) => {
	const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
	target.dispatchEvent(event);
	return event;
};

const flushObserver = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('radioGroupKeyboard', () => {
	it('makes only the checked radio tabbable', () => {
		const { radios } = setup({ checked: 1 });
		expect(tabIndexes(radios)).toEqual(['-1', '0', '-1']);
	});

	it('makes the first enabled radio tabbable when none is checked', () => {
		const { radios } = setup({ disabled: [0] });
		expect(tabIndexes(radios)).toEqual(['-1', '0', '-1']);
	});

	it('moves focus and selection with the arrow keys and wraps around', async () => {
		const { radios } = setup({ checked: 0 });
		radios[0].focus();

		const event = press(radios[0], 'ArrowRight');
		expect(event.defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(radios[1]);
		expect(radios[1].getAttribute('aria-checked')).toBe('true');
		await flushObserver();
		expect(tabIndexes(radios)).toEqual(['-1', '0', '-1']);

		press(radios[1], 'ArrowDown');
		press(radios[2], 'ArrowDown');
		expect(document.activeElement).toBe(radios[0]);
		expect(radios[0].getAttribute('aria-checked')).toBe('true');

		press(radios[0], 'ArrowUp');
		expect(document.activeElement).toBe(radios[2]);
		press(radios[2], 'ArrowLeft');
		expect(document.activeElement).toBe(radios[1]);
	});

	it('skips disabled radios', () => {
		const { radios } = setup({ checked: 0, disabled: [1] });
		radios[0].focus();
		press(radios[0], 'ArrowRight');
		expect(document.activeElement).toBe(radios[2]);
		expect(radios[2].getAttribute('aria-checked')).toBe('true');
		expect(radios[1].getAttribute('aria-checked')).toBe('false');
	});

	it('ignores keys that do not come from a radio', () => {
		const { group, radios } = setup({ checked: 0 });
		const input = document.createElement('input');
		group.append(input);
		const event = press(input, 'ArrowDown');
		expect(event.defaultPrevented).toBe(false);
		expect(radios[0].getAttribute('aria-checked')).toBe('true');
	});

	it('stops listening once detached', () => {
		const { radios } = setup({ checked: 0 });
		detach?.();
		detach = undefined;
		radios[0].focus();
		press(radios[0], 'ArrowRight');
		expect(radios[0].getAttribute('aria-checked')).toBe('true');
	});
});
