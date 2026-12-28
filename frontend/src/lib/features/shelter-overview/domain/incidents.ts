import {
	countIncidentsByStatus,
	filterIncidents,
	incidentTitle,
	sortIncidents,
	type IncidentSeverity,
	type IncidentStatus,
	type ShelterIncident
} from '$lib/features/incidents';

/** The statuses of a case that is not over, in the order work moves through them. */
export const OPEN_INCIDENT_STATUSES = [
	'reported',
	'action_in_progress',
	'resolved'
] as const satisfies readonly IncidentStatus[];
export type OpenIncidentStatus = (typeof OPEN_INCIDENT_STATUSES)[number];

const TOP_COUNT = 4;

/** One case as the overview shows it. It names neither the reporter nor the respondent. */
export interface IncidentRow {
	id: string;
	title: string;
	severity: IncidentSeverity;
	status: OpenIncidentStatus;
	place: string;
	owner: string;
	openedAt: number;
}

export interface IncidentOverview {
	open: number;
	counts: Record<OpenIncidentStatus, number>;
	/** The most severe open cases, in the order of the incident list. */
	top: IncidentRow[];
}

export function incidentOverview(
	incidents: readonly ShelterIncident[],
	/** Only for the owner's name: an account that is missing here shows as itself. */
	staff: readonly { name: string; display_name?: string | null }[] = []
): IncidentOverview {
	const ownerNames = new Map(staff.map(({ name, display_name }) => [name, display_name ?? name]));
	const { reported, action_in_progress, resolved } = countIncidentsByStatus(incidents);
	const open = filterIncidents(incidents, { status: 'open', severity: 'all', category: 'all' });
	return {
		open: open.length,
		counts: { reported, action_in_progress, resolved },
		top: sortIncidents(open)
			.slice(0, TOP_COUNT)
			.map((incident) => ({
				id: incident._id,
				title: incidentTitle(incident),
				severity: incident.severity,
				status: incident.current_status as OpenIncidentStatus,
				place: incident.location_detail,
				owner: ownerNames.get(incident.assigned_to) ?? incident.assigned_to,
				openedAt: Date.parse(incident.created_at)
			}))
	};
}
