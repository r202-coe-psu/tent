import { resolveCategoryId, systemCategoryId, type ItemCategory } from '$lib/features/catalog';
import type {
	IncomingItemSummary,
	IncomingStockResponse,
	StockStatusRow
} from '$lib/features/operations';

export const STOCK_CARD_KEYS = ['empty', 'low', 'expired', 'expiring', 'normal'] as const;
export type StockCardKey = (typeof STOCK_CARD_KEYS)[number];

export type StockGroupKey = 'goods' | 'food';
export type StockCards = Record<StockCardKey, StockStatusRow[]>;
export interface StockGroup {
	cards: StockCards;
	/** Names of items with an inconsistent history: whether they expire is unknown. */
	brokenNames: string[];
}

/** Category value of the older supply items, which have no `item_category` document. */
const LEGACY_FOOD_CATEGORY = 'food';

function isFood(category: string, categories: readonly ItemCategory[]): boolean {
	if (category === LEGACY_FOOD_CATEGORY) return true;
	const id = resolveCategoryId(category, categories) ?? category;
	const systemKey = categories.find((c) => c._id === id)?.system_key;
	return (['FOOD', 'READY_MEAL'] as const).some(
		(key) => id === systemCategoryId(key) || systemKey === key
	);
}

/** An item sits in one quantity card and may also sit in one expiry card (FR-MCR-84). */
function cardsOf(row: StockStatusRow): StockCardKey[] {
	const cards: StockCardKey[] = [];
	if (row.status !== 'normal') cards.push(row.status);
	if (row.expiryState === 'expired' || row.expiryState === 'expiring') cards.push(row.expiryState);
	if (cards.length > 0) return cards;
	// "Normal" also promises it is not near expiry, which nobody can tell here.
	return row.historyBroken ? [] : ['normal'];
}

const emptyCards = (): StockCards => ({
	empty: [],
	low: [],
	expired: [],
	expiring: [],
	normal: []
});

export function stockStatusGroups(
	rows: readonly StockStatusRow[],
	categories: readonly ItemCategory[]
): Record<StockGroupKey, StockGroup> {
	const groups: Record<StockGroupKey, StockGroup> = {
		goods: { cards: emptyCards(), brokenNames: [] },
		food: { cards: emptyCards(), brokenNames: [] }
	};
	const byName = [...rows].sort((a, b) => a.name.localeCompare(b.name, 'th'));
	for (const row of byName) {
		if (row.neverReceived) continue;
		const group = groups[isFood(row.category, categories) ? 'food' : 'goods'];
		for (const card of cardsOf(row)) group.cards[card].push(row);
		if (row.historyBroken) group.brokenNames.push(row.name);
	}
	return groups;
}

export const incomingByItem = (
	incoming: IncomingStockResponse
): ReadonlyMap<string, IncomingItemSummary> =>
	new Map(incoming.items.map((item) => [item.item_id, item]));
