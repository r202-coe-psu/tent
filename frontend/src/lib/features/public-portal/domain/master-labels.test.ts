import { describe, expect, it } from 'vitest';
import { resolveMasterLabel, shelterTypeLabel, toLabelMap } from './master-labels';

describe('toLabelMap', () => {
	it('indexes code → label by language and skips empty rows', () => {
		expect(
			toLabelMap(
				[
					{ code: 'item_a', label_th: 'ผู้สูงอายุ', label_en: 'Elderly' },
					{ code: '', label_th: 'x', label_en: 'x' },
					{ code: 'item_b', label_th: '', label_en: '' }
				],
				'th'
			)
		).toEqual({ item_a: 'ผู้สูงอายุ' });

		expect(
			toLabelMap([{ code: 'item_a', label_th: 'ผู้สูงอายุ', label_en: 'Elderly' }], 'en')
		).toEqual({ item_a: 'Elderly' });
	});

	it('returns an empty object for nullish input', () => {
		expect(toLabelMap(null)).toEqual({});
		expect(toLabelMap(undefined)).toEqual({});
	});
});

describe('resolveMasterLabel', () => {
	const labels = { item_a: 'ผู้สูงอายุ', item_b: 'โรงเรียน' };

	it('returns the master-data label when present', () => {
		expect(resolveMasterLabel('item_a', labels)).toBe('ผู้สูงอายุ');
	});

	it('falls back to legacy maps for old free-text / slug values', () => {
		expect(resolveMasterLabel('elderly', labels, { elderly: 'ผู้สูงอายุ' })).toBe('ผู้สูงอายุ');
		expect(resolveMasterLabel('วัด', labels)).toBe('วัด');
	});

	it('never surfaces unresolved ULIDs to citizens', () => {
		expect(resolveMasterLabel('item_missing', labels)).toBe('');
		expect(resolveMasterLabel('item_a', undefined)).toBe('');
	});

	it('returns empty for nullish codes', () => {
		expect(resolveMasterLabel(null, labels)).toBe('');
		expect(resolveMasterLabel(undefined, labels)).toBe('');
	});
});

describe('shelterTypeLabel', () => {
	it('prefers the master-data label in either language', () => {
		expect(shelterTypeLabel('item_a', { item_a: 'School' }, 'en')).toBe('School');
	});

	it('translates legacy Thai free text to English only when the language is en', () => {
		expect(shelterTypeLabel('วัด', undefined, 'en')).toBe('Temple');
		expect(shelterTypeLabel('วัด', undefined, 'th')).toBe('วัด');
	});

	it('translates both the pre-#1717 and the current evacuation-centre term', () => {
		expect(shelterTypeLabel('ศูนย์อพยพ', undefined, 'en')).toBe('Evacuation Center');
		expect(shelterTypeLabel('ศูนย์พักพิง', undefined, 'en')).toBe('Evacuation Center');
	});

	it('hides unknown ULID codes and empty values', () => {
		expect(shelterTypeLabel('item_missing', {}, 'en')).toBe('');
		expect(shelterTypeLabel(null, {}, 'th')).toBe('');
	});
});
