import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({}) as Record<string, string | undefined>);
const app = vi.hoisted(() => ({ dev: false }));
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$app/environment', () => app);

import {
	checkModuleRoutes,
	fastapiStaffUrl,
	groupOf,
	parseModuleRoutes,
	routeOf
} from './module-routes';

/** Shared with `backend/tests/test_module_registry.py`. */
const CASES = JSON.parse(
	readFileSync(
		new URL('../../../../../backend/tests/fixtures/module_routes_cases.json', import.meta.url),
		'utf8'
	)
) as {
	defaults: Record<string, string>;
	valid: { value: string; routes: Record<string, string> }[];
	invalid: string[];
};

beforeEach(() => {
	env.MODULE_ROUTES = undefined;
	env.FASTAPI_STAFF_URL = undefined;
	app.dev = false;
});

describe('MODULE_ROUTES', () => {
	it.each(CASES.valid)('reads "$value" as FastAPI does', ({ value, routes }) => {
		expect(parseModuleRoutes(value)).toEqual({ ...CASES.defaults, ...routes });
	});

	it.each(CASES.invalid)('refuses "%s" as FastAPI does', (value) => {
		expect(() => parseModuleRoutes(value)).toThrow('MODULE_ROUTES');
	});

	it('falls back to the defaults when it is not set', () => {
		expect(routeOf('couch')).toBe(CASES.defaults.couch);
	});
});

describe('checkModuleRoutes', () => {
	it('stops on a wrong value', () => {
		env.MODULE_ROUTES = 'couch=node';
		expect(checkModuleRoutes).toThrow("'node'");
	});

	it('needs FASTAPI_STAFF_URL only once a group runs in FastAPI', () => {
		env.MODULE_ROUTES = 'couch=legacy,incidents=legacy';
		expect(checkModuleRoutes).not.toThrow();
		env.MODULE_ROUTES = 'couch=legacy';
		expect(checkModuleRoutes).toThrow('FASTAPI_STAFF_URL');
		env.FASTAPI_STAFF_URL = 'http://fastapi-staff:9000';
		expect(checkModuleRoutes).not.toThrow();
	});

	it('stops a built server that has no FASTAPI_STAFF_URL, by default too', () => {
		expect(checkModuleRoutes).toThrow('FASTAPI_STAFF_URL');
		env.FASTAPI_STAFF_URL = ' ';
		expect(checkModuleRoutes).toThrow('FASTAPI_STAFF_URL');
	});

	it('uses the port of run-dev-staff in `pnpm dev`', () => {
		app.dev = true;
		expect(checkModuleRoutes).not.toThrow();
		expect(fastapiStaffUrl().origin).toBe('http://localhost:9002');
		env.FASTAPI_STAFF_URL = 'http://fastapi-staff:9000';
		expect(fastapiStaffUrl().origin).toBe('http://fastapi-staff:9000');
	});

	it.each([
		'fastapi-staff:9000',
		'ftp://fastapi-staff',
		'http://fastapi-staff:9000/api',
		'http://fastapi-staff:9000/?x=1',
		'http://user:hunter2@fastapi-staff:9000'
	])('refuses FASTAPI_STAFF_URL=%s without repeating it', (url) => {
		env.MODULE_ROUTES = 'couch=fastapi';
		env.FASTAPI_STAFF_URL = url;
		expect(checkModuleRoutes).toThrow(/^FASTAPI_STAFF_URL must be/);
		expect(checkModuleRoutes).not.toThrow('hunter2');
	});
});

describe('groupOf', () => {
	it.each(['/api/couch', '/api/couch/', '/api/couch/_session', '/api/couch/../x'])(
		'%s is couch',
		(path) => expect(groupOf(path)).toBe('couch')
	);

	it.each(['/api/v1/incidents', '/api/v1/incidents/shelter_incident%3A01A/actions'])(
		'%s is incidents',
		(path) => expect(groupOf(path)).toBe('incidents')
	);

	it.each(['/api/couchdb', '/API/couch/_up', '/api/%63ouch/_up', '//api/couch/_up', '/api/v1/me'])(
		'%s is in no group',
		(path) => expect(groupOf(path)).toBeNull()
	);
});
