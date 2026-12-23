import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';
import { fetchAuditActors, fetchAuditLog } from '../data/audit-log.api';
import type { AuditLogFilters, AuditLogPage } from '../domain/audit-query';

export const auditLogKeys = {
	all: ['audit-log'] as const,
	list: (filters: AuditLogFilters) => [...auditLogKeys.all, 'list', filters] as const,
	history: (filters: AuditLogFilters) => [...auditLogKeys.all, 'history', filters] as const,
	actors: (shelterCode: string | undefined) =>
		[...auditLogKeys.all, 'actors', shelterCode ?? null] as const
};

/** One numbered page; the previous one stays on screen while the next loads. */
export const useAuditLogPage = (
	filters: () => AuditLogFilters,
	enabled: () => boolean = () => true
) =>
	createQuery(() => {
		const current = filters();
		return {
			queryKey: auditLogKeys.list(current),
			queryFn: () => fetchAuditLog(current),
			placeholderData: keepPreviousData,
			// New entries come from every screen, so opening the page always reads again.
			staleTime: 0,
			enabled: enabled()
		};
	});

/** Pages appended one after another, for a "load more" list. */
export const useAuditLog = (
	filters: () => AuditLogFilters & { limit: number },
	enabled: () => boolean = () => true
) =>
	createInfiniteQuery(() => {
		const current = filters();
		return {
			queryKey: auditLogKeys.history(current),
			initialPageParam: 1,
			queryFn: ({ pageParam }: { pageParam: number }) =>
				fetchAuditLog({ ...current, page: pageParam }),
			getNextPageParam: (last: AuditLogPage, _all: AuditLogPage[], page: number) =>
				page * current.limit < last.total ? page + 1 : undefined,
			enabled: enabled()
		};
	});

export const useAuditActors = (
	shelterCode: () => string | undefined,
	enabled: () => boolean = () => true
) =>
	createQuery(() => {
		const code = shelterCode();
		return {
			queryKey: auditLogKeys.actors(code),
			queryFn: () => fetchAuditActors(code),
			enabled: enabled()
		};
	});

/*
 * Names for codes an entry links to. The shelters and people modules import the audit log, so
 * they are loaded on first use instead of imported here: a static import would be a cycle.
 */
export const useAuditZoneNames = (shelterCode: () => string | null) =>
	createQuery(() => ({
		queryKey: ['audit-log', 'zones', shelterCode()] as const,
		queryFn: async () => {
			const { sheltersRepository } = await import('$lib/features/shelters');
			const shelter = await sheltersRepository().getShelter(shelterCode() ?? '');
			return (shelter.zones ?? []).map((z) => ({ code: z.code, name: z.name }));
		},
		enabled: Boolean(shelterCode()),
		staleTime: 5 * 60_000
	}));

export const useAuditHouseholdLabel = (id: () => string, shelterCode: () => string | null) =>
	createQuery(() => ({
		queryKey: ['audit-log', 'household', shelterCode(), id()] as const,
		queryFn: async () => {
			const { peopleRepository } = await import('$lib/features/people');
			const household = await peopleRepository(shelterCode() ?? undefined).getHousehold(id());
			return household?.label ?? null;
		},
		enabled: Boolean(id() && shelterCode()),
		staleTime: 5 * 60_000
	}));
