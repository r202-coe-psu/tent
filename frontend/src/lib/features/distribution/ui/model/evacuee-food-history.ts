import type { DistributionLog, MealPeriod } from '../../domain/food-supplies';
import { bangkokToday } from '$lib/utils/date';
import { getMealPeriodLabel } from './ticket-status';

export type FoodHistoryLog = Pick<
	DistributionLog,
	'_id' | 'ticket_id' | 'item_id' | 'qty' | 'recipient_id' | 'status' | 'distributed_at'
> & { meal?: MealPeriod | null; collected_by_recipient_id?: string | null };

export interface FoodHistoryTicket {
	_id: string;
	requisition_type: string;
	items: readonly { item_id: string; item_name: string }[];
}

export interface FoodHistoryRow {
	id: string;
	/** ISO instant of `distributed_at`. */
	at: string;
	meal: MealPeriod | null;
	itemName: string;
	qty: string;
	voided: boolean;
	/** The other evacuee who collected it (`collected_by_recipient_id`); absent when collected in person. */
	collectedById?: string;
}

/**
 * One row per food log of the person, newest first, voided ones included (FR-MCR-66). A log is
 * food when it names a meal or its ticket is a food ticket; supplies and loans are not listed.
 * The item name comes from the ticket line, the item id when the ticket is unknown.
 */
export function foodHistoryRows(input: {
	logs: readonly FoodHistoryLog[];
	tickets: readonly FoodHistoryTicket[];
}): FoodHistoryRow[] {
	const ticketOf = new Map(input.tickets.map((t) => [t._id, t]));
	return input.logs
		.flatMap((log): FoodHistoryRow[] => {
			const ticket = ticketOf.get(log.ticket_id);
			if (!log.meal && ticket?.requisition_type !== 'food') return [];
			const collectedById =
				log.collected_by_recipient_id && log.collected_by_recipient_id !== log.recipient_id
					? log.collected_by_recipient_id
					: undefined;
			return [
				{
					id: log._id,
					at: log.distributed_at,
					meal: log.meal ?? null,
					itemName: ticket?.items.find((i) => i.item_id === log.item_id)?.item_name ?? log.item_id,
					qty: log.qty,
					voided: log.status === 'voided',
					...(collectedById ? { collectedById } : {})
				}
			];
		})
		.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

const DAY = new Intl.DateTimeFormat('th-TH', {
	day: 'numeric',
	month: 'short',
	year: '2-digit',
	timeZone: 'Asia/Bangkok'
});
const TIME = new Intl.DateTimeFormat('th-TH', {
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23',
	timeZone: 'Asia/Bangkok'
});

/** Bangkok day of an instant, e.g. `10 ธ.ค. 69`. */
export function formatFoodDay(iso: string): string {
	return DAY.format(new Date(iso));
}

/** Bangkok 24-hour time of an instant, e.g. `18:05`. */
export function formatFoodTime(iso: string): string {
	return TIME.format(new Date(iso));
}

/** Meal as the design words it: `มื้อเช้า`; a snack is not a meal, so it reads `ของว่าง`. */
export function foodMealName(meal: MealPeriod): string {
	return meal === 'snack' ? 'ของว่าง' : `มื้อ${getMealPeriodLabel(meal)}`;
}

export type FoodRange = 'today' | '7d' | '30d' | 'all' | 'custom';

const DAYS_BACK: Partial<Record<FoodRange, number>> = { today: 0, '7d': 6, '30d': 29 };

/** Inclusive `YYYY-MM-DD` Bangkok days of a range; an empty end is open. */
export function foodRangeDays(
	range: FoodRange,
	today: string,
	custom: { from: string; to: string }
): { from: string; to: string } {
	if (range === 'custom') return custom;
	const back = DAYS_BACK[range];
	if (back === undefined) return { from: '', to: '' };
	const start = new Date(`${today}T00:00:00Z`);
	start.setUTCDate(start.getUTCDate() - back);
	return { from: start.toISOString().slice(0, 10), to: today };
}

/** Rows whose Bangkok day is inside the range; the order is kept. */
export function foodRowsInRange(
	rows: readonly FoodHistoryRow[],
	{ from, to }: { from: string; to: string }
): FoodHistoryRow[] {
	return rows.filter((row) => {
		const day = bangkokToday(new Date(row.at));
		return (!from || day >= from) && (!to || day <= to);
	});
}
