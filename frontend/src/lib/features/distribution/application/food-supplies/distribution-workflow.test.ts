import { describe, it, expect, beforeEach } from 'vitest';
import { ulid } from '$lib/db/ulid';
import type { AuthorContext } from '$lib/db/model';
import type {
	DistributionLog,
	DistributionLogInput,
	Flow2RequisitionTicket,
	RequisitionTicket,
	RequisitionTicketInput
} from '../../domain/food-supplies';
import { createDistributionLog } from '../../domain/food-supplies';
import { deriveDeterministicLedgerId, type StockLedger } from '$lib/features/operations';
import type {
	DistributionLogListFilter,
	DistributionLogRepository,
	RecordReturnInput,
	RecordClearInput,
	RequisitionTicketRepository
} from '../../data/food-supplies';
import { DistributionDataIntegrityError } from './errors';
import {
	recordFoodDistribution,
	recordSuppliesDistribution,
	voidDistributionLog
} from './distribution-workflow';
import { recordHouseholdMealPickup } from './household-meal-pickup-workflow';

class InMemoryTicketRepository implements RequisitionTicketRepository {
	tickets = new Map<string, RequisitionTicket>();

	async create(
		input: RequisitionTicketInput | Flow2RequisitionTicket,
		ctx: AuthorContext
	): Promise<Flow2RequisitionTicket> {
		const id = `requisition_ticket:${ulid()}`;
		const doc = {
			_id: id,
			type: 'requisition_ticket',
			schema_v: 1,
			shelter_code: ctx.shelterCode,
			ticket_no: `TKT-${input.requisition_type.toUpperCase()}-0001`,
			requisition_type: input.requisition_type,
			meal: 'meal' in input ? input.meal : undefined,
			source_location: input.source_location,
			destination_location: input.destination_location,
			status: 'DISTRIBUTING' as const,
			requested_by: ctx.createdBy,
			items: input.items.map((i) => {
				const item = i as { requested_qty: string; allocated_qty?: string };
				return {
					...i,
					allocated_qty: item.allocated_qty ?? item.requested_qty
				};
			}),
			created_at: new Date().toISOString(),
			updated_at: new Date().toISOString(),
			created_by: ctx.createdBy
		} as unknown as Flow2RequisitionTicket;
		this.tickets.set(id, doc);
		return doc;
	}

	async get(ticketId: string): Promise<RequisitionTicket | null> {
		return this.tickets.get(ticketId) ?? null;
	}

	async list(): Promise<RequisitionTicket[]> {
		return Array.from(this.tickets.values());
	}

	async mutateTicketCAS(
		ticketId: string,
		mutator: (current: RequisitionTicket) => RequisitionTicket,
		_ctx: AuthorContext
	): Promise<RequisitionTicket> {
		void _ctx;
		const current = this.tickets.get(ticketId);
		if (!current) throw new Error('Not found');
		const updated = mutator(current);
		this.tickets.set(ticketId, updated);
		return updated;
	}

	async transitionTicket(
		ticketId: string,
		toStatus: RequisitionTicket['status'],
		_ctx: AuthorContext,
		patch?: Partial<RequisitionTicket>
	): Promise<RequisitionTicket> {
		void _ctx;
		const current = this.tickets.get(ticketId);
		if (!current) throw new Error('Not found');
		const updated = {
			...current,
			...patch,
			status: toStatus,
			updated_at: new Date().toISOString()
		};
		this.tickets.set(ticketId, updated);
		return updated;
	}
}

class InMemoryLogRepository implements DistributionLogRepository {
	logs = new Map<string, DistributionLog>();

	async create(
		input: DistributionLogInput | DistributionLog,
		ctx: AuthorContext
	): Promise<DistributionLog> {
		if ('_id' in input && input.type === 'distribution_log') {
			this.logs.set(input._id, input);
			return input;
		}
		const doc = createDistributionLog(input as DistributionLogInput, ctx);
		this.logs.set(doc._id, doc);
		return doc;
	}

	async get(logId: string): Promise<DistributionLog | null> {
		return this.logs.get(logId) ?? null;
	}

	async listByDistributedRange() {
		return { items: [], skipped: [] };
	}

	async listByRecipient() {
		return { items: [], skipped: [] };
	}

	async getMany(ids: readonly string[]) {
		const items = ids.flatMap((id) => this.logs.get(id) ?? []);
		return { items, skipped: [] };
	}

	/** Malformed docs `listWithSkipped` reports as matching the filter (the repo does the matching). */
	skipped: { _id: string; type: string; reason: string }[] = [];

	async list(filter?: DistributionLogListFilter): Promise<DistributionLog[]> {
		return (await this.listWithSkipped(filter)).items;
	}

	async listWithSkipped(filter?: DistributionLogListFilter) {
		const items = Array.from(this.logs.values()).filter((l) => {
			if (filter?.ticket_id && l.ticket_id !== filter.ticket_id) return false;
			if (filter?.item_id && l.item_id !== filter.item_id) return false;
			if (filter?.recipient_id && l.recipient_id !== filter.recipient_id) return false;
			return true;
		});
		return { items, skipped: this.skipped };
	}

	async mutateLogCAS(
		logId: string,
		mutator: (current: DistributionLog) => DistributionLog
	): Promise<DistributionLog> {
		const current = this.logs.get(logId);
		if (!current) throw new Error('Not found');
		const updated = mutator(current);
		this.logs.set(logId, updated);
		return updated;
	}

	async recordReturn(
		logId: string,
		input: RecordReturnInput,
		ctx: AuthorContext
	): Promise<DistributionLog> {
		return this.mutateLogCAS(logId, (l) => ({
			...l,
			status: input.qty_returned === l.qty ? 'returned' : 'partially_returned',
			qty_returned: input.qty_returned,
			clear_reason: input.clear_reason,
			condition_on_return: input.condition_on_return,
			bulk_pool_id: input.bulk_pool_id,
			returned_at: new Date().toISOString(),
			returned_by: ctx.createdBy
		}));
	}

	async recordClear(
		logId: string,
		input: RecordClearInput,
		ctx: AuthorContext
	): Promise<DistributionLog> {
		return this.mutateLogCAS(logId, (l) => ({
			...l,
			status: input.clear_reason,
			clear_reason: input.clear_reason,
			returned_at: new Date().toISOString(),
			returned_by: ctx.createdBy,
			notes: input.notes
		}));
	}

	async recordVoid(logId: string, ctx: AuthorContext, notes?: string): Promise<DistributionLog> {
		return this.mutateLogCAS(logId, (l) => ({
			...l,
			status: 'voided',
			voided_at: new Date().toISOString(),
			voided_by: ctx.createdBy,
			notes
		}));
	}
}

describe('distribution-workflow', () => {
	let ticketRepo: InMemoryTicketRepository;
	let logRepo: InMemoryLogRepository;
	const POS_CTX: AuthorContext = {
		shelterCode: 'SH001',
		createdBy: 'pos_user',
		roles: ['shelter:SH001', 'SH001:distribution_staff']
	};

	beforeEach(() => {
		ticketRepo = new InMemoryTicketRepository();
		logRepo = new InMemoryLogRepository();
	});

	it('records food handover without mutating requisition_ticket document (AC-DST-02.2)', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-0001',
				requisition_type: 'food',
				meal: 'lunch',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:curry',
						item_name: 'Curry',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '50',
						allocated_qty: '50'
					}
				]
			},
			POS_CTX
		);

		const log = await recordFoodDistribution(
			ticket._id,
			{
				item_id: 'item:curry',
				qty: '2',
				recipient_type: 'evacuee',
				recipient_id: 'evacuee:01JEVACUEE0000000000000001'
			},
			POS_CTX,
			{ ticketRepo, logRepo }
		);

		expect(log.status).toBe('fulfilled');
		expect(log.is_returnable).toBe(false);
		expect(log.qty).toBe('2');
		expect(log.ticket_id).toBe(ticket._id);

		// Assert ticket is not mutated
		const freshTicket = await ticketRepo.get(ticket._id);
		expect(freshTicket?.items[0].distributed_qty).toBeUndefined();
	});

	it('enforces in-hand capacity limits', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-0002',
				requisition_type: 'food',
				meal: 'dinner',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:rice',
						item_name: 'Rice',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '3',
						allocated_qty: '3'
					}
				]
			},
			POS_CTX
		);

		// Distribute 2
		await recordFoodDistribution(
			ticket._id,
			{ item_id: 'item:rice', qty: '2', recipient_type: 'outside' },
			POS_CTX,
			{ ticketRepo, logRepo }
		);

		// Attempting to distribute 2 more (when only 1 in-hand remaining) throws CapacityExceededError
		await expect(
			recordFoodDistribution(
				ticket._id,
				{ item_id: 'item:rice', qty: '2', recipient_type: 'outside' },
				POS_CTX,
				{ ticketRepo, logRepo }
			)
		).rejects.toThrow(/Insufficient in-hand quantity/);
	});

	describe('malformed distribution logs (fail closed)', () => {
		const BAD = {
			_id: 'distribution_log:01JBAD00000000000000000001',
			type: 'distribution_log',
			reason: 'x'
		};
		const makeTicket = () =>
			ticketRepo.create(
				{
					ticket_no: 'TKT-FOOD-0009',
					requisition_type: 'food',
					meal: 'lunch',
					source_location: 'warehouse:main',
					destination_location: 'point:a',
					items: [
						{
							item_id: 'item:curry',
							item_name: 'Curry',
							type_class: 'CONSUMABLE',
							returnable: false,
							requested_qty: '10',
							allocated_qty: '10'
						}
					]
				},
				POS_CTX
			);

		it('refuses to issue when a malformed log matches the ticket item, naming its id', async () => {
			const ticket = await makeTicket();
			logRepo.skipped = [BAD];
			const attempt = recordFoodDistribution(
				ticket._id,
				{ item_id: 'item:curry', qty: '1', recipient_type: 'outside' },
				POS_CTX,
				{ ticketRepo, logRepo }
			);
			await expect(attempt).rejects.toBeInstanceOf(DistributionDataIntegrityError);
			await expect(attempt).rejects.toMatchObject({ docIds: [BAD._id] });
			expect(logRepo.logs.size).toBe(0);
		});

		it('refuses supplies issuance when a malformed log matches the ticket item', async () => {
			const ticket = await ticketRepo.create(
				{
					ticket_no: 'TKT-SUP-0009',
					requisition_type: 'supplies',
					source_location: 'warehouse:main',
					destination_location: 'point:a',
					items: [
						{
							item_id: 'item:soap',
							item_name: 'Soap',
							type_class: 'CONSUMABLE',
							returnable: false,
							requested_qty: '10',
							allocated_qty: '10'
						}
					]
				},
				POS_CTX
			);
			logRepo.skipped = [BAD];
			await expect(
				recordSuppliesDistribution(
					ticket._id,
					{ item_id: 'item:soap', qty: '1', recipient_type: 'outside' },
					POS_CTX,
					{ ticketRepo, logRepo }
				)
			).rejects.toBeInstanceOf(DistributionDataIntegrityError);
		});

		it('does not block when no malformed log matches (unrelated docs are filtered by the repo)', async () => {
			const ticket = await makeTicket();
			logRepo.skipped = [];
			const log = await recordFoodDistribution(
				ticket._id,
				{ item_id: 'item:curry', qty: '1', recipient_type: 'outside' },
				POS_CTX,
				{ ticketRepo, logRepo }
			);
			expect(log.status).toBe('fulfilled');
		});

		it('refuses the duplicate-meal check when a malformed log of the recipient exists', async () => {
			const ticket = await makeTicket();
			// Capacity check passes (nothing skipped for the ticket item); only the recipient read skips.
			const original = logRepo.listWithSkipped.bind(logRepo);
			logRepo.listWithSkipped = async (filter) => {
				const found = await original(filter);
				return filter?.recipient_id ? { ...found, skipped: [BAD] } : { ...found, skipped: [] };
			};
			await expect(
				recordFoodDistribution(
					ticket._id,
					{
						item_id: 'item:curry',
						qty: '1',
						recipient_type: 'evacuee',
						recipient_id: 'evacuee:01JEVACUEE0000000000000009'
					},
					POS_CTX,
					{ ticketRepo, logRepo }
				)
			).rejects.toBeInstanceOf(DistributionDataIntegrityError);
		});
	});

	it('detects duplicate meal for recipient and requires override', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-0003',
				requisition_type: 'food',
				meal: 'lunch',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:curry',
						item_name: 'Curry',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			POS_CTX
		);

		// First distribution
		await recordFoodDistribution(
			ticket._id,
			{
				item_id: 'item:curry',
				qty: '1',
				recipient_type: 'evacuee',
				recipient_id: 'evacuee:01JEVACUEE0000000000000002'
			},
			POS_CTX,
			{ ticketRepo, logRepo }
		);

		// Duplicate distribution in same meal without override rejected
		await expect(
			recordFoodDistribution(
				ticket._id,
				{
					item_id: 'item:curry',
					qty: '1',
					recipient_type: 'evacuee',
					recipient_id: 'evacuee:01JEVACUEE0000000000000002'
				},
				POS_CTX,
				{ ticketRepo, logRepo }
			)
		).rejects.toThrow(/already received a meal/);

		// With override accepted
		const overrideLog = await recordFoodDistribution(
			ticket._id,
			{
				item_id: 'item:curry',
				qty: '1',
				recipient_type: 'evacuee',
				recipient_id: 'evacuee:01JEVACUEE0000000000000002',
				is_override: true,
				override_reason: 'Extra meal for visiting family elder'
			},
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		expect(overrideLog.is_override).toBe(true);
	});

	it('logs a volunteer recipient by id and blocks their repeat meal (#650)', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-0650',
				requisition_type: 'food',
				meal: 'lunch',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:curry',
						item_name: 'Curry',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			POS_CTX
		);
		const volunteerInput = {
			item_id: 'item:curry',
			qty: '1',
			recipient_type: 'volunteer' as const,
			recipient_id: 'volunteer:01JVOLUNTEER000000000000001',
			menu_check: { recipient_tags: null, menu: { dietary: [], age_group: 'ALL' } }
		};

		const log = await recordFoodDistribution(ticket._id, volunteerInput, POS_CTX, {
			ticketRepo,
			logRepo
		});
		expect(log.recipient_type).toBe('volunteer');
		expect(log.recipient_id).toBe('volunteer:01JVOLUNTEER000000000000001');

		await expect(
			recordFoodDistribution(ticket._id, volunteerInput, POS_CTX, { ticketRepo, logRepo })
		).rejects.toThrow(/already received a meal/);
	});

	it('logs a staff recipient by user id and blocks their repeat meal', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-STAFF1',
				requisition_type: 'food',
				meal: 'lunch',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:curry',
						item_name: 'Curry',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			POS_CTX
		);
		const staffInput = {
			item_id: 'item:curry',
			qty: '1',
			recipient_type: 'staff' as const,
			recipient_id: 'user:somchai',
			menu_check: { recipient_tags: null, menu: { dietary: [], age_group: 'ALL' } }
		};

		const log = await recordFoodDistribution(ticket._id, staffInput, POS_CTX, {
			ticketRepo,
			logRepo
		});
		expect(log.recipient_type).toBe('staff');
		expect(log.recipient_id).toBe('user:somchai');

		await expect(
			recordFoodDistribution(ticket._id, staffInput, POS_CTX, { ticketRepo, logRepo })
		).rejects.toThrow(/already received a meal/);
	});

	it('lets a different staff member receive the same meal', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-STAFF2',
				requisition_type: 'food',
				meal: 'lunch',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:curry',
						item_name: 'Curry',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			POS_CTX
		);
		const staffInput = (recipient_id: string) => ({
			item_id: 'item:curry',
			qty: '1',
			recipient_type: 'staff' as const,
			recipient_id
		});
		await recordFoodDistribution(ticket._id, staffInput('user:somchai'), POS_CTX, {
			ticketRepo,
			logRepo
		});

		const second = await recordFoodDistribution(ticket._id, staffInput('user:somsri'), POS_CTX, {
			ticketRepo,
			logRepo
		});
		expect(second.recipient_id).toBe('user:somsri');
	});

	it('scopes food entitlement to the Thailand calendar day and ignores voided logs', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-0005',
				requisition_type: 'food',
				meal: 'lunch',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:curry',
						item_name: 'Curry',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					},
					{
						item_id: 'item:rice',
						item_name: 'Rice',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			POS_CTX
		);
		const recipientId = 'evacuee:01JEVACUEE0000000000000005';
		await logRepo.create(
			{
				ticket_id: ticket._id,
				item_id: 'item:curry',
				qty: '1',
				recipient_type: 'evacuee',
				recipient_id: recipientId,
				meal: 'lunch',
				is_returnable: false,
				is_override: false,
				distributed_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
			},
			POS_CTX
		);

		await expect(
			recordFoodDistribution(
				ticket._id,
				{ item_id: 'item:curry', qty: '1', recipient_type: 'evacuee', recipient_id: recipientId },
				POS_CTX,
				{ ticketRepo, logRepo }
			)
		).resolves.toMatchObject({ status: 'fulfilled' });
		await expect(
			recordFoodDistribution(
				ticket._id,
				{ item_id: 'item:rice', qty: '1', recipient_type: 'evacuee', recipient_id: recipientId },
				POS_CTX,
				{ ticketRepo, logRepo }
			)
		).rejects.toThrow(/already received a meal/);

		const voidedRecipientId = 'evacuee:01JEVACUEE0000000000000006';
		const voided = createDistributionLog(
			{
				ticket_id: ticket._id,
				item_id: 'item:curry',
				qty: '1',
				recipient_type: 'evacuee',
				recipient_id: voidedRecipientId,
				meal: 'lunch',
				is_returnable: false,
				is_override: false
			},
			POS_CTX
		);
		await logRepo.create(
			{
				...voided,
				status: 'voided',
				voided_at: new Date().toISOString(),
				voided_by: POS_CTX.createdBy
			},
			POS_CTX
		);
		await expect(
			recordFoodDistribution(
				ticket._id,
				{
					item_id: 'item:curry',
					qty: '1',
					recipient_type: 'evacuee',
					recipient_id: voidedRecipientId
				},
				POS_CTX,
				{ ticketRepo, logRepo }
			)
		).resolves.toMatchObject({ status: 'fulfilled' });
	});

	it('applies 4-hour soft warning flag when food exceeds safety window', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-0004',
				requisition_type: 'food',
				meal: 'dinner',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:curry',
						item_name: 'Curry',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			POS_CTX
		);

		const fiveHoursAgo = new Date(Date.now() - 5 * 3600 * 1000).toISOString();
		const log = await recordFoodDistribution(
			ticket._id,
			{
				item_id: 'item:curry',
				qty: '1',
				recipient_type: 'outside',
				cooking_completed_at: fiveHoursAgo
			},
			POS_CTX,
			{ ticketRepo, logRepo }
		);

		expect(log.is_expired_warning).toBe(true);
	});

	it.each([
		['expired', -60 * 60 * 1000, true],
		['still fresh', 60 * 60 * 1000, false]
	] as const)(
		'stamps is_expired_warning from the dispatched lot expiry when %s (FR-MQW-06 B)',
		async (_label, expiryOffsetMs, expected) => {
			const ticket = await ticketRepo.create(
				{
					ticket_no: `TKT-FOOD-LOT-${expected ? 'OLD' : 'NEW'}`,
					requisition_type: 'food',
					meal: 'lunch',
					source_location: 'warehouse:main',
					destination_location: 'point:a',
					items: [
						{
							item_id: 'item:rice_box',
							item_name: 'Rice Box',
							type_class: 'CONSUMABLE',
							returnable: false,
							requested_qty: '10',
							allocated_qty: '10'
						}
					]
				},
				POS_CTX
			);
			const dispatchId = await deriveDeterministicLedgerId('dispatch', ticket._id, 'item:rice_box');
			const lotId = 'stock_ledger:01JLOT0000000000000000000001';
			const rows = new Map<string, Partial<StockLedger>>([
				[dispatchId, { _id: dispatchId, lot_ref: lotId }],
				[
					lotId,
					{ _id: lotId, lot: { expiry: new Date(Date.now() + expiryOffsetMs).toISOString() } }
				]
			]);
			const ledgerReader = {
				getLedgerEntry: async (id: string) => (rows.get(id) as StockLedger | undefined) ?? null
			};

			const log = await recordFoodDistribution(
				ticket._id,
				{ item_id: 'item:rice_box', qty: '1', recipient_type: 'outside' },
				POS_CTX,
				{ ticketRepo, logRepo, ledgerReader }
			);

			expect(log.is_expired_warning).toBe(expected);
		}
	);

	async function createFoodTicket(itemId: string): Promise<RequisitionTicket> {
		return ticketRepo.create(
			{
				ticket_no: `TKT-FOOD-${itemId}`,
				requisition_type: 'food',
				meal: 'lunch',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: itemId,
						item_name: itemId,
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			POS_CTX
		);
	}

	it('rejects registration_staff and supply_coordinator from frontline food handover (CR-161 R3)', async () => {
		const ticket = await createFoodTicket('item:curry');
		for (const roles of [
			['shelter:SH001', 'SH001:registration_staff'],
			['shelter:SH001', 'SH001:supply_coordinator']
		]) {
			await expect(
				recordFoodDistribution(
					ticket._id,
					{ item_id: 'item:curry', qty: '1', recipient_type: 'outside' },
					{ ...POS_CTX, roles },
					{ ticketRepo, logRepo }
				)
			).rejects.toThrow(/frontline distribution operations require distribution_staff/);
		}
		expect(logRepo.logs.size).toBe(0);
	});

	it('records the handover without an expiry warning when the lot lookup fails', async () => {
		const ticket = await createFoodTicket('item:rice_box');
		const ledgerReader = {
			getLedgerEntry: async (): Promise<StockLedger | null> => {
				throw new Error('ledger unavailable');
			}
		};

		const log = await recordFoodDistribution(
			ticket._id,
			{ item_id: 'item:rice_box', qty: '1', recipient_type: 'outside' },
			POS_CTX,
			{ ticketRepo, logRepo, ledgerReader }
		);

		expect(log.status).toBe('fulfilled');
		expect(log.is_expired_warning).toBe(false);
		expect(logRepo.logs.size).toBe(1);
	});

	describe('expired Person QR override (CR-233 A1)', () => {
		const qrOverride = {
			issued_at: '2026-11-08T06:52:00.000Z',
			current_printed_at: '2026-11-08T06:53:00.000Z',
			overridden_at: '2026-11-08T07:00:00.000Z'
		};
		const evacuee = {
			recipient_type: 'evacuee' as const,
			recipient_id: 'evacuee:01JEVACUEE0000000000000020'
		};

		it('stamps the acting user on the audit and writes schema_v 3 for a food handout', async () => {
			const ticket = await createFoodTicket('item:rice_qr');

			const log = await recordFoodDistribution(
				ticket._id,
				{ item_id: 'item:rice_qr', qty: '1', ...evacuee, recipient_qr_override: qrOverride },
				POS_CTX,
				{ ticketRepo, logRepo }
			);

			expect(log.schema_v).toBe(3);
			expect(log.recipient_qr_override).toEqual({
				...qrOverride,
				overridden_by: POS_CTX.createdBy
			});
		});

		it('keeps schema_v 2 and no audit when the QR was not overridden', async () => {
			const ticket = await createFoodTicket('item:rice_plain');

			const log = await recordFoodDistribution(
				ticket._id,
				{ item_id: 'item:rice_plain', qty: '1', ...evacuee },
				POS_CTX,
				{ ticketRepo, logRepo }
			);

			expect(log.schema_v).toBe(2);
			expect(log.recipient_qr_override).toBeUndefined();
		});

		it('records the audit for a supplies handout too', async () => {
			const ticket = await ticketRepo.create(
				{
					ticket_no: 'TKT-SUP-QR',
					requisition_type: 'supplies',
					source_location: 'warehouse:main',
					destination_location: 'point:a',
					items: [
						{
							item_id: 'item:soap_qr',
							item_name: 'Soap',
							type_class: 'CONSUMABLE',
							returnable: false,
							requested_qty: '10',
							allocated_qty: '10'
						}
					]
				},
				POS_CTX
			);

			const log = await recordSuppliesDistribution(
				ticket._id,
				{ item_id: 'item:soap_qr', qty: '1', ...evacuee, recipient_qr_override: qrOverride },
				POS_CTX,
				{ ticketRepo, logRepo }
			);

			expect(log.schema_v).toBe(3);
			expect(log.recipient_qr_override?.overridden_by).toBe(POS_CTX.createdBy);
		});

		it('refuses the audit on a non-evacuee recipient and writes nothing', async () => {
			const ticket = await createFoodTicket('item:rice_out');

			await expect(
				recordFoodDistribution(
					ticket._id,
					{
						item_id: 'item:rice_out',
						qty: '1',
						recipient_type: 'outside',
						recipient_qr_override: qrOverride
					},
					POS_CTX,
					{ ticketRepo, logRepo }
				)
			).rejects.toThrow();
			expect(logRepo.logs.size).toBe(0);
		});
	});

	describe('recipient allergy ↔ menu allergens (#607 FR-MRM-08)', () => {
		const evacueeInput = {
			item_id: 'item:fried_rice',
			qty: '1',
			recipient_type: 'evacuee' as const,
			recipient_id: 'evacuee:01JEVACUEE0000000000000010'
		};
		const egg = {
			recipient_allergy_codes: ['egg'],
			menu_allergen_codes: ['seafood', 'egg']
		};

		it('rejects a conflicting menu without override and writes nothing', async () => {
			const ticket = await createFoodTicket('item:fried_rice');

			await expect(
				recordFoodDistribution(ticket._id, { ...evacueeInput, allergen_check: egg }, POS_CTX, {
					ticketRepo,
					logRepo
				})
			).rejects.toThrow(/allergic to \(egg\)\. Override required/);
			expect(logRepo.logs.size).toBe(0);
		});

		it('records the conflicting codes when overridden', async () => {
			const ticket = await createFoodTicket('item:fried_rice');

			const log = await recordFoodDistribution(
				ticket._id,
				{
					...evacueeInput,
					is_override: true,
					override_reason: 'รับไปให้ลูกที่ไม่แพ้',
					allergen_check: egg
				},
				POS_CTX,
				{ ticketRepo, logRepo }
			);

			expect(log.is_override).toBe(true);
			expect(log.allergen_conflicts).toEqual(['egg']);
		});

		it('records a menu without the recipient allergens normally', async () => {
			const ticket = await createFoodTicket('item:fried_rice');

			const log = await recordFoodDistribution(
				ticket._id,
				{
					...evacueeInput,
					allergen_check: { recipient_allergy_codes: ['egg'], menu_allergen_codes: ['wheat'] }
				},
				POS_CTX,
				{ ticketRepo, logRepo }
			);

			expect(log.is_override).toBeFalsy();
			expect(log.allergen_conflicts).toBeUndefined();
		});

		describe('unlisted (free-text) allergies (CR-191 FR-MRM-11)', () => {
			const soy = {
				recipient_allergy_codes: [],
				menu_allergen_codes: [],
				recipient_allergy_free_text: ['ถั่วเหลือง']
			};

			it('rejects without override and writes nothing, even on a menu with no allergens', async () => {
				const ticket = await createFoodTicket('item:fried_rice');

				await expect(
					recordFoodDistribution(ticket._id, { ...evacueeInput, allergen_check: soy }, POS_CTX, {
						ticketRepo,
						logRepo
					})
				).rejects.toThrow(/unlisted allergies \(ถั่วเหลือง\)\. Override required/);
				expect(logRepo.logs.size).toBe(0);
			});

			it('prefixes the override reason and keeps allergen_conflicts empty', async () => {
				const ticket = await createFoodTicket('item:fried_rice');

				const log = await recordFoodDistribution(
					ticket._id,
					{
						...evacueeInput,
						is_override: true,
						override_reason: 'ตรวจกับผู้รับแล้ว',
						allergen_check: soy
					},
					POS_CTX,
					{ ticketRepo, logRepo }
				);

				expect(log.is_override).toBe(true);
				expect(log.override_reason).toBe('แพ้ (ไม่อยู่ในรายการ): ถั่วเหลือง — ตรวจกับผู้รับแล้ว');
				expect(log.allergen_conflicts).toBeUndefined();
			});

			it('records codes and prefixes the reason when a code conflict is also present', async () => {
				const ticket = await createFoodTicket('item:fried_rice');

				const log = await recordFoodDistribution(
					ticket._id,
					{
						...evacueeInput,
						is_override: true,
						override_reason: 'รับไปให้ลูก',
						allergen_check: { ...egg, recipient_allergy_free_text: ['ถั่วเหลือง', 'ลาเท็กซ์'] }
					},
					POS_CTX,
					{ ticketRepo, logRepo }
				);

				expect(log.allergen_conflicts).toEqual(['egg']);
				expect(log.override_reason).toBe(
					'แพ้ (ไม่อยู่ในรายการ): ถั่วเหลือง, ลาเท็กซ์ — รับไปให้ลูก'
				);
			});
		});
	});

	describe('menu ↔ recipient check (FR-MRM-04)', () => {
		const evacueeInput = {
			item_id: 'item:halal_box',
			qty: '1',
			recipient_type: 'evacuee' as const,
			recipient_id: 'evacuee:01JEVACUEE0000000000000009'
		};

		it('rejects a mismatched menu without override and writes nothing', async () => {
			const ticket = await createFoodTicket('item:halal_box');

			await expect(
				recordFoodDistribution(
					ticket._id,
					{
						...evacueeInput,
						menu_check: { recipient_tags: ['ELDERLY'], menu: { age_group: 'INFANT' } }
					},
					POS_CTX,
					{ ticketRepo, logRepo }
				)
			).rejects.toThrow(/Override required/);
			expect(logRepo.logs.size).toBe(0);
		});

		it('rejects a tagged menu for an untagged (outside) recipient without override', async () => {
			const ticket = await createFoodTicket('item:halal_box');

			await expect(
				recordFoodDistribution(
					ticket._id,
					{
						item_id: 'item:halal_box',
						qty: '1',
						recipient_type: 'outside',
						menu_check: { recipient_tags: null, menu: { age_group: 'INFANT' } }
					},
					POS_CTX,
					{ ticketRepo, logRepo }
				)
			).rejects.toThrow(/Override required/);
			expect(logRepo.logs.size).toBe(0);
		});

		it('records a mismatched menu when overridden', async () => {
			const ticket = await createFoodTicket('item:halal_box');

			const log = await recordFoodDistribution(
				ticket._id,
				{
					...evacueeInput,
					is_override: true,
					override_reason: 'Only infant boxes left',
					menu_check: { recipient_tags: ['ELDERLY'], menu: { age_group: 'INFANT' } }
				},
				POS_CTX,
				{ ticketRepo, logRepo }
			);

			expect(log.is_override).toBe(true);
			expect(logRepo.logs.size).toBe(1);
		});

		it.each([
			['a general (untagged) menu', ['ELDERLY'], { dietary: [], age_group: 'ALL' }],
			['a general menu for an untagged recipient', null, {}],
			['a matching tag', ['HALAL', 'ELDERLY'], { age_group: 'ELDERLY' }],
			['a HALAL menu for a non-muslim (#801)', ['ELDERLY'], { dietary: ['HALAL'] }]
		] as const)('records %s without override', async (_label, recipientTags, menu) => {
			const ticket = await createFoodTicket('item:halal_box');

			const log = await recordFoodDistribution(
				ticket._id,
				{ ...evacueeInput, menu_check: { recipient_tags: recipientTags, menu } },
				POS_CTX,
				{ ticketRepo, logRepo }
			);

			expect(log.status).toBe('fulfilled');
			expect(log.is_override).toBeFalsy();
		});

		it('skips the check when menu_check is omitted', async () => {
			const ticket = await createFoodTicket('item:halal_box');

			const log = await recordFoodDistribution(ticket._id, evacueeInput, POS_CTX, {
				ticketRepo,
				logRepo
			});

			expect(log.status).toBe('fulfilled');
			expect(log.is_override).toBeFalsy();
		});
	});

	it('records supplies consumable and returnable loans correctly', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-SUPPLIES-0001',
				requisition_type: 'supplies',
				source_location: 'warehouse:main',
				destination_location: 'point:supplies',
				items: [
					{
						item_id: 'item:soap',
						item_name: 'Soap',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					},
					{
						item_id: 'item:wheelchair',
						item_name: 'Wheelchair',
						type_class: 'EQUIPMENT',
						returnable: true,
						requested_qty: '5',
						allocated_qty: '5'
					}
				]
			},
			POS_CTX
		);

		// Consumable supplies
		const consumableLog = await recordSuppliesDistribution(
			ticket._id,
			{ item_id: 'item:soap', qty: '2', recipient_type: 'outside' },
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		expect(consumableLog.is_returnable).toBe(false);
		expect(consumableLog.status).toBe('fulfilled');

		// Returnable loan requires recipient
		await expect(
			recordSuppliesDistribution(
				ticket._id,
				{ item_id: 'item:wheelchair', qty: '1', recipient_type: 'outside' },
				POS_CTX,
				{ ticketRepo, logRepo }
			)
		).rejects.toThrow(/identifiable recipient_id/);

		const loanLog = await recordSuppliesDistribution(
			ticket._id,
			{
				item_id: 'item:wheelchair',
				qty: '1',
				recipient_type: 'evacuee',
				recipient_id: 'evacuee:01JEVACUEE0000000000000003'
			},
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		expect(loanLog.is_returnable).toBe(true);
		expect(loanLog.status).toBe('active');
	});

	it('lets staff borrow a returnable item under their user id (FR-SQR-32)', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-SUPPLIES-STAFF1',
				requisition_type: 'supplies',
				source_location: 'warehouse:main',
				destination_location: 'point:supplies',
				items: [
					{
						item_id: 'item:radio',
						item_name: 'Radio',
						type_class: 'EQUIPMENT',
						returnable: true,
						requested_qty: '5',
						allocated_qty: '5'
					}
				]
			},
			POS_CTX
		);

		const loanLog = await recordSuppliesDistribution(
			ticket._id,
			{
				item_id: 'item:radio',
				qty: '1',
				recipient_type: 'staff',
				recipient_id: 'user:somchai'
			},
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		expect(loanLog.recipient_id).toBe('user:somchai');
		expect(loanLog.is_returnable).toBe(true);
		expect(loanLog.status).toBe('active');
	});

	it('voids erroneous distribution log without deleting document', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-SUPPLIES-0002',
				requisition_type: 'supplies',
				source_location: 'warehouse:main',
				destination_location: 'point:supplies',
				items: [
					{
						item_id: 'item:soap',
						item_name: 'Soap',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			POS_CTX
		);

		const log = await recordSuppliesDistribution(
			ticket._id,
			{ item_id: 'item:soap', qty: '1', recipient_type: 'outside' },
			POS_CTX,
			{ ticketRepo, logRepo }
		);

		const voided = await voidDistributionLog(log._id, 'Duplicate tap error', POS_CTX, logRepo);
		expect(voided.status).toBe('voided');
		expect(voided.voided_by).toBe(POS_CTX.createdBy);
	});

	it('allows voiding an untouched active loan but rejects loans with return or clear activity', async () => {
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-SUPPLIES-0003',
				requisition_type: 'supplies',
				source_location: 'warehouse:main',
				destination_location: 'point:supplies',
				items: [
					{
						item_id: 'item:wheelchair',
						item_name: 'Wheelchair',
						type_class: 'EQUIPMENT',
						returnable: true,
						requested_qty: '5',
						allocated_qty: '5'
					}
				]
			},
			POS_CTX
		);
		const loanInput = (recipient_id: string) => ({
			item_id: 'item:wheelchair',
			qty: '1',
			recipient_type: 'evacuee' as const,
			recipient_id
		});
		const active = await recordSuppliesDistribution(
			ticket._id,
			loanInput('evacuee:01JEVACUEE0000000000000010'),
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		await expect(
			voidDistributionLog(active._id, 'Wrong scan', POS_CTX, logRepo)
		).resolves.toMatchObject({
			status: 'voided'
		});

		const partial = await recordSuppliesDistribution(
			ticket._id,
			loanInput('evacuee:01JEVACUEE0000000000000011'),
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		await logRepo.recordReturn(
			partial._id,
			{ qty_returned: '1', clear_reason: 'routine' },
			POS_CTX
		);
		await expect(voidDistributionLog(partial._id, 'Too late', POS_CTX, logRepo)).rejects.toThrow(
			/after.*return|resolution state/
		);

		const returned = await recordSuppliesDistribution(
			ticket._id,
			loanInput('evacuee:01JEVACUEE0000000000000012'),
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		await logRepo.recordReturn(
			returned._id,
			{ qty_returned: '1', clear_reason: 'routine' },
			POS_CTX
		);
		await expect(voidDistributionLog(returned._id, 'Too late', POS_CTX, logRepo)).rejects.toThrow(
			/after return or clear activity|resolution state/
		);

		const lost = await recordSuppliesDistribution(
			ticket._id,
			loanInput('evacuee:01JEVACUEE0000000000000013'),
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		await logRepo.recordClear(lost._id, { clear_reason: 'lost', notes: 'Lost in flood' }, POS_CTX);
		await expect(voidDistributionLog(lost._id, 'Too late', POS_CTX, logRepo)).rejects.toThrow(
			/after return or clear activity|resolution state/
		);

		const waived = await recordSuppliesDistribution(
			ticket._id,
			loanInput('evacuee:01JEVACUEE0000000000000014'),
			POS_CTX,
			{ ticketRepo, logRepo }
		);
		await logRepo.recordClear(
			waived._id,
			{ clear_reason: 'waived', notes: 'Manager approved waiver' },
			POS_CTX
		);
		await expect(voidDistributionLog(waived._id, 'Too late', POS_CTX, logRepo)).rejects.toThrow(
			/after return or clear activity|resolution state/
		);
	});
});

describe('recordHouseholdMealPickup (#1154)', () => {
	const CTX: AuthorContext = {
		shelterCode: 'SH001',
		createdBy: 'pos_user',
		roles: ['shelter:SH001', 'SH001:distribution_staff']
	};
	const HOUSEHOLD = 'household:01JHOUSEHOLD000000000000001';
	const [P1, P2, P3, P4] = [1, 2, 3, 4].map((n) => `evacuee:01JHHMEMBER00000000000000${n}`);
	const OUT = 'evacuee:01JHHMEMBER000000000000009';
	const members = [P1, P2, P3, P4]
		.map((_id) => ({ _id, current_stay: { status: 'active' } }))
		.concat({ _id: OUT, current_stay: { status: 'checked_out' } });

	let ticketRepo: InMemoryTicketRepository;
	let logRepo: InMemoryLogRepository;
	let ticketId: string;
	const deps = () => ({
		ticketRepo,
		logRepo,
		listHouseholdMembers: async (id: string) => (id === HOUSEHOLD ? members : [])
	});
	const pickup = (
		collector_id: string,
		selections: { evacuee_id: string; override_reason?: string }[]
	) =>
		recordHouseholdMealPickup(
			ticketId,
			{ item_id: 'item:curry', household_id: HOUSEHOLD, collector_id, selections },
			CTX,
			deps()
		);

	beforeEach(async () => {
		ticketRepo = new InMemoryTicketRepository();
		logRepo = new InMemoryLogRepository();
		const ticket = await ticketRepo.create(
			{
				ticket_no: 'TKT-FOOD-HH01',
				requisition_type: 'food',
				meal: 'lunch',
				source_location: 'warehouse:main',
				destination_location: 'point:a',
				items: [
					{
						item_id: 'item:curry',
						item_name: 'Curry',
						type_class: 'CONSUMABLE',
						returnable: false,
						requested_qty: '10',
						allocated_qty: '10'
					}
				]
			},
			CTX
		);
		ticketId = ticket._id;
	});

	it('writes one log per member and marks who collected for the others', async () => {
		const results = await pickup(
			P2,
			[P1, P2, P3, P4].map((evacuee_id) => ({ evacuee_id }))
		);

		expect(results.every((r) => r.ok)).toBe(true);
		const logs = [...logRepo.logs.values()];
		expect(logs.map((l) => l.recipient_id).sort()).toEqual([P1, P2, P3, P4]);
		expect(logs.every((l) => l.qty === '1' && l.household_id === HOUSEHOLD)).toBe(true);
		const byRecipient = new Map(logs.map((l) => [l.recipient_id, l]));
		expect(byRecipient.get(P2)?.collected_by_recipient_id).toBeUndefined();
		for (const id of [P1, P3, P4]) {
			expect(byRecipient.get(id)?.collected_by_recipient_id).toBe(P2);
		}
	});

	it('puts the collector expired-QR override on the collector log only (CR-233 A1)', async () => {
		const qr = {
			issued_at: '2026-11-08T06:52:00.000Z',
			current_printed_at: '2026-11-08T06:53:00.000Z',
			overridden_at: '2026-11-08T07:00:00.000Z'
		};
		await recordHouseholdMealPickup(
			ticketId,
			{
				item_id: 'item:curry',
				household_id: HOUSEHOLD,
				collector_id: P2,
				collector_qr_override: qr,
				selections: [P1, P2, P3].map((evacuee_id) => ({ evacuee_id }))
			},
			CTX,
			deps()
		);

		const byRecipient = new Map([...logRepo.logs.values()].map((l) => [l.recipient_id, l]));
		expect(byRecipient.get(P2)?.recipient_qr_override).toEqual({
			...qr,
			overridden_by: CTX.createdBy
		});
		expect(byRecipient.get(P1)?.recipient_qr_override).toBeUndefined();
		expect(byRecipient.get(P3)?.recipient_qr_override).toBeUndefined();
	});

	it('makes a member who was collected for hit the repeat-meal check when they scan themselves', async () => {
		await pickup(P1, [{ evacuee_id: P1 }, { evacuee_id: P3 }]);

		await expect(
			recordFoodDistribution(
				ticketId,
				{ item_id: 'item:curry', qty: '1', recipient_type: 'evacuee', recipient_id: P3 },
				CTX,
				deps()
			)
		).rejects.toThrow(/already received a meal/);
	});

	it('fails only the already-served member without a reason, and records them with one', async () => {
		await pickup(P1, [{ evacuee_id: P1 }]);

		const results = await pickup(P2, [{ evacuee_id: P1 }, { evacuee_id: P2 }]);
		expect(results.map((r) => [r.evacuee_id, r.ok])).toEqual([
			[P1, false],
			[P2, true]
		]);

		const [overridden] = await pickup(P2, [{ evacuee_id: P1, override_reason: 'ทำหกหมด' }]);
		expect(overridden.ok && overridden.log.is_override).toBe(true);
	});

	it('rejects a selection outside the in-shelter household before writing anything', async () => {
		await expect(pickup(P1, [{ evacuee_id: P2 }, { evacuee_id: OUT }])).rejects.toThrow(
			/not an in-shelter member/
		);
		await expect(
			pickup(P1, [{ evacuee_id: P2 }, { evacuee_id: 'evacuee:01JSTRANGER000000000000001' }])
		).rejects.toThrow(/not an in-shelter member/);
		await expect(
			pickup('evacuee:01JSTRANGER000000000000001', [{ evacuee_id: P2 }])
		).rejects.toThrow(/collector/);
		await expect(pickup(P1, [{ evacuee_id: P2 }, { evacuee_id: P2 }])).rejects.toThrow(
			/more than once/
		);
		expect(logRepo.logs.size).toBe(0);
	});

	it('reports a failed write per member, and a retry of the failed ones adds no duplicates', async () => {
		const create = logRepo.create.bind(logRepo);
		let failP3 = true;
		logRepo.create = async (input, ctx) => {
			if (failP3 && 'recipient_id' in input && input.recipient_id === P3) {
				failP3 = false;
				throw new Error('network down');
			}
			return create(input, ctx);
		};

		const first = await pickup(
			P1,
			[P1, P2, P3].map((evacuee_id) => ({ evacuee_id }))
		);
		const failed = first.filter((r) => !r.ok).map((r) => r.evacuee_id);
		expect(failed).toEqual([P3]);

		const retry = await pickup(
			P1,
			failed.map((evacuee_id) => ({ evacuee_id }))
		);
		expect(retry.every((r) => r.ok)).toBe(true);
		expect([...logRepo.logs.values()].map((l) => l.recipient_id).sort()).toEqual([P1, P2, P3]);
	});

	it('checks allergens per member', async () => {
		const results = await recordHouseholdMealPickup(
			ticketId,
			{
				item_id: 'item:curry',
				household_id: HOUSEHOLD,
				collector_id: P1,
				selections: [
					{ evacuee_id: P1 },
					{
						evacuee_id: P2,
						allergen_check: { recipient_allergy_codes: ['egg'], menu_allergen_codes: ['egg'] }
					}
				]
			},
			CTX,
			deps()
		);
		expect(results.map((r) => [r.evacuee_id, r.ok])).toEqual([
			[P1, true],
			[P2, false]
		]);
	});

	it('lowers the in-hand quantity by the members recorded', async () => {
		await pickup(
			P1,
			[P1, P2, P3].map((evacuee_id) => ({ evacuee_id }))
		);
		await expect(
			recordFoodDistribution(
				ticketId,
				{ item_id: 'item:curry', qty: '8', recipient_type: 'outside', recipient_id: null },
				CTX,
				deps()
			)
		).rejects.toThrow(/In-hand: 7/);
	});
});
