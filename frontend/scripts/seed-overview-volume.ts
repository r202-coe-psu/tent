#!/usr/bin/env tsx
/**
 * Volume seed for the shelter overview page (`/back-office/overview`): what the page has to read
 * after a shelter has been open for a long time.
 *
 * Usage (from frontend/):
 *   pnpm seed:overview-volume --shelter=SH004 [--days=90]   write, replacing this script's rows
 *   pnpm seed:overview-volume --shelter=SH004 --delete      delete this script's rows and stop
 *
 * Every day of history adds the rows in PER_DAY: donation bookings, stock ledger, kitchen tickets,
 * meals and volunteer shifts. The open work (OPEN) stays the same however long the history is, so
 * two runs show what the history alone costs.
 *
 * People and referrals have their own scripts: `pnpm seed:bulk-evacuees`, `pnpm seed:referrals`.
 * Shift assignments point at volunteer ids that have no profile; the overview only counts them.
 *
 * Ids are `<type>:perf-ov:<shelter>:…`, so --delete removes exactly what this wrote.
 *
 * STOP sync-worker FIRST: it reads the whole shelter DB again for every ledger and donation row.
 * Bootstrap it afterwards (README, "sync-worker --bootstrap").
 *
 * LOCAL DEV ONLY — refuses a non-local COUCHDB_ADMIN_URL host.
 */
import type { AuthorContext, BaseDoc } from '$lib/db/model';
import {
	createMealPlan,
	createMealService,
	createMealServiceReceipt,
	createMealSession
} from '$lib/features/kitchen/domain/kitchen';
import { createStockLedger, DONATION_SCHEMA_V } from '$lib/features/operations/domain/operations';
import { createTicket, type TicketStatus } from '$lib/features/tickets/domain/ticket';
import { shiftDutyWindow } from '$lib/features/volunteers/domain/duty-window';
import { makeJob } from '$lib/features/volunteers/domain/job.schema';
import { makeShiftAssignment } from '$lib/features/volunteers/domain/shift-assignment.schema';
import { shelterDbName } from '$lib/server/shelter-access-design';
import { bangkokToday } from '$lib/utils/date';
import { assertLocalCouch, bulkDocsBatched, couchReq, displayCouchUrl } from './seed/couch';
import { findDocsByPrefix } from './unseed-stock';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const DEFAULT_DAYS = 90;
const MAX_DAYS = 1000;
const BATCH = 500;
const SEEDED_BY = 'seed-overview-volume';

/** Closed rows each day of history adds. */
const PER_DAY = { donations: 40, stockCycles: 50, tickets: 15 };
/** Open work, whatever the number of days. */
const OPEN = { toCome: 200, missed: 20, inReview: 40, tickets: 40 };

const DOC_TYPES = [
	'donation',
	'stock_ledger',
	'requisition_ticket',
	'meal_session',
	'meal_plan',
	'meal_service',
	'meal_service_receipt',
	'job',
	'shift_assignment'
] as const;
const MEALS = ['breakfast', 'lunch', 'dinner'] as const;
const SLOTS = [
	{ from: '09:00', to: '12:00' },
	{ from: '13:00', to: '16:00' }
];
const SHIFTS = [
	{ start: '08:00', end: '12:00', kind: 'morning' },
	{ start: '12:00', end: '17:00', kind: 'custom' },
	{ start: '17:00', end: '21:00', kind: 'custom' }
] as const;
const SHIFT_QUOTA = 8;

export interface SeedItem {
	_id: string;
	name: string;
	base_unit: string;
}

export function parseOverviewArgs(argv: string[]): {
	shelter: string;
	days: number;
	remove: boolean;
} {
	const arg = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
	const shelter = arg('shelter')?.trim().toUpperCase();
	if (!shelter) throw new Error('--shelter=<code> is required');
	const days = Number(arg('days') ?? DEFAULT_DAYS);
	if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
		throw new Error(`--days must be a whole number from 1 to ${MAX_DAYS}`);
	}
	return { shelter, days, remove: argv.includes('--delete') };
}

const seedPrefix = (type: string, shelter: string) => `${type}:perf-ov:${shelter.toLowerCase()}:`;

export function buildOverviewVolume(input: {
	shelter: string;
	days: number;
	items: readonly SeedItem[];
	now: number;
}): BaseDoc[] {
	const { shelter, days, items, now } = input;
	const ctx: AuthorContext = { shelterCode: shelter, createdBy: SEEDED_BY };
	const docs: BaseDoc[] = [];
	const counts = new Map<string, number>();
	const nextId = (type: string) => {
		const n = (counts.get(type) ?? 0) + 1;
		counts.set(type, n);
		return `${seedPrefix(type, shelter)}${String(n).padStart(7, '0')}`;
	};
	const iso = (ms: number) => new Date(ms).toISOString();
	const day = (ms: number) => bangkokToday(new Date(ms));
	/** Every factory stamps "now"; history needs its own time. */
	const push = <T extends BaseDoc>(doc: T, id: string, at: number): T => {
		const dated = { ...doc, _id: id, created_at: iso(at), updated_at: iso(at) };
		docs.push(dated);
		return dated;
	};
	const itemAt = (n: number) => items[n % items.length];

	function donation(status: string, declaredAt: number, slotAt: number, n: number): string {
		const id = nextId('donation');
		const serial = counts.get('donation')!;
		const received = status === 'received';
		push(
			{
				_id: id,
				type: 'donation',
				schema_v: DONATION_SCHEMA_V,
				shelter_code: shelter,
				created_at: '',
				updated_at: '',
				created_by: SEEDED_BY,
				channel: 'public',
				donor: {
					name: `ผู้บริจาคทดสอบ ${serial}`,
					phone: `080${String(serial).padStart(7, '0')}`,
					phone_hash: `perf-ov-${serial}`
				},
				kind: 'items',
				items: Array.from({ length: 1 + (n % 4) }, (_, i) => {
					const item = itemAt(n + i);
					return {
						item_id: item._id,
						free_text: item.name,
						qty: String(5 + (n % 20)),
						unit: item.base_unit,
						review_status: status === 'pending_review' ? 'pending' : 'approved'
					};
				}),
				campaign_id: null,
				status,
				tracking_token_hash: `perf-ov-${shelter}-${serial}`,
				booking_ref: `DN-PERF${String(serial).padStart(6, '0')}`,
				declared_at: iso(declaredAt),
				received_at: received ? iso(slotAt) : null,
				// Far ahead, or the worker's expiry sweep would close the open ones.
				expires_at: iso(now + 30 * DAY_MS),
				logistics: {
					delivery_method: 'self_dropoff',
					vehicle: 'pickup',
					slot: { date: day(slotAt), ...SLOTS[n % SLOTS.length] }
				},
				...(received
					? { received_summary: { total_items: 1 + (n % 4), received_at: iso(slotAt) } }
					: {})
			} as BaseDoc,
			id,
			declaredAt
		);
		return id;
	}

	function ticket(status: TicketStatus, at: number, n: number): string {
		const id = nextId('requisition_ticket');
		const made = createTicket(
			{
				meal_plan_id: `${seedPrefix('meal_plan', shelter)}0000001`,
				items: Array.from({ length: 3 + (n % 5) }, (_, i) => {
					const item = itemAt(n + i);
					return {
						item_id: item._id,
						item_name: item.name,
						unit: item.base_unit,
						requested_qty: '10'
					};
				})
			},
			`TKT-PERF-${String(counts.get('requisition_ticket')).padStart(6, '0')}`,
			ctx
		);
		push({ ...made, status }, id, at);
		return id;
	}

	/** One lot in, three issues out. The newest cycles keep some stock on the shelf. */
	function stockCycle(at: number, item: SeedItem, refs: { donation: string; ticket: string }) {
		const lotId = nextId('stock_ledger');
		const age = now - at;
		const row = { item_id: item._id, unit: item.base_unit };
		push(
			createStockLedger(
				{
					...row,
					qty: '100',
					reason: 'donation',
					ref_id: refs.donation,
					lot: { expiry: day(at + 60 * DAY_MS) },
					occurred_at: iso(at)
				},
				ctx,
				lotId
			),
			lotId,
			at
		);
		for (const [i, qty] of ['-30', '-30', '-40'].entries()) {
			const outAt = at + (i + 1) * HOUR_MS;
			if (i === 2 && age < 2 * DAY_MS) continue;
			const id = nextId('stock_ledger');
			push(
				createStockLedger(
					{
						...row,
						qty,
						reason: 'requisition',
						ref_id: refs.ticket,
						lot_ref: lotId,
						occurred_at: iso(outAt)
					},
					ctx,
					id
				),
				id,
				outAt
			);
		}
	}

	function mealsOf(at: number, isToday: boolean, isFuture: boolean) {
		const date = day(at);
		for (const [i, meal] of MEALS.entries()) {
			const served = !isFuture && !(isToday && i > 0);
			const sessionId = nextId('meal_session');
			push(
				createMealSession(
					{
						name: `${meal} ${date}`,
						date,
						meal,
						status: served ? 'completed' : 'active',
						target_headcount: {
							halal: 200,
							infant: 20,
							soft_food: 80,
							regular: 700,
							volunteer: 0,
							total: 1000
						}
					},
					ctx
				),
				sessionId,
				at
			);
			const planIds = [0, 1].map((n) => {
				const id = nextId('meal_plan');
				push(
					createMealPlan(
						{
							date,
							meal,
							label: `เมนูทดสอบ ${n + 1}`,
							headcount: { total: 480, halal: 100, soft_food: 40, infant: 10 },
							recipes: [{ recipe_id: 'recipe:perf-ov', planned_qty: 480 }],
							status: served ? 'confirmed' : 'draft',
							meal_session_id: sessionId
						},
						ctx
					),
					id,
					at
				);
				return id;
			});
			if (!served) continue;
			const serviceId = nextId('meal_service');
			push(
				createMealService(
					{
						date,
						meal,
						meal_plan_id: planIds[0],
						meal_session_id: sessionId,
						actual_yield: 980,
						served: 960,
						waste: 20,
						external: { volunteers: 0, outside_evacuees: 0 }
					},
					`MS-PERF-${counts.get('meal_service')}`,
					ctx
				),
				serviceId,
				at
			);
			push(
				createMealServiceReceipt(serviceId, 'confirmed', ctx),
				nextId('meal_service_receipt'),
				at
			);
		}
	}

	function shiftsOf(at: number, isPast: boolean) {
		const date = day(at);
		const jobId = nextId('job');
		const shifts = SHIFTS.map((s, i) => ({
			id: `perf-${date}-${i}`,
			date,
			end_date: date,
			start_time: s.start,
			end_time: s.end,
			quota: SHIFT_QUOTA
		}));
		push(
			makeJob(
				{
					title: `งานทดสอบ ${date}`,
					description: 'ข้อมูลทดสอบปริมาณหน้าภาพรวมศูนย์',
					tier: 'operational',
					shifts,
					status: isPast ? 'closed' : 'open'
				},
				ctx
			),
			jobId,
			at
		);
		for (const [i, shift] of shifts.entries()) {
			// The last shift of each day is two people short.
			const booked = i === shifts.length - 1 ? SHIFT_QUOTA - 2 : SHIFT_QUOTA;
			for (let n = 0; n < booked; n += 1) {
				push(
					makeShiftAssignment(
						{
							job_id: jobId,
							shift_id: shift.id,
							volunteer_id: `volunteer:perf-ov-${n}`,
							date,
							shift: SHIFTS[i].kind,
							station: 'จุดทดสอบ',
							duty_window: shiftDutyWindow(shift)
						},
						ctx,
						{ status: isPast ? 'completed' : 'assigned' }
					),
					nextId('shift_assignment'),
					at
				);
			}
		}
	}

	for (let back = days; back >= 1; back -= 1) {
		const at = now - back * DAY_MS;
		const donationIds = Array.from({ length: PER_DAY.donations }, (_, n) => {
			const status = n % 20 === 0 ? 'expired' : n % 20 === 1 ? 'rejected' : 'received';
			return donation(status, at - DAY_MS, at, n);
		});
		const ticketIds = Array.from({ length: PER_DAY.tickets }, (_, n) => ticket('COMPLETED', at, n));
		for (let n = 0; n < PER_DAY.stockCycles; n += 1) {
			stockCycle(at, itemAt(back * PER_DAY.stockCycles + n), {
				// Every 20 bookings start with an expired and a rejected one; stock comes from the rest.
				donation: donationIds[2 + (n % 18)],
				ticket: ticketIds[n % ticketIds.length]
			});
		}
		mealsOf(at, false, false);
		shiftsOf(at, true);
	}

	for (let n = 0; n < OPEN.toCome; n += 1) {
		donation('verifying', now - 2 * HOUR_MS, now + (1 + (n % 6)) * DAY_MS, n);
	}
	for (let n = 0; n < OPEN.missed; n += 1) {
		donation('verifying', now - 4 * DAY_MS, now - (1 + (n % 3)) * DAY_MS, n);
	}
	for (let n = 0; n < OPEN.inReview; n += 1) {
		donation('pending_review', now - n * HOUR_MS, now + 2 * DAY_MS, n);
	}
	const openStatuses = ['PENDING_PICK', 'READY_FOR_DISPATCH', 'IN_TRANSIT'] as const;
	for (let n = 0; n < OPEN.tickets; n += 1) {
		ticket(openStatuses[n % openStatuses.length], now - (n % 12) * HOUR_MS, n);
	}
	mealsOf(now, true, false);
	mealsOf(now + DAY_MS, false, true);
	for (const ahead of [0, 1, 2]) shiftsOf(now + ahead * DAY_MS, false);

	return docs;
}

async function readItems(): Promise<SeedItem[]> {
	const { status, data } = await couchReq('POST', '/catalog/_find', {
		selector: { type: 'item_master' },
		fields: ['_id', 'name', 'base_unit', 'merged_into', 'shelter_code'],
		limit: 1000
	});
	if (status !== 200) throw new Error(`Cannot read catalog items (HTTP ${status})`);
	type Row = Partial<SeedItem> & { merged_into?: string | null; shelter_code?: string | null };
	const items = ((data as { docs?: Row[] }).docs ?? []).filter(
		(d): d is SeedItem => !!d._id && !!d.name && !!d.base_unit && !d.merged_into && !d.shelter_code
	);
	if (items.length === 0)
		throw new Error('No item_master in catalog — run `pnpm seed:master` first');
	return items;
}

async function removeSeeded(db: string, shelter: string): Promise<number> {
	let removed = 0;
	for (const type of DOC_TYPES) {
		const rows = await findDocsByPrefix(db, seedPrefix(type, shelter));
		await bulkDocsBatched(
			db,
			rows.map((row) => ({ _id: row.id, _rev: row.rev, _deleted: true })),
			BATCH,
			{ allowConflicts: false }
		);
		removed += rows.length;
	}
	return removed;
}

async function main(): Promise<void> {
	assertLocalCouch();
	const { shelter, days, remove } = parseOverviewArgs(process.argv.slice(2));
	const db = shelterDbName(shelter);
	const { status } = await couchReq('GET', `/${db}`);
	if (status !== 200) throw new Error(`shelter DB ${db} not found (HTTP ${status})`);

	console.log(`\n${db} → ${displayCouchUrl()}`);
	const removed = await removeSeeded(db, shelter);
	if (removed > 0) console.log(`  - removed ${removed} rows of an earlier run`);
	if (remove) return;

	const docs = buildOverviewVolume({ shelter, days, items: await readItems(), now: Date.now() });
	await bulkDocsBatched(db, docs, BATCH, { allowConflicts: false });
	for (const type of DOC_TYPES) {
		console.log(`  ✓ ${type.padEnd(22)} ${docs.filter((doc) => doc.type === type).length}`);
	}
	console.log(`  = ${docs.length} rows, ${days} days\n`);
}

if (process.argv[1]?.endsWith('seed-overview-volume.ts')) {
	main().catch((e: unknown) => {
		console.error(`\n✗ ${e instanceof Error ? e.message : e}\n`);
		process.exit(1);
	});
}
