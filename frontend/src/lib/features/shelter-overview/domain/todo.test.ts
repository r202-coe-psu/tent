import { describe, expect, it } from 'vitest';
import type { PendingDonationRow } from '$lib/features/donations';
import type { MealPlan, MealSession } from '$lib/features/kitchen';
import type { Referral } from '$lib/features/referrals';
import type { RequisitionTicket } from '$lib/features/tickets';
import type { ShiftStaffing } from './shift-staffing';
import {
	donationTodo,
	kitchenTodo,
	peopleTodo,
	shiftTodo,
	ticketTodo,
	type TodoArea
} from './todo';

const at = (time: string, day = '2026-12-26') => Date.parse(`${day}T${time}:00+07:00`);
const iso = (time: string, day?: string) => new Date(at(time, day)).toISOString();
const NOW = at('12:00');

const counts = (area: TodoArea) =>
	Object.fromEntries(area.groups.map((g) => [g.key, [g.count, g.overdue]]));

describe('donation work', () => {
	const row = (ref: string, over = {}) =>
		({
			booking_ref: ref,
			shelter_code: 'SH001',
			status: 'verifying',
			donor_name: 'สมชาย ใจดี',
			items: [],
			point_receipts: [],
			...over
		}) as unknown as PendingDonationRow;
	const slot = (date: string, to: string) => ({ slot: { date, from: '08:00', to } });
	const area = (rows: PendingDonationRow[]) =>
		donationTodo(rows, { shelterCode: 'SH001', now: NOW });

	it('is not work before the appointment ends, and red once it has', () => {
		expect(area([row('tomorrow', slot('2026-12-27', '10:00'))]).total).toBe(0);
		expect(area([row('exact', slot('2026-12-26', '12:00'))]).total).toBe(0);
		expect(counts(area([row('late', slot('2026-12-26', '11:59'))]))).toEqual({
			missed: [1, 1],
			review: [0, 0]
		});
	});

	it('is red after more than 6 hours waiting for review', () => {
		const review = (time: string) =>
			area([row('A', { status: 'pending_review', declared_at: iso(time) })]);
		expect(counts(review('06:00')).review).toEqual([1, 0]);
		expect(counts(review('05:59')).review).toEqual([1, 1]);
	});

	it('names the goods and the masked donor', () => {
		const items = [
			{ item_id: 'item_master:rice', qty: '5', unit: 'kg', review_status: 'pending' },
			{ free_text: 'ผ้าห่ม', qty: '2', unit: 'ผืน', review_status: 'pending' },
			{ free_text: 'ของเสีย', qty: '1', unit: 'ชิ้น', review_status: 'rejected' }
		];
		const [task] = donationTodo(
			[row('DN-1', { status: 'pending_review', declared_at: iso('11:00'), items })],
			{ shelterCode: 'SH001', now: NOW, itemName: () => 'ข้าวสาร' }
		).tasks;
		expect([task.title, task.detail]).toEqual(['ข้าวสาร 5 kg และอีก 1 รายการ', 'สมชาย ใ****']);
	});

	it('counts only the selected shelter and shows no full donor name', () => {
		const result = area([
			row('mine', slot('2026-12-25', '10:00')),
			row('other', { ...slot('2026-12-25', '10:00'), shelter_code: 'SH002' })
		]);
		expect(result.total).toBe(1);
		expect(JSON.stringify(result)).not.toContain('ใจดี');
	});
});

describe('kitchen ticket work', () => {
	const ticket = (no: string, status: string, time: string) =>
		({
			_id: `requisition_ticket:${no}`,
			ticket_no: no,
			status,
			items: [{}, {}],
			created_at: iso(time)
		}) as unknown as RequisitionTicket;

	it('is red after more than 4 hours waiting to be picked; later steps never are', () => {
		const area = ticketTodo(
			[
				ticket('T1', 'PENDING_PICK', '08:00'),
				ticket('T2', 'PENDING_PICK', '07:59'),
				ticket('T3', 'READY_FOR_DISPATCH', '01:00'),
				ticket('T4', 'IN_TRANSIT', '01:00'),
				ticket('T5', 'COMPLETED', '01:00'),
				ticket('T6', 'CANCELLED', '01:00')
			],
			NOW
		);
		expect(counts(area)).toEqual({
			PENDING_PICK: [2, 1],
			READY_FOR_DISPATCH: [1, 0],
			IN_TRANSIT: [1, 0]
		});
	});

	it('lists the longest waiting first', () => {
		const area = ticketTodo(
			[ticket('new', 'PENDING_PICK', '11:00'), ticket('old', 'PENDING_PICK', '09:00')],
			NOW
		);
		expect(area.tasks.map((t) => t.title)).toEqual(['ตั๋วเบิกครัว #old', 'ตั๋วเบิกครัว #new']);
	});

	it('names the meal a ticket is for, with the day when it is not today', () => {
		const plans = [
			{ _id: 'meal_plan:1', meal: 'lunch', date: '2026-12-26' },
			{ _id: 'meal_plan:2', meal: 'dinner', date: '2026-12-27' }
		] as unknown as MealPlan[];
		const forPlan = (no: string, time: string, id: string) => ({
			...ticket(no, 'PENDING_PICK', time),
			meal_plan_id: id
		});
		const area = ticketTodo(
			[
				forPlan('T1', '08:00', 'meal_plan:1'),
				forPlan('T2', '09:00', 'meal_plan:2'),
				forPlan('T3', '10:00', 'meal_plan:gone')
			],
			NOW,
			plans
		);
		expect(area.tasks.map((t) => [t.title, t.detail])).toEqual([
			['ตั๋วเบิกครัว #T1 · มื้อกลางวัน', ''],
			['ตั๋วเบิกครัว #T2 · มื้อเย็น พรุ่งนี้', ''],
			['ตั๋วเบิกครัว #T3', '']
		]);
	});

	it('counts tasks by how long they waited; only overdue ones make a range red', () => {
		const area = ticketTodo(
			[
				ticket('T1', 'PENDING_PICK', '10:01'),
				ticket('T2', 'READY_FOR_DISPATCH', '10:00'),
				ticket('T3', 'PENDING_PICK', '08:00'),
				ticket('T4', 'IN_TRANSIT', '01:00')
			],
			NOW
		);
		const ages = (a: typeof area) => a.ages.map((age) => [age.label, age.count, age.overdue]);
		expect(ages(area)).toEqual([
			['< 2 ชม.', 1, 0],
			['2–4 ชม.', 2, 0],
			['> 4 ชม.', 1, 0]
		]);
		expect(area.tasks.map((t) => t.waitingLong)).toEqual([true, true, true, false]);
		expect(ages(ticketTodo([ticket('T5', 'PENDING_PICK', '07:59')], NOW))[2]).toEqual([
			'> 4 ชม.',
			1,
			1
		]);
	});
});

describe('people work', () => {
	const referral = (time: string, over = {}) =>
		({
			_id: `referral:${time}`,
			shelter_code: 'SH001',
			status: 'sent',
			referral_type: 'capacity',
			to_shelter_code: 'SH009',
			evacuee_summary: { first_name: 'สมหญิง', last_name: 'รักดี' },
			created_at: iso('00:00'),
			timeline: { sent: { at: iso(time) } },
			...over
		}) as unknown as Referral;
	const area = (referrals: Referral[], people = { kiosk_registered: 0, arriving: 0 }) =>
		peopleTodo(referrals, people, { shelterCode: 'SH001', now: NOW });

	it('is red after more than 4 hours without an answer', () => {
		expect(counts(area([referral('08:00')])).referral).toEqual([1, 0]);
		expect(counts(area([referral('07:59')])).referral).toEqual([1, 1]);
	});

	it('counts only what this shelter sent and still waits for', () => {
		expect(
			area([
				referral('07:00', { shelter_code: 'SH002', to_shelter_code: 'SH001' }),
				referral('07:00', { status: 'accepted' })
			]).total
		).toBe(0);
	});

	it('names the destination shelter, or shows its code while the name is unknown', () => {
		const title = (shelterNames?: Record<string, string>) =>
			peopleTodo(
				[referral('07:00')],
				{ kiosk_registered: 0, arriving: 0 },
				{ shelterCode: 'SH001', now: NOW, shelterNames }
			).tasks[0].title;
		expect(title({ SH009: 'โรงเรียนบ้านพรุ' })).toBe('ส่งต่อไป โรงเรียนบ้านพรุ');
		expect(title({})).toBe('ส่งต่อไป SH009');
		expect(title()).toBe('ส่งต่อไป SH009');
	});

	it('adds people waiting at the desk as numbers, never as names or red work', () => {
		const result = area([referral('07:00')], { kiosk_registered: 3, arriving: 2 });
		expect(counts(result)).toEqual({
			referral: [1, 1],
			kiosk_registered: [3, 0],
			arriving: [2, 0]
		});
		expect(result.total).toBe(6);
		expect(JSON.stringify(result)).not.toMatch(/สมหญิง|รักดี/);
	});
});

describe('shift work', () => {
	const shift = (name: string, start: number, end: number, short = 1) =>
		({
			key: name,
			jobId: 'job:J',
			shiftId: name,
			jobTitle: name,
			startTime: '16:00',
			endTime: '20:00',
			startsAt: start,
			endsAt: end,
			quota: 4,
			have: 4 - short,
			short
		}) as ShiftStaffing;

	it('is red from the start of a short shift until it ends', () => {
		const area = shiftTodo(
			[
				shift('running', NOW, at('16:00')),
				shift('ended', at('06:00'), NOW),
				shift('soon', NOW + 1, at('16:00')),
				shift('tomorrow', at('23:59', '2026-12-27'), at('08:00', '2026-12-28')),
				shift('later', at('00:00', '2026-12-28'), at('08:00', '2026-12-28')),
				shift('full', NOW, at('16:00'), 0)
			],
			NOW
		);
		expect(counts(area)).toEqual({ started: [1, 1], today: [1, 0], tomorrow: [1, 0] });
		expect(area.tasks.map((t) => t.title)).toEqual(['running', 'soon', 'tomorrow']);
		expect(area.tasks.map((t) => t.detail)).toEqual(Array(3).fill('16:00–20:00 · ขาด 1 คน'));
	});

	it('names the day of a running shift that began before today', () => {
		const night = shift('night', at('22:00', '2026-12-25'), at('14:00'));
		expect(shiftTodo([night], NOW).tasks[0].detail).toBe('25 ธ.ค. 16:00–20:00 · ขาด 1 คน');
	});
});

describe('kitchen work', () => {
	const session = (meal: string, target: number, date = '2026-12-26') =>
		({
			_id: `meal_session:${date}-${meal}`,
			date,
			meal,
			status: 'active',
			target_headcount: { total: target }
		}) as unknown as MealSession;
	const plan = (meal: string, quantity: number, status = 'confirmed', date = '2026-12-26') =>
		({
			_id: `meal_plan:${date}-${meal}`,
			date,
			meal,
			status,
			headcount: { total: quantity },
			meal_session_id: `meal_session:${date}-${meal}`
		}) as unknown as MealPlan;
	const area = (sessions: MealSession[], plans: MealPlan[], services: unknown[] = []) =>
		kitchenTodo({ sessions, plans, services: services as never, receipts: [] }, NOW);

	it('is red when a meal is planned more than 5% below its target', () => {
		expect(counts(area([session('lunch', 100)], [plan('lunch', 100)])).short).toEqual([0, 0]);
		expect(counts(area([session('lunch', 100)], [plan('lunch', 95)])).short).toEqual([1, 0]);
		expect(counts(area([session('lunch', 100)], [plan('lunch', 94)])).short).toEqual([1, 1]);
	});

	it('leaves out a served meal and a short meal of tomorrow', () => {
		expect(
			area(
				[session('lunch', 100), session('lunch', 100, '2026-12-27')],
				[],
				[{ _id: 's', date: '2026-12-26', meal: 'lunch' }]
			).total
		).toBe(0);
	});

	it('lists plans of today and tomorrow that are still a draft', () => {
		const drafts = area(
			[],
			[
				plan('dinner', 10, 'draft'),
				plan('lunch', 10, 'draft', '2026-12-27'),
				plan('lunch', 10, 'draft', '2026-12-28'),
				plan('lunch', 10)
			]
		);
		expect(counts(drafts)).toEqual({ short: [0, 0], draft: [2, 0] });
	});
});
