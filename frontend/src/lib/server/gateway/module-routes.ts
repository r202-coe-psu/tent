import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';

/**
 * Where each migrating group runs (FR-14): on its old path in Node (`legacy`) or in FastAPI.
 *
 * FastAPI reads the same variable with the same rules (`backend/apiapp/core/modules.py`). Both are
 * tested against `backend/tests/fixtures/module_routes_cases.json`, defaults included.
 */
const ROUTES = ['legacy', 'fastapi'] as const;
export type Route = (typeof ROUTES)[number];

const GROUP_DEFAULTS = { couch: 'fastapi', incidents: 'fastapi' } as const satisfies Record<
	string,
	Route
>;
export type Group = keyof typeof GROUP_DEFAULTS;

/** The path of each group, as its module has it in `backend/apiapp/core/modules.py`. */
const GROUP_PREFIXES: Record<Group, string> = {
	couch: '/api/couch',
	incidents: '/api/v1/incidents'
};

const isGroup = (name: string): name is Group => Object.hasOwn(GROUP_DEFAULTS, name);
const isRoute = (name: string): name is Route => (ROUTES as readonly string[]).includes(name);

/** Parse `<group>=legacy|fastapi`, comma-separated. Throws on anything it does not know. */
export function parseModuleRoutes(value: string): Record<Group, Route> {
	const chosen: Partial<Record<Group, Route>> = {};
	for (const item of value.split(',').map((part) => part.trim())) {
		if (!item) continue;
		const at = item.indexOf('=');
		const group = (at < 0 ? item : item.slice(0, at)).trim();
		const route = at < 0 ? '' : item.slice(at + 1).trim();
		if (!isGroup(group)) {
			throw new Error(
				`MODULE_ROUTES has unknown group '${group}'; accepted groups: ${Object.keys(GROUP_DEFAULTS).join(', ')}`
			);
		}
		if (!isRoute(route)) {
			throw new Error(
				`MODULE_ROUTES has '${route}' for group '${group}'; accepted values: ${ROUTES.join(', ')}`
			);
		}
		if (group in chosen) {
			throw new Error(`MODULE_ROUTES names group '${group}' more than once`);
		}
		chosen[group] = route;
	}
	return { ...GROUP_DEFAULTS, ...chosen };
}

export function routeOf(group: Group): Route {
	return parseModuleRoutes(env.MODULE_ROUTES ?? '')[group];
}

/**
 * The document types of each group, as its module has them. While the group runs in FastAPI,
 * `/api/couch` does not write them (FR-25).
 */
const GROUP_DOC_TYPES: Partial<Record<Group, string[]>> = { incidents: ['shelter_incident'] };

export function movedDocTypes(): ReadonlySet<string> {
	const routes = parseModuleRoutes(env.MODULE_ROUTES ?? '');
	const groups = Object.entries(GROUP_DOC_TYPES) as [Group, string[]][];
	return new Set(groups.flatMap(([group, types]) => (routes[group] === 'fastapi' ? types : [])));
}

/**
 * The group a path belongs to, compared as written: FastAPI does not match `/API/couch` or
 * `/api/%63ouch` either.
 */
export function groupOf(path: string): Group | null {
	for (const [group, prefix] of Object.entries(GROUP_PREFIXES)) {
		if (path === prefix || path.startsWith(`${prefix}/`)) return group as Group;
	}
	return null;
}

/** Where `backend/scripts/run-dev-staff` and the dev compose file serve FastAPI `staff`. */
const DEV_STAFF_URL = 'http://localhost:9002';

/** FastAPI `staff`, as scheme, host and port. Only `pnpm dev` may leave it unset. */
export function fastapiStaffUrl(): URL {
	const problem = 'FASTAPI_STAFF_URL must be http(s)://host[:port] with no credential or path';
	const url = URL.parse(env.FASTAPI_STAFF_URL?.trim() || (dev ? DEV_STAFF_URL : ''));
	if (!url || !/^https?:$/.test(url.protocol)) throw new Error(problem);
	if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
		throw new Error(problem);
	}
	return url;
}

/** Called when the server starts, so that a wrong flag stops it there and not at a request. */
export function checkModuleRoutes(): void {
	const routes = Object.values(parseModuleRoutes(env.MODULE_ROUTES ?? ''));
	if (routes.includes('fastapi')) fastapiStaffUrl();
}
