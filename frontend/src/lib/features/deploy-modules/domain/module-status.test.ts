import { describe, expect, it } from 'vitest';
import { MODULE_STATUS_ANSWERS, centralWithout } from '$lib/testing/module-status-answers';
import {
	CENTRAL_ONLY_PAGES,
	MODULE_OF_PAGE,
	isPageOffered,
	moduleStatusSchema
} from './module-status';

const M6 = '/back-office/onedata/m6';
const PAGES = Object.entries(MODULE_OF_PAGE);
/** The pages a centre has too. */
const EDGE_PAGES = ['/back-office/incidents'];

describe('MODULE_OF_PAGE', () => {
	it.each(PAGES)('%s names a module FastAPI knows (%s)', (_, module) => {
		expect(MODULE_STATUS_ANSWERS.central.modules).toHaveProperty(module);
	});
});

describe('isPageOffered', () => {
	it.each(PAGES)(
		'%s is offered on central, and on edge only if it is a page of a centre',
		(page) => {
			expect(isPageOffered(page, MODULE_STATUS_ANSWERS.central)).toBe(true);
			expect(isPageOffered(page, MODULE_STATUS_ANSWERS.edge)).toBe(EDGE_PAGES.includes(page));
		}
	);

	it.each(PAGES)('%s is off where its module (%s) is', (page, module) => {
		expect(isPageOffered(page, centralWithout(module))).toBe(false);
	});

	it('follows the module of the page and no other', () => {
		expect(isPageOffered(M6, centralWithout('integrations_m6'))).toBe(false);
		expect(isPageOffered(M6, centralWithout('integrations_m5', 'donations'))).toBe(true);
	});

	it('covers the pages below, the query, and no neighbour with the same start', () => {
		const status = MODULE_STATUS_ANSWERS.edge;
		expect(isPageOffered(`${M6}/`, status)).toBe(false);
		expect(isPageOffered(`${M6}?tab=cart`, status)).toBe(false);
		expect(isPageOffered('/onsite/unassigned/abc/report-in', status)).toBe(false);
		expect(isPageOffered(`${M6}x`, status)).toBe(true);
		expect(isPageOffered('/back-office/referralsx', status)).toBe(true);
	});

	it.each(CENTRAL_ONLY_PAGES)('%s is offered on central only', (page) => {
		for (const href of [page, `${page}/new`, `${page}?from=x`]) {
			expect(isPageOffered(href, MODULE_STATUS_ANSWERS.central), href).toBe(true);
			expect(isPageOffered(href, MODULE_STATUS_ANSWERS.edge), href).toBe(false);
			expect(isPageOffered(href, undefined), href).toBe(true);
		}
	});

	it('offers a page with no module, whatever is off', () => {
		for (const page of ['/portal', '/back-office/stock-donations', '/back-office/volunteers']) {
			expect(isPageOffered(page, MODULE_STATUS_ANSWERS.edge), page).toBe(true);
		}
	});

	it('offers everything while the status is unknown, and a module it does not name', () => {
		expect(isPageOffered(M6, undefined)).toBe(true);
		expect(isPageOffered(M6, { ...MODULE_STATUS_ANSWERS.edge, modules: {} })).toBe(true);
	});

	it('offers a read-only module', () => {
		const status = centralWithout();
		status.modules.integrations_m6 = 'readonly';
		expect(isPageOffered(M6, status)).toBe(true);
	});
});

it.each(['central', 'edge'] as const)('the schema takes the answer of %s', (profile) => {
	expect(moduleStatusSchema.parse(MODULE_STATUS_ANSWERS[profile])).toEqual(
		MODULE_STATUS_ANSWERS[profile]
	);
});
