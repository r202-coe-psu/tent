import { isShelterManager, shelterCodesFromRoles } from '$lib/auth/roles';
import { ServiceError } from './couch-admin';

/**
 * The shelter whose audit log the caller reads: a system admin gets what they asked for
 * (`undefined` = every shelter and central), a shelter manager only a shelter they manage.
 */
export function auditShelterScope(
	caller: { roles: readonly string[]; isSA: boolean },
	requested: string | undefined
): string | undefined {
	if (caller.isSA) return requested;
	const managed = shelterCodesFromRoles(caller.roles).filter((code) =>
		isShelterManager(caller.roles, code)
	);
	if (managed.length === 0) {
		throw new ServiceError('FORBIDDEN', 'Requires system_admin or shelter_manager');
	}
	if (requested) {
		if (!managed.includes(requested)) {
			throw new ServiceError('FORBIDDEN', `Caller may not read the audit log of ${requested}`);
		}
		return requested;
	}
	if (managed.length > 1) throw new ServiceError('VALIDATION', 'shelter_code is required');
	return managed[0];
}
