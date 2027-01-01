import { staffApi, type StaffApiOptions } from '$lib/api/staff';
import { makeDocId } from '$lib/db/model';
import { NotFoundError } from '$lib/utils/errors';
import {
	INCIDENT_DOC_TYPE,
	type IncidentCreateData,
	type ShelterIncident
} from '../domain/incident';
import type { IncidentAction } from '../domain/incident.operations';
import type { IncidentRepository } from './incident.repository';

/**
 * FastAPI implementation — `/api/v1/incidents`. FastAPI checks the rules and knows who acts from the
 * session, so the `actor` of the interface is not sent.
 */
export class IncidentApiRepository implements IncidentRepository {
	constructor(
		private readonly shelterCode: string,
		private readonly fetchFn?: typeof fetch
	) {}

	async list(): Promise<ShelterIncident[]> {
		return (await this.request<{ items: ShelterIncident[] }>('')).items;
	}

	async get(id: string): Promise<ShelterIncident | null> {
		return this.request<ShelterIncident>(`/${encodeURIComponent(id)}`).catch((error) => {
			if (error instanceof NotFoundError) return null;
			throw error;
		});
	}

	create(data: IncidentCreateData): Promise<ShelterIncident> {
		const body = {
			...data,
			id: makeDocId(INCIDENT_DOC_TYPE),
			occurred_at: new Date(data.occurred_at).toISOString()
		};
		// The id makes it repeatable: the second request finds the incident of the first.
		return this.request('', { method: 'POST', body, repeatable: true });
	}

	async act(id: string, { kind, ...fields }: IncidentAction): Promise<ShelterIncident> {
		const path = `/${encodeURIComponent(id)}/actions`;
		const body = { action: kind, ...fields };
		return this.request<ShelterIncident>(path, { method: 'POST', body }).catch((error) => {
			if (error instanceof NotFoundError) throw new Error('ไม่พบบันทึกเหตุการณ์นี้');
			throw error;
		});
	}

	private request<T>(path: string, options: StaffApiOptions = {}): Promise<T> {
		return staffApi(`/api/v1/incidents${path}`, {
			query: { shelter_code: this.shelterCode },
			fetchFn: this.fetchFn,
			...options
		});
	}
}
