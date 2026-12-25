import {
	createInfiniteQuery,
	createMutation,
	createQuery,
	keepPreviousData,
	useQueryClient,
	type QueryClient
} from '@tanstack/svelte-query';
import {
	subscribeDataChanges,
	type SubscribeDataChangesHandle
} from '$lib/db/subscribe-data-changes';
import { getShelterDb, getShelterCode } from '$lib/db/shelter';
import type { AuthorContext } from '$lib/db/model';
import type { AuditAction } from '$lib/features/shared';
import { operationsRepository, OperationsRemoteRepository } from '../data/operations.remote';
import { fetchIncomingStock } from '../data/incoming-stock.remote';
import type {
	DonationCampaign,
	DonationSlot,
	CampaignInput,
	ReceiveInput,
	AdjustInput,
	TransferInput,
	TransferFilter,
	StockTransfer,
	Donation,
	WalkInDonationInput,
	DispatchInfoInput,
	CancelInfoInput,
	DisputeInfoInput
} from '../domain/operations';
import { catalogKeys } from '$lib/features/catalog';
import type { MergeItemsInput } from '../domain/item-merge';
import type { DonationBatchLine } from '../domain/donation-batch';
import type { CycleCountSubmission } from '../domain/cycle-count';
import {
	countPendingTransfers,
	isTransferPending,
	newestTransfersFirst,
	nextTransferSkip,
	PENDING_TRANSFER_STATUSES,
	TRANSFER_PAGE_SIZE
} from '../domain/transfer-pending';
import { buildDonationLotRows } from '../domain/donation-lots';
import { labelledLedgerRefIds, ledgerRefLabels } from '../domain/ledger-ref';
import { ANY_LEDGER_FILTER, type DayRange, type LedgerFilter } from '../domain/ledger-query';
import { findDonationsByDonorName } from './ledger-donor-search';
import { readLedgerForExport } from './ledger-export';
import { readLedgerPage, type LedgerPage } from './ledger-page';
import { digestRefIds, resolveLedgerRefLabels, type LedgerRefLabels } from './ledger-ref-labels';
import { retryUnlessForbidden } from './transfer-retry';
import { distributeBatch } from './distribute-batch';
import type { BatchLinePlan } from '../domain/distribute-batch';

/**
 * Keys for data read out of ONE shelter's database carry that shelter's code, like
 * `balance` already did. Without it SH001 and SH002 shared a cache entry: switching
 * shelter remounted the donation page onto the previous shelter's campaigns (still
 * inside `staleTime`), and a promote/cut-off clicked on that list was written into the
 * newly selected shelter's database as a stray copy.
 */
export const operationsKeys = {
	all: ['operations'] as const,
	campaigns: () => [...operationsKeys.all, 'campaigns', getShelterCode()] as const,
	stockLedgers: () => [...operationsKeys.all, 'stockLedgers', getShelterCode()] as const,
	donations: () => [...operationsKeys.all, 'donations', getShelterCode()] as const,
	ledger: () => [...operationsKeys.all, 'ledger', getShelterCode()] as const,
	donationLots: (donationId: string) =>
		[...operationsKeys.all, 'donationLots', getShelterCode(), donationId] as const,
	ledgerPage: (filter: LedgerFilter, page: number) =>
		[...operationsKeys.ledger(), 'page', ledgerFilterKey(filter), page] as const,
	ledgerAny: () => [...operationsKeys.ledger(), 'any'] as const,
	ledgerMovements: (range: DayRange) =>
		[...operationsKeys.ledger(), 'movements', range.from, range.to] as const,
	ledgerDonorSearches: () => [...operationsKeys.ledger(), 'donorSearch'] as const,
	ledgerDonorSearch: (nameKey: string) =>
		[...operationsKeys.ledgerDonorSearches(), nameKey] as const,
	selfPurchasedItems: () => [...operationsKeys.ledger(), 'selfPurchasedItems'] as const,
	byItem: (id: string) => [...operationsKeys.ledger(), id] as const,
	ledgerRefs: () => [...operationsKeys.all, 'ledgerRefs', getShelterCode()] as const,
	ledgerRefsFor: (idsDigest: string) => [...operationsKeys.ledgerRefs(), idsDigest] as const,
	balance: () => [...operationsKeys.all, 'balance', getShelterCode()] as const,
	lotReservations: () => [...operationsKeys.all, 'lotReservations', getShelterCode()] as const,
	donationSlots: () => [...operationsKeys.all, 'donationSlots', getShelterCode()] as const,
	/** `scope` = a shelter code, or `'all'` for the system_admin all-shelters view. */
	incomingStock: (scope: string = getShelterCode()) =>
		[...operationsKeys.all, 'incomingStock', scope] as const,
	transfers: () => [...operationsKeys.all, 'transfers', getShelterCode()] as const,
	transfersFiltered: (filter: TransferFilter) => [...operationsKeys.transfers(), filter] as const,
	transferHistory: () => [...operationsKeys.transfers(), 'history'] as const,
	transfersPending: () => [...operationsKeys.transfers(), 'pending'] as const,
	transfer: (id: string) => [...operationsKeys.transfers(), id] as const,
	transferDestinations: () =>
		[...operationsKeys.all, 'transferDestinations', getShelterCode()] as const
};

/** A filter as one string; the id lists, up to thousands long, by digest. */
function ledgerFilterKey({ search, ...rest }: LedgerFilter): string {
	return JSON.stringify([
		rest.range.from,
		rest.range.to,
		rest.type,
		rest.reason,
		search && {
			...search,
			itemIds: digestRefIds(search.itemIds),
			storagePointIds: digestRefIds(search.storagePointIds),
			donationIds: digestRefIds(search.donationIds)
		}
	]);
}

export const useCampaigns = () =>
	createQuery(() => ({
		queryKey: operationsKeys.campaigns(),
		queryFn: () => operationsRepository().listCampaigns()
	}));

export const useStockLedgers = () =>
	createQuery(() => ({
		queryKey: operationsKeys.stockLedgers(),
		queryFn: () => operationsRepository().listLedger()
	}));

/**
 * Incoming stock (#1153): approved donation lines of open bookings + shipped transfers heading
 * here. Fires only while `enabled()` (the stock page's "include incoming" switch) and refetches
 * when the tab regains focus — no live `_changes`. `allShelters()` is the system_admin
 * all-shelters view. Invalidated by the donation / transfer receive mutations (they hit
 * `operationsKeys.all`).
 */
export const useIncomingStock = (
	enabled: () => boolean,
	allShelters: () => boolean = () => false
) =>
	createQuery(() => ({
		queryKey: operationsKeys.incomingStock(allShelters() ? 'all' : getShelterCode()),
		queryFn: () => fetchIncomingStock(allShelters() ? null : getShelterCode()),
		enabled: enabled(),
		refetchOnWindowFocus: true,
		retry: retryUnlessForbidden
	}));

export const useDonations = () =>
	createQuery(() => ({
		queryKey: operationsKeys.donations(),
		queryFn: () => operationsRepository().listDonations(),
		// svelte-query v6 only notifies for props it has seen read ("tracked props"), and
		// reads are lazy. A consumer that gates UI on `isSuccess` / `isError` inside a
		// conditional block can read a prop for the first time AFTER the transition, and
		// is then handed a stale snapshot that never refreshes. Track every prop.
		notifyOnChangeProps: 'all'
	}));

export const useCreateCampaign = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: CampaignInput; ctx: AuthorContext }) =>
			operationsRepository().createCampaign(input, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.campaigns() });
		}
	}));
};

export const useUpdateCampaign = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			campaign,
			auditInput
		}: {
			campaign: DonationCampaign;
			auditInput?: { action: AuditAction; reason: string; ctx: AuthorContext };
		}) => operationsRepository().updateCampaign(campaign, auditInput),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.campaigns() });
		}
	}));
};

/**
 * Queue windows this shelter has configured (DN-5 · schema.md §2.13).
 *
 * Named for the schedule, not the public board: `useDonationSlots` in
 * `$lib/features/donations` is the donor-facing availability read through the BFF,
 * while this one is staff reading their own CouchDB.
 */
export const useDonationSlotSchedule = () =>
	createQuery(() => ({
		queryKey: operationsKeys.donationSlots(),
		queryFn: () => operationsRepository().listDonationSlots()
	}));

/**
 * Create or edit one window. `_id` is deterministic per date + start time, so the
 * same call serves both — the repository merges the current `_rev` before writing.
 */
export const useSaveDonationSlot = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (slot: DonationSlot) => operationsRepository().updateDonationSlot(slot),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.donationSlots() });
		}
	}));
};

/** Delete one window; the repository refuses while it has bookings. */
export const useDeleteDonationSlot = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (slot: DonationSlot) => operationsRepository().deleteDonationSlot(slot),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.donationSlots() });
		}
	}));
};

export const useLedger = (enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: operationsKeys.ledger(),
		queryFn: () => operationsRepository().listLedger(),
		enabled: enabled()
	}));

/** Ledger rows of just these items, read by the `type + item_id` index (not the whole ledger). */
export const useLedgerByItems = (
	itemIds: () => readonly string[],
	enabled: () => boolean = () => true
) =>
	createQuery(() => {
		const ids = itemIds();
		return {
			queryKey: [...operationsKeys.ledger(), 'items', [...ids].sort().join(',')] as const,
			queryFn: () => operationsRepository().listLedgerByItems(ids),
			enabled: enabled()
		};
	});

/**
 * One page of the stock movements tab (CR-281 part C). `filter()` is `null` while something the
 * filter needs is still loading. Page n continues from the cached bookmark of page n − 1.
 */
export const useLedgerPage = (
	filter: () => LedgerFilter | null,
	page: () => number,
	pageSize: number
) => {
	const queryClient = useQueryClient();
	return createQuery(() => {
		const current = filter();
		const asked = page();
		return {
			queryKey: current
				? operationsKeys.ledgerPage(current, asked)
				: ([...operationsKeys.ledger(), 'page', 'waiting'] as const),
			queryFn: () =>
				readLedgerPage(operationsRepository(), current!, asked, pageSize, (n) => {
					const before = queryClient.getQueryState<LedgerPage>(
						operationsKeys.ledgerPage(current!, n)
					);
					// Rows moved since an invalidated page was read: its bookmark could step over one.
					return before?.isInvalidated ? undefined : before?.data;
				}),
			enabled: current !== null,
			notifyOnChangeProps: 'all' as const
		};
	});
};

/** Whether this shelter has any movement at all — tells "nothing yet" from "nothing matches". */
export const useHasLedger = (enabled: () => boolean) =>
	createQuery(() => ({
		queryKey: operationsKeys.ledgerAny(),
		queryFn: async () =>
			(await operationsRepository().findLedgerBookmark(ANY_LEDGER_FILTER, 1)).rowCount > 0,
		enabled: enabled(),
		notifyOnChangeProps: 'all'
	}));

/** Card numbers and totals of a date range; `null` data = this shelter's summary view is not ready. */
export const useLedgerMovementCounts = (range: () => DayRange) =>
	createQuery(() => {
		const current = range();
		return {
			queryKey: operationsKeys.ledgerMovements(current),
			queryFn: () => operationsRepository().countLedgerMovements(current),
			notifyOnChangeProps: 'all' as const
		};
	});

/** Donations of a donor name (`''` = no lookup), kept across pages of the same search. */
export const useLedgerDonorSearch = (
	nameKey: () => string,
	onProgress?: (nameKey: string, rowsRead: number) => void
) =>
	createQuery(() => {
		const current = nameKey();
		return {
			queryKey: operationsKeys.ledgerDonorSearch(current),
			queryFn: () =>
				findDonationsByDonorName(operationsRepository(), current, (rowsRead) =>
					onProgress?.(current, rowsRead)
				),
			enabled: current !== '',
			notifyOnChangeProps: 'all' as const
		};
	});

/** Items that ever had a self-purchased lot; `null` data = the summary view is not ready. */
export const useSelfPurchasedItemIds = (enabled: () => boolean) =>
	createQuery(() => ({
		queryKey: operationsKeys.selfPurchasedItems(),
		queryFn: () => operationsRepository().listSelfPurchasedItemIds(),
		enabled: enabled(),
		notifyOnChangeProps: 'all'
	}));

/** Every row of a filter for the CSV; read on click and never cached. */
export const exportLedger = (
	filter: LedgerFilter,
	options?: Parameters<typeof readLedgerForExport>[2]
) => readLedgerForExport(operationsRepository(), filter, options);

export const useLedgerByItem = (itemId: () => string | undefined) =>
	createQuery(() => ({
		queryKey: operationsKeys.byItem(itemId() ?? ''),
		queryFn: () => operationsRepository().listLedgerByItem(itemId() ?? ''),
		enabled: !!itemId()
	}));

/**
 * The lots one donation brought into stock, with what is left of each (#821 FR-12). Two reads,
 * both bounded: the donation's own ledger rows, then the history of just those items to replay
 * their per-lot balances. `staleTime: 0` — a balance read a minute ago is a wrong balance.
 */
export const useDonationLots = (donationId: () => string | undefined) =>
	createQuery(() => ({
		queryKey: operationsKeys.donationLots(donationId() ?? ''),
		queryFn: async () => {
			const repo = operationsRepository();
			const receipts = await repo.listDonationLedger(donationId() ?? '');
			const itemIds = [...new Set(receipts.map((row) => row.item_id))];
			return buildDonationLotRows(receipts, await repo.listLedgerByItems(itemIds));
		},
		enabled: !!donationId(),
		staleTime: 0
	}));

/**
 * Readable labels for ledger `ref_id`s (#811); ids without one fall back to `shortLedgerRef`.
 * Keyed on a digest of the ids, and ids an earlier key already resolved come from the cache.
 */
export const useLedgerRefLabels = (refIds: () => readonly string[]) => {
	const queryClient = useQueryClient();
	return createQuery(() => {
		const ids = labelledLedgerRefIds(refIds());
		const shelterKey = operationsKeys.ledgerRefs();
		return {
			queryKey: operationsKeys.ledgerRefsFor(digestRefIds(ids)),
			queryFn: () =>
				resolveLedgerRefLabels(
					ids,
					queryClient
						.getQueriesData<LedgerRefLabels>({ queryKey: shelterKey })
						.map(([, labels]) => labels),
					async (missing) =>
						ledgerRefLabels(await operationsRepository().listLedgerRefDocs(missing))
				),
			enabled: ids.length > 0,
			placeholderData: keepPreviousData
		};
	});
};

/** Claims still held on lots (stock promised, ledger row not yet written). */
export const useLotReservationClaims = () =>
	createQuery(() => ({
		queryKey: operationsKeys.lotReservations(),
		queryFn: () => new OperationsRemoteRepository().listLotReservationClaims()
	}));

export const useStockBalance = (enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: operationsKeys.balance(),
		queryFn: () => operationsRepository().getBalance(),
		enabled: enabled()
	}));

export const useCrossShelterStockBalances = (
	shelterCodes: () => string[],
	enabled: () => boolean = () => true
) =>
	createQuery(() => ({
		queryKey: ['operations', 'cross-shelter-balances', ...shelterCodes()] as const,
		queryFn: async () => {
			const codes = shelterCodes();
			const results = await Promise.all(
				codes.map(async (code) => {
					const dbName = `shelter_${code.toLowerCase()}`;
					const repo = new OperationsRemoteRepository(dbName);
					try {
						const balance = await repo.getBalance();
						return { shelterCode: code, balance };
					} catch {
						return { shelterCode: code, balance: new Map<string, string>() };
					}
				})
			);
			return results;
		},
		enabled: enabled() && shelterCodes().length > 0
	}));

export const useCrossShelterLedger = (
	shelterCodes: () => string[],
	enabled: () => boolean = () => true
) =>
	createQuery(() => ({
		queryKey: ['operations', 'cross-shelter-ledger', ...shelterCodes()] as const,
		queryFn: async () => {
			const codes = shelterCodes();
			const results = await Promise.all(
				codes.map(async (code) => {
					const dbName = `shelter_${code.toLowerCase()}`;
					const repo = new OperationsRemoteRepository(dbName);
					try {
						const ledger = await repo.listLedger();
						return ledger;
					} catch {
						return [];
					}
				})
			);
			return results.flat();
		},
		enabled: enabled() && shelterCodes().length > 0
	}));

/**
 * Mutation hook to receive inbound stock and persist the ledger entry.
 * Cache invalidation is handled by `startOperationsLiveQuery` via the changes feed.
 */
export const useReceiveStock = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			input,
			ctx,
			issueLotNo
		}: {
			input: ReceiveInput;
			ctx: AuthorContext;
			issueLotNo?: boolean;
		}) => operationsRepository().receiveStock(input, ctx, { issueLotNo }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.all });
		}
	}));
};

/**
 * Mutation hook for goods that arrive without a booking (CR-055 R4 / D-1).
 *
 * Mints the missing donation document AND the ledger row that references it in
 * one request, so an abandoned form cannot leave a `declared` donation behind
 * inflating reserved stock forever.
 */
export const useReceiveWalkInDonation = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			donation,
			receive,
			ctx,
			issueLotNo
		}: {
			donation: WalkInDonationInput;
			receive: ReceiveInput;
			ctx: AuthorContext;
			issueLotNo?: boolean;
		}) => operationsRepository().receiveWalkInDonation(donation, receive, ctx, { issueLotNo }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.all });
		}
	}));
};

/**
 * Mutation hook for receiving every line of a donation ticket at once (CR-143 §B).
 *
 * A partly written receipt RESOLVES (it is data for the form, not an error), so the
 * caches are refreshed on settle either way: the rows that landed already count
 * towards on-hand and out of the reserved total (FR-B9).
 */
export const useReceiveDonationBatch = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			donation,
			lines,
			ctx,
			issueLotNo
		}: {
			donation: Donation;
			lines: readonly DonationBatchLine[];
			ctx: AuthorContext;
			issueLotNo?: boolean;
		}) => operationsRepository().receiveDonationBatch(donation, lines, ctx, { issueLotNo }),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.all });
		}
	}));
};

/**
 * Mutation hook for saving a whole cycle count at once (#347). A partly written
 * count RESOLVES (it is data for the form, not an error), so the caches are
 * refreshed on settle either way: rows that landed already count towards on-hand.
 */
export const useApplyCycleCount = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ submission, ctx }: { submission: CycleCountSubmission; ctx: AuthorContext }) =>
			operationsRepository().applyCycleCount(submission, ctx),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.all });
		}
	}));
};

/**
 * Mutation hook to issue several items under one `ref_id` (#837): one `distributeAcrossLots`
 * per line, no rollback. Resolves with per-line outcomes when a row fails — read
 * `result.outcomes` / `.complete`. The caches are refetched before it resolves, even on a
 * partial run (earlier rows already landed), so the retry plans from fresh balances.
 */
export const useDistributeBatch = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			lines,
			ref_id,
			note,
			ctx
		}: {
			lines: readonly BatchLinePlan[];
			ref_id: string;
			note: string;
			ctx: AuthorContext;
		}) => distributeBatch(operationsRepository(), lines, ref_id, note, ctx),
		onSettled: () => queryClient.invalidateQueries({ queryKey: operationsKeys.all })
	}));
};

/**
 * Mutation hook to adjust stock (manual writes/adjusts) and invalidate caches.
 */
export const useAdjustStock = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: AdjustInput; ctx: AuthorContext }) =>
			operationsRepository().adjustStock(input, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.all });
		}
	}));
};

/**
 * Mutation hook to merge a duplicate item into another (CR-143 §F). Stock and catalog caches
 * both change: the source's balance moves to the destination and the source is deactivated.
 */
export const useMergeItems = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: MergeItemsInput; ctx: AuthorContext }) =>
			operationsRepository().mergeItems(input, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.all });
			queryClient.invalidateQueries({ queryKey: catalogKeys.all });
		}
	}));
};

/**
 * Shelters the active shelter may send a transfer to (#570) — every shelter but its own, for
 * the roles the transfer API accepts. Shelters change rarely, so it is kept fresh for a while.
 */
export const useTransferDestinations = () =>
	createQuery(() => ({
		queryKey: operationsKeys.transferDestinations(),
		queryFn: () => operationsRepository().listTransferDestinations(),
		staleTime: 5 * 60_000
	}));

/**
 * Query hook to list transfers (source or destination) for the active shelter (CR-059 Flow 1 / T-13).
 */
export const useTransfers = (filter?: TransferFilter) =>
	createQuery(() => ({
		queryKey: filter ? operationsKeys.transfersFiltered(filter) : operationsKeys.transfers(),
		queryFn: () => operationsRepository().listTransfers(filter),
		retry: retryUnlessForbidden
	}));

/**
 * Transfer history, newest first, one `TRANSFER_PAGE_SIZE` page at a time (#949) —
 * `fetchNextPage` backs the "โหลดเพิ่ม" button.
 */
export const useTransferHistory = () =>
	createInfiniteQuery(() => ({
		queryKey: operationsKeys.transferHistory(),
		queryFn: ({ pageParam }) =>
			operationsRepository().listTransfers({ limit: TRANSFER_PAGE_SIZE, skip: pageParam }),
		initialPageParam: 0,
		getNextPageParam: (lastPage: StockTransfer[], allPages: StockTransfer[][]) =>
			nextTransferSkip(lastPage, allPages),
		retry: retryUnlessForbidden
	}));

/** Max per status the BFF allows; pending transfers are a working set, far below this. */
const PENDING_TRANSFER_LIMIT = 1000;

/** Every transfer waiting on THIS shelter, however old — not capped by history paging (#949). */
export async function listPendingTransfers(
	listTransfers: (filter: TransferFilter) => Promise<StockTransfer[]>,
	ownShelter: string
): Promise<StockTransfer[]> {
	const lists = await Promise.all(
		PENDING_TRANSFER_STATUSES.map((status) =>
			listTransfers({ status, limit: PENDING_TRANSFER_LIMIT })
		)
	);
	return newestTransfersFirst(lists.flat().filter((t) => isTransferPending(t, ownShelter)));
}

const fetchPendingTransfers = () => {
	const repo = operationsRepository();
	return listPendingTransfers((f) => repo.listTransfers(f), getShelterCode());
};

export const usePendingTransfers = (enabled: () => boolean = () => true) =>
	createQuery(() => ({
		enabled: enabled(),
		queryKey: operationsKeys.transfersPending(),
		queryFn: fetchPendingTransfers,
		retry: retryUnlessForbidden
	}));

/**
 * Number of transfers waiting on THIS shelter (tab badge). Shares `usePendingTransfers`'
 * cache entry, so it adds no request beside `TransferList`.
 */
export const usePendingTransferCount = (enabled: () => boolean = () => true) =>
	createQuery(() => ({
		enabled: enabled(),
		queryKey: operationsKeys.transfersPending(),
		queryFn: fetchPendingTransfers,
		retry: retryUnlessForbidden,
		select: (transfers: StockTransfer[]) => countPendingTransfers(transfers, getShelterCode())
	}));

export const useTransfer = (id: () => string, enabled: () => boolean = () => true) =>
	createQuery(() => ({
		queryKey: operationsKeys.transfer(id()),
		queryFn: () => operationsRepository().getTransfer(id()),
		enabled: enabled() && !!id()
	}));

/**
 * Mutation hook to create an inter-shelter transfer request. `stock_transfer` lives in
 * `central_ops`, not the shelter's own DB, so there is no live-query entry for it in
 * `startOperationsLiveQuery` below — cache sync is this hook's `invalidateQueries` only
 * (refetch-on-interaction, same as `referral` today; see CR-059 Decision Log 2026-08-22).
 */
export const useCreateTransfer = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ input, ctx }: { input: TransferInput; ctx: AuthorContext }) =>
			operationsRepository().createTransfer(input, ctx),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.transfers() });
		}
	}));
};

/**
 * Mutation hook to dispatch a transfer (source shelter, `requested` → `shipped`).
 * CR-089 FR-01 — the driver and plate ride along with the transition; the server rejects
 * a dispatch that arrives without them, before any stock is deducted.
 */
export const useDispatchTransfer = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ id, info }: { id: string; info: DispatchInfoInput }) =>
			operationsRepository().dispatchTransfer(id, info),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.transfers() });
			queryClient.invalidateQueries({ queryKey: operationsKeys.all });
			// Also covers the all-shelters scope; spelled out so the dependency stays visible.
			queryClient.invalidateQueries({ queryKey: [...operationsKeys.all, 'incomingStock'] });
		}
	}));
};

/** Mutation hook to receive a transfer (destination shelter, `shipped` → `received`). */
export const useReceiveTransfer = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({
			id,
			receivedItems,
			notes
		}: {
			id: string;
			receivedItems: { item_id: string; qty: string | number }[];
			notes?: string;
		}) => operationsRepository().receiveTransfer(id, receivedItems, notes),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.transfers() });
			queryClient.invalidateQueries({ queryKey: operationsKeys.all });
		}
	}));
};

/**
 * Mutation hook to cancel a transfer before dispatch (source shelter, `requested` → `cancelled`).
 * CR-089 FR-03 — cancelling must say why.
 */
export const useCancelTransfer = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ id, info }: { id: string; info: CancelInfoInput }) =>
			operationsRepository().cancelTransfer(id, info),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.transfers() });
		}
	}));
};

/**
 * Mutation hook to dispute — hold — a transfer (source shelter, `requested` → `disputed`).
 * CR-089 FR-04. No stock moves, so only the transfer list needs invalidating.
 */
export const useDisputeTransfer = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: ({ id, info }: { id: string; info: DisputeInfoInput }) =>
			operationsRepository().disputeTransfer(id, info),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.transfers() });
		}
	}));
};

/**
 * Mutation hook to release the hold (source shelter, `disputed` → `requested`).
 * CR-089 FR-05 — no extra field; `dispute_reason` and `timeline.disputed` keep their last value.
 */
export const useResumeTransfer = () => {
	const queryClient = useQueryClient();
	return createMutation(() => ({
		mutationFn: (id: string) => operationsRepository().resumeTransfer(id),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: operationsKeys.transfers() });
		}
	}));
};

export function startOperationsLiveQuery(queryClient: QueryClient): SubscribeDataChangesHandle {
	return subscribeDataChanges(queryClient, getShelterDb, (type) => {
		if (type === 'donation_campaign') {
			return [operationsKeys.campaigns()];
		}
		if (type === 'stock_ledger') {
			return [operationsKeys.stockLedgers(), operationsKeys.ledger(), operationsKeys.balance()];
		}
		if (type === 'stock_lot_reservation') {
			return [operationsKeys.lotReservations()];
		}
		if (type === 'donation') {
			// A receipt writes its ledger rows first and marks the donation received after, so the
			// donor search is stale until this change, not the ledger one.
			return [operationsKeys.donations(), operationsKeys.ledgerDonorSearches()];
		}
		return [];
	});
}
