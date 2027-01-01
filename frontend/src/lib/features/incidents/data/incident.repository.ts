import type { IncidentCreateData, ShelterIncident } from '../domain/incident';
import type { IncidentAction } from '../domain/incident.operations';
import type { IncidentActor } from '../domain/incident.policy';

/** Repository contract for `shelter_incident` docs in the active shelter database. */
export interface IncidentRepository {
	list(): Promise<ShelterIncident[]>;
	get(id: string): Promise<ShelterIncident | null>;
	/** Mint `incident_no`, stamp the creator as owner, persist. */
	create(data: IncidentCreateData, actor: IncidentActor): Promise<ShelterIncident>;
	/**
	 * One action on an existing record, checked against its latest revision. When somebody else
	 * wrote first it is checked and applied once more.
	 */
	act(id: string, action: IncidentAction, actor: IncidentActor): Promise<ShelterIncident>;
}
