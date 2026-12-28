import { describe, expect, it } from 'vitest';
import { nextEnabledIndex, radioStepForKey, rovingTabStopIndex } from './radio-group';

describe('nextEnabledIndex', () => {
	it('moves forward and wraps to the start', () => {
		expect(nextEnabledIndex([false, false, false], 0, 1)).toBe(1);
		expect(nextEnabledIndex([false, false, false], 2, 1)).toBe(0);
	});

	it('moves backward and wraps to the end', () => {
		expect(nextEnabledIndex([false, false, false], 0, -1)).toBe(2);
		expect(nextEnabledIndex([false, false, false], 2, -1)).toBe(1);
	});

	it('skips disabled entries in both directions', () => {
		expect(nextEnabledIndex([false, true, false], 0, 1)).toBe(2);
		expect(nextEnabledIndex([false, true, false], 2, -1)).toBe(0);
		expect(nextEnabledIndex([false, true, true], 0, 1)).toBe(0);
	});

	it('starts from the first or last enabled entry when nothing is active', () => {
		expect(nextEnabledIndex([true, false, false], -1, 1)).toBe(1);
		expect(nextEnabledIndex([false, false, true], -1, -1)).toBe(1);
	});

	it('returns -1 when every entry is disabled or the list is empty', () => {
		expect(nextEnabledIndex([true, true], 0, 1)).toBe(-1);
		expect(nextEnabledIndex([], -1, 1)).toBe(-1);
	});
});

describe('rovingTabStopIndex', () => {
	it('puts the tab stop on the checked radio', () => {
		expect(
			rovingTabStopIndex([
				{ checked: false, disabled: false },
				{ checked: true, disabled: false }
			])
		).toBe(1);
	});

	it('falls back to the first enabled radio when none is checked', () => {
		expect(
			rovingTabStopIndex([
				{ checked: false, disabled: true },
				{ checked: false, disabled: false }
			])
		).toBe(1);
	});

	it('ignores a checked radio that is disabled', () => {
		expect(
			rovingTabStopIndex([
				{ checked: false, disabled: false },
				{ checked: true, disabled: true }
			])
		).toBe(0);
	});
});

describe('radioStepForKey', () => {
	it('maps arrow keys to a direction', () => {
		expect(radioStepForKey('ArrowRight')).toBe(1);
		expect(radioStepForKey('ArrowDown')).toBe(1);
		expect(radioStepForKey('ArrowLeft')).toBe(-1);
		expect(radioStepForKey('ArrowUp')).toBe(-1);
		expect(radioStepForKey('Enter')).toBeNull();
	});
});
