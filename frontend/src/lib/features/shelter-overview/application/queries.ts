/**
 * application/queries.ts — shelter overview
 *
 * Every read of the overview page, all through the hooks (and so the caches and live updates) of
 * the features that own the data. Only the outgoing-referral list has its own query, because no
 * feature reads it as one flat list.
 */
import { createQuery } from '@tanstack/svelte-query';
import { useItemCategories, useItemMasters, useUnitsOfMeasure } from '$lib/features/catalog';
import { useDashboardOccupancy } from '$lib/features/dashboard';
import { useShelterDonationQueue } from '$lib/features/donations';
import {
	useMealPlans,
	useMealServiceReceipts,
	useMealServices,
	useMealSessions
} from '$lib/features/kitchen';
import { useIncidents, useShelterStaff } from '$lib/features/incidents';
import { useIncomingStock, useLedger } from '$lib/features/operations';
import { listSentReferrals, referralKeys } from '$lib/features/referrals';
import { useShelter, useShelterNamesByCode } from '$lib/features/shelters';
import { useSupplyItems, useThresholdOverrides } from '$lib/features/supply';
import { useTickets } from '$lib/features/tickets';
import { useJobs, useShiftAssignmentsWhere } from '$lib/features/volunteers';
import { assignmentDays } from '../domain/shift-staffing';
import { MINUTE_MS } from '../domain/thresholds';

/** People counts and donations come from the BFF, which has no live updates (FR-MCR-73). */
export const OVERVIEW_REFRESH_MS = MINUTE_MS;

const useSentReferrals = () =>
	createQuery(() => ({
		// Not under `lists()`, whose entries are infinite pages. Live updates refresh this prefix.
		queryKey: [...referralKeys.byEvacueeAll(), 'overview-sent'] as const,
		queryFn: listSentReferrals
	}));

export function useOverviewQueries(input: {
	shelterCode: () => string;
	now: () => number;
	/** Incoming goods are read only once a stock popup asks for them. */
	withIncomingStock: () => boolean;
}) {
	const jobs = useJobs();
	return {
		occupancy: useDashboardOccupancy(input.shelterCode, () => true, OVERVIEW_REFRESH_MS),
		donations: useShelterDonationQueue(input.shelterCode, OVERVIEW_REFRESH_MS),
		shelter: useShelter(input.shelterCode),
		shelterNames: useShelterNamesByCode(),
		mealSessions: useMealSessions(),
		mealPlans: useMealPlans(),
		mealServices: useMealServices(),
		mealReceipts: useMealServiceReceipts(),
		jobs,
		// After the jobs, which say what days to read.
		assignments: useShiftAssignmentsWhere(
			() => ({ dates: assignmentDays(jobs.data ?? [], input.now()) }),
			() => jobs.data !== undefined
		),
		tickets: useTickets(),
		referrals: useSentReferrals(),
		ledger: useLedger(),
		supplyItems: useSupplyItems(),
		itemMasters: useItemMasters(input.shelterCode),
		itemCategories: useItemCategories(input.shelterCode),
		units: useUnitsOfMeasure(),
		thresholdOverrides: useThresholdOverrides(),
		incomingStock: useIncomingStock(input.withIncomingStock),
		incidents: useIncidents(input.shelterCode),
		shelterStaff: useShelterStaff(input.shelterCode)
	};
}

export type OverviewQueries = ReturnType<typeof useOverviewQueries>;
