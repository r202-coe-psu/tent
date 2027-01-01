/**
 * Which pages belong to a FastAPI module, and whether this deployment offers them (FR-13).
 *
 * Only for what to show. FastAPI refuses the requests of a disabled module by itself, and until its
 * answer is known every page counts as offered.
 */
import type { RouteId } from '$app/types';
import { z } from 'zod';

/** The answer of `GET /api/v1/modules`. */
export const moduleStatusSchema = z.object({
	profile: z.enum(['central', 'edge']),
	modules: z.record(z.string(), z.enum(['on', 'readonly', 'off'])),
	routes: z.record(z.string(), z.enum(['legacy', 'fastapi']))
});
export type ModuleStatus = z.infer<typeof moduleStatusSchema>;
export type GroupRoute = ModuleStatus['routes'][string];

type StaffPath<Id extends string = RouteId> = Id extends `/(protected)${infer Path}` ? Path : never;

/**
 * The module each page cannot work without, the pages below it included. Menus and direct URLs both
 * read it. Names are those of `MODULES` in `backend/apiapp/core/modules.py`.
 *
 * Leave a page out when some of it works without the module, and when it has no module yet.
 */
export const MODULE_OF_PAGE = {
	'/back-office/incidents': 'incidents',
	'/back-office/onedata/m6': 'integrations_m6',
	'/onsite/unassigned': 'unassigned_registrations',
	'/system-management/api-keys': 'thirdparty_clients_admin',
	'/system-management/pre-registrations/unassigned': 'unassigned_registrations'
} as const satisfies Partial<Record<StaffPath, string>>;

/** False only when this deployment is known to have the module of this page off. */
export function isPageOffered(href: string, status: ModuleStatus | undefined): boolean {
	const [path] = href.split('?');
	for (const [page, module] of Object.entries(MODULE_OF_PAGE)) {
		if (path === page || path.startsWith(`${page}/`)) return status?.modules[module] !== 'off';
	}
	return true;
}
