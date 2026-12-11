import {
	hasStaffCapability,
	isDonationStaff,
	isSystemAdmin,
	isShelterManager,
	isWarehouseStaff
} from '$lib/auth/roles';

/**
 * Who may create or edit shelter-scoped catalog docs (items, categories): SA, SM, warehouse side,
 * and donation_staff (CR-227), each only in `shelterCode` (#1468). Without a shelter only SA,
 * matching `enforceWriteAccess`, which re-checks this on write; this is the UI affordance gate.
 * Merging items stays SM / warehouse only (`canMergeItem`).
 */
export function canWriteShelterCatalog(
	roles: readonly string[],
	shelterCode: string | null | undefined
): boolean {
	if (isSystemAdmin(roles)) return true;
	if (!shelterCode) return false;
	return (
		isShelterManager(roles, shelterCode) ||
		isWarehouseStaff(roles, shelterCode) ||
		isDonationStaff(roles, shelterCode)
	);
}

/**
 * Who sees the add / edit / delete buttons in the back-office catalog tabs (items, categories,
 * recipes): SA anywhere; otherwise the shelter manager or warehouse side of `shelterCode` only
 * (#1468). Narrower than {@link canWriteShelterCatalog}: donation_staff has no catalog tabs.
 */
export function canManageShelterCatalog(
	roles: readonly string[],
	shelterCode: string | null | undefined
): boolean {
	if (isSystemAdmin(roles)) return true;
	if (!shelterCode) return false;
	return isShelterManager(roles, shelterCode) || isWarehouseStaff(roles, shelterCode);
}

/**
 * The only policy for writing (create, update, delete) a recipe: system admin anywhere; without a
 * `shelterCode` (central catalog) nobody else. In a shelter: its shelter manager, warehouse staff,
 * or kitchen staff (#802, CR-217). {@link canWriteShelterCatalog} is only a UI hint.
 */
export function canWriteShelterRecipe(
	roles: readonly string[],
	shelterCode: string | null | undefined
): boolean {
	if (isSystemAdmin(roles)) return true;
	if (!shelterCode) return false;
	return (
		isShelterManager(roles, shelterCode) ||
		isWarehouseStaff(roles, shelterCode) ||
		hasStaffCapability(roles, 'kitchen_staff', shelterCode)
	);
}
