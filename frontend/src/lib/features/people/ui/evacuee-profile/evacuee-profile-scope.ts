import { isSystemAdmin } from '$lib/auth/roles';

/**
 * Shelter a profile's scoped checks (history, incidents, referrals) run against: the evacuee's own
 * shelter first, the browsing context (selected shelter) otherwise. `null` when neither is known.
 */
export function profileShelterCode(
	evacueeShelterCode: string | null | undefined,
	contextShelterCode: string | null
): string | null {
	return (evacueeShelterCode?.trim() || contextShelterCode?.trim() || null)?.toUpperCase() ?? null;
}

/**
 * Shelter-scoped capability check that fails closed. The role helpers treat a missing shelter as
 * "any shelter", which would let a manager of another shelter through — so without a shelter only
 * a system admin passes.
 */
export function canAccessInShelter(
	roles: readonly string[],
	shelterCode: string | null,
	allowed: (roles: readonly string[], shelterCode: string | null) => boolean
): boolean {
	if (shelterCode === null && !isSystemAdmin(roles)) return false;
	return allowed(roles, shelterCode);
}
