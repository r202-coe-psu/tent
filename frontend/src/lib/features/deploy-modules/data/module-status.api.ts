import { moduleStatusSchema, type ModuleStatus } from '../domain/module-status';

const TIMEOUT_MS = 10_000;

/**
 * The error carries no `status` on purpose: the query client takes one with 401 or 403 for a sign
 * that the session expired, and this request must never be what opens the login modal.
 */
export async function fetchModuleStatus(fetchFn: typeof fetch = fetch): Promise<ModuleStatus> {
	const res = await fetchFn('/api/v1/modules', {
		headers: { Accept: 'application/json' },
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (!res.ok) throw new Error(`Module status is not available (${res.status})`);
	return moduleStatusSchema.parse(await res.json());
}
