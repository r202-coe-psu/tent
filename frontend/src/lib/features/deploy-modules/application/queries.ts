import { createQuery } from '@tanstack/svelte-query';
import { fetchModuleStatus } from '../data/module-status.api';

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
