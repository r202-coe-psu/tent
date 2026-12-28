import type { OccupancyPayload } from '$lib/features/dashboard';
import {
	donationActionRef,
	donationRefLabel,
	type PendingDonationRow
} from '$lib/features/donations';
import { MEAL_PERIOD_LABELS, type MealPlan } from '$lib/features/kitchen';
import { getKindLabel, referralDetailPath, type Referral } from '$lib/features/referrals';
import { TICKET_STATUS_LABELS, type RequisitionTicket } from '$lib/features/tickets';
import {
	dayLabel,
	donationAppointment,
	donationItemsLabel,
	donationSourceLabel
} from './donations';
import type { OverviewHref } from './links';
import { mealsOfDay, type KitchenDocs } from './meal-card';
import type { ShiftStaffing } from './shift-staffing';
import {
	bangkokDay,
	DAY_MS,
	DONATION_REVIEW_OVERDUE_HOURS,
	HOUR_MS,
	MEAL_SHORT_OVERDUE_PCT,
	REFERRAL_REPLY_OVERDUE_HOURS,
	TICKET_PICK_OVERDUE_HOURS,
	WAITING_LONG_HOURS
} from './thresholds';

/** "ต้องจัดการ" — unfinished work of one shelter, by area (CR-267 FR-MCR-87..89). */
export type TodoAreaKey = 'donations' | 'tickets' | 'people' | 'shifts' | 'kitchen';

export interface TodoTask {
	id: string;
	group: string;
	title: string;
	detail: string;
	/** When it started waiting, or when a coming shift starts; `null` = no clock on it. */
	since: number | null;
	overdue: boolean;
	/** Waiting for a while, but not overdue. */
	waitingLong?: boolean;
	href: OverviewHref;
}

/** How many tasks have waited for one range of time. */
export interface TodoAge {
	label: string;
	count: number;
	overdue: number;
}

export interface TodoGroup {
	key: string;
	label: string;
	count: number;
	overdue: number;
	/** Known only as a number: its tasks are not listed one by one. */
	countOnly: boolean;
}

export interface TodoArea {
	key: TodoAreaKey;
	name: string;
	unit: string;
	/** What makes a task of this area red, as shown to staff. */
	rule: string;
	href: OverviewHref;
	total: number;
	overdue: number;
	groups: TodoGroup[];
	/** Empty when the area has no single waiting limit. */
	ages: TodoAge[];
	/** Longest waiting first; tasks with no clock last. */
	tasks: TodoTask[];
}

type AreaInfo = Pick<TodoArea, 'key' | 'name' | 'unit' | 'rule' | 'href'>;

function buildArea(
	info: AreaInfo,
	groupLabels: Record<string, string>,
	tasks: TodoTask[],
	{ counted = {}, ages = [] }: { counted?: Record<string, number>; ages?: TodoAge[] } = {}
): TodoArea {
	const groups = Object.entries(groupLabels).map(([key, label]) => {
		const own = tasks.filter((task) => task.group === key);
		return {
			key,
			label,
			count: counted[key] ?? own.length,
			overdue: own.filter((task) => task.overdue).length,
			countOnly: key in counted
		};
	});
	return {
		...info,
		groups,
		ages,
		total: groups.reduce((sum, group) => sum + group.count, 0),
		overdue: groups.reduce((sum, group) => sum + group.overdue, 0),
		tasks: [...tasks].sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || 0)
	};
}

const instant = (value: string | null | undefined): number | null => {
	const ms = value ? Date.parse(value) : NaN;
	return Number.isNaN(ms) ? null : ms;
};

const waitedOver = (since: number | null, hours: number, now: number) =>
	since !== null && now - since > hours * HOUR_MS;

/** Whether a task turned red, or is on its way there. */
const waiting = (since: number | null, overdue: boolean, now: number) => ({
	overdue,
	waitingLong: !overdue && since !== null && now - since >= WAITING_LONG_HOURS * HOUR_MS
});

function waitingAges(tasks: readonly TodoTask[], limitHours: number, now: number): TodoAge[] {
	const range = (label: string, holds: (waited: number) => boolean): TodoAge => {
		const own = tasks.filter((task) => task.since !== null && holds(now - task.since));
		return { label, count: own.length, overdue: own.filter((task) => task.overdue).length };
	};
	const long = WAITING_LONG_HOURS * HOUR_MS;
	const limit = limitHours * HOUR_MS;
	return [
		range(`< ${WAITING_LONG_HOURS} ชม.`, (waited) => waited < long),
		range(`${WAITING_LONG_HOURS}–${limitHours} ชม.`, (w) => w >= long && w <= limit),
		range(`> ${limitHours} ชม.`, (waited) => waited > limit)
	];
}

export function donationTodo(
	rows: readonly PendingDonationRow[],
	{
		shelterCode,
		now,
		itemName
	}: { shelterCode: string; now: number; itemName?: (id: string) => string | undefined }
): TodoArea {
	const tasks = rows
		.filter((row) => row.shelter_code === shelterCode)
		.flatMap((row): TodoTask[] => {
			// Booking number and appointment are in the slip, one press away.
			const base = {
				id: donationActionRef(row) ?? '',
				title: donationItemsLabel(row, itemName) ?? donationRefLabel(row),
				detail: donationSourceLabel(row)
			};
			if (row.status === 'pending_review') {
				const since = instant(row.declared_at);
				return [
					{
						...base,
						group: 'review',
						since,
						...waiting(since, waitedOver(since, DONATION_REVIEW_OVERDUE_HOURS, now), now),
						href: '/back-office/stock-donations?tab=list&filter=pending'
					}
				];
			}
			const appointment = donationAppointment(row);
			if (!appointment || appointment.endsAt >= now) return [];
			return [
				{
					...base,
					group: 'missed',
					since: appointment.endsAt,
					overdue: true,
					href: '/back-office/stock-donations?tab=list&filter=awaiting'
				}
			];
		});
	return buildArea(
		{
			key: 'donations',
			name: 'ของบริจาค',
			unit: 'ใบ',
			rule: `เลยเวลานัดแล้วยังไม่มา หรือรอตรวจสอบเกิน ${DONATION_REVIEW_OVERDUE_HOURS} ชม.`,
			href: '/back-office/stock-donations?tab=list'
		},
		{ missed: 'เลยนัดยังไม่มา', review: 'รอตรวจสอบ' },
		tasks
	);
}

const OPEN_TICKET_STATUSES = ['PENDING_PICK', 'READY_FOR_DISPATCH', 'IN_TRANSIT'] as const;

export function ticketTodo(
	tickets: readonly RequisitionTicket[],
	now: number,
	/** Only a label: until the plans load, or if they cannot, the meal is left out. */
	plans: readonly MealPlan[] = []
): TodoArea {
	const today = bangkokDay(now);
	const mealOf = new Map(
		plans.map((plan) => [
			plan._id,
			plan.date === today
				? MEAL_PERIOD_LABELS[plan.meal]
				: `${MEAL_PERIOD_LABELS[plan.meal]} ${dayLabel(plan.date, now)}`
		])
	);
	const tasks = tickets
		.filter((ticket) => (OPEN_TICKET_STATUSES as readonly string[]).includes(ticket.status))
		.map((ticket): TodoTask => {
			const since = instant(ticket.created_at);
			const meal = mealOf.get(ticket.meal_plan_id);
			return {
				id: ticket._id,
				group: ticket.status,
				title: `ตั๋วเบิกครัว #${ticket.ticket_no}${meal ? ` · ${meal}` : ''}`,
				detail: '',
				since,
				...waiting(
					since,
					ticket.status === 'PENDING_PICK' && waitedOver(since, TICKET_PICK_OVERDUE_HOURS, now),
					now
				),
				href: `/back-office/tickets/${encodeURIComponent(ticket._id)}`
			};
		});
	return buildArea(
		{
			key: 'tickets',
			name: 'คลัง / ตั๋วเบิก',
			unit: 'ใบ',
			rule: `รอจัดของเกิน ${TICKET_PICK_OVERDUE_HOURS} ชม.`,
			href: '/back-office/tickets/kitchen'
		},
		Object.fromEntries(OPEN_TICKET_STATUSES.map((s) => [s, TICKET_STATUS_LABELS[s]])),
		tasks,
		{ ages: waitingAges(tasks, TICKET_PICK_OVERDUE_HOURS, now) }
	);
}

export function peopleTodo(
	referrals: readonly Referral[],
	people: Pick<OccupancyPayload, 'kiosk_registered' | 'arriving'>,
	{
		shelterCode,
		now,
		shelterNames
	}: { shelterCode: string; now: number; shelterNames?: Readonly<Record<string, string>> }
): TodoArea {
	const tasks = referrals
		.filter((referral) => referral.status === 'sent' && referral.shelter_code === shelterCode)
		.map((referral): TodoTask => {
			const since = instant(referral.timeline.sent?.at);
			const code = referral.to_shelter_code;
			const destination =
				referral.to_org?.name || (code && (shelterNames?.[code] || code)) || 'ไม่ระบุปลายทาง';
			return {
				id: referral._id,
				group: 'referral',
				title: `ส่งต่อไป ${destination}`,
				detail: getKindLabel(referral.referral_type, { short: true }),
				since,
				...waiting(since, waitedOver(since, REFERRAL_REPLY_OVERDUE_HOURS, now), now),
				href: referralDetailPath(referral._id)
			};
		});
	return buildArea(
		{
			key: 'people',
			name: 'ผู้พักพิง',
			unit: 'เรื่อง',
			rule: `ส่งต่อแล้วปลายทางยังไม่ตอบรับเกิน ${REFERRAL_REPLY_OVERDUE_HOURS} ชม.`,
			href: '/back-office/referrals'
		},
		{
			referral: 'ส่งต่อ รอตอบรับ',
			kiosk_registered: 'ลงทะเบียนที่ตู้ รอรับเข้า',
			arriving: 'รายงานตัวแล้ว รอจัดที่พัก'
		},
		tasks,
		{
			counted: { kiosk_registered: people.kiosk_registered, arriving: people.arriving },
			ages: waitingAges(tasks, REFERRAL_REPLY_OVERDUE_HOURS, now)
		}
	);
}

/** First instant of the Bangkok day after tomorrow. */
const endOfTomorrow = (now: number) => Date.parse(`${bangkokDay(now)}T00:00:00+07:00`) + 2 * DAY_MS;

export function shiftTodo(staffing: readonly ShiftStaffing[], now: number): TodoArea {
	const today = bangkokDay(now);
	const tasks = staffing
		// A shift that began yesterday and is still running is work of today.
		.filter((s) => s.short > 0 && s.endsAt > now && s.startsAt < endOfTomorrow(now))
		.map((s): TodoTask => {
			const started = s.startsAt <= now;
			const day = bangkokDay(s.startsAt);
			// The group already says today or tomorrow.
			const began = day < today ? `${dayLabel(day, now)} ` : '';
			return {
				id: s.key,
				group: started ? 'started' : day === today ? 'today' : 'tomorrow',
				title: s.jobTitle,
				detail: `${began}${s.startTime}–${s.endTime} · ขาด ${s.short} คน`,
				since: s.startsAt,
				overdue: started,
				href: `/back-office/volunteers/jobs/${encodeURIComponent(s.jobId)}/assign?shift=${encodeURIComponent(s.shiftId)}`
			};
		});
	return buildArea(
		{
			key: 'shifts',
			name: 'กะงาน',
			unit: 'กะ',
			rule: 'เริ่มกะแล้วยังขาดคน',
			href: '/back-office/volunteers'
		},
		{ started: 'เริ่มแล้ว', today: 'วันนี้', tomorrow: 'พรุ่งนี้' },
		tasks
	);
}

export function kitchenTodo(docs: KitchenDocs, now: number): TodoArea {
	const today = bangkokDay(now);
	const tomorrow = bangkokDay(now + DAY_MS);
	const boardHref = (sessionId: string): OverviewHref =>
		`/back-office/kitchen/production-board/${encodeURIComponent(sessionId)}`;
	const short = mealsOfDay(docs, today)
		.filter((meal) => meal.pending && meal.planned < meal.target)
		.map((meal): TodoTask => {
			const missing = meal.target - meal.planned;
			return {
				id: `short:${meal.sessionId}`,
				group: 'short',
				title: `${MEAL_PERIOD_LABELS[meal.meal]} วันนี้`,
				detail: `แผน ${meal.planned.toLocaleString('th-TH')} จาก ${meal.target.toLocaleString('th-TH')} ชุด · ขาด ${missing.toLocaleString('th-TH')}`,
				since: null,
				overdue: missing * 100 > MEAL_SHORT_OVERDUE_PCT * meal.target,
				href: boardHref(meal.sessionId)
			};
		});
	const drafts = docs.plans
		.filter((plan) => plan.status === 'draft' && (plan.date === today || plan.date === tomorrow))
		.sort((a, b) => a.date.localeCompare(b.date))
		.map((plan): TodoTask => ({
			id: plan._id,
			group: 'draft',
			title: `${MEAL_PERIOD_LABELS[plan.meal]} ${dayLabel(plan.date, now)}`,
			detail: plan.label ?? '',
			since: null,
			overdue: false,
			href: plan.meal_session_id
				? boardHref(plan.meal_session_id)
				: '/back-office/kitchen/production-board'
		}));
	return buildArea(
		{
			key: 'kitchen',
			name: 'ครัว',
			unit: 'รายการ',
			rule: `แผนมื้อวันนี้ขาดเกิน ${MEAL_SHORT_OVERDUE_PCT}% ของเป้าหมาย`,
			href: '/back-office/kitchen/production-board'
		},
		{ short: 'แผนต่ำกว่าเป้าหมาย', draft: 'แผนยังไม่ยืนยัน' },
		[...short, ...drafts]
	);
}

/** "2 วัน 3 ชม.", "5 ชม. 20 นาที", "12 นาที". */
export function durationLabel(ms: number): string {
	const minutes = Math.floor(Math.abs(ms) / 60_000);
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const rest = minutes % 60;
	if (days > 0) return hours > 0 ? `${days} วัน ${hours} ชม.` : `${days} วัน`;
	if (hours > 0) return rest > 0 ? `${hours} ชม. ${rest} นาที` : `${hours} ชม.`;
	return `${rest} นาที`;
}

/** How long a task has waited, or how long until its shift starts. */
export function ageLabel(since: number | null, now: number): string {
	if (since === null) return '';
	return since <= now ? `ค้าง ${durationLabel(now - since)}` : `อีก ${durationLabel(since - now)}`;
}
