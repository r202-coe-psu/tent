/**
 * Read query hooks for Distribution entities and live calculations.
 */

import { createQuery, hashKey } from '@tanstack/svelte-query';
import { distributionKeys } from './keys';
import {
	type MaybeGetter,
	toValue,
	resolveShelterCode,
	resolveAuthenticatedAuthorContext
} from './shared';
import {
	requisitionTicketRepository,
	distributionLogRepository,
	bulkReturnPoolRepository,
	bulkReturnClaimRepository
} from './repositories';
import { calculateShiftReconciliation } from '../food-supplies/reconciliation-workflow';
import { resolveDispatchedLotExpiry } from '../food-supplies/lot-expiry';
import { DEFAULT_QUERY_STALE_TIME_MS } from '$lib/db/query-client';
import { operationsRepository } from '$lib/features/operations';
import { peopleKeys, peopleRepository } from '$lib/features/people';
import { getReturnOperationState } from '../food-supplies/return-workflow';
import {
	getBulkReturnPoolOverview,
	getBulkReturnPoolTimeline,
	listBulkReturnPoolAppliedLoanRefs,
	listBulkReturnPoolClosedLoanRefs,
	listReturnerOutstandingLoans,
	listBulkReturnSkippedDocs,
	type BulkReturnPoolOverviewQuery
} from '../food-supplies/bulk-return-pool-v3-read';
import { listBulkReturnPoolMissedLoanRefs } from '../food-supplies/bulk-return-pool-v3-missed-loans';
import {
	getItemDistributionTotals,
	listItemRecipientsAmong,
	type ItemRecipient
} from '../../data/food-supplies/item-distributions';
import type {
	RequisitionTicketListFilter,
	DistributionLogListFilter,
	BulkReturnPoolListFilter
} from '../../data/food-supplies';

/** Lists requisition tickets matching optional status/type filters. */
export const useRequisitionTickets = (
	filter?: MaybeGetter<RequisitionTicketListFilter | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const resolvedFilter = toValue(filter);
		const isEnabled = Boolean(toValue(enabled) && shelterCode);
		return {
			queryKey: distributionKeys.tickets(shelterCode, resolvedFilter),
			queryFn: () => requisitionTicketRepository(shelterCode).list(resolvedFilter),
			enabled: isEnabled
		};
	});

/** Reads a single requisition ticket by ID. */
export const useRequisitionTicket = (
	ticketId: MaybeGetter<string>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(ticketId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && id && shelterCode);
		return {
			queryKey: distributionKeys.ticket(shelterCode, id),
			queryFn: () => requisitionTicketRepository(shelterCode).get(id),
			enabled: isEnabled
		};
	});

/** Lists distribution logs matching optional ticket/recipient/status filters. */
export const useDistributionLogs = (
	filter?: MaybeGetter<DistributionLogListFilter | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const resolvedFilter = toValue(filter);
		const isEnabled = Boolean(toValue(enabled) && shelterCode);
		return {
			queryKey: distributionKeys.logs(shelterCode, resolvedFilter),
			queryFn: () => distributionLogRepository(shelterCode).list(resolvedFilter),
			enabled: isEnabled
		};
	});

/**
 * Distribution logs of Thai calendar days `from`..`to` (inclusive) plus the docs that failed to
 * parse. The meal coverage report needs `skipped` so unreadable logs show as a warning instead of
 * silently lowering counts.
 */
export const useDistributionLogsByRange = (
	shelterCodeGetter: MaybeGetter<string | undefined>,
	from: MaybeGetter<string>,
	to: MaybeGetter<string>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const resolvedFrom = toValue(from);
		const resolvedTo = toValue(to);
		return {
			queryKey: distributionKeys.logsByRange(shelterCode, resolvedFrom, resolvedTo),
			queryFn: () =>
				distributionLogRepository(shelterCode).listByDistributedRange(resolvedFrom, resolvedTo),
			enabled: Boolean(toValue(enabled) && shelterCode)
		};
	});

/**
 * Every distribution log of one recipient (voided included) in the current shelter, plus the docs
 * that failed to parse (#1646). Meals count by `recipient_id` only, never by who collected.
 */
export const useDistributionLogsByRecipient = (
	recipientId: MaybeGetter<string | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const id = toValue(recipientId);
		return {
			queryKey: distributionKeys.logsByRecipient(shelterCode, id ?? ''),
			queryFn: () => distributionLogRepository(shelterCode).listByRecipient(id ?? ''),
			enabled: Boolean(toValue(enabled) && shelterCode && id)
		};
	});

/**
 * Recorded allergies per evacuee for the food desk's household list (#1154 R7), keyed by
 * evacuee id; an evacuee without a medical record maps to `[]`.
 */
export const useEvacueeAllergies = (
	evacueeIds: MaybeGetter<readonly string[]>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const ids = [...toValue(evacueeIds)].sort();
		return {
			// Under the people medical key so the people live query refreshes it on a medical change.
			queryKey: [...peopleKeys.medicals(), 'distribution_allergies', shelterCode, ids] as const,
			queryFn: async (): Promise<Record<string, string[]>> => {
				const repo = peopleRepository(shelterCode);
				const entries = await Promise.all(
					ids.map(
						async (id) => [id, (await repo.getMedicalByEvacuee(id))?.allergies ?? []] as const
					)
				);
				return Object.fromEntries(entries);
			},
			enabled: Boolean(toValue(enabled) && shelterCode && ids.length > 0)
		};
	});

/** Logs of several recipients at once — every member of a household at the food desk (#1154). */
export const useRecipientsDistributionLogs = (
	recipientIds: MaybeGetter<readonly string[]>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const ids = [...toValue(recipientIds)].sort();
		return {
			queryKey: distributionKeys.recipientsLogs(shelterCode, ids),
			queryFn: async () => {
				const repo = distributionLogRepository(shelterCode);
				const perRecipient = await Promise.all(ids.map((id) => repo.list({ recipient_id: id })));
				return perRecipient.flat();
			},
			enabled: Boolean(toValue(enabled) && shelterCode && ids.length > 0)
		};
	});

/**
 * `lot.expiry` of the lot dispatched for a ticket item — the ready-meal safety clock
 * (FR-MQW-06 B). `null` when unknown. Lot metadata never changes after dispatch.
 */
export const useDispatchedLotExpiry = (
	ticketId: MaybeGetter<string>,
	itemId: MaybeGetter<string>,
	shelterCodeGetter?: MaybeGetter<string | undefined>
) =>
	createQuery(() => {
		const ticket = toValue(ticketId);
		const item = toValue(itemId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		return {
			queryKey: distributionKeys.dispatchedLotExpiry(shelterCode, ticket, item),
			queryFn: async () =>
				(await resolveDispatchedLotExpiry(ticket, item, operationsRepository(shelterCode))) ?? null,
			enabled: Boolean(ticket && item && shelterCode),
			staleTime: Infinity
		};
	});

/** Reads a single distribution log by ID. */
export const useDistributionLog = (
	logId: MaybeGetter<string>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(logId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && id && shelterCode);
		return {
			queryKey: distributionKeys.log(shelterCode, id),
			queryFn: () => distributionLogRepository(shelterCode).get(id),
			enabled: isEnabled
		};
	});

/** Lists bulk return pools (CR-134). */
export const useBulkReturnPools = (
	filter?: MaybeGetter<BulkReturnPoolListFilter | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const resolvedFilter = toValue(filter);
		const isEnabled = Boolean(toValue(enabled) && shelterCode);
		return {
			queryKey: distributionKeys.bulkPools(shelterCode, resolvedFilter),
			queryFn: () => bulkReturnPoolRepository(shelterCode).list(resolvedFilter),
			enabled: isEnabled
		};
	});

/** Reads a single bulk return pool by ID. */
export const useBulkReturnPool = (
	poolId: MaybeGetter<string>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(poolId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && id && shelterCode);
		return {
			queryKey: distributionKeys.bulkPool(shelterCode, id),
			queryFn: () => bulkReturnPoolRepository(shelterCode).get(id),
			enabled: isEnabled
		};
	});

/** Reads the v3 bulk return pool overview (pools with entries, item totals, late entries). */
export const useBulkReturnPoolOverview = (
	options?: MaybeGetter<BulkReturnPoolOverviewQuery | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const resolvedOptions = toValue(options);
		const isEnabled = Boolean(toValue(enabled) && shelterCode);
		return {
			queryKey: distributionKeys.bulkPoolsV3(shelterCode, resolvedOptions),
			queryFn: () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return getBulkReturnPoolOverview(resolvedOptions ?? {}, ctx);
			},
			enabled: isEnabled,
			// A degraded overview (loan read failed) must be re-checked on focus/reconnect, so it is
			// stale at once; otherwise keep the global default staleTime.
			staleTime: (query) =>
				query.state.data?.some((row) => row.loan_refs_unavailable) ? 0 : DEFAULT_QUERY_STALE_TIME_MS
		};
	});

/**
 * Reads the loan-drift warning refs of a pool: refs of its live entries whose loan was closed /
 * has too little outstanding / is missing, so they were not applied (derived at read time).
 */
export const useBulkReturnPoolClosedLoanRefs = (
	poolId: MaybeGetter<string | null | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(poolId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && shelterCode && id);
		return {
			queryKey: distributionKeys.bulkPoolClosedLoanRefs(shelterCode, id ?? ''),
			queryFn: () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return listBulkReturnPoolClosedLoanRefs(id!, ctx);
			},
			enabled: isEnabled
		};
	});

/**
 * Reads the refs that were planned but never applied to a loan that can still take them (fence
 * timeout): the snapshot entries of a SUBMITTED / RECEIVED pool, or the live entries of an OPEN pool.
 */
export const useBulkReturnPoolMissedLoanRefs = (
	poolId: MaybeGetter<string | null | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(poolId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && shelterCode && id);
		return {
			queryKey: distributionKeys.bulkPoolMissedLoanRefs(shelterCode, id ?? ''),
			queryFn: () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return listBulkReturnPoolMissedLoanRefs(id!, ctx);
			},
			enabled: isEnabled
		};
	});

/**
 * Reads the refs of a pool's live entries that are actually applied on their loan
 * (`applied_bulk_entry_ids`); derived at read time.
 */
export const useBulkReturnPoolAppliedLoanRefs = (
	poolId: MaybeGetter<string | null | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(poolId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && shelterCode && id);
		return {
			queryKey: distributionKeys.bulkPoolAppliedLoanRefs(shelterCode, id ?? ''),
			queryFn: () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return listBulkReturnPoolAppliedLoanRefs(id!, ctx);
			},
			enabled: isEnabled
		};
	});

/** Reads the chronological timeline of one bulk return pool (events + skipped docs). */
export const useBulkReturnPoolTimeline = (
	poolId: MaybeGetter<string | null | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(poolId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && shelterCode && id);
		return {
			queryKey: distributionKeys.bulkPoolTimeline(shelterCode, id ?? ''),
			queryFn: () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return getBulkReturnPoolTimeline(id!, ctx);
			},
			enabled: isEnabled
		};
	});

/** Reads the outstanding returnable loans of an evacuee/volunteer returner (all items, oldest first). */
export const useReturnerOutstandingLoans = (
	returnerId: MaybeGetter<string | null | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(returnerId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(
			toValue(enabled) &&
			shelterCode &&
			id &&
			(id.startsWith('evacuee:') || id.startsWith('volunteer:'))
		);
		return {
			queryKey: distributionKeys.returnerOutstandingLoans(shelterCode, id ?? ''),
			queryFn: () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return listReturnerOutstandingLoans(id!, ctx);
			},
			enabled: isEnabled
		};
	});

/**
 * Reads the malformed docs the bulk return reads (pool overview, and with `returnerId` that
 * returner's loans) left out, so the UI can warn that the list is incomplete.
 */
export const useBulkReturnSkippedDocs = (
	returnerId?: MaybeGetter<string | null | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(returnerId) || undefined;
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const validReturner = !id || id.startsWith('evacuee:') || id.startsWith('volunteer:');
		const isEnabled = Boolean(toValue(enabled) && shelterCode && validReturner);
		return {
			queryKey: distributionKeys.bulkReturnSkippedDocs(shelterCode, id),
			queryFn: () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return listBulkReturnSkippedDocs({ returnerId: id }, ctx);
			},
			enabled: isEnabled
		};
	});

/** Reads a single bulk return claim by ID (CR-134). */
export const useBulkReturnClaim = (
	claimId: MaybeGetter<string>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(claimId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && id && shelterCode);
		return {
			queryKey: distributionKeys.bulkClaim(shelterCode, id),
			queryFn: () => bulkReturnClaimRepository(shelterCode).get(id),
			enabled: isEnabled
		};
	});

/** Reads dynamic live shift reconciliation calculated directly from ticket and distribution logs (Workflow 15). */
export const useShiftReconciliation = (
	ticketId: MaybeGetter<string>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(ticketId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && id && shelterCode);
		return {
			queryKey: distributionKeys.shiftReconciliation(shelterCode, id),
			queryFn: () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return calculateShiftReconciliation(id, ctx);
			},
			enabled: isEnabled
		};
	});

/** Reads authoritative in-flight or recovery operation state for a loan return (CR-134 R4). */
export const useReturnOperationState = (
	logId: MaybeGetter<string | null | undefined>,
	shelterCodeGetter?: MaybeGetter<string | undefined>,
	enabled: MaybeGetter<boolean> = true
) =>
	createQuery(() => {
		const id = toValue(logId);
		const shelterCode = resolveShelterCode(toValue(shelterCodeGetter));
		const isEnabled = Boolean(toValue(enabled) && id && shelterCode);
		return {
			queryKey: distributionKeys.returnOperationState(shelterCode, id!),
			queryFn: async () => {
				const ctx = resolveAuthenticatedAuthorContext(shelterCode);
				return getReturnOperationState(id!, ctx);
			},
			enabled: isEnabled,
			refetchInterval: 3000
		};
	});

/**
 * Units of each of `itemIds` handed out in the shelter. Deliberately NOT under the `logs` prefix:
 * the page is not live (CR-236), and the live query would refetch it on each distribution. It
 * reloads when the tab opens or the stale time passes.
 */
export function useItemDistributionTotals(
	itemIds: MaybeGetter<readonly string[]>,
	enabled: MaybeGetter<boolean> = true,
	shelterCode?: MaybeGetter<string | undefined>
) {
	return createQuery(() => {
		const ids = [...toValue(itemIds)].sort();
		const code = resolveShelterCode(toValue(shelterCode ?? undefined));
		return {
			queryKey: distributionKeys.itemTotals(code, ids),
			queryFn: () => getItemDistributionTotals(code, ids),
			enabled: toValue(enabled)
		};
	});
}

/**
 * Who among `recipientIds` received each of `itemIds`. Not live, like
 * {@link useItemDistributionTotals}. When only the people change (someone checks in), the last
 * answer stays up until the new one arrives; another shelter or item list starts from loading.
 */
export function useItemRecipientsAmong(
	itemIds: MaybeGetter<readonly string[]>,
	recipientIds: MaybeGetter<readonly string[]>,
	enabled: MaybeGetter<boolean> = true,
	shelterCode?: MaybeGetter<string | undefined>
) {
	return createQuery(() => {
		const ids = [...toValue(itemIds)].sort();
		const people = [...toValue(recipientIds)].sort();
		const code = resolveShelterCode(toValue(shelterCode ?? undefined));
		const sameItems = hashKey(distributionKeys.itemRecipientsAll(code, ids));
		return {
			queryKey: distributionKeys.itemRecipients(code, ids, people),
			queryFn: () => listItemRecipientsAmong(code, ids, people),
			enabled: toValue(enabled),
			placeholderData: (
				previous: ItemRecipient[] | undefined,
				previousQuery: { queryKey: readonly unknown[] } | undefined
			) =>
				previousQuery && hashKey(previousQuery.queryKey.slice(0, -1)) === sameItems
					? previous
					: undefined
		};
	});
}
