import { createQuery, type QueryClient } from '@tanstack/svelte-query';
import { fetchModuleStatus } from '../data/module-status.api';
import type { GroupRoute } from '../domain/module-status';

export const moduleStatusKeys = {
	all: ['module-status'] as const
};

/** Module status of this deployment. `data` stays `undefined` while it loads and when it fails. */
export const useModuleStatus = () =>
	createQuery(() => ({
		queryKey: moduleStatusKeys.all,
		queryFn: () => fetchModuleStatus(),
		// It changes only when the server restarts (FR-15).
		staleTime: 5 * 60 * 1000,
		// Each page mounts a menu again: with FastAPI down, that must not be a request every time.
		retryOnMount: false
	}));

/**
 * The path the data of a migrating group takes here (FR-14). Ask once per action and keep to the
 * answer. It waits while the status loads and uses the last one known after that.
 *
 * `legacy` when the status cannot be read: going back to the old path must also work while FastAPI
 * is down, and both paths store the same documents.
 */
export async function routeOfGroup(queryClient: QueryClient, group: string): Promise<GroupRoute> {
	try {
		const status = await queryClient.ensureQueryData({
			queryKey: moduleStatusKeys.all,
			queryFn: () => fetchModuleStatus(),
			retry: false
		});
		return status.routes[group] ?? 'legacy';
	} catch {
		return 'legacy';
	}
}
