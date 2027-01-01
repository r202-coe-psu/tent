import type { Repository } from '$lib/db/repository';
import { ConflictError } from '$lib/utils/errors';
import {
	INCIDENT_DOC_TYPE,
	isShelterIncident,
	nextIncidentNo,
	type IncidentCreateData,
	type ShelterIncident
} from '../domain/incident';
import {
	applyIncidentAction,
	createIncident,
	type IncidentAction
} from '../domain/incident.operations';
import type { IncidentActor } from '../domain/incident.policy';
import type { IncidentRepository } from './incident.repository';

/**
 * Remote CouchDB implementation — reads/writes one shelter DB with the session
 * cookie. Authorization is enforced again by `_design/access` (validate_doc_update).
 */
export class IncidentRemoteRepository implements IncidentRepository {
	constructor(private readonly repo: Repository) {}

	list(): Promise<ShelterIncident[]> {
		return this.repo.allByType(INCIDENT_DOC_TYPE, isShelterIncident);
	}

	async get(id: string): Promise<ShelterIncident | null> {
		const doc = await this.repo.get<ShelterIncident>(id);
		return isShelterIncident(doc) ? doc : null;
	}

	async create(data: IncidentCreateData, actor: IncidentActor): Promise<ShelterIncident> {
		const existing = await this.repo.allByType(INCIDENT_DOC_TYPE, isShelterIncident);
		const incidentNo = nextIncidentNo(
			existing.map((i) => i.incident_no),
			new Date()
		);
		return this.repo.put(createIncident(data, actor, incidentNo));
	}

	async act(id: string, action: IncidentAction, actor: IncidentActor): Promise<ShelterIncident> {
		for (let attempt = 0; ; attempt++) {
			const current = await this.get(id);
			if (!current) throw new Error('ไม่พบบันทึกเหตุการณ์นี้');
			try {
				return await this.repo.put(applyIncidentAction(current, action, actor));
			} catch (err) {
				if (err instanceof ConflictError && attempt === 0) continue;
				throw err;
			}
		}
	}
}
