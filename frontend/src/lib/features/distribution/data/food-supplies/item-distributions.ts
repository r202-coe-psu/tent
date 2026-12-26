import { queryView, queryViewBatch } from '$lib/db/couch-view';
import { qtyFromUnits } from '$lib/utils/qty';
import { resolveShelterDbName } from './shared';

/**
 * CR-281 part B: `_sum` of `[quantity in 1/10,000 units, logs]` per `[item_id, recipient_id]`, over
 * the shelter's non-voided `distribution_log`. A log that was later returned, lost or waived still
 * counts: the unit left the counter and the person received it.
 */
const VIEW = 'distribution_log_by_item_recipient';
type ItemRecipientKey = [itemId: string, recipientId: string | null];
type ItemRecipientSum = [qtyUnits: number, logs: number];

const PAIRS_PER_READ = 1000;
const PARALLEL_READS = 4;

/** Someone who received an item. */
export interface ItemRecipient {
	item_id: string;
	recipient_id: string;
}

/** Units handed out per item (qty_str). An item nobody received is not in the map. */
export async function getItemDistributionTotals(
	shelterCode: string,
	itemIds: readonly string[]
): Promise<Map<string, string>> {
	const ids = [...new Set(itemIds)];
	const totals = new Map<string, string>();
	if (ids.length === 0) return totals;
	const results = await queryViewBatch<[string], ItemRecipientSum>(
		resolveShelterDbName(shelterCode),
		VIEW,
		ids.map((id) => ({ startkey: [id], endkey: [id, {}], group_level: 1 }))
	);
	for (const { key, value } of results.flat()) totals.set(key[0], qtyFromUnits(value[0]));
	return totals;
}

/**
 * Which of `recipientIds` received each of `itemIds`. Asks for those pairs only, so the ids of
 * people who left the shelter never reach the browser.
 */
export async function listItemRecipientsAmong(
	shelterCode: string,
	itemIds: readonly string[],
	recipientIds: readonly string[]
): Promise<ItemRecipient[]> {
	const recipients = [...new Set(recipientIds)];
	const pairs = [...new Set(itemIds)].flatMap((item) =>
		recipients.map((recipient) => [item, recipient])
	);
	const chunks: string[][][] = [];
	for (let i = 0; i < pairs.length; i += PAIRS_PER_READ) {
		chunks.push(pairs.slice(i, i + PAIRS_PER_READ));
	}
	const received: ItemRecipient[] = [];
	for (let i = 0; i < chunks.length; i += PARALLEL_READS) {
		const results = await Promise.all(
			chunks.slice(i, i + PARALLEL_READS).map((keys) =>
				queryView<ItemRecipientKey, ItemRecipientSum>(resolveShelterDbName(shelterCode), VIEW, {
					keys,
					group: true
				})
			)
		);
		for (const { key, value } of results.flat()) {
			if (key[1] !== null && value[1] > 0) {
				received.push({ item_id: key[0], recipient_id: key[1] });
			}
		}
	}
	return received;
}
