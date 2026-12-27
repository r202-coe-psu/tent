import {
	isMergedItem,
	itemMasterUnit,
	mergedAliasesByTarget,
	requiresExpiry,
	type ItemMaster
} from '$lib/features/catalog/server';
import type { StockThresholdOverride, SupplyItem } from '$lib/features/supply';
import { toLotPriorityItems, type LotPriorityItem } from './lot-priority';
import {
	projectLotsByItem,
	stockBalance,
	type StockLedger,
	type StockLotBalance
} from './operations';
import {
	deriveStockQtyStatus,
	everStockedItemIds,
	groupLotsByItem,
	resolveReorderThreshold,
	summarizeItemStock,
	type ItemStockSummary,
	type ReorderPolicySource,
	type StockQtyStatus
} from './stock-summary';

/**
 * The one place that decides an item's stock status, shared by `/back-office/supply` and the
 * centre overview (CR-267 FR-MCR-82) so both pages always count the same.
 */

/** A catalog item as the stock screens list it, whichever generation it comes from. */
export interface StockItem extends ReorderPolicySource {
	_id: string;
	name: string;
	category: string;
	unit: string;
	perishable: boolean;
	/** Names of items merged into this one (CR-143 FR-F5). */
	aliases: string[];
}

/** Supply items plus item masters. A merged-away source holds no stock any more, so it is hidden. */
export function toStockItems(
	supplyItems: readonly SupplyItem[],
	itemMasters: readonly ItemMaster[]
): StockItem[] {
	const aliasesByTarget = mergedAliasesByTarget(itemMasters);
	return [
		...supplyItems.map((item) => ({ ...item, aliases: [] })),
		...itemMasters
			.filter((item) => !isMergedItem(item))
			.map((item) => ({
				_id: item._id,
				aliases: aliasesByTarget.get(item._id) ?? [],
				name: item.name,
				category: item.category || 'other',
				unit: itemMasterUnit(item),
				reorder_level: null,
				perishable: requiresExpiry(item)
			}))
	];
}

export interface StockItemStatus extends Pick<
	ItemStockSummary,
	'expiryState' | 'earliestExpiry' | 'hasLotExpiry' | 'storageKeys' | 'lotCount'
> {
	qtyOnHand: string;
	reorderThreshold: string | null;
	status: StockQtyStatus;
	/** No ledger row at this shelter: a catalog-only item. */
	neverReceived: boolean;
}

export interface StockStatusContext {
	balance: ReadonlyMap<string, string>;
	lotsByItem: ReadonlyMap<string, readonly StockLotBalance[]>;
	everStocked: ReadonlySet<string>;
	overrideByItem: ReadonlyMap<string, ReorderPolicySource>;
	lotPriorityItems: ReadonlyMap<string, LotPriorityItem>;
	/** People in the shelter now (`in_shelter`). */
	occupancy: number;
	now?: number;
}

export function stockItemStatus(
	item: Pick<StockItem, '_id'> & ReorderPolicySource,
	context: StockStatusContext
): StockItemStatus {
	const qtyOnHand = context.balance.get(item._id) ?? '0';
	const reorderThreshold = resolveReorderThreshold(
		context.occupancy,
		item,
		context.overrideByItem.get(item._id)
	);
	const summary = summarizeItemStock(
		context.lotsByItem.get(item._id) ?? [],
		context.now,
		undefined,
		context.lotPriorityItems.get(item._id)
	);
	return {
		qtyOnHand,
		reorderThreshold,
		status: deriveStockQtyStatus(qtyOnHand, reorderThreshold),
		expiryState: summary.expiryState,
		earliestExpiry: summary.earliestExpiry,
		hasLotExpiry: summary.hasLotExpiry,
		storageKeys: summary.storageKeys,
		lotCount: summary.lotCount,
		neverReceived: !context.everStocked.has(item._id)
	};
}

/** What the ledger alone says. Replaying it is the slow part, so build it once per ledger read. */
export interface StockProjection {
	balance: ReadonlyMap<string, string>;
	lotsByItem: ReadonlyMap<string, readonly StockLotBalance[]>;
	everStocked: ReadonlySet<string>;
	/** Items whose history cannot be replayed: they have a quantity but no lots, so no expiry. */
	brokenItemIds: ReadonlySet<string>;
}

export function projectStock(ledger: readonly StockLedger[]): StockProjection {
	const { lots, brokenItemIds } = projectLotsByItem(ledger);
	return {
		balance: stockBalance(ledger),
		lotsByItem: groupLotsByItem(lots),
		everStocked: everStockedItemIds(ledger),
		brokenItemIds: new Set(brokenItemIds)
	};
}

export type StockStatusRow = StockItem &
	StockItemStatus & {
		/** The stock history is inconsistent: `expiryState` says nothing about this item. */
		historyBroken: boolean;
	};

/** Every item of one shelter with its status, from the documents alone. */
export function buildStockStatusRows(input: {
	supplyItems: readonly SupplyItem[];
	itemMasters: readonly ItemMaster[];
	overrides: readonly StockThresholdOverride[];
	stock: StockProjection;
	occupancy: number;
	now?: number;
}): StockStatusRow[] {
	const context: StockStatusContext = {
		...input.stock,
		overrideByItem: new Map(input.overrides.map((o) => [o.item_id, o])),
		lotPriorityItems: toLotPriorityItems(input.itemMasters),
		occupancy: input.occupancy,
		now: input.now
	};
	return toStockItems(input.supplyItems, input.itemMasters).map((item) => ({
		...item,
		...stockItemStatus(item, context),
		historyBroken: input.stock.brokenItemIds.has(item._id)
	}));
}
