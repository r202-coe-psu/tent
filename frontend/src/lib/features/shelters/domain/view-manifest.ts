import { AUDIT_VIEWS } from '$lib/features/shared/domain/audit-design';
import { SHELTER_DASHBOARD_VIEWS } from './views';

/**
 * Every Map/Reduce View of a `shelter_*` database lives in ONE design document.
 *
 * Keeping a single design document is a deliberate choice, not an accident: the
 * benefits of splitting per module (independent rebuild, independent `_rev`,
 * independent rollback) only materialise once several modules own views that
 * change on different schedules. Today there is one view set, so splitting would
 * buy nothing while forcing every consumer's query path to change — and a
 * consumer that gets a `404` from a path that moved is one silent `catch` away
 * from reporting "0 evacuees" while a shelter is full.
 */
export type CouchViewDefinition = {
	map: string;
	reduce?: string;
};

export type ShelterViewManifest = {
	version: number;
	designName: string;
	views: Record<string, CouchViewDefinition>;
};

/**
 * The manifest is the FULL view set of `_design/app`, not an additive fragment.
 * Deploying it replaces `views` wholesale — it never merges with whatever is
 * already on the server. Merging would make the deployed hash permanently
 * diverge from the manifest hash, which is the only thing verification has to
 * compare against, and retired views would linger forever.
 *
 * Consequence: CI/CD is the single writer of `_design/app`. A module that needs
 * a new view adds it here through a PR; it must not PUT a design document of
 * its own on the server.
 */
export const SHELTER_VIEW_MANIFEST: ShelterViewManifest = {
	// v3 (CR-170): demographics_by_age / demographics_by_country also count room_confirmed.
	// v4 (CR-170 amend): registrations_by_date_status also emits the `preregister` series.
	// v5 (CR-192): adds the station_logs_by_station view (station_log start/complete events).
	// v6 (#658): bulk_return_pool_item_totals (entry / move / void).
	// v7 (#821): donation_received_by_name / donation_received_by_item (received-donation search).
	// v8 (CR-226): occupancy_by_zone (per-zone occupancy widget).
	// v9 (#1502): demographics_by_country_age + prereg_by_created (system overview paging).
	// v10 (#1693): audit_by_occurred_at / audit_by_target / audit_by_actor.
	// v11: a per-department audit view; every audit view also emitted the department in its summary.
	// v12: the department view and the summary field are gone again; shelter databases redeploy.
	// v13: audit_by_type / audit_by_action / audit_by_type_action (filters past the window).
	// v14: audit_by_action / audit_by_type_action emit normalized view action (`create` / `other`).
	// v15 (CR-281): distribution_log_by_ticket / _by_ticket_item / _by_item_recipient,
	// stock_ledger_movements, volunteer_people.
	version: 15,
	designName: 'app',
	views: { ...SHELTER_DASHBOARD_VIEWS.views, ...AUDIT_VIEWS }
};
