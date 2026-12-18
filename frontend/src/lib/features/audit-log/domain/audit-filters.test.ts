import { describe, expect, it } from 'vitest';
import {
	auditFilterFormFromParams,
	auditFilterFormToParams,
	auditFiltersFromForm,
	auditPageFromParams,
	EMPTY_AUDIT_FILTER_FORM
} from './audit-filters';

describe('audit filter form', () => {
	it('reads the URL and drops invalid values', () => {
		const form = auditFilterFormFromParams(
			new URLSearchParams('action=hack&from_date=2026-11-01&to_date=yesterday&actor=sm')
		);
		expect(form).toEqual({ ...EMPTY_AUDIT_FILTER_FORM, actor: 'sm', from_date: '2026-11-01' });
	});

	it('keeps a known module and drops an unknown one', () => {
		const read = (search: string) => auditFilterFormFromParams(new URLSearchParams(search));
		expect(read('module=kitchen').module).toBe('kitchen');
		expect(read('module=billing').module).toBe('');
		expect(auditFilterFormToParams({ ...EMPTY_AUDIT_FILTER_FORM, module: 'pr' }).toString()).toBe(
			'module=pr'
		);
		expect(auditFiltersFromForm({ ...EMPTY_AUDIT_FILTER_FORM, module: 'pr' }, null).module).toBe(
			'pr'
		);
		expect(auditFiltersFromForm(EMPTY_AUDIT_FILTER_FORM, null).module).toBeUndefined();
	});

	it('drops days that do not exist and an end before the start', () => {
		const read = (search: string) => auditFilterFormFromParams(new URLSearchParams(search));
		expect(read('from_date=2026-13-01&to_date=2026-02-31')).toEqual(EMPTY_AUDIT_FILTER_FORM);
		expect(read('from_date=2026-11-18&to_date=2026-11-17')).toMatchObject({
			from_date: '2026-11-18',
			to_date: ''
		});
	});

	it('writes only filled values back to the URL', () => {
		expect(
			auditFilterFormToParams({ ...EMPTY_AUDIT_FILTER_FORM, entity_type: 'user' }).toString()
		).toBe('entity_type=user');
	});

	it.each([
		['', 1],
		['page=7', 7],
		['page=0', 1],
		['page=-2', 1],
		['page=1.5', 1],
		['page=abc', 1]
	])('reads the page from "%s"', (search, expected) => {
		expect(auditPageFromParams(new URLSearchParams(search))).toBe(expected);
	});

	it('writes the page after the filters, and leaves the first one out', () => {
		const form = { ...EMPTY_AUDIT_FILTER_FORM, action: 'update' };
		expect(auditFilterFormToParams(form, 2).toString()).toBe('action=update&page=2');
		expect(auditFilterFormToParams(form, 1).toString()).toBe('action=update');
	});

	it('turns Thai calendar days into a UTC range', () => {
		const filters = auditFiltersFromForm(
			{ ...EMPTY_AUDIT_FILTER_FORM, from_date: '2026-11-17', to_date: '2026-11-17' },
			null
		);
		expect(filters.from).toBe('2026-11-16T17:00:00.000Z');
		expect(filters.to).toBe('2026-11-17T16:59:59.999Z');
	});

	it('forces the manager shelter over the form value', () => {
		expect(
			auditFiltersFromForm({ ...EMPTY_AUDIT_FILTER_FORM, shelter_code: 'SH009' }, 'SH001')
				.shelter_code
		).toBe('SH001');
		expect(
			auditFiltersFromForm({ ...EMPTY_AUDIT_FILTER_FORM, shelter_code: 'SH009' }, null).shelter_code
		).toBe('SH009');
	});
});
