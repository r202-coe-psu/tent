import { staffRecipientId } from '$lib/features/users';
import type {
	DistributionHistoryRow,
	DistributionRecipientType,
	HistoryFilter
} from '../../domain/food-supplies';

export const HISTORY_FILTER_LABELS: Record<HistoryFilter, string> = {
	all: 'ทั้งหมด',
	override: 'กรณีพิเศษ',
	expired: 'เกินเวลาปลอดภัย',
	voided: 'ยกเลิกแล้ว'
};

export const HISTORY_FILTER_ORDER = Object.keys(HISTORY_FILTER_LABELS) as HistoryFilter[];

export function historyRecipientIds(
	rows: readonly Pick<DistributionHistoryRow, 'recipient_type' | 'recipient_id'>[]
): { evacueeIds: string[]; volunteerIds: string[]; staffIds: string[] } {
	const idsOf = (type: DistributionRecipientType) =>
		[
			...new Set(
				rows.flatMap((row) =>
					row.recipient_type === type && row.recipient_id ? [row.recipient_id] : []
				)
			)
		].sort();
	return {
		evacueeIds: idsOf('evacuee'),
		volunteerIds: idsOf('volunteer'),
		staffIds: idsOf('staff')
	};
}

type NamedPerson = {
	_id: string;
	first_name: string;
	last_name: string;
	nickname?: string | null;
};

/** Plain names by id. The row's type badge already says จิตอาสา, so no prefix here. */
export function historyRecipientNames(people: readonly NamedPerson[]): ReadonlyMap<string, string> {
	return new Map(
		people.map((p) => [
			p._id,
			`${p.first_name} ${p.last_name}${p.nickname ? ` (${p.nickname})` : ''}`
		])
	);
}

/** Recipient ids of the staff whose shown name or username holds `text`. */
export function staffIdsByName(
	directory: readonly { name: string; display_name: string | null }[],
	text: string
): string[] {
	const needle = text.toLowerCase();
	return directory
		.filter((entry) =>
			[entry.name, entry.display_name ?? ''].some((name) => name.toLowerCase().includes(needle))
		)
		.map((entry) => staffRecipientId(entry.name));
}
