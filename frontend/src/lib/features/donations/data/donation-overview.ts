import { serviceFetch } from '$lib/api/service';
import type { DayRange, DonationOverview } from '../domain/donation-overview';

/** Numbers and slips of the "ของบริจาค" overview tab, counted by the BFF. Throws when refused. */
export function fetchDonationOverview(
	shelterCode: string,
	{ from, to }: DayRange
): Promise<DonationOverview> {
	return serviceFetch<DonationOverview>(
		`/api/back-office/shelter/${encodeURIComponent(shelterCode)}/dashboard/donations?${new URLSearchParams({ from, to })}`
	);
}
