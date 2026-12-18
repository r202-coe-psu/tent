import { AUDIT_ACTIONS, type AuditAction } from './audit-event';
import { AUDIT_MODULES, type AuditModule } from '$lib/features/shared/domain/audit-module';
import type { AuditLogFilters } from './audit-query';

export type AuditFilterForm = {
	entity_type: string;
	action: string;
	module: string;
	actor: string;
	from_date: string;
	to_date: string;
	shelter_code: string;
};

export const EMPTY_AUDIT_FILTER_FORM: AuditFilterForm = {
	entity_type: '',
	action: '',
	module: '',
	actor: '',
	from_date: '',
	to_date: '',
	shelter_code: ''
};

const FORM_KEYS = Object.keys(EMPTY_AUDIT_FILTER_FORM) as Array<keyof AuditFilterForm>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The address bar can hold a day that does not exist, such as 2026-02-31. */
function isCalendarDay(value: string): boolean {
	const time = DATE.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
	return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export function auditFilterFormFromParams(params: URLSearchParams): AuditFilterForm {
	const form = { ...EMPTY_AUDIT_FILTER_FORM };
	for (const key of FORM_KEYS) form[key] = params.get(key)?.trim() ?? '';
	if (!(AUDIT_ACTIONS as readonly string[]).includes(form.action)) form.action = '';
	if (!(AUDIT_MODULES as readonly string[]).includes(form.module)) form.module = '';
	if (!isCalendarDay(form.from_date)) form.from_date = '';
	if (!isCalendarDay(form.to_date)) form.to_date = '';
	if (form.from_date && form.to_date && form.from_date > form.to_date) form.to_date = '';
	return form;
}

/** The page in the address bar; anything but a whole number from 1 up is the first page. */
export function auditPageFromParams(params: URLSearchParams): number {
	const value = params.get('page') ?? '';
	return /^[1-9]\d{0,5}$/.test(value) ? Number(value) : 1;
}

/** The first page is left out, so the plain address stays the first page. */
export function auditFilterFormToParams(form: AuditFilterForm, page = 1): URLSearchParams {
	const params = new URLSearchParams();
	for (const key of FORM_KEYS) {
		const value = form[key].trim();
		if (value) params.set(key, value);
	}
	if (page > 1) params.set('page', String(page));
	return params;
}

export function auditFiltersFromForm(
	form: AuditFilterForm,
	forcedShelterCode: string | null
): AuditLogFilters {
	return {
		entity_type: form.entity_type || undefined,
		action: (form.action || undefined) as AuditAction | undefined,
		module: (form.module || undefined) as AuditModule | undefined,
		actor: form.actor.trim() || undefined,
		from: form.from_date ? new Date(`${form.from_date}T00:00:00+07:00`).toISOString() : undefined,
		to: form.to_date ? new Date(`${form.to_date}T23:59:59.999+07:00`).toISOString() : undefined,
		shelter_code: forcedShelterCode ?? (form.shelter_code.trim() || undefined)
	};
}
