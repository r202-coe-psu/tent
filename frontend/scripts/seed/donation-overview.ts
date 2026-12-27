/**
 * Docs that fill every part of the "ของบริจาค" overview tab: all statuses, all channels, windows
 * ahead and missed, urgent needs. Volumes follow the approved design. Pure; I/O is in
 * `../seed-donation-overview.ts`.
 */
import type { PublicDonationDoc } from '$lib/features/donations/domain/public-donation';
import {
	DONATION_SCHEMA_V,
	type DonationCampaign,
	type DonationItem
} from '$lib/features/operations/domain/operations';
import { bangkokToday } from '$lib/utils/date';

export const SEED_BY = 'seed-donation-overview';
export const seedIdPrefixes = (shelterCode: string) => [
	`donation:seed-ov-${shelterCode.toLowerCase()}-`,
	`donation_campaign:seed-ov-${shelterCode.toLowerCase()}-`
];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Slips received per day, oldest first and today last. */
const PER_DAY = {
	public: [14, 18, 12, 20, 22, 17, 19],
	m6: [3, 4, 2, 5, 6, 4, 5],
	walk_in: [2, 3, 2, 3, 4, 3, 4]
} as const;

const DONORS = [
	{ name: 'สมชาย ใจดี', phone: '0812344021', plate: 'บต 4021 กรุงเทพฯ' },
	{ name: 'ร้านยาตัวอย่าง', phone: '0823455568', plate: '3กข 5568 กรุงเทพฯ' },
	{ name: 'บริษัทตัวอย่าง จำกัด', phone: '0823456140', plate: '70-6140 กรุงเทพฯ' },
	{ name: 'อารีย์ ทองดี', phone: '0834561876', plate: 'ฮท 1876 นนทบุรี' },
	{ name: 'กมล รักษา', phone: '0845676402', plate: '1กข 2345 กรุงเทพฯ' }
];

const GOODS: [name: string, qty: string, unit: string][] = [
	['ข้าวสาร', '80', 'กก.'],
	['น้ำดื่ม', '200', 'ขวด'],
	['ผ้าห่ม', '30', 'ผืน'],
	['ผ้าอ้อมผู้ใหญ่', '20', 'แพ็ก'],
	['ยาสามัญประจำบ้าน', '10', 'ชุด']
];

type SeedDonation = PublicDonationDoc;

export function buildDonationOverviewDocs(input: {
	shelterCode: string;
	now: number;
	/** Drop-off points of the shelter; empty = every line may go anywhere. */
	pointIds: readonly string[];
	/** Catalog item of the walk-in lines, which carry no name of their own. */
	catalogItem: { id: string; unit: string };
}): { donations: SeedDonation[]; campaigns: DonationCampaign[] } {
	const { shelterCode, now, pointIds, catalogItem } = input;
	const [donationPrefix, campaignPrefix] = seedIdPrefixes(shelterCode);
	const iso = (at: number) => new Date(at).toISOString();
	const today = bangkokToday(new Date(now));
	const midnight = Date.parse(`${today}T00:00:00+07:00`);
	const donations: SeedDonation[] = [];

	function add(over: Partial<SeedDonation> & Pick<SeedDonation, 'status' | 'declared_at'>) {
		const no = donations.length;
		const donor = DONORS[no % DONORS.length];
		const line = (offset: number): DonationItem => {
			const [free_text, qty, unit] = GOODS[(no + offset) % GOODS.length];
			return {
				free_text,
				qty,
				unit,
				review_status: over.status === 'pending_review' ? 'pending' : 'approved',
				drop_off_point_id: pointIds.length > 0 ? pointIds[no % pointIds.length] : null
			};
		};
		donations.push({
			_id: `${donationPrefix}${String(no).padStart(4, '0')}`,
			type: 'donation',
			schema_v: DONATION_SCHEMA_V,
			shelter_code: shelterCode,
			channel: 'public',
			kind: 'items',
			donor: { name: donor.name, phone: donor.phone, phone_hash: `seed-ov-${no % DONORS.length}` },
			items: Array.from({ length: 1 + (no % 3) }, (_, offset) => line(offset)),
			campaign_id: null,
			booking_ref: `DN-9${String(no).padStart(5, '0')}`,
			tracking_token_hash: `seed-ov-${shelterCode}-${no}`,
			received_at: null,
			// Far ahead, so the expiry worker leaves the open ones as they are.
			expires_at: iso(now + 90 * DAY),
			created_at: over.declared_at,
			updated_at: over.declared_at,
			created_by: SEED_BY,
			...over
		} as SeedDonation);
	}

	/** Two hours from `hour` on the day `dayOffset` days from today, brought by the donor. */
	const booked = (dayOffset: number, hour: number): Pick<SeedDonation, 'logistics'> => {
		const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
		return {
			logistics: {
				delivery_method: 'self_dropoff',
				vehicle: 'pickup',
				vehicle_plate: DONORS[donations.length % DONORS.length].plate,
				slot: {
					date: bangkokToday(new Date(midnight + dayOffset * DAY)),
					from: hh(hour),
					to: hh(hour + 2)
				}
			}
		};
	};

	PER_DAY.public.forEach((_, index) => {
		const dayOffset = index - (PER_DAY.public.length - 1);
		// Today only has the time gone by so far to have received anything in.
		const start = midnight + dayOffset * DAY;
		const receivedAt = dayOffset === 0 ? (start + now) / 2 : start + 10 * HOUR;
		const received = {
			status: 'received' as const,
			declared_at: iso(Math.max(receivedAt - 5 * HOUR, midnight - 6 * DAY)),
			received_at: iso(receivedAt)
		};
		for (let n = 0; n < PER_DAY.public[index]; n += 1) {
			// Not every web booking picks a window; those that did came to it.
			add({ ...received, ...(n % 4 === 0 ? booked(dayOffset, 9) : {}) });
		}
		for (let n = 0; n < PER_DAY.m6[index]; n += 1) {
			add({
				...received,
				channel: 'm6',
				booking_ref: `RQ-SEED-${index}${n}`,
				donor: { name: 'คลังกลาง M6 · คลังตัวอย่าง', phone: null, phone_hash: '' },
				external: {
					system: 'm6',
					request_code: `RQ-SEED-${index}${n}`,
					external_ref: `seed-ov-${index}${n}`,
					source_warehouse_code: 'WH-SEED',
					source_warehouse_name: 'คลังตัวอย่าง',
					// Already confirmed: the sync worker must not report seed data to M6.
					confirmed_at: received.received_at
				}
			});
		}
		for (let n = 0; n < PER_DAY.walk_in[index]; n += 1) {
			add({
				...received,
				channel: 'walk_in',
				booking_ref: undefined,
				items: [{ item_id: catalogItem.id, qty: '25', unit: catalogItem.unit }]
			});
		}
	});

	const ago = (hours: number) => iso(now - hours * HOUR);
	for (let n = 0; n < 7; n += 1) add({ status: 'pending_review', declared_at: ago(0.4 + n / 2) });
	for (const [dayOffset, hour] of [
		[1, 9],
		[1, 13],
		[2, 9],
		[2, 13],
		[3, 9],
		[6, 13]
	]) {
		add({ status: 'verifying', declared_at: ago(20), ...booked(dayOffset, hour) });
	}
	for (const [dayOffset, hour] of [
		[-1, 13],
		[-1, 9],
		[-1, 15],
		[-2, 9]
	]) {
		add({ status: 'verifying', declared_at: ago(70), ...booked(dayOffset, hour) });
	}
	for (let n = 0; n < 6; n += 1) add({ status: 'rejected', declared_at: ago(30 + n) });
	for (let n = 0; n < 3; n += 1) add({ status: 'redirected', declared_at: ago(40 + n) });
	for (let n = 0; n < 3; n += 1) {
		add({ status: 'expired', declared_at: ago(100 + n), ...booked(-3, 9) });
	}
	for (let n = 0; n < 5; n += 1) {
		add({ status: 'cancelled', declared_at: ago(50 + n), ...booked(-1, 9) });
	}

	const campaign = (
		no: number,
		title: string,
		urgency: DonationCampaign['urgency']
	): DonationCampaign => ({
		_id: `${campaignPrefix}${no}`,
		type: 'donation_campaign',
		schema_v: 1,
		shelter_code: shelterCode,
		title,
		urgency,
		status: 'open',
		// Kept off the public home page: these needs are not real.
		visible_on_home: false,
		needs: [{ item_id: catalogItem.id, qty_target: '900000', unit: catalogItem.unit }],
		created_at: iso(now),
		updated_at: iso(now),
		created_by: SEED_BY
	});
	return {
		donations,
		campaigns: [
			campaign(1, 'ข้อมูลตัวอย่าง: ต้องการด่วน', 'critical'),
			campaign(2, 'ข้อมูลตัวอย่าง: ต้องการทั่วไป', 'normal')
		]
	};
}
