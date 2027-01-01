import { createRemoteRepository } from '$lib/db/repository';
import { getShelterDb } from '$lib/db/shelter';
import type { GroupRoute } from '$lib/features/deploy-modules';
import { IncidentApiRepository } from './incident.api';
import { IncidentRemoteRepository } from './incident.remote';
import type { IncidentRepository } from './incident.repository';

/** The incidents of one shelter, over the path this deployment uses for them. */
export const incidentRepository = (route: GroupRoute, shelterCode: string): IncidentRepository =>
	route === 'fastapi'
		? new IncidentApiRepository(shelterCode)
		: new IncidentRemoteRepository(createRemoteRepository(getShelterDb(shelterCode)));
