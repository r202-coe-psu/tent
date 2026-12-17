import { describe, expect, it } from 'vitest';
import {
	DEFAULT_PROFILE_TAB,
	parseProfileTab,
	serializeProfileTab,
	visibleProfileTabs
} from './evacuee-profile-tabs';

describe('visibleProfileTabs', () => {
	it('lists the five tabs in design order when the viewer cannot access incidents', () => {
		expect(visibleProfileTabs({ canSeeIncidents: false })).toEqual([
			'general',
			'health',
			'family',
			'food',
			'consent'
		]);
	});

	it('inserts the incidents tab before consent when the viewer can access incidents', () => {
		expect(visibleProfileTabs({ canSeeIncidents: true })).toEqual([
			'general',
			'health',
			'family',
			'food',
			'incidents',
			'consent'
		]);
	});
});

describe('parseProfileTab', () => {
	it('returns a visible tab id from the URL value', () => {
		expect(parseProfileTab('family', { canSeeIncidents: false })).toBe('family');
	});

	it('falls back to the default tab for a missing or unknown value', () => {
		expect(parseProfileTab(null, { canSeeIncidents: true })).toBe(DEFAULT_PROFILE_TAB);
		expect(parseProfileTab('nope', { canSeeIncidents: true })).toBe('general');
	});

	it('falls back to the default tab when the tab exists but is hidden from the viewer', () => {
		expect(parseProfileTab('incidents', { canSeeIncidents: false })).toBe('general');
		expect(parseProfileTab('incidents', { canSeeIncidents: true })).toBe('incidents');
	});
});

describe('serializeProfileTab', () => {
	it('adds the tab and keeps other query params', () => {
		expect(serializeProfileTab('?from=%2Fonsite%2Fpeople', 'health')).toBe(
			'?from=%2Fonsite%2Fpeople&tab=health'
		);
	});

	it('replaces an existing tab param', () => {
		expect(serializeProfileTab('?tab=general&x=1', 'consent')).toBe('?x=1&tab=consent');
	});

	it('works from an empty search string', () => {
		expect(serializeProfileTab('', 'food')).toBe('?tab=food');
	});

	it('drops the tab param but keeps the rest when the tab is null', () => {
		expect(serializeProfileTab('?from=%2Fx&tab=health', null)).toBe('?from=%2Fx');
		expect(serializeProfileTab('?tab=health', null)).toBe('');
	});
});
