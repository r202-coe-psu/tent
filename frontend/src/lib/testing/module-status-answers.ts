import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ModuleStatus } from '$lib/features/deploy-modules';

/**
 * What FastAPI answers to `GET /api/v1/modules` with the default flags of each profile. The same
 * file is asserted against the endpoint in `backend/tests/test_module_status.py`.
 */
export const MODULE_STATUS_ANSWERS = JSON.parse(
	readFileSync(resolve(process.cwd(), '..', 'backend/tests/fixtures/module_status.json'), 'utf8')
) as Record<'central' | 'edge', ModuleStatus>;

/** The `central` answer with some modules turned off, as `MODULES_OFF` does. */
export const centralWithout = (...names: string[]): ModuleStatus => ({
	...MODULE_STATUS_ANSWERS.central,
	modules: {
		...MODULE_STATUS_ANSWERS.central.modules,
		...Object.fromEntries(names.map((name) => [name, 'off' as const]))
	}
});
