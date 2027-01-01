import {
	createMutation,
	createQuery,
	useQueryClient,
	type QueryClient
} from '@tanstack/svelte-query';
import { getShelterDb } from '$lib/db/shelter';
import {
	subscribeDataChanges,
	type SubscribeDataChangesHandle
} from '$lib/db/subscribe-data-changes';
import { INCIDENT_DOC_TYPE, type IncidentCreateData } from '../domain/incident';
import type { IncidentAction } from '../domain/incident.operations';
import type { IncidentActor } from '../domain/incident.policy';
import { incidentRepository } from '../data/incident.adapter';
import { routeOfGroup } from '$lib/features/deploy-modules';
import { listShelterStaff } from '$lib/features/users';

export type { IncidentAction };

export const incidentKeys = {
	all: ['incidents'] as const,
	list: (shelterCode: string) => [...incidentKeys.all, shelterCode, 'list'] as const,
	detail: (shelterCode: string, id: string) =>
		[...incidentKeys.all, shelterCode, 'detail', id] as const
};

/**
 * Not under `incidentKeys.all` on purpose — every incident change invalidates that prefix, and
 * the directory endpoint scans all of `_users` server-side.
 */
export const shelterStaffKeys = {
	list: (shelterCode: string, capabilities?: readonly string[]) =>
		['shelter-staff', shelterCode, capabilities?.join(',') ?? 'all'] as const
};

/** One adapter per call, chosen before its first request, so no action is written over two paths. */
const incidentsOf = async (queryClient: QueryClient, shelterCode: string) =>
	incidentRepository(await routeOfGroup(queryClient, 'incidents'), shelterCode);

export const useIncidents = (shelterCode: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: incidentKeys.list(shelterCode()),
		queryFn: async ({ client }) => (await incidentsOf(client, shelterCode())).list(),
		enabled: enabled()
	}));

export const useIncident = (shelterCode: () => string, id: () => string) =>
	createQuery(() => {
		const incidentId = id();
		return {
			queryKey: incidentKeys.detail(shelterCode(), incidentId),
			queryFn: async ({ client }) => (await incidentsOf(client, shelterCode())).get(incidentId),
			enabled: !!incidentId
		};
	});

export const useShelterStaff = (shelterCode: () => string, capabilities?: readonly string[]) =>
	createQuery(() => ({
		queryKey: shelterStaffKeys.list(shelterCode(), capabilities),
		queryFn: () => listShelterStaff(shelterCode(), capabilities),
		staleTime: 5 * 60_000
	}));

export const useCreateIncident = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: async ({ data, actor }: { data: IncidentCreateData; actor: IncidentActor }) =>
			(await incidentsOf(queryClient, actor.shelterCode)).create(data, actor),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: incidentKeys.all })
	}));
};

export const useIncidentAction = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: async ({
			id,
			action,
			actor
		}: {
			id: string;
			action: IncidentAction;
			actor: IncidentActor;
		}) => (await incidentsOf(queryClient, actor.shelterCode)).act(id, action, actor),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: incidentKeys.all })
	}));
};

/** Push invalidation from the shelter DB changes feed — never poll. */
export function startIncidentLiveQuery(queryClient: QueryClient): SubscribeDataChangesHandle {
	return subscribeDataChanges(queryClient, getShelterDb, (type) =>
		type === INCIDENT_DOC_TYPE ? [incidentKeys.all] : []
	);
}
