import { createQuery } from '@tanstack/svelte-query';
import { countShelterPeople, totalShelterPeople } from '$lib/features/shared';
import { countInShelterEvacuees, listInShelterEvacueeIds } from '$lib/features/people';
import { volunteerRepositoryFor } from '$lib/features/volunteers';
import { listShelterStaff } from '$lib/features/users';

export const shelterPeopleKeys = {
	all: ['sop_ratios', 'shelter_people'] as const,
	counts: (shelterCode: string) => [...shelterPeopleKeys.all, shelterCode] as const,
	evacueeIds: (shelterCode: string) =>
		[...shelterPeopleKeys.all, shelterCode, 'evacuee_ids'] as const
};

/**
 * Head count of the shelter, the same numbers as `countShelterPeople` (CR-223). The evacuees are
 * counted by a view, so no evacuee document is read. `volunteersHere` and `staffNames` name the
 * other people counted, for matching `distribution_log` recipients.
 */
export const useShelterPeopleCounts = (shelterCode: () => string) =>
	createQuery(() => {
		const code = shelterCode();
		return {
			queryKey: shelterPeopleKeys.counts(code),
			enabled: Boolean(code),
			queryFn: async () => {
				const [evacuees, volunteers, staff] = await Promise.all([
					countInShelterEvacuees(code),
					volunteerRepositoryFor(code).list(),
					listShelterStaff(code)
				]);
				const counts = { ...countShelterPeople(code, [], volunteers, staff), evacuees };
				const linkedUserNames = new Set(volunteers.map((v) => v.user_name).filter(Boolean));
				return {
					...counts,
					total: totalShelterPeople(counts),
					volunteersHere: volunteers
						.filter((v) => v.checked_in && v.current_shelter_code === code)
						.map((v) => ({ id: v._id, userName: v.user_name })),
					staffNames: staff.map((u) => u.name).filter((name) => !linkedUserNames.has(name))
				};
			}
		};
	});

/** Ids of the evacuees in the shelter. Kept apart from the count: only the one-time item tab needs them. */
export const useInShelterEvacueeIds = (shelterCode: () => string) =>
	createQuery(() => {
		const code = shelterCode();
		return {
			queryKey: shelterPeopleKeys.evacueeIds(code),
			enabled: Boolean(code),
			queryFn: () => listInShelterEvacueeIds(code)
		};
	});
