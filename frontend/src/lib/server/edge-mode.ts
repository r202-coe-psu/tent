import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { EDGE_USERS_READONLY_MESSAGE } from '$lib/auth/edge-readonly';
import { ServiceError } from '$lib/server/couch-admin';

const PROFILES = ['central', 'edge'];

const deployProfile = (): string => env.DEPLOY_PROFILE?.trim() ?? '';

/**
 * Whether this server runs at a shelter (edge) and not at the central site.
 *
 * `DEPLOY_PROFILE=edge` says so (FR-18), and so does the older `EDGE_MODE=true` (CR-171 FR-13). When
 * they disagree the answer is edge: refusing an account change is visible and harmless, while one
 * written at an edge locks the account out (see `assertUsersWritable`).
 */
export function isEdgeMode(): boolean {
	return deployProfile() === 'edge' || env.EDGE_MODE === 'true';
}

/**
 * Called when the server starts: a profile that is missing or misspelt must stop it there, not make
 * an edge behave as central (FR-9). Only `pnpm dev` may leave both variables unset.
 */
export function checkDeployProfile(): void {
	const profile = deployProfile();
	if (PROFILES.includes(profile)) return;
	if (!profile && (dev || env.EDGE_MODE === 'true')) return;
	throw new Error(
		`DEPLOY_PROFILE ${profile ? `is '${profile}'` : 'is empty'}; accepted values: ${PROFILES.join(', ')}`
	);
}

/**
 * `_users` flows central → edge only (`users_<code>_pull`), so a write at the edge conflicts with the
 * next pulled revision. Call as the FIRST line of every BFF writer of `_users`.
 */
export function assertUsersWritable(): void {
	if (isEdgeMode()) {
		throw new ServiceError('FORBIDDEN', EDGE_USERS_READONLY_MESSAGE);
	}
}
