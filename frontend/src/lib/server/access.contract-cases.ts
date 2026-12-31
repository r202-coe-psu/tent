import { now } from '$lib/db/model';
import { ulid } from '$lib/db/ulid';
import { RULES } from '$lib/testing/contract/accounts';

type Fields = Record<string, unknown>;
export type AccessDoc = Fields & { _id: string; type: string };

export interface AccessCase {
	/** The document type, plus what sets this case apart when a type has several. */
	name: string;
	/** Defaults to the database of {@link RULES}. */
	db?: string;
	/** A new document as `author` would send it. */
	doc: (author: string) => AccessDoc;
	/** How the document on file differs from a new one, for the update and delete attempts. */
	existing?: Fields;
	/** What an update changes besides `updated_at`. */
	change?: Fields | ((account: string) => Fields);
	/** Why nobody can create this document through a session. */
	nobodyCreates?: string;
}

/** Types without a case here, because a valid document needs their feature's whole question set. */
export const NOT_COVERED = ['daily_sop_role_assessment'];

type Body = Fields | ((author: string, id: string) => Fields);

/** `type` or `type: variant`. The body holds only what the rules look at, not a complete record. */
function shelterCase(name: string, body: Body = {}, rest: Partial<AccessCase> = {}): AccessCase {
	const type = name.split(':')[0];
	return {
		name,
		doc: (author) => {
			const id = ulid();
			const at = now();
			return {
				_id: `${type}:${id}`,
				type,
				schema_v: 1,
				shelter_code: RULES.code,
				created_at: at,
				updated_at: at,
				created_by: author,
				...(typeof body === 'function' ? body(author, id) : body)
			};
		},
		...rest
	};
}

const ref = (type: string) => `${type}:${ulid()}`;
/** Stands in for the SHA-256 ids of the old distribution records. */
const hashId = (type: string) => `${type}:${crypto.randomUUID().replaceAll('-', '').repeat(2)}`;
let day = Math.floor(Math.random() * 900_000);
/** One lot counter exists per day; these are days no receipt ever had. */
const lotCounterId = () => `lot_counter:L-${String(++day).padStart(6, '0')}`;

const stay = (status: string) => ({
	current_stay: { status, zone: 'A1', since: '2026-01-01T00:00:00.000Z' }
});
const item = { item_id: 'item_master:rice', unit: 'kg' };
const ledger = (fields: Fields): Fields => ({ ...item, qty: '5', ref_id: null, ...fields });
const issued = () => ({ qty: '-1', lot_ref: ref('stock_ledger') });
const ticketItems = [{ ...item, requested_qty: '5', allocated_qty: '5' }];
const claims = () => ({ batch_id: ref('distribution_batch'), pending_claims: [] });
/** Records of a returned loan carry the ULID of the document they belong to. */
const loanOf = (id: string) => ({
	operation_id: ulid(),
	distribution_log_id: `distribution_log:${id}`
});
const entryOf = (id: string) => ({
	entry_id: `bulk_return_entry:${id}`,
	pool_id: ref('bulk_return_pool'),
	item_id: item.item_id,
	qty: '1'
});

const SHELTER_CASES: readonly AccessCase[] = [
	// People
	shelterCase('evacuee', stay('active')),
	shelterCase('evacuee: stay set back', stay('active'), { change: stay('pre_registered') }),
	shelterCase('household'),
	shelterCase('medical'),
	shelterCase('screening'),
	shelterCase('movement', { action: 'check_in', zone: 'A1' }),
	shelterCase('movement: revert_status', {
		action: 'revert_status',
		reason: 'กดผิด',
		from_status: 'active',
		to_status: 'arriving'
	}),
	shelterCase('image'),
	shelterCase('people_import_log'),
	shelterCase('station_log'),
	shelterCase(
		'evacuee_qr',
		(author, id) => ({
			evacuee_id: `evacuee:${id}`,
			prints: [
				{
					printed_at: '2026-01-01T00:00:00.000Z',
					hash: 'abc123',
					source: 'profile',
					printed_by: author
				}
			]
		}),
		{ nobodyCreates: 'written by the server only' }
	),
	shelterCase('referral'),
	shelterCase('audit', () => ({
		action: 'update',
		target_type: 'evacuee',
		target_id: ref('evacuee'),
		occurred_at: now()
	})),

	// Donations and stock
	shelterCase('donation', { status: 'declared' }, { change: { status: 'received' } }),
	shelterCase(
		'donation: received set back',
		{ status: 'received' },
		{ change: { status: 'declared' } }
	),
	shelterCase(
		'donation: from the central warehouse',
		(_, id) => ({ _id: `donation:m6-${id}`, channel: 'm6', status: 'declared' }),
		{ change: { status: 'received' }, nobodyCreates: 'created by the server only' }
	),
	shelterCase('donation_campaign'),
	shelterCase('donation_slot'),
	shelterCase('donation_redirect'),
	shelterCase('stock_ledger: receive', ledger({ reason: 'receive' })),
	shelterCase('stock_ledger: donation', () =>
		ledger({ reason: 'donation', ref_id: ref('donation') })
	),
	shelterCase('stock_ledger: returned loan', () =>
		ledger({
			reason: 'receive',
			ref_id: ref('distribution_log'),
			lot: { note: 'counter_loan_return' }
		})
	),
	shelterCase('stock_ledger: issued directly', () =>
		ledger({ reason: 'distribute', ref_id: `requisition_ticket:direct-${ulid()}`, ...issued() })
	),
	shelterCase('stock_ledger: issued by ticket', () =>
		ledger({ reason: 'distribute', ref_id: ref('requisition_ticket'), ...issued() })
	),
	shelterCase('stock_ledger: adjust', ledger({ reason: 'adjust', adjust_reason: 'damaged' })),
	shelterCase(
		'stock_ledger: merge',
		ledger({ reason: 'adjust', adjust_reason: 'merge', note: 'item_master:other' })
	),
	shelterCase('lot_counter', () => ({ _id: lotCounterId(), last: 1 }), { change: { last: 2 } }),
	shelterCase('stock_lot_reservation', () => ({
		lot_ref: ref('stock_ledger'),
		pending_claims: []
	})),
	shelterCase('item_category'),
	shelterCase('item_category: protected', { is_protected: true, system_key: 'food' }),
	shelterCase('item_master', { base_unit: 'kg' }),
	shelterCase(
		'item_master: merged away',
		{ base_unit: 'kg' },
		{ change: { merged_into: 'item_master:other', deactivated: true } }
	),
	shelterCase('replenishment_policy'),
	shelterCase('requirement_group'),
	shelterCase('food_sphere_standard'),

	// Kitchen
	shelterCase('recipe'),
	shelterCase('meal_session'),
	shelterCase('meal_plan'),
	shelterCase('kitchen_counter'),
	shelterCase('kitchen_requisition', { status: 'pending' }),
	shelterCase('kitchen_requisition: approved', { status: 'approved' }),
	shelterCase('meal_service'),
	shelterCase('meal_service_receipt'),

	// Tickets, hand-outs and returns
	shelterCase(
		'requisition_ticket: kitchen',
		(author) => ({
			requisition_type: 'kitchen',
			status: 'PENDING_PICK',
			meal_plan_id: 'meal_plan:1',
			requested_by: author,
			items: [{ ...item, requested_qty: '5', allocated_qty: '0' }]
		}),
		{
			change: (account) => ({
				status: 'READY_FOR_DISPATCH',
				approved_by: account,
				items: ticketItems
			})
		}
	),
	shelterCase(
		'requisition_ticket: supplies',
		(author) => ({
			requisition_type: 'supplies',
			status: 'PENDING_PICK',
			ticket_no: 'T-1',
			requested_by: author,
			items: ticketItems
		}),
		{ change: (account) => ({ status: 'READY_FOR_DISPATCH', approved_by: account }) }
	),
	shelterCase(
		'distribution_log',
		(author) => ({
			ticket_id: ref('requisition_ticket'),
			item_id: item.item_id,
			qty: '1',
			is_returnable: false,
			recipient_type: 'evacuee',
			recipient_id: ref('evacuee'),
			status: 'fulfilled',
			distributed_at: now(),
			distributed_by: author
		}),
		{ change: (account) => ({ status: 'voided', voided_at: now(), voided_by: account }) }
	),
	shelterCase('loan_return_reservation', (author, id) => ({
		...loanOf(id),
		mode: 'PHYSICAL',
		status: 'RESERVED',
		operation_by: author,
		qty_returned: '1',
		return_condition: 'READY'
	})),
	shelterCase('bulk_return_pool', { schema_v: 3, name: 'กล่องคืนของ', status: 'OPEN' }),
	shelterCase('bulk_return_claim', (_, id) => ({
		...loanOf(id),
		bulk_pool_id: ref('bulk_return_pool'),
		item_id: item.item_id,
		claimed_qty: '1',
		status: 'CLAIM_INTENT'
	})),
	shelterCase('bulk_return_entry', () => ({
		pool_id: ref('bulk_return_pool'),
		item_id: item.item_id,
		qty: '1',
		returner_type: 'unspecified',
		returner_id: null,
		loan_refs: []
	})),
	shelterCase('bulk_return_entry_move', (_, id) => ({
		...entryOf(id),
		_id: `bulk_return_entry_move:${id}:0001`,
		seq: 1,
		from_pool_id: ref('bulk_return_pool'),
		to_pool_id: ref('bulk_return_pool')
	})),
	shelterCase('bulk_return_entry_void', (_, id) => entryOf(id)),
	shelterCase('bulk_return_loan_reopen', (_, id) => ({
		...entryOf(id),
		reason: 'นับผิด',
		loan_ids: [ref('distribution_log')]
	})),
	shelterCase('distribution_request', (author) => ({
		status: 'pending',
		requested_by: author,
		requested_at: now(),
		purpose: 'แจกประจำวัน',
		items: [{ ...item, requested_qty: '5', distribution_type_snapshot: 'consumable' }]
	})),
	shelterCase(
		'distribution_batch',
		() => ({
			status: 'activating',
			request_id: ref('distribution_request'),
			items: [],
			allocations: []
		}),
		{ change: { status: 'active' } }
	),
	shelterCase('distribution_issue', (author) => ({
		batch_id: ref('distribution_batch'),
		evacuee_id: ref('evacuee'),
		...item,
		qty: '1',
		distribution_type_snapshot: 'consumable',
		eligibility_snapshot: {
			eligible: true,
			decision: 'consumable',
			distribution_type: 'consumable',
			had_previous_receipt: false,
			previous_receipt_count: 0
		},
		idempotency_key: ulid(),
		distributed_by: author
	})),
	shelterCase('distribution_issue_idempotency', () => ({
		_id: hashId('distribution_issue_idempotency'),
		batch_id: ref('distribution_batch'),
		idempotency_key: ulid(),
		issue_id: ref('distribution_issue'),
		evacuee_id: ref('evacuee'),
		item_id: item.item_id,
		qty: '1'
	})),
	shelterCase('distribution_issue_capacity', () => ({
		_id: hashId('distribution_issue_capacity'),
		...claims(),
		item_id: item.item_id
	})),
	shelterCase('distribution_issue_gate', () => ({
		_id: hashId('distribution_issue_gate'),
		...claims(),
		state: 'open'
	})),
	shelterCase('distribution_one_time_guard', () => ({
		_id: hashId('distribution_one_time_guard'),
		evacuee_id: ref('evacuee'),
		item_id: item.item_id,
		pending_claims: []
	})),

	// Volunteers
	shelterCase('volunteer'),
	shelterCase('job'),
	shelterCase('job_application'),
	shelterCase('shift_assignment'),

	// Planning and safety
	shelterCase('daily_calc'),
	shelterCase('sop_override'),
	shelterCase(
		'simulation',
		{},
		{ nobodyCreates: 'left without its result; the role is checked before that' }
	),
	shelterCase('shelter_readiness_assessment', (_, id) => ({
		_id: `shelter_readiness_assessment:${RULES.code}:${id}`,
		status: 'draft'
	})),
	shelterCase(
		'shelter_incident',
		(author) => ({
			incident_no: 'INC-20200101-001',
			title: 'ทะเลาะเรื่องคิว',
			location_detail: 'โรงอาหาร',
			category: 'dispute',
			severity: 'low',
			occurred_at: '2020-01-01T00:00:00.000Z',
			description: 'ไม่มีผู้บาดเจ็บ',
			reported_by: author,
			assigned_to: author,
			attachments: [],
			current_status: 'reported',
			complainant: { type: 'anonymous' },
			respondent: { status: 'none' },
			timeline: []
		}),
		{
			change: (account) => ({
				timeline: [{ timestamp: now(), actor_id: account, type: 'add_note', details: 'ดูแล้ว' }]
			})
		}
	),
	shelterCase('not_a_known_type', {}, { nobodyCreates: 'no such type' })
];

const centralDoc = (type: string, fields: Fields) => (author: string) => ({
	_id: ref(type),
	type,
	schema_v: 1,
	created_at: now(),
	updated_at: now(),
	created_by: author,
	...fields
});

const CENTRAL_CASES: readonly AccessCase[] = [
	{
		name: 'catalog item_master: central',
		db: 'catalog',
		doc: centralDoc('item_master', { name: 'ข้าวสาร', base_unit: 'kg' })
	},
	{
		name: 'catalog item_master: of the shelter',
		db: 'catalog',
		doc: centralDoc('item_master', { name: 'ข้าวสาร', base_unit: 'kg', shelter_code: RULES.code })
	},
	{
		name: 'catalog recipe: of the shelter',
		db: 'catalog',
		doc: centralDoc('recipe', { label: 'ข้าวต้ม', shelter_code: RULES.code })
	},
	{ name: 'registry shelter', db: 'registry', doc: centralDoc('shelter', { name: 'ศูนย์' }) }
];

export const ACCESS_CASES: readonly AccessCase[] = [...SHELTER_CASES, ...CENTRAL_CASES];
