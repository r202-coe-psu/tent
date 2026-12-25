import { formatThaiDateTime, formatThaiMediumDate } from '$lib/utils/date';
import type { DonorSlip } from '../domain/donor-profile';

/** The appointment of a slip as text; `null` when it has none. */
export function donorDueText(
	slip: Pick<DonorSlip, 'slot' | 'eta' | 'delivery_method'>
): { label: string; text: string } | null {
	const label = slip.delivery_method === 'shelter_pickup' ? 'นัดรับ' : 'นัดส่ง';
	if (slip.slot) {
		const { date, from, to } = slip.slot;
		return { label, text: `${formatThaiMediumDate(date)} เวลา ${from} - ${to}` };
	}
	return slip.eta ? { label: 'คาดว่าจะถึง', text: formatThaiDateTime(slip.eta) } : null;
}
