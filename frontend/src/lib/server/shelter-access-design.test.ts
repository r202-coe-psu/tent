import { afterEach, describe, it, expect, vi } from 'vitest';
import { SOP_RATIO_KEYS, SOP_RATIO_KIND } from '$lib/features/sop-ratios/server';
import {
	buildBookingRefFindBody,
	buildLotLedgerFindBody,
	buildPhoneFindBody,
	buildReceivedFindBody
} from '$lib/features/donations/server';
import {
	DAILY_SOP_ROLES,
	canAssessRole,
	metricForQuestion,
	questionText,
	questionsForRole,
	DAILY_SOP_ROLE_QUESTIONS,
	type DailySopRoleCode
} from '$lib/features/daily-sop/server';
import { adjustReasonSchema } from '$lib/features/operations';
import { SHELTER_CAPABILITIES } from '$lib/auth/roles';
import { bindConsent } from '$lib/features/consent/server';
import { createEvacuee } from '$lib/features/people/server';
import { planPublicConsent } from '$lib/features/public-register/server';
import {
	buildValidateDocUpdate,
	DAILY_SOP_ROLE_MANGO_INDEX,
	DONATION_RECEIVED_MANGO_INDEX,
	DONATION_RECEIVED_PHONE_MANGO_INDEX,
	DONATION_BOOKING_REF_MANGO_INDEX,
	ROLE_GRANT_AUDIT_MANGO_INDEX,
	STOCK_LEDGER_LOT_NO_MANGO_INDEX,
	DISTRIBUTION_LOG_DAY_MANGO_INDEX,
	DISTRIBUTION_LOG_RECIPIENT_MANGO_INDEX,
	DISTRIBUTION_LOG_TICKET_MANGO_INDEX,
	DONATION_PHOTO_ORPHAN_MANGO_INDEX,
	KIOSK_LOOKUP_MANGO_INDEXES,
	BULK_RETURN_ENTRY_MANGO_INDEXES,
	KIOSK_LOOKUP_WARMUP_SELECTORS,
	PEOPLE_MANGO_INDEXES,
	REFERRAL_MANGO_INDEXES,
	REQUISITION_TICKET_MANGO_INDEXES,
	TRANSFER_LEDGER_MANGO_INDEXES,
	VOLUNTEER_MANGO_INDEXES,
	VOLUNTEER_MANGO_WARMUP_SELECTORS,
	TICKET_DISTRIBUTION_MANGO_INDEXES
} from './shelter-access-design';

const validRatios = {
	m2_per_person_living: '3.5',
	people_per_toilet_female: '20',
	people_per_toilet_male: '35',
	people_per_bathing: '50',
	people_per_laundry: '100',
	people_per_tap: '80',
	people_per_volunteer: '50'
};

afterEach(() => {
	vi.useRealTimers();
});

type UserCtx = { name: string; roles: string[] };
type Doc = Record<string, unknown>;
type ValidateFn = (newDoc: Doc, oldDoc: Doc | null, userCtx: UserCtx) => void;

/** Compile the generated source so the rules are exercised, not just string-matched. */
function compile(code = 'SH001'): ValidateFn {
	return new Function(`return ${buildValidateDocUpdate(code)}`)() as ValidateFn;
}

/**
 * CouchDB validators reject by throwing a plain `{ forbidden }` object, not an
 * Error — `expect(...).toThrow(/re/)` cannot read those, so assert the field.
 */
function expectForbidden(run: () => void, match: RegExp): void {
	try {
		run();
	} catch (e) {
		expect((e as { forbidden?: string }).forbidden ?? String(e)).toMatch(match);
		return;
	}
	throw new Error(`Expected a forbidden error matching ${match}, but nothing was thrown`);
}

const WAREHOUSE: UserCtx = { name: 'ws', roles: ['shelter:SH001', 'warehouse_staff'] };
const REGISTRATION: UserCtx = { name: 'reg', roles: ['shelter:SH001', 'registration_staff'] };
const DISTRIBUTION: UserCtx = {
	name: 'dist',
	roles: ['shelter:SH001', 'SH001:distribution_staff']
};
const KITCHEN: UserCtx = { name: 'kt', roles: ['shelter:SH001', 'kitchen_staff'] };
const MANAGER: UserCtx = { name: 'sm', roles: ['shelter:SH001', 'shelter_manager'] };
const ADMIN: UserCtx = { name: 'admin', roles: ['system_admin'] };

const envelope = {
	schema_v: 2,
	shelter_code: 'SH001',
	created_at: '2026-07-22T00:00:00.000Z',
	updated_at: '2026-07-22T00:00:00.000Z',
	created_by: 'ws'
};

const ledger = (over: Doc = {}): Doc => ({
	_id: 'stock_ledger:01J',
	type: 'stock_ledger',
	item_id: 'item:01H',
	qty: '10',
	unit: 'kg',
	reason: 'donation',
	...envelope,
	...over
});

const donation = (over: Doc = {}): Doc => ({
	_id: 'donation:01J',
	type: 'donation',
	status: 'declared',
	...envelope,
	schema_v: 3,
	...over
});

const evacuee = (over: Doc = {}, stayOver: Doc = {}): Doc => ({
	_id: 'evacuee:01J',
	type: 'evacuee',
	first_name: 'สมชาย',
	last_name: 'ใจดี',
	...envelope,
	current_stay: { status: 'active', zone: 'A1', ...stayOver },
	...over
});

const ratios = Object.fromEntries(SOP_RATIO_KEYS.map((key) => [key, '1']));
const stock = Object.fromEntries(SOP_RATIO_KEYS.map((key) => [key, '1000']));
const asOf = '2026-08-17T10:00:00.000Z';
const resourceInputs = SOP_RATIO_KEYS.map((key) => ({
	key,
	kind: SOP_RATIO_KIND[key],
	ratio: '1',
	have: '1000'
}));
const dailyResults = SOP_RATIO_KEYS.map((key, ordinal) => ({
	ordinal,
	key,
	kind: SOP_RATIO_KIND[key],
	input_valid: true,
	ratio: '1',
	need: '500',
	have: '1000',
	gap: '-500',
	status: 'surplus',
	data_status: 'complete',
	as_of: asOf
}));

function makeRoleAssessment(
	roleCode: DailySopRoleCode,
	date: string,
	user: string,
	version: 'daily-sop-role-v1' | 'daily-sop-role-v2' = 'daily-sop-role-v2'
): Doc {
	const role = DAILY_SOP_ROLES.find((item) => item.code === roleCode)!;
	const timestamp = `${date}T10:00:00.000Z`;
	const controls = questionsForRole(roleCode, version).map((question) => {
		const metric = metricForQuestion(question.id, validRatios);
		return {
			id: question.id,
			question: questionText(question, validRatios),
			metric_spec: metric
				? {
						fields: metric.fields,
						threshold: metric.threshold,
						...(metric.parameter ? { parameter: metric.parameter } : {})
					}
				: null,
			status: 'Pass',
			notes: '',
			observations: '',
			measured_values: metric
				? Object.fromEntries(metric.fields.map((item) => [item.key, null]))
				: {},
			checked_by: user,
			checked_by_name: user,
			checked_at: timestamp
		};
	});
	return {
		_id: `daily_sop_role_assessment:SH001:${date}:${roleCode}`,
		type: 'daily_sop_role_assessment',
		schema_v: 1,
		shelter_code: 'SH001',
		assessment_date: date,
		role_code: roleCode,
		role_key: role.key,
		role_label:
			version === 'daily-sop-role-v1' && roleCode === 'SC'
				? 'คลัง พัสดุ และการแจกจ่าย'
				: role.label,
		question_set_version: version,
		assessed_at: timestamp,
		assessor_name: user,
		status: 'Completed',
		pass_count: controls.length,
		fail_count: 0,
		pending_count: 0,
		unanswered_count: 0,
		controls,
		created_at: timestamp,
		updated_at: timestamp,
		created_by: user
	};
}

function withoutVersion(doc: Doc): Doc {
	const copy = { ...doc };
	delete copy.question_set_version;
	return copy;
}

function controlsOf(doc: Doc): Doc[] {
	return doc.controls as Doc[];
}

function updateRoleControl(doc: Doc, id: string, changes: Doc): Doc {
	return {
		...doc,
		controls: controlsOf(doc).map((control) =>
			control.id === id ? { ...control, ...changes } : control
		)
	};
}
const horizonResults = SOP_RATIO_KEYS.map((key) => ({
	key,
	kind: SOP_RATIO_KIND[key],
	daily_need: '500',
	horizon_need: '7000',
	have: '1000',
	horizon_gap: '6000'
}));
const simulationResult = (shelterCode = 'SH001') => ({
	input: {
		name: 'Flood 14 days',
		occupancy: 2000,
		days: 14,
		ratio_overrides: {}
	},
	snapshot: {
		shelter_code: shelterCode,
		as_of: asOf,
		formula_v: '2.0.0',
		profile: {
			effective_id: 'sop_profile:01K1ABCDEFGHJKMNPQRSTVWXYZ',
			effective_version: 1,
			ratio_source: 'master',
			base_profile_id: null,
			override_id: null,
			override_version: null
		},
		current_occupancy: 500,
		current_ratios: ratios,
		resource_inputs: resourceInputs,
		stock_snapshot: stock
	},
	current: { occupancy: 500, ratios, daily_results: dailyResults, horizon_results: horizonResults },
	scenario: {
		occupancy: 2000,
		ratios,
		daily_results: dailyResults,
		horizon_results: horizonResults
	},
	comparison: SOP_RATIO_KEYS.map((key) => ({
		key,
		kind: SOP_RATIO_KIND[key],
		current_ratio: '1',
		scenario_ratio: '1',
		ratio_overridden: false,
		current_daily_need: '500',
		scenario_daily_need: '500',
		current_horizon_need: '7000',
		scenario_horizon_need: '7000',
		have: '1000',
		current_horizon_gap: '6000',
		scenario_horizon_gap: '6000',
		need_delta: '0',
		gap_delta: '0',
		current_data_status: 'complete',
		scenario_data_status: 'complete'
	}))
});

describe('buildValidateDocUpdate', () => {
	it('defines all kiosk lookup indexes without shelter_code or a schema version bump', () => {
		expect(KIOSK_LOOKUP_MANGO_INDEXES).toEqual([
			{
				index: { fields: ['type', 'phone'] },
				name: 'evacuee-type-phone-idx',
				type: 'json'
			},
			{
				index: { fields: ['type', 'person_id.number'] },
				name: 'evacuee-type-person-id-idx',
				type: 'json'
			},
			{
				index: { fields: ['type', 'household_id'] },
				name: 'evacuee-type-household-idx',
				type: 'json'
			},
			{
				index: { fields: ['type', 'card_snapshot.address_no'] },
				name: 'evacuee-type-card-address-no-idx',
				type: 'json'
			},
			{
				index: { fields: ['type', 'first_name'] },
				name: 'evacuee-type-first-name-idx',
				type: 'json'
			},
			{
				index: { fields: ['type', 'last_name'] },
				name: 'evacuee-type-last-name-idx',
				type: 'json'
			},
			{
				index: { fields: ['type', 'nickname'] },
				name: 'evacuee-type-nickname-idx',
				type: 'json'
			},
			{
				index: { fields: ['type', 'emergency_contact.phone'] },
				name: 'evacuee-type-emergency-phone-idx',
				type: 'json'
			}
		]);
		for (const definition of KIOSK_LOOKUP_MANGO_INDEXES) {
			expect(definition.index.fields[0]).toBe('type');
			expect(definition.index.fields).not.toContain('shelter_code');
		}
		const referralNames = REFERRAL_MANGO_INDEXES.map(({ name }) => name);
		expect(KIOSK_LOOKUP_MANGO_INDEXES.every(({ name }) => referralNames.includes(name))).toBe(
			false
		);
	});

	it('defines the station_log lookup index for start idempotency (CR-192)', () => {
		expect(PEOPLE_MANGO_INDEXES).toContainEqual({
			index: { fields: ['type', 'evacuee_id', 'station', 'occurred_at'] },
			name: 'station-log-type-evacuee-station-idx',
			type: 'json'
		});
	});

	it('gives every kiosk lookup index a warm-up selector on its own leading field', () => {
		for (const { name, index } of KIOSK_LOOKUP_MANGO_INDEXES) {
			const selector = KIOSK_LOOKUP_WARMUP_SELECTORS[name];
			expect(selector, name).toBeDefined();
			expect(Object.keys(selector).sort(), name).toEqual([...index.fields].sort());
		}
		expect(Object.keys(KIOSK_LOOKUP_WARMUP_SELECTORS).sort()).toEqual(
			KIOSK_LOOKUP_MANGO_INDEXES.map(({ name }) => name).sort()
		);
	});

	it('gives every volunteer index its own ddoc and a warm-up selector on its fields', () => {
		for (const { name, ddoc, index } of VOLUNTEER_MANGO_INDEXES) {
			expect(name.startsWith('volunteer-'), name).toBe(true);
			expect(ddoc, name).toBe(name);
			const selector = VOLUNTEER_MANGO_WARMUP_SELECTORS[name];
			expect(selector, name).toBeDefined();
			expect(Object.keys(selector).sort(), name).toEqual([...index.fields].sort());
		}
		expect(Object.keys(VOLUNTEER_MANGO_WARMUP_SELECTORS).sort()).toEqual(
			VOLUNTEER_MANGO_INDEXES.map(({ name }) => name).sort()
		);
	});

	it('indexes a date alone, a volunteer and a job for the volunteer reads (#1605)', () => {
		const fields = VOLUNTEER_MANGO_INDEXES.map(({ index }) => index.fields.join(','));
		expect(fields).toEqual(
			expect.arrayContaining(['type,date', 'type,volunteer_id', 'type,job_id'])
		);
		// The stale check-in close reads by status alone through the referral index.
		expect(REFERRAL_MANGO_INDEXES.map(({ index }) => index.fields.join(','))).toContain(
			'type,status'
		);
	});

	it('gives a shared index name one identical definition across every shelter DB list', () => {
		// CouchDB dedupes by definition, so two same-named lists that diverge would
		// silently create a second index under the same name.
		const lists = [
			REFERRAL_MANGO_INDEXES,
			KIOSK_LOOKUP_MANGO_INDEXES,
			TRANSFER_LEDGER_MANGO_INDEXES,
			PEOPLE_MANGO_INDEXES,
			REQUISITION_TICKET_MANGO_INDEXES,
			BULK_RETURN_ENTRY_MANGO_INDEXES,
			[DISTRIBUTION_LOG_DAY_MANGO_INDEX],
			[DISTRIBUTION_LOG_RECIPIENT_MANGO_INDEX],
			[DISTRIBUTION_LOG_TICKET_MANGO_INDEX],
			[DAILY_SOP_ROLE_MANGO_INDEX],
			[DONATION_RECEIVED_MANGO_INDEX],
			[DONATION_RECEIVED_PHONE_MANGO_INDEX],
			[DONATION_BOOKING_REF_MANGO_INDEX],
			[STOCK_LEDGER_LOT_NO_MANGO_INDEX],
			[DONATION_PHOTO_ORPHAN_MANGO_INDEX],
			[ROLE_GRANT_AUDIT_MANGO_INDEX],
			VOLUNTEER_MANGO_INDEXES
		];
		const byName = new Map<string, string>();
		for (const { name, index } of lists.flat()) {
			const definition = JSON.stringify(index.fields);
			expect(byName.get(name) ?? definition, name).toBe(definition);
			byName.set(name, definition);
		}
	});

	it('defines the received-donations index the "รับแล้ว" list queries (#821)', () => {
		expect(DONATION_RECEIVED_MANGO_INDEX).toEqual({
			index: {
				fields: [{ type: 'desc' }, { status: 'desc' }, { received_at: 'desc' }, { _id: 'desc' }]
			},
			ddoc: 'donation-received-list',
			name: 'donation-received-by-received-at',
			type: 'json'
		});
		// The route's use_index must name exactly what is deployed.
		const body = buildReceivedFindBody();
		expect(body.use_index).toEqual([
			`_design/${DONATION_RECEIVED_MANGO_INDEX.ddoc}`,
			DONATION_RECEIVED_MANGO_INDEX.name
		]);
		expect(body.sort).toEqual(DONATION_RECEIVED_MANGO_INDEX.index.fields);
	});

	it('defines the phone, booking-ref and lot-number search indexes of the "รับแล้ว" search (#821)', () => {
		expect(DONATION_RECEIVED_PHONE_MANGO_INDEX).toEqual({
			index: { fields: ['type', 'status', 'donor.phone_hash', 'received_at'] },
			ddoc: 'donation-received-phone',
			name: 'donation-received-phone',
			type: 'json'
		});
		expect(STOCK_LEDGER_LOT_NO_MANGO_INDEX).toEqual({
			index: { fields: ['type', 'lot.lot_no'] },
			ddoc: 'stock-ledger-lot-no',
			name: 'stock-ledger-lot-no',
			type: 'json'
		});
		// The route's use_index must name exactly what is deployed.
		expect(buildPhoneFindBody('h').use_index).toEqual([
			`_design/${DONATION_RECEIVED_PHONE_MANGO_INDEX.ddoc}`,
			DONATION_RECEIVED_PHONE_MANGO_INDEX.name
		]);
		expect(DONATION_BOOKING_REF_MANGO_INDEX).toEqual({
			index: { fields: ['type', 'booking_ref'] },
			ddoc: 'donation-booking-ref',
			name: 'donation-booking-ref',
			type: 'json'
		});
		expect(buildBookingRefFindBody('DN-306892').use_index).toEqual([
			`_design/${DONATION_BOOKING_REF_MANGO_INDEX.ddoc}`,
			DONATION_BOOKING_REF_MANGO_INDEX.name
		]);
		expect(buildLotLedgerFindBody('L-261029-001').use_index).toEqual([
			`_design/${STOCK_LEDGER_LOT_NO_MANGO_INDEX.ddoc}`,
			STOCK_LEDGER_LOT_NO_MANGO_INDEX.name
		]);
	});

	it('indexes the audit docs of one account by reason for the last-grant-ended lookup (CR-221)', () => {
		expect(ROLE_GRANT_AUDIT_MANGO_INDEX).toEqual({
			index: { fields: ['type', 'target_id', 'reason'] },
			ddoc: 'role-grant-audit-target',
			name: 'role-grant-audit-by-target',
			type: 'json'
		});
	});

	it('indexes only donor photos no booking has bound, by age (CR-175 FR-16)', () => {
		expect(DONATION_PHOTO_ORPHAN_MANGO_INDEX.index).toEqual({
			fields: ['created_at'],
			partial_filter_selector: {
				type: 'image',
				purpose: 'donation',
				donation_id: { $exists: false }
			}
		});
	});

	it('indexes distribution logs by type and distributed_at for the per-day read (#1300)', () => {
		expect(DISTRIBUTION_LOG_DAY_MANGO_INDEX).toEqual({
			index: { fields: ['type', 'distributed_at'] },
			name: 'distribution-log-type-distributed-at-idx',
			type: 'json'
		});
	});

	it('indexes distribution logs by recipient for the evacuee food tab (#1646)', () => {
		expect(DISTRIBUTION_LOG_RECIPIENT_MANGO_INDEX).toEqual({
			index: { fields: ['type', 'recipient_id', 'status'] },
			name: 'distlog-type-recipient-status-idx',
			type: 'json'
		});
	});

	it('indexes the distribution logs of one ticket by time for the history panel (CR-281 part A)', () => {
		expect(DISTRIBUTION_LOG_TICKET_MANGO_INDEX).toEqual({
			index: { fields: ['type', 'ticket_id', 'distributed_at'] },
			ddoc: 'distlog-type-ticket-distributed-at-idx',
			name: 'distlog-type-ticket-distributed-at-idx',
			type: 'json'
		});
	});

	it('declares no distribution log index in the list no deploy path uses (CR-281 part A)', () => {
		expect(TICKET_DISTRIBUTION_MANGO_INDEXES.map(({ name }) => name)).toEqual([
			'ticket-type-status-reqtype-ticketno-idx',
			'ticket-type-status-idx',
			'pool-type-itemid-status-idx'
		]);
	});

	it('declares the bulk return Mango indexes: entries by pool, moves by target pool (#658)', () => {
		expect(BULK_RETURN_ENTRY_MANGO_INDEXES).toEqual([
			{
				index: { fields: ['type', 'pool_id'] },
				name: 'bulk-return-entry-type-pool-idx',
				type: 'json'
			},
			{
				index: { fields: ['type', 'to_pool_id'] },
				name: 'bulk-return-move-type-to-pool-idx',
				type: 'json'
			}
		]);
	});

	it('allows the bulk_return_entry, _move and _void doc types', () => {
		const source = buildValidateDocUpdate('SH001');
		expect(source).toContain(
			"'bulk_return_entry', 'bulk_return_entry_move', 'bulk_return_entry_void'"
		);
	});

	it('keeps referral indexes separate and unchanged', () => {
		expect(REFERRAL_MANGO_INDEXES).toHaveLength(8);
		// M5 batches (schema_v 3) are read by `batch_id`.
		expect(REFERRAL_MANGO_INDEXES.map((i) => i.index.fields)).toContainEqual(['type', 'batch_id']);
	});

	it('includes audit in the allowed doc type whitelist', () => {
		const validateFn = buildValidateDocUpdate('SH001');
		expect(validateFn).toContain("'audit'");
		expect(validateFn).not.toContain("'purchase'");
		expect(validateFn).toContain("'referral'");
	});

	it('includes catalog-related doc types in the allowed whitelist', () => {
		const validateFn = buildValidateDocUpdate('SH001');
		expect(validateFn).toContain("'item_category'");
		expect(validateFn).toContain("'item_master'");
		expect(validateFn).toContain("'recipe'");
		expect(validateFn).toContain('unit_of_measure is central-only');
	});

	it('enforces item_master base_unit format and central-only unit_of_measure ownership', () => {
		const validate = compile('SH001');

		// Valid item_master with lowercase English code
		expect(() =>
			validate(
				{
					_id: 'item_master:01H',
					type: 'item_master',
					base_unit: 'kg',
					...envelope
				},
				null,
				ADMIN
			)
		).not.toThrow();

		// Invalid item_master with Thai base_unit
		expectForbidden(
			() =>
				validate(
					{
						_id: 'item_master:01H',
						type: 'item_master',
						base_unit: 'กิโลกรัม',
						...envelope
					},
					null,
					ADMIN
				),
			/base_unit must match/
		);

		// A legacy Thai base_unit may remain unchanged while another field is edited.
		expect(() =>
			validate(
				{
					_id: 'item_master:01H',
					type: 'item_master',
					name: 'legacy item updated',
					base_unit: 'กิโลกรัม',
					deactivated: true,
					...envelope
				},
				{
					_id: 'item_master:01H',
					type: 'item_master',
					base_unit: 'กิโลกรัม',
					...envelope
				},
				ADMIN
			)
		).not.toThrow();

		// An unknown legacy typo is not grandfathered just because it is unchanged.
		expectForbidden(
			() =>
				validate(
					{
						_id: 'item_master:01H',
						type: 'item_master',
						name: 'invalid legacy item',
						base_unit: 'กิโลกรัมผิด',
						...envelope
					},
					{
						_id: 'item_master:01H',
						type: 'item_master',
						base_unit: 'กิโลกรัมผิด',
						...envelope
					},
					ADMIN
				),
			/base_unit must match/
		);

		// UOM writes are central-only, including deletes and updates.
		expectForbidden(
			() =>
				validate(
					{
						_id: 'unit_of_measure:custom',
						type: 'unit_of_measure',
						code: 'custom',
						dimension: 'count',
						...envelope
					},
					null,
					WAREHOUSE
				),
			/unit_of_measure is central-only/
		);

		expectForbidden(
			() =>
				validate(
					{
						_id: 'unit_of_measure:custom',
						type: 'unit_of_measure',
						_deleted: true,
						...envelope
					},
					{
						_id: 'unit_of_measure:custom',
						type: 'unit_of_measure',
						code: 'custom',
						dimension: 'count',
						...envelope
					},
					WAREHOUSE
				),
			/unit_of_measure is central-only/
		);
	});

	it('includes daily_calc in the allowed doc type whitelist for on-demand writes', () => {
		expect(buildValidateDocUpdate('SH001')).toContain("'daily_calc'");
	});

	it('blocks all normal writes to Legacy Daily SOP and rejects unknown types', () => {
		const validate = compile();
		const legacy = {
			_id: 'daily_sop_assessment:SH001:2026-06-11',
			type: 'daily_sop_assessment',
			...envelope,
			assessment_date: '2026-06-11'
		};
		expectForbidden(() => validate(legacy, null, REGISTRATION), /doc type not allowed yet/);
		expectForbidden(
			() => validate({ ...legacy, updated_at: '2026-06-12T00:00:00.000Z' }, legacy, REGISTRATION),
			/doc type not allowed yet/
		);
		expectForbidden(
			() => validate({ ...legacy, _deleted: true }, legacy, REGISTRATION),
			/Legacy Daily SOP documents are read-only/
		);
		expect(() =>
			validate({ ...legacy, _deleted: true }, legacy, { name: 'admin', roles: ['_admin'] })
		).not.toThrow();
		expectForbidden(
			() => validate({ ...legacy, type: 'daily_sop_unknown' }, null, REGISTRATION),
			/doc type not allowed yet/
		);
	});

	it('keeps Daily SOP owner rights identical between the client and the VDU for every role and capability', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-25T05:00:00.000Z'));
		const validate = compile();
		const capabilities = new Set<string>([
			...SHELTER_CAPABILITIES,
			...DAILY_SOP_ROLES.flatMap((role) => role.capabilities)
		]);
		for (const role of DAILY_SOP_ROLES) {
			for (const capability of capabilities) {
				const roles = [`SH001:${capability}`];
				const doc = makeRoleAssessment(role.code, '2026-09-25', 'user');
				const run = () => validate(doc, null, { name: 'user', roles });
				if (canAssessRole(role.code, roles, 'SH001')) {
					expect(run, `${capability} should assess ${role.code}`).not.toThrow();
				} else {
					expectForbidden(run, /role owner or shelter manager/);
				}
			}
		}
	});

	it('accepts both historic SC question texts without permitting snapshot changes', () => {
		const validate = compile();
		const original = makeRoleAssessment('SC', '2026-09-25', 'admin', 'daily-sop-role-v1');
		const alternate = structuredClone(original);
		const control = controlsOf(alternate).find((item) => item.id === 'D-SC-09')!;
		control.question = (control.question as string).replace('ครอบครัว', 'ครัวเรือน');
		const admin = { name: 'admin', roles: ['_admin'] };
		expect(() => validate(original, null, admin)).not.toThrow();
		expect(() => validate(alternate, null, admin)).not.toThrow();
		expectForbidden(() => validate(alternate, original, admin), /snapshots cannot change/);
	});

	it('CR-268: DST ownership, question-set versions and labels in the VDU', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-25T05:00:00.000Z'));
		const validate = compile();
		const date = '2026-09-25';
		const dstUser = { name: 'dst', roles: ['SH001:distribution_staff'] };
		const scUser = { name: 'sc', roles: ['SH001:supply_coordinator'] };
		const dst = makeRoleAssessment('DST', date, 'dst');
		expect(controlsOf(dst).map((c) => c.id)).toEqual(['D-DST-01', 'D-DST-02', 'D-DST-03']);
		expect(() => validate(dst, null, dstUser)).not.toThrow();
		expect(() =>
			validate(dst, null, { name: 'dst', roles: ['shelter:SH001', 'distribution_staff'] })
		).not.toThrow();
		expect(() => validate(makeRoleAssessment('DST', date, 'sm'), null, MANAGER)).not.toThrow();
		expectForbidden(() => validate({ ...dst, created_by: 'sc' }, null, scUser), /role owner/);
		expectForbidden(() => validate(dst, null, KITCHEN), /role owner/);
		const sc = makeRoleAssessment('SC', date, 'dst');
		expect(controlsOf(sc)).toHaveLength(7);
		expectForbidden(() => validate(sc, null, dstUser), /role owner/);
		// v1 has no DST; v2 must not carry the v1 SC set or label; omitted version means v1
		expectForbidden(
			() => validate({ ...dst, question_set_version: 'daily-sop-role-v1' }, null, dstUser),
			/./
		);
		const unversionedDst = withoutVersion(dst);
		expectForbidden(() => validate(unversionedDst, null, dstUser), /./);
		const v1Sc = makeRoleAssessment('SC', date, 'sc', 'daily-sop-role-v1');
		expect(controlsOf(v1Sc)).toHaveLength(10);
		expect(() => validate(v1Sc, null, scUser)).not.toThrow();
		const unversionedV1Sc = withoutVersion(v1Sc);
		expect(() => validate(unversionedV1Sc, null, scUser)).not.toThrow();
		const unversionedSc7 = withoutVersion(makeRoleAssessment('SC', date, 'sc'));
		expectForbidden(() => validate(unversionedSc7, null, scUser), /./);
		expectForbidden(
			() => validate({ ...v1Sc, question_set_version: 'daily-sop-role-v2' }, null, scUser),
			/./
		);
		const v2Sc = makeRoleAssessment('SC', date, 'sc');
		expectForbidden(() => validate({ ...v2Sc, role_label: v1Sc.role_label }, null, scUser), /./);
		expectForbidden(() => validate({ ...v1Sc, role_label: v2Sc.role_label }, null, scUser), /./);
	});

	it('validates Daily SOP assessments against the complete CR role and snapshot contract', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-25T05:00:00.000Z'));
		const validate = compile();
		const registration = makeRoleAssessment('REG', '2026-09-25', 'reg');
		const facility = makeRoleAssessment('FAC', '2026-09-25', 'fac');
		const warehouse = makeRoleAssessment('SC', '2026-09-25', 'wh');
		const supplyCoordinator = makeRoleAssessment('SC', '2026-09-25', 'sc');

		expect(() => validate(registration, null, REGISTRATION)).not.toThrow();
		expect(() =>
			validate(facility, null, { name: 'fac', roles: ['SH001:facility_staff'] })
		).not.toThrow();
		expect(() =>
			validate(warehouse, null, { name: 'wh', roles: ['SH001:warehouse_staff'] })
		).not.toThrow();
		expect(() =>
			validate(supplyCoordinator, null, { name: 'sc', roles: ['SH001:supply_coordinator'] })
		).not.toThrow();

		const managerCreated = makeRoleAssessment('FAC', '2026-09-25', 'sm');
		expect(() => validate(managerCreated, null, MANAGER)).not.toThrow();
		const systemAdminCreated = makeRoleAssessment('FAC', '2026-09-25', 'admin');
		expect(() => validate(systemAdminCreated, null, ADMIN)).not.toThrow();

		expectForbidden(() => validate(registration, null, KITCHEN), /role owner or shelter manager/);
		expectForbidden(
			() =>
				validate(registration, null, {
					name: 'reg',
					roles: ['shelter:SH002', 'registration_staff']
				}),
			/role owner or shelter manager/
		);
		expectForbidden(
			() =>
				validate(registration, null, {
					name: 'reg',
					roles: ['shelter:SH001', 'shelter:SH002', 'registration_staff']
				}),
			/role owner or shelter manager/
		);
		expectForbidden(
			() => validate(registration, null, { name: 'another-user', roles: REGISTRATION.roles }),
			/created_by must match/
		);

		const managerUpdate = updateRoleControl(registration, 'D-REG-01', {
			status: 'Fail',
			notes: 'ป้ายหลุด',
			checked_by: 'sm',
			checked_by_name: 'ผู้จัดการ',
			checked_at: '2026-09-25T10:00:00.000Z'
		});
		managerUpdate.fail_count = 1;
		managerUpdate.pass_count = 4;
		expect(() => validate(managerUpdate, registration, MANAGER)).not.toThrow();

		const appAdminUpdate = updateRoleControl(registration, 'D-REG-02', {
			status: 'Fail',
			notes: 'มีข้อมูลค้าง',
			checked_by: 'admin',
			checked_at: '2026-09-25T10:00:00.000Z'
		});
		appAdminUpdate.fail_count = 1;
		appAdminUpdate.pass_count = 4;
		expect(() => validate(appAdminUpdate, registration, ADMIN)).not.toThrow();

		const changedQuestion = updateRoleControl(registration, 'D-REG-01', {
			question: 'ข้อความที่ไม่ได้อยู่ใน Question Bank'
		});
		expectForbidden(
			() => validate(changedQuestion, registration, REGISTRATION),
			/registered snapshot contract/
		);
		const reordered = {
			...registration,
			controls: [...(registration.controls as Doc[])].reverse()
		};
		expectForbidden(
			() => validate(reordered, registration, REGISTRATION),
			/registered snapshot contract/
		);
		const extraControlField = updateRoleControl(registration, 'D-REG-01', {
			check_method: 'legacy'
		});
		expectForbidden(
			() => validate(extraControlField, registration, REGISTRATION),
			/registered snapshot contract/
		);
		expectForbidden(
			() => validate({ ...registration, unexpected: true }, null, REGISTRATION),
			/unregistered field/
		);
		// CR-260: couch-db stamps the writer on every save — that field is registered.
		expect(() =>
			validate({ ...registration, updated_by: REGISTRATION.name }, null, REGISTRATION)
		).not.toThrow();
		expectForbidden(
			() =>
				validate(
					{ ...registration, question_set_version: 'daily-sop-role-v0' },
					null,
					REGISTRATION
				),
			/question set is invalid/
		);
		expectForbidden(
			() =>
				validate(
					{ ...registration, _id: 'daily_sop_role_assessment:SH001:2026-09-25:SM' },
					null,
					REGISTRATION
				),
			/schema, date, identity/
		);
	});

	it('validates exact Bangkok-day boundaries and lets only CouchDB _admin restore a valid past assessment', () => {
		const validate = compile();
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-30T16:59:59.000Z'));
		const lastSecond = makeRoleAssessment('REG', '2026-09-30', 'reg');
		expect(() => validate(lastSecond, null, REGISTRATION)).not.toThrow();

		vi.setSystemTime(new Date('2026-09-30T17:00:00.000Z'));
		const firstSecond = makeRoleAssessment('REG', '2026-10-01', 'reg');
		expect(() => validate(firstSecond, null, REGISTRATION)).not.toThrow();

		const priorDate = makeRoleAssessment('REG', '2026-09-29', 'restored-user');
		expectForbidden(
			() => validate(priorDate, null, { name: 'replicator', roles: REGISTRATION.roles }),
			/current Bangkok date/
		);
		expect(() =>
			validate(priorDate, null, { name: 'replicator', roles: ['_admin'] })
		).not.toThrow();
		expectForbidden(
			() =>
				validate({ ...priorDate, assessment_date: '2026-02-30' }, null, {
					name: 'replicator',
					roles: ['_admin']
				}),
			/schema, date, identity/
		);
		expectForbidden(
			() =>
				validate({ ...priorDate, assessed_at: '2026-09-29T25:00:00Z' }, null, {
					name: 'replicator',
					roles: ['_admin']
				}),
			/schema, date, identity/
		);
		expectForbidden(
			() =>
				validate({ ...priorDate, _deleted: true }, null, { name: 'replicator', roles: ['_admin'] }),
			/cannot be deleted/
		);
		expectForbidden(
			() =>
				validate({ ...priorDate, type: 'daily_sop_assessment' }, priorDate, {
					name: 'replicator',
					roles: ['_admin']
				}),
			/type cannot change/
		);
	});

	it('keeps schema, immutable identity, snapshots, metrics, and summary checks active for _admin', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-25T05:00:00.000Z'));
		const validate = compile();
		const admin = { name: 'replicator', roles: ['_admin'] };
		const assessment = makeRoleAssessment('FAC', '2026-09-24', 'original-user');

		const changedIdentity = { ...assessment, assessor_name: 'เปลี่ยนชื่อผู้เริ่ม' };
		expectForbidden(() => validate(changedIdentity, assessment, admin), /cannot change/);
		const badCount = { ...assessment, pass_count: 14 };
		expectForbidden(() => validate(badCount, null, admin), /summary does not match/);
		const badSnapshot = updateRoleControl(assessment, 'D-FAC-01', {
			question: 'แก้ snapshot',
			checked_by: 'replicator',
			checked_at: '2026-09-24T10:00:00.000Z'
		});
		expectForbidden(() => validate(badSnapshot, assessment, admin), /registered snapshot contract/);

		const unalignedMeasure = updateRoleControl(assessment, 'D-FAC-01', {
			measured_values: { usableArea: 0.001, occupants: null },
			checked_by: 'replicator',
			checked_at: '2026-09-24T10:00:00.000Z'
		});
		expectForbidden(
			() => validate(unalignedMeasure, assessment, admin),
			/registered snapshot contract/
		);

		const wrongParameter = updateRoleControl(assessment, 'D-FAC-02', {
			metric_spec: {
				...(controlsOf(assessment).find((control) => control.id === 'D-FAC-02')!
					.metric_spec as Doc),
				parameter: { key: 'people_per_toilet_male', value: '20' }
			},
			checked_by: 'replicator',
			checked_at: '2026-09-24T10:00:00.000Z'
		});
		expectForbidden(
			() => validate(wrongParameter, assessment, admin),
			/registered snapshot contract/
		);

		const empty = makeRoleAssessment('REG', '2026-09-24', 'original-user');
		for (const control of controlsOf(empty)) {
			control.status = null;
			control.notes = '';
			control.observations = '';
		}
		empty.status = 'InProgress';
		empty.pass_count = 0;
		empty.unanswered_count = 5;
		expectForbidden(
			() => validate(empty, null, admin),
			/without an answer or recorded observation/
		);

		const noVersion = makeRoleAssessment('REG', '2026-09-24', 'original-user');
		delete noVersion.question_set_version;
		expect(() => validate(noVersion, null, admin)).not.toThrow();
		const addedVersion = { ...noVersion, question_set_version: 'daily-sop-role-v1' };
		expectForbidden(() => validate(addedVersion, noVersion, admin), /version.*cannot change/);
	});

	it('requires a missing SOP parameter to be recorded as Pending and keeps D-SC-01 read-only metric-free', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-25T05:00:00.000Z'));
		const validate = compile();
		const facilityRole = { name: 'fac', roles: ['shelter:SH001', 'facility_staff'] };
		const question = DAILY_SOP_ROLE_QUESTIONS.find((item) => item.id === 'D-FAC-02')!;
		const pending = makeRoleAssessment('FAC', '2026-09-25', 'fac');
		const pendingControl = updateRoleControl(pending, question.id, {
			question: question.text,
			metric_spec: null,
			status: 'Pending',
			notes: 'ยังไม่มีค่า Parameter ของศูนย์',
			measured_values: {},
			checked_by: 'fac',
			checked_at: '2026-09-25T08:00:00.000Z'
		});
		pendingControl.pass_count = 14;
		pendingControl.pending_count = 1;
		expect(() => validate(pendingControl, null, facilityRole)).not.toThrow();

		const wrongMissingStatus = updateRoleControl(pendingControl, question.id, {
			status: 'Pass',
			notes: '',
			checked_by: 'fac',
			checked_at: '2026-09-25T08:00:00.000Z'
		});
		wrongMissingStatus.pass_count = 15;
		wrongMissingStatus.pending_count = 0;
		expectForbidden(
			() => validate(wrongMissingStatus, null, facilityRole),
			/registered snapshot contract/
		);

		const stockAssessment = makeRoleAssessment('SC', '2026-09-25', 'wh');
		const stockControl = controlsOf(stockAssessment).find((control) => control.id === 'D-SC-01')!;
		expect(stockControl.metric_spec).toBeNull();
		expect(stockControl.measured_values).toEqual({});
		expect(() =>
			validate(stockAssessment, null, { name: 'wh', roles: ['SH001:warehouse_staff'] })
		).not.toThrow();
	});

	it('applies CR-153 write rules to managers, admins, other shelters, authorship, deletes and updates', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-09-25T05:00:00.000Z'));
		const validate = compile();
		const admin = { name: 'replicator', roles: ['_admin'] };
		const registration = makeRoleAssessment('REG', '2026-09-25', 'reg');

		const yesterday = makeRoleAssessment('REG', '2026-09-24', 'sm');
		expectForbidden(() => validate(yesterday, null, MANAGER), /current Bangkok date/);
		expectForbidden(
			() => validate(makeRoleAssessment('REG', '2026-09-24', 'admin'), null, ADMIN),
			/current Bangkok date/
		);

		for (const roles of [['SH002:registration_staff'], ['SH002:shelter_manager']]) {
			expectForbidden(
				() => validate(registration, null, { name: 'reg', roles }),
				/role owner or shelter manager/
			);
		}

		expectForbidden(
			() => validate({ ...registration, shelter_code: 'SH002' }, null, REGISTRATION),
			/./
		);

		const spoofed = updateRoleControl(registration, 'D-REG-01', {
			status: 'Fail',
			notes: 'ป้ายหลุด',
			checked_by: 'someone-else',
			checked_at: '2026-09-25T10:00:00.000Z'
		});
		spoofed.fail_count = 1;
		spoofed.pass_count = 4;
		expectForbidden(() => validate(spoofed, registration, REGISTRATION), /checked_by/);

		expectForbidden(
			() =>
				validate(
					{ ...registration, _id: 'daily_sop_role_assessment:SH001:2026-09-25:SM' },
					null,
					admin
				),
			/schema, date, identity/
		);

		// CR-153 (2026-10-25): only Pending requires notes; omitting the field is invalid for every status.
		const notesCases: {
			status: 'Fail' | 'Pending';
			notes: string | undefined;
			accepted: boolean;
		}[] = [
			{ status: 'Fail', notes: '', accepted: true },
			{ status: 'Fail', notes: '   ', accepted: true },
			{ status: 'Fail', notes: undefined, accepted: false },
			{ status: 'Pending', notes: '', accepted: false },
			{ status: 'Pending', notes: '   ', accepted: false },
			{ status: 'Pending', notes: undefined, accepted: false },
			{ status: 'Pending', notes: 'รอผลตรวจนับ', accepted: true }
		];
		for (const { status, notes, accepted } of notesCases) {
			const answered = updateRoleControl(registration, 'D-REG-01', {
				status,
				checked_by: 'reg',
				checked_at: '2026-09-25T10:00:00.000Z'
			});
			if (status === 'Fail') answered.fail_count = 1;
			else answered.pending_count = 1;
			answered.pass_count = 4;
			const control = controlsOf(answered)[0];
			if (notes === undefined) delete control.notes;
			else control.notes = notes;
			if (accepted) expect(() => validate(answered, registration, REGISTRATION)).not.toThrow();
			else expectForbidden(() => validate(answered, registration, REGISTRATION), /./);
		}

		expectForbidden(
			() => validate({ _id: registration._id, _rev: '2-x', _deleted: true }, registration, MANAGER),
			/cannot be deleted/
		);
		expectForbidden(
			() => validate({ _id: registration._id, _rev: '2-x', _deleted: true }, registration, admin),
			/cannot be deleted/
		);

		const cleared = makeRoleAssessment('REG', '2026-09-25', 'reg');
		for (const control of controlsOf(cleared)) {
			control.status = null;
			control.notes = '';
			control.observations = '';
			control.checked_by = 'reg';
		}
		cleared.status = 'InProgress';
		cleared.pass_count = 0;
		cleared.unanswered_count = 5;
		expect(() => validate(cleared, registration, REGISTRATION)).not.toThrow();
	});

	it('allows managers to create/delete immutable simulations and rejects staff or updates', () => {
		const simulation = {
			...envelope,
			schema_v: 1,
			_id: 'simulation:01K1ABCDEFGHJKMNPQRSTVWXYZ',
			type: 'simulation',
			created_by: 'sm',
			result: simulationResult()
		};
		expect(() =>
			compile()(simulation, null, {
				name: 'sm',
				roles: ['shelter:SH001', 'shelter_manager']
			})
		).not.toThrow();
		expectForbidden(
			() => compile()(simulation, null, REGISTRATION),
			/Only shelter managers or system admins/
		);
		expectForbidden(
			() =>
				compile()(simulation, simulation, {
					name: 'sm',
					roles: ['shelter:SH001', 'shelter_manager']
				}),
			/Saved simulations are immutable/
		);
		expect(() =>
			compile()({ _id: simulation._id, _rev: '1-simulation', _deleted: true }, simulation, {
				name: 'sm',
				roles: ['shelter:SH001', 'shelter_manager']
			})
		).not.toThrow();
		expectForbidden(
			() =>
				compile()(
					{ _id: simulation._id, _rev: '1-simulation', _deleted: true },
					simulation,
					REGISTRATION
				),
			/Only shelter managers or system admins can delete simulations/
		);
	});

	it('rejects forged, malformed, or cross-shelter simulation evidence', () => {
		const valid = {
			...envelope,
			_id: 'simulation:01K1ABCDEFGHJKMNPQRSTVWXYZ',
			type: 'simulation',
			schema_v: 1,
			created_by: 'sm',
			result: simulationResult()
		};
		const ctx = { name: 'sm', roles: ['shelter:SH001', 'shelter_manager'] };
		expectForbidden(
			() => compile()({ ...valid, created_by: 'forged' }, null, ctx),
			/authenticated user/
		);
		expectForbidden(() => compile()({ ...valid, result: {} }, null, ctx), /shape is incomplete/);
		expectForbidden(
			() => compile()({ ...valid, result: simulationResult('SH002') }, null, ctx),
			/snapshot shelter/
		);
		expectForbidden(
			() => compile()({ ...valid, _id: 'simulation:not-a-ulid' }, null, ctx),
			/simulation id/
		);
		const badOrder = structuredClone(simulationResult());
		badOrder.comparison[0].key = SOP_RATIO_KEYS[1];
		expectForbidden(() => compile()({ ...valid, result: badOrder }, null, ctx), /resource order/);
		const badOccupancy = structuredClone(simulationResult());
		badOccupancy.scenario.occupancy = 1999;
		expectForbidden(
			() => compile()({ ...valid, result: badOccupancy }, null, ctx),
			/occupancy evidence/
		);
		for (const field of ['as_of', 'formula_v', 'profile', 'stock_snapshot'] as const) {
			const incomplete = structuredClone(simulationResult());
			delete (incomplete.snapshot as Record<string, unknown>)[field];
			expectForbidden(
				() => compile()({ ...valid, result: incomplete }, null, ctx),
				/shape is incomplete/
			);
		}
		const badKind = structuredClone(simulationResult());
		badKind.snapshot.resource_inputs[0].kind = 'divide';
		expectForbidden(() => compile()({ ...valid, result: badKind }, null, ctx), /resource order/);
		const missingResultEvidence = structuredClone(simulationResult());
		delete (missingResultEvidence.comparison[0] as Record<string, unknown>).scenario_data_status;
		expectForbidden(
			() => compile()({ ...valid, result: missingResultEvidence }, null, ctx),
			/resource order/
		);
		const extraNestedField = structuredClone(simulationResult());
		(extraNestedField.snapshot as Record<string, unknown>).unexpected = true;
		expectForbidden(
			() => compile()({ ...valid, result: extraNestedField }, null, ctx),
			/shape is incomplete/
		);
	});

	// CR-138: purchase withdrawn — must not remain on the shelter allowlist.
	it('excludes purchase from the allowed doc type whitelist', () => {
		expect(buildValidateDocUpdate('SH001')).not.toContain("'purchase'");
	});

	// People registration writes household/medical/screening/movement/image after
	// createEvacuee — without these, session staff see a failed toast while an
	// orphan pre_registered evacuee remains in the DB.
	it('includes people-plane doc types in the allowed whitelist', () => {
		const validateFn = buildValidateDocUpdate('SH001');
		for (const type of ['household', 'medical', 'screening', 'movement', 'image'] as const) {
			expect(validateFn).toContain(`'${type}'`);
		}
	});

	it('includes sop and food sphere doc types in the allowed whitelist', () => {
		const validateFn = buildValidateDocUpdate('SH001');
		for (const type of [
			'requirement_group',
			'food_sphere_standard',
			'replenishment_policy',
			'sop_override'
		] as const) {
			expect(validateFn).toContain(`'${type}'`);
		}
	});

	// CR-071 / T-72: the people importer writes its batch log to the shelter db
	// (its results[] carry evacuee names). Without the whitelist entry the whole
	// import succeeds but the history write 403s.
	it('accepts a people_import_log write from registration staff', () => {
		expect(() =>
			compile()(
				{
					_id: 'people_import_log:01J',
					type: 'people_import_log',
					...envelope,
					schema_v: 1,
					source: 'people',
					filename: 'households.xlsx',
					imported_by: 'reg',
					total_rows: 3,
					success_count: 3,
					skipped_count: 0,
					error_count: 0,
					created_people: 7,
					skipped_people: 0,
					results: [],
					started_at: '2026-08-22T00:00:00.000Z',
					finished_at: '2026-08-22T00:00:01.000Z'
				},
				null,
				REGISTRATION
			)
		).not.toThrow();
	});

	it('rejects update of an existing people_import_log (append-only)', () => {
		const log = {
			...envelope,
			schema_v: 1,
			_id: 'people_import_log:01J',
			type: 'people_import_log',
			source: 'people',
			filename: 'households.xlsx',
			imported_by: 'reg'
		};
		expectForbidden(
			() => compile()({ ...log, success_count: 9 }, log, REGISTRATION),
			/Cannot update append-only people_import_log/
		);
	});

	it('rejects delete of an existing people_import_log (append-only)', () => {
		const log = {
			...envelope,
			schema_v: 1,
			_id: 'people_import_log:01J',
			type: 'people_import_log',
			source: 'people',
			filename: 'households.xlsx',
			imported_by: 'reg'
		};
		expectForbidden(
			() => compile()({ _id: log._id, _rev: '1-a', _deleted: true }, log, REGISTRATION),
			/Cannot delete append-only people_import_log/
		);
	});

	const stationLog = {
		...envelope,
		schema_v: 1,
		_id: 'station_log:01J',
		type: 'station_log',
		evacuee_id: 'evacuee:01J',
		station: 1,
		action: 'start',
		channel: 'staff',
		occurred_at: '2026-10-25T03:00:00.000Z'
	};

	it('accepts a station_log create from registration staff (CR-192)', () => {
		expect(() => compile()(stationLog, null, REGISTRATION)).not.toThrow();
	});

	it('rejects update of an existing station_log (append-only)', () => {
		expectForbidden(
			() => compile()({ ...stationLog, action: 'complete' }, stationLog, REGISTRATION),
			/Cannot update append-only station_log/
		);
	});

	it('rejects delete of an existing station_log (append-only)', () => {
		expectForbidden(
			() =>
				compile()({ _id: stationLog._id, _rev: '1-a', _deleted: true }, stationLog, REGISTRATION),
			/Cannot delete append-only station_log/
		);
	});

	it('does not validate the station_log channel server-side (FR-STL-15, #850)', () => {
		expect(() =>
			compile()({ ...stationLog, channel: 'kiosk', device_id: 'forged' }, null, REGISTRATION)
		).not.toThrow();
	});

	describe('evacuee_qr (CR-233 FR-EQR-38/39)', () => {
		const COUCH_ADMIN: UserCtx = { name: 'server', roles: ['_admin'] };
		const entry = (printed_at: string, hash: string, over: Doc = {}): Doc => ({
			printed_at,
			hash,
			printed_by: 'staff01',
			source: 'profile',
			...over
		});
		const qrDoc = (prints: Doc[]): Doc => ({
			...envelope,
			schema_v: 2,
			_id: 'evacuee_qr:01JC8ZQ4V6M2N5R7T9XBDEFGH0',
			type: 'evacuee_qr',
			evacuee_id: 'evacuee:01JC8ZQ4V6M2N5R7T9XBDEFGH0',
			prints
		});
		const e1 = entry('2026-11-06T08:00:00.000Z', '289170');
		const e2 = entry('2026-11-06T09:00:00.000Z', '2d23a3', { source: 'family_batch' });
		const one = qrDoc([e1]);
		const two = qrDoc([e1, e2]);

		it('is in the allowed whitelist (generated source)', () => {
			expect(buildValidateDocUpdate('SH001')).toContain("'station_log', 'evacuee_qr'");
		});

		it('accepts a create and an append from the server admin credential', () => {
			expect(() => compile()(one, null, COUCH_ADMIN)).not.toThrow();
			expect(() => compile()(two, one, COUCH_ADMIN)).not.toThrow();
		});

		it.each([
			['registration staff', REGISTRATION],
			['system_admin (app role, not CouchDB _admin)', ADMIN]
		])('rejects writes from a user session: %s', (_n, ctx) => {
			expectForbidden(() => compile()(one, null, ctx), /server only/);
			expectForbidden(() => compile()(two, one, ctx), /server only/);
		});

		it('rejects DELETE even from the server credential', () => {
			expectForbidden(
				() => compile()({ _id: one._id, _rev: '1-a', _deleted: true }, one, COUCH_ADMIN),
				/Cannot delete evacuee_qr/
			);
		});

		it('rejects editing, dropping or reordering existing entries', () => {
			const run = (next: Doc) => () => compile()(next, two, COUCH_ADMIN);
			expectForbidden(run(qrDoc([{ ...e1, printed_by: 'x' }, e2])), /append-only/);
			expectForbidden(run(qrDoc([e1])), /append-only/);
			expectForbidden(run(qrDoc([e2, e1])), /strictly increasing|append-only/);
		});

		it('requires strictly increasing printed_at', () => {
			expectForbidden(
				() => compile()(qrDoc([e1, entry(e1.printed_at as string, 'aaaaaa')]), one, COUCH_ADMIN),
				/strictly increasing/
			);
		});

		it('requires hash ^[0-9a-f]{6}$ and unique within prints', () => {
			for (const bad of ['ABCDEF', 'abc', 'abcdeg', 'abcdef0']) {
				expectForbidden(
					() => compile()(qrDoc([entry('2026-11-06T08:00:00.000Z', bad)]), null, COUCH_ADMIN),
					/hash must match/
				);
			}
			expectForbidden(
				() => compile()(qrDoc([e1, entry('2026-11-06T09:00:00.000Z', '289170')]), one, COUCH_ADMIN),
				/unique/
			);
		});

		it('accepts schema_v 1 (pre-marker docs) and 2, rejects other versions', () => {
			expect(() => compile()({ ...one, schema_v: 1 }, null, COUCH_ADMIN)).not.toThrow();
			expect(() => compile()({ ...one, schema_v: 2 }, null, COUCH_ADMIN)).not.toThrow();
			expectForbidden(
				() => compile()({ ...one, schema_v: 3 }, null, COUCH_ADMIN),
				/Unsupported evacuee_qr schema version/
			);
		});

		it('accepts marker red, yellow, null or absent on an entry (#1301)', () => {
			for (const marker of ['red', 'yellow', null]) {
				expect(() =>
					compile()(
						qrDoc([entry(e1.printed_at as string, '289170', { marker })]),
						null,
						COUCH_ADMIN
					)
				).not.toThrow();
			}
		});

		it('rejects a marker outside red/yellow/null (#1301)', () => {
			for (const marker of ['green', 'RED', '', 1]) {
				expectForbidden(
					() =>
						compile()(
							qrDoc([entry(e1.printed_at as string, '289170', { marker })]),
							null,
							COUCH_ADMIN
						),
					/marker must be/
				);
			}
		});

		it('keeps an existing entry marker append-only (#1301)', () => {
			const red = qrDoc([entry(e1.printed_at as string, '289170', { marker: 'red' })]);
			const next = (marker: unknown) =>
				qrDoc([entry(e1.printed_at as string, '289170', { marker }), e2]);
			expect(() => compile()(next('red'), red, COUCH_ADMIN)).not.toThrow();
			expectForbidden(() => compile()(next('yellow'), red, COUCH_ADMIN), /append-only/);
			expectForbidden(() => compile()(next(null), red, COUCH_ADMIN), /append-only/);
		});

		it('requires a source from the enum', () => {
			expectForbidden(
				() =>
					compile()(
						qrDoc([entry('2026-11-06T08:00:00.000Z', '289170', { source: 'qr' })]),
						null,
						COUCH_ADMIN
					),
				/source is not allowed/
			);
		});

		it('reserves the evacuee_qr: _id prefix for evacuee_qr documents', () => {
			const squatter = {
				...envelope,
				_id: 'evacuee_qr:01JC8ZQ4V6M2N5R7T9XBDEFGH0',
				type: 'evacuee'
			};
			expectForbidden(() => compile()(squatter, null, REGISTRATION), /prefix is reserved/);
			expectForbidden(() => compile()(squatter, null, COUCH_ADMIN), /prefix is reserved/);
			// Deleting a squatter stays possible for an admin.
			expect(() =>
				compile()({ _id: squatter._id, _deleted: true }, squatter, COUCH_ADMIN)
			).not.toThrow();
		});

		it('requires _id prefix, matching evacuee_id and this shelter', () => {
			expectForbidden(
				() => compile()({ ...one, _id: 'evacuee:01JC8ZQ4V6M2N5R7T9XBDEFGH0' }, null, COUCH_ADMIN),
				/_id must start with evacuee_qr:/
			);
			expectForbidden(
				() =>
					compile()(
						{ ...one, evacuee_id: 'evacuee:01JC8ZQ4V6M2N5R7T9XBDEFGH1' },
						null,
						COUCH_ADMIN
					),
				/must match _id/
			);
			expectForbidden(() => compile('SH002')(one, null, COUCH_ADMIN), /shelter_code must be SH002/);
		});
	});

	describe('repl:<CODE> edge replication role (#1298 FR-6)', () => {
		const REPL_SAME: UserCtx = { name: 'repl_sh001_ab12cd34', roles: ['repl:SH001'] };
		const REPL_OTHER: UserCtx = { name: 'repl_sh002_ab12cd34', roles: ['repl:SH002'] };
		const qrDoc = (): Doc => ({
			...envelope,
			schema_v: 1,
			_id: 'evacuee_qr:01JC8ZQ4V6M2N5R7T9XBDEFGH0',
			type: 'evacuee_qr',
			evacuee_id: 'evacuee:01JC8ZQ4V6M2N5R7T9XBDEFGH0',
			prints: [
				{
					printed_at: '2026-11-06T08:00:00.000Z',
					hash: '289170',
					printed_by: 'staff01',
					source: 'profile'
				}
			]
		});
		const simulation = (): Doc => ({
			...envelope,
			_id: 'simulation:01K1ABCDEFGHJKMNPQRSTVWXYZ',
			type: 'simulation',
			schema_v: 1,
			created_by: 'sm',
			result: simulationResult()
		});

		it('lets repl:<same code> write evacuee_qr like _admin', () => {
			expect(() => compile()(qrDoc(), null, REPL_SAME)).not.toThrow();
		});

		it('lets repl:<same code> push a doc whose created_by is not the pusher', () => {
			expect(() => compile()(simulation(), null, REPL_SAME)).not.toThrow();
			expectForbidden(
				() => compile()(simulation(), null, REPL_OTHER),
				/shelter managers or system admins/
			);
		});

		it('rejects repl:<other code> and a user with no repl role', () => {
			expectForbidden(() => compile()(qrDoc(), null, REPL_OTHER), /server only/);
			expectForbidden(() => compile('SH002')(qrDoc(), null, REPL_SAME), /server only/);
			expectForbidden(
				() => compile()(qrDoc(), null, { name: 'x', roles: ['shelter:SH001'] }),
				/server only/
			);
		});

		it('keeps the pre-bypass rules: evacuee_qr never deleted, role assessments never deleted', () => {
			expectForbidden(
				() => compile()({ _id: qrDoc()._id, _rev: '1-a', _deleted: true }, qrDoc(), REPL_SAME),
				/Cannot delete evacuee_qr/
			);
			const assessment = makeRoleAssessment('REG', '2026-09-30', 'reg');
			expectForbidden(
				() => compile()({ ...assessment, _deleted: true }, assessment, REPL_SAME),
				/cannot be deleted/
			);
		});
	});

	it('accepts household create from registration staff', () => {
		expect(() =>
			compile()(
				{
					_id: 'household:01J',
					type: 'household',
					...envelope,
					schema_v: 4,
					label: 'ครอบครัวทดสอบ',
					status: 'pre_registered'
				},
				null,
				REGISTRATION
			)
		).not.toThrow();
	});

	it('rejects update of an existing movement (append-only)', () => {
		const movement = {
			...envelope,
			schema_v: 1,
			_id: 'movement:01J',
			type: 'movement',
			evacuee_id: 'evacuee:01J',
			action: 'check_in'
		};
		expectForbidden(
			() => compile()({ ...movement, zone: 'A' }, movement, REGISTRATION),
			/Cannot update append-only movement/
		);
	});

	describe('recipe role gate (CR-217)', () => {
		const recipe = (over: Doc = {}): Doc => ({
			...envelope,
			schema_v: 4,
			_id: 'recipe:01J',
			type: 'recipe',
			label: 'ข้าวผัด',
			ingredients: [{ item_master_id: 'item_master:rice', quantity: '2', uom: 'kg' }],
			standard_portions: '10',
			standard_duration_hours: '1',
			...over
		});
		const deletion = { _id: 'recipe:01J', _rev: '1-a', _deleted: true };
		const SUPPLY: UserCtx = { name: 'sc', roles: ['shelter:SH001', 'SH001:supply_coordinator'] };
		const OTHER_KITCHEN: UserCtx = { name: 'kt2', roles: ['shelter:SH002', 'SH002:kitchen_staff'] };

		it.each([
			['kitchen staff', KITCHEN],
			['warehouse staff', WAREHOUSE],
			['a supply coordinator', SUPPLY],
			['a shelter manager', MANAGER],
			['a system admin', ADMIN]
		])('lets %s create, update and delete a recipe', (_, user) => {
			expect(() => compile()(recipe(), null, user)).not.toThrow();
			expect(() => compile()(recipe({ label: 'ข้าวผัดไก่' }), recipe(), user)).not.toThrow();
			expect(() => compile()(deletion, recipe(), user)).not.toThrow();
		});

		it.each([
			['registration staff', REGISTRATION],
			['distribution staff', DISTRIBUTION],
			['kitchen staff of another shelter', OTHER_KITCHEN]
		])('rejects %s creating, updating or deleting a recipe', (_, user) => {
			expectForbidden(() => compile()(recipe(), null, user), /can write recipe/);
			expectForbidden(
				() => compile()(recipe({ label: 'ข้าวผัดไก่' }), recipe(), user),
				/can write recipe/
			);
			expectForbidden(() => compile()(deletion, recipe(), user), /can write recipe/);
		});
	});

	describe('stock parameter role gate (CR-235)', () => {
		const TYPES = ['replenishment_policy', 'requirement_group', 'food_sphere_standard'] as const;
		const param = (type: string, over: Doc = {}): Doc => ({
			...envelope,
			schema_v: 1,
			_id: `${type}:X`,
			type,
			source: 'SHELTER_OVERRIDE',
			...over
		});
		const tombstone = (type: string): Doc => ({ _id: `${type}:X`, _rev: '1-a', _deleted: true });
		const SUPPLY: UserCtx = { name: 'sc', roles: ['shelter:SH001', 'SH001:supply_coordinator'] };
		const VOLUNTEER: UserCtx = { name: 'vol', roles: ['shelter:SH001', 'SH001:volunteer'] };
		const DONATION: UserCtx = { name: 'don', roles: ['shelter:SH001', 'SH001:donation_staff'] };
		const OTHER_WAREHOUSE: UserCtx = {
			name: 'ws2',
			roles: ['shelter:SH002', 'SH002:warehouse_staff']
		};
		const COUCH_ADMIN: UserCtx = { name: 'a', roles: ['_admin'] };

		describe.each(TYPES)('%s', (type) => {
			it.each([
				['warehouse staff', WAREHOUSE],
				['a shelter manager', MANAGER],
				['a system admin', ADMIN]
			])('lets %s create, update, deactivate and delete', (_, user) => {
				expect(() => compile()(param(type), null, user)).not.toThrow();
				expect(() =>
					compile()(param(type, { status: 'inactive' }), param(type), user)
				).not.toThrow();
				expect(() => compile()(tombstone(type), param(type), user)).not.toThrow();
			});

			it.each([
				['a supply coordinator', SUPPLY],
				['kitchen staff', KITCHEN],
				['a volunteer', VOLUNTEER],
				['registration staff', REGISTRATION],
				['donation staff', DONATION],
				['warehouse staff of another shelter', OTHER_WAREHOUSE]
			])('rejects %s on write and on delete', (_, user) => {
				expectForbidden(() => compile()(param(type), null, user), /can write replenishment_policy/);
				expectForbidden(
					() => compile()(param(type, { status: 'inactive' }), param(type), user),
					/can write replenishment_policy/
				);
				expectForbidden(
					() => compile()(tombstone(type), param(type), user),
					/can write replenishment_policy/
				);
			});

			it('lets the couch admin bypass the gate (write and delete)', () => {
				expect(() => compile()(param(type), null, COUCH_ADMIN)).not.toThrow();
				expect(() => compile()(tombstone(type), param(type), COUCH_ADMIN)).not.toThrow();
			});
		});

		it('does not rewrite a stock parameter into another type to dodge the gate', () => {
			expectForbidden(
				() => compile()(param('item_category'), param('requirement_group'), KITCHEN),
				/Cannot change type/
			);
		});

		describe('sop_override', () => {
			const sop = (over: Doc = {}): Doc => param('sop_override', { ratios, version: 1, ...over });

			it.each([
				['a shelter manager', MANAGER],
				['a system admin', ADMIN]
			])('lets %s create, update and delete', (_, user) => {
				expect(() => compile()(sop(), null, user)).not.toThrow();
				expect(() => compile()(sop({ version: 2 }), sop(), user)).not.toThrow();
				expect(() => compile()(tombstone('sop_override'), sop(), user)).not.toThrow();
			});

			it.each([
				['warehouse staff', WAREHOUSE],
				['a supply coordinator', SUPPLY],
				['kitchen staff', KITCHEN],
				['warehouse staff of another shelter', OTHER_WAREHOUSE]
			])('rejects %s on write and on delete', (_, user) => {
				expectForbidden(() => compile()(sop(), null, user), /can write sop_override/);
				expectForbidden(
					() => compile()(sop({ version: 2 }), sop(), user),
					/can write sop_override/
				);
				expectForbidden(
					() => compile()(tombstone('sop_override'), sop(), user),
					/can write sop_override/
				);
			});

			it('lets the couch admin bypass the gate (seed / provisioning, AC-6)', () => {
				expect(() => compile()(sop(), null, COUCH_ADMIN)).not.toThrow();
				expect(() => compile()(tombstone('sop_override'), sop(), COUCH_ADMIN)).not.toThrow();
			});
		});
	});

	it('accepts a new stock_ledger entry from warehouse staff', () => {
		expect(() => compile()(ledger(), null, WAREHOUSE)).not.toThrow();
	});

	it('rejects a doc whose shelter_code belongs to another shelter', () => {
		expectForbidden(
			() => compile()(ledger({ shelter_code: 'SH002' }), null, WAREHOUSE),
			/shelter_code must be SH001/
		);
	});

	describe('append-only (schema.md §6.2)', () => {
		it('rejects updating an existing stock_ledger', () => {
			expectForbidden(
				() => compile()(ledger({ qty: '99' }), ledger(), WAREHOUSE),
				/Cannot update append-only stock_ledger/
			);
		});

		it('rejects deleting an existing stock_ledger', () => {
			expectForbidden(
				() => compile()({ _id: 'stock_ledger:01J', _deleted: true }, ledger(), WAREHOUSE),
				/Cannot delete append-only stock_ledger/
			);
		});

		it('rejects updating an existing audit entry', () => {
			const audit = { ...envelope, schema_v: 1, _id: 'audit:01J', type: 'audit' };
			expectForbidden(
				() => compile()({ ...audit, reason: 'edited' }, audit, WAREHOUSE),
				/Cannot update append-only audit/
			);
		});
	});

	describe('audit entries name their real author (#1693)', () => {
		const audit = (over: Doc = {}): Doc => ({
			...envelope,
			schema_v: 2,
			_id: 'audit:01J',
			type: 'audit',
			created_by: WAREHOUSE.name,
			action: 'update',
			target_type: 'evacuee',
			target_id: 'evacuee:01J',
			occurred_at: envelope.created_at,
			event: 'evacuee.updated',
			changes: [{ field: 'phone', from: '1', to: '2' }],
			source: 'browser',
			...over
		});

		it('accepts a v2 entry and a v1 entry written by the session user', () => {
			expect(() => compile()(audit(), null, WAREHOUSE)).not.toThrow();
			expect(() =>
				compile()(
					audit({
						schema_v: 1,
						action: 'export',
						reason: 'x',
						event: undefined,
						changes: undefined,
						source: undefined
					}),
					null,
					WAREHOUSE
				)
			).not.toThrow();
		});

		it('rejects an entry that names someone else, system_admin included', () => {
			const SA: UserCtx = { name: 'sa', roles: ['system_admin'] };
			for (const user of [WAREHOUSE, SA]) {
				expectForbidden(
					() => compile()(audit({ created_by: 'someone.else' }), null, user),
					/audit created_by must match the authenticated user/
				);
			}
		});

		it('rejects source bff from a non-admin and accepts it from the BFF credential', () => {
			expectForbidden(
				() => compile()(audit({ source: 'bff' }), null, WAREHOUSE),
				/audit source bff is written by the server only/
			);
			expect(() =>
				compile()(audit({ source: 'bff', created_by: 'sm' }), null, {
					name: 'admin',
					roles: ['_admin']
				})
			).not.toThrow();
		});

		it('rejects deleting an entry', () => {
			expectForbidden(
				() => compile()({ _id: 'audit:01J', _deleted: true }, audit(), WAREHOUSE),
				/Cannot delete append-only audit/
			);
		});

		it.each([
			[{ schema_v: 3 }, /schema_v/],
			[{ _id: 'other:1' }, /_id/],
			[{ target_id: '' }, /target_id/],
			[{ occurred_at: undefined }, /occurred_at/],
			[{ source: 'worker_diff' }, /source/],
			[{ changes: 'x' }, /changes/],
			[{ changes: [{ from: 1 }] }, /changes/],
			[{ event: 1 }, /event/],
			[{ actor_kind: 1 }, /actor_kind/],
			[{ changes_unknown: 'yes' }, /changes_unknown/]
		])('rejects a malformed entry %j', (over, message) => {
			expectForbidden(() => compile()(audit(over as Doc), null, WAREHOUSE), message);
		});

		it.each([
			['a system author', { actor_kind: 'system' }, /actor_kind/],
			['a time that is not ISO UTC', { occurred_at: '9999' }, /occurred_at/],
			[
				'a time days ahead',
				{ occurred_at: new Date(Date.now() + 3 * 86_400_000).toISOString() },
				/future/
			]
		])('rejects %s from a browser', (_name, over, message) => {
			expectForbidden(() => compile()(audit(over as Doc), null, WAREHOUSE), message);
		});

		it('accepts a browser entry that says it is by a user', () => {
			expect(() => compile()(audit({ actor_kind: 'user' }), null, WAREHOUSE)).not.toThrow();
		});
	});

	describe('donation status is forward-only (schema.md §2.3)', () => {
		it('allows declared → received', () => {
			expect(() =>
				compile()(donation({ status: 'received' }), donation(), WAREHOUSE)
			).not.toThrow();
		});

		it('rejects received → declared', () => {
			expectForbidden(
				() =>
					compile()(donation({ status: 'declared' }), donation({ status: 'received' }), WAREHOUSE),
				/Cannot revert donation status back to declared/
			);
		});
	});

	describe('evacuee consent (PDPA consent block FR-34)', () => {
		const COUCH_ADMIN: UserCtx = { name: 'kiosk', roles: ['_admin'] };
		const consent = {
			mode: 'full',
			health: true,
			ref: 'CS-7K3QZ9MD',
			given_at: '2026-10-25T03:00:00.000Z',
			given_by: 'household_member',
			giver_evacuee_id: 'evacuee:01HEAD',
			recorded_verbally_by: 'staff01',
			channel: 'staff',
			notice_version: '2026-10-25'
		};
		const withConsent = (over: Doc = {}, searchExcluded = false): Doc =>
			evacuee({
				privacy: { search_excluded: searchExcluded },
				consent: { ...consent, ...over }
			});

		it('accepts an evacuee without consent', () => {
			expect(() => compile()(evacuee(), null, COUCH_ADMIN)).not.toThrow();
		});

		it('accepts a valid consent from staff and from a couch admin', () => {
			expect(() => compile()(withConsent(), evacuee(), REGISTRATION)).not.toThrow();
			expect(() => compile()(withConsent(), null, COUCH_ADMIN)).not.toThrow();
		});

		it('checks consent before the couch admin bypass', () => {
			expectForbidden(
				() => compile()(withConsent({ mode: 'partial' }), null, COUCH_ADMIN),
				/consent mode is invalid/
			);
		});

		it('rejects a consent missing a required key', () => {
			const doc = withConsent();
			delete (doc.consent as Doc).notice_version;
			expectForbidden(() => compile()(doc, null, COUCH_ADMIN), /consent missing notice_version/);
		});

		it('rejects basic mode with health consent', () => {
			expectForbidden(
				() => compile()(withConsent({ mode: 'basic', health: true }, true), null, COUCH_ADMIN),
				/basic mode cannot have health consent/
			);
		});

		it('requires basic mode to be excluded from search (FR-31)', () => {
			expectForbidden(
				() => compile()(withConsent({ mode: 'basic', health: false }), null, COUCH_ADMIN),
				/basic mode requires privacy.search_excluded/
			);
			expect(() =>
				compile()(withConsent({ mode: 'basic', health: false }, true), null, COUCH_ADMIN)
			).not.toThrow();
		});

		it('rejects a giver id on a self consent', () => {
			expectForbidden(
				() => compile()(withConsent({ given_by: 'self' }), null, COUCH_ADMIN),
				/giver_evacuee_id must be null for self/
			);
		});

		it('rejects a malformed ref', () => {
			expectForbidden(
				() => compile()(withConsent({ ref: 'CS-123456' }), null, COUCH_ADMIN),
				/consent ref is invalid/
			);
		});

		it('accepts a full-mode public pre-register evacuee from the roleless public writer', () => {
			const [plan] = planPublicConsent({
				consent: {
					mode: 'full',
					health: true,
					search_visible: true,
					guardian_for: [],
					verbal: false,
					ref: 'CS-7K3QZ9MD',
					given_at: '2026-10-25T03:00:00.000Z',
					notice_version: '2026-10-25'
				},
				consent_member_keys: ['m0']
			});
			const doc = createEvacuee(
				{
					first_name: 'สมชาย',
					last_name: 'ใจดี',
					gender: 'male',
					phone: null,
					household_id: 'household:01HH',
					status: 'pre_registered',
					registered_via: 'web'
				},
				{ shelterCode: 'SH001', createdBy: 'public' },
				bindConsent(plan, 'evacuee:01HEAD')
			);
			const PUBLIC_WRITER: UserCtx = { name: 'public_writer', roles: [] };
			expect(() => compile()(doc as unknown as Doc, null, PUBLIC_WRITER)).not.toThrow();
		});
	});

	describe('evacuee zone_change eligibility (CR-106 FR-16 / ZONE_CHANGE_ELIGIBLE_STATUSES)', () => {
		it('allows a same-status rezone from active', () => {
			expect(() =>
				compile()(
					evacuee({}, { status: 'active', zone: 'B2' }),
					evacuee({}, { status: 'active', zone: 'A1' }),
					REGISTRATION
				)
			).not.toThrow();
		});

		it('allows a same-status rezone from room_confirmed', () => {
			expect(() =>
				compile()(
					evacuee({}, { status: 'room_confirmed', zone: 'B2' }),
					evacuee({}, { status: 'room_confirmed', zone: 'A1' }),
					REGISTRATION
				)
			).not.toThrow();
		});

		it.each(['checked_out', 'arriving', 'pre_registered', 'temporary_leave'])(
			'rejects a same-status rezone attempted from %s',
			(status) => {
				expectForbidden(
					() =>
						compile()(
							evacuee({}, { status, zone: 'B2' }),
							evacuee({}, { status, zone: 'A1' }),
							REGISTRATION
						),
					/zone_change requires current_stay.status active or room_confirmed/
				);
			}
		);

		it('does not trigger the zone_change rule when status also changes (e.g. check_in)', () => {
			expect(() =>
				compile()(
					evacuee({}, { status: 'active', zone: 'A1' }),
					evacuee({}, { status: 'arriving', zone: null }),
					REGISTRATION
				)
			).not.toThrow();
		});

		it('ignores docs with no zone change at all', () => {
			expect(() =>
				compile()(
					evacuee(
						{ updated_at: '2026-07-23T00:00:00.000Z' },
						{ status: 'checked_out', zone: 'A1' }
					),
					evacuee({}, { status: 'checked_out', zone: 'A1' }),
					REGISTRATION
				)
			).not.toThrow();
		});
	});

	describe('evacuee status override (CR-262)', () => {
		const revertMovement = (over: Doc = {}): Doc => ({
			...envelope,
			schema_v: 1,
			_id: 'movement:01R',
			type: 'movement',
			evacuee_id: 'evacuee:01J',
			action: 'revert_status',
			zone: 'A1',
			reason: 'เช็คอินผิดคน',
			from_status: 'room_confirmed',
			to_status: 'active',
			occurred_at: '2026-11-18T03:00:00.000Z',
			...over
		});
		const OTHER_SHELTER_MANAGER: UserCtx = {
			name: 'sm2',
			roles: ['shelter:SH002', 'shelter_manager']
		};
		const SCOPED_MANAGER: UserCtx = {
			name: 'sm3',
			roles: ['shelter:SH001', 'SH001:shelter_manager']
		};

		describe('revert_status movement', () => {
			it('rejects registration_staff', () => {
				expectForbidden(
					() => compile()(revertMovement(), null, REGISTRATION),
					/revert_status requires shelter_manager or system_admin/
				);
			});

			it('rejects a shelter_manager of another shelter', () => {
				expectForbidden(
					() => compile()(revertMovement(), null, OTHER_SHELTER_MANAGER),
					/revert_status requires shelter_manager/
				);
			});

			it.each([
				['shelter manager (bare role)', MANAGER],
				['shelter manager (compound role)', SCOPED_MANAGER],
				['system admin', ADMIN]
			])('allows a %s', (_label, user) => {
				expect(() => compile()(revertMovement(), null, user)).not.toThrow();
			});

			it.each([
				['missing', undefined],
				['empty', ''],
				['whitespace', '   ']
			])('rejects a %s reason', (_label, reason) => {
				expectForbidden(
					() => compile()(revertMovement({ reason }), null, MANAGER),
					/revert_status requires a non-empty reason/
				);
			});

			it.each([
				'pre_registered',
				'kiosk_registered',
				'arriving',
				'active',
				'room_confirmed',
				'temporary_leave',
				'transferred',
				'checked_out',
				'deceased',
				'cancelled'
			])('allows to_status %s (manual override, any status)', (to_status) => {
				expect(() =>
					compile()(
						revertMovement({
							from_status: to_status === 'cancelled' ? 'active' : 'cancelled',
							to_status
						}),
						null,
						MANAGER
					)
				).not.toThrow();
			});

			it.each([
				['missing', undefined],
				['null', null],
				['empty', ''],
				['whitespace', '   ']
			])('rejects an in-shelter to_status with a %s zone', (_label, zone) => {
				for (const to_status of ['active', 'room_confirmed']) {
					expectForbidden(
						() =>
							compile()(
								revertMovement({ from_status: 'checked_out', to_status, zone }),
								null,
								MANAGER
							),
						/requires a zone/
					);
				}
			});

			it('does not need a zone for a target outside the shelter', () => {
				expect(() =>
					compile()(revertMovement({ to_status: 'arriving', zone: null }), null, MANAGER)
				).not.toThrow();
			});

			it('rejects from_status equal to to_status', () => {
				expectForbidden(
					() =>
						compile()(
							revertMovement({ from_status: 'arriving', to_status: 'arriving', zone: null }),
							null,
							MANAGER
						),
					/from_status and to_status must differ/
				);
			});

			it('allows an override from a terminal status (deceased -> active) by a system admin', () => {
				expect(() =>
					compile()(revertMovement({ from_status: 'deceased', to_status: 'active' }), null, ADMIN)
				).not.toThrow();
			});

			it.each(['archived', 'unknown', '', undefined, null])(
				'rejects to_status %s (not a stay status)',
				(to_status) => {
					expectForbidden(
						() => compile()(revertMovement({ to_status }), null, MANAGER),
						/to_status must be a valid stay status/
					);
				}
			);

			it('still lets registration_staff write other movements', () => {
				expect(() =>
					compile()(
						revertMovement({
							action: 'check_in',
							zone: 'A1',
							reason: undefined,
							to_status: undefined
						}),
						null,
						REGISTRATION
					)
				).not.toThrow();
			});
		});

		describe('direct evacuee current_stay.status regression', () => {
			it.each([
				['room_confirmed', 'active'],
				['room_confirmed', 'arriving'],
				['room_confirmed', 'pre_registered'],
				['active', 'arriving'],
				['active', 'pre_registered'],
				['active', 'kiosk_registered'],
				['room_confirmed', 'kiosk_registered']
			])('rejects %s -> %s by registration_staff', (from, to) => {
				expectForbidden(
					() =>
						compile()(
							evacuee({}, { status: to, zone: null }),
							evacuee({}, { status: from, zone: 'A1' }),
							REGISTRATION
						),
					/Reverting current_stay.status requires shelter_manager or system_admin/
				);
			});

			it.each([
				['shelter manager', MANAGER],
				['system admin', ADMIN]
			])('allows room_confirmed -> arriving by a %s', (_label, user) => {
				expect(() =>
					compile()(
						evacuee({}, { status: 'arriving', zone: null }),
						evacuee({}, { status: 'room_confirmed', zone: 'A1' }),
						user
					)
				).not.toThrow();
			});

			it('still lets registration_staff move kiosk_registered forward to arriving', () => {
				expect(() =>
					compile()(
						evacuee({}, { status: 'arriving', zone: null }),
						evacuee({}, { status: 'kiosk_registered', zone: null }),
						REGISTRATION
					)
				).not.toThrow();
			});

			it.each([
				['missing', undefined],
				['null', null],
				['without a status', { zone: 'A1' }]
			])(
				'rejects registration_staff stripping current_stay (%s) from an active doc',
				(_l, stay) => {
					const { current_stay: _dropped, ...rest } = evacuee({}, { status: 'active' });
					void _dropped;
					expectForbidden(
						() =>
							compile()(
								stay === undefined ? rest : { ...rest, current_stay: stay },
								evacuee({}, { status: 'active' }),
								REGISTRATION
							),
						/Reverting current_stay.status/
					);
				}
			);

			it('rejects stripping current_stay from a room_confirmed doc', () => {
				const { current_stay: _dropped, ...rest } = evacuee({}, { status: 'room_confirmed' });
				void _dropped;
				expectForbidden(
					() => compile()(rest, evacuee({}, { status: 'room_confirmed' }), REGISTRATION),
					/Reverting current_stay.status/
				);
			});

			it.each([
				['shelter manager', MANAGER],
				['system admin', ADMIN]
			])('allows a %s to strip current_stay from an active doc', (_label, user) => {
				const { current_stay: _dropped, ...rest } = evacuee({}, { status: 'active' });
				void _dropped;
				expect(() =>
					compile()({ ...rest, current_stay: null }, evacuee({}, { status: 'active' }), user)
				).not.toThrow();
			});

			it('still lets registration_staff delete an evacuee (failed-registration compensation)', () => {
				expect(() =>
					compile()(
						{ _id: 'evacuee:01J', _rev: '2-b', _deleted: true, type: 'evacuee' },
						evacuee({}, { status: 'active' }),
						REGISTRATION
					)
				).not.toThrow();
			});

			it('rejects a shelter_manager of another shelter', () => {
				expectForbidden(
					() =>
						compile()(
							evacuee({}, { status: 'active' }),
							evacuee({}, { status: 'room_confirmed' }),
							OTHER_SHELTER_MANAGER
						),
					/Reverting current_stay.status/
				);
			});

			it.each([
				['pre_registered', 'arriving'],
				['arriving', 'active'],
				['active', 'room_confirmed'],
				['active', 'checked_out'],
				['active', 'temporary_leave'],
				['active', 'transferred'],
				['room_confirmed', 'checked_out'],
				['arriving', 'pre_registered'],
				['checked_out', 'active'],
				['temporary_leave', 'active']
			])('leaves %s -> %s unaffected for registration_staff', (from, to) => {
				expect(() =>
					compile()(
						evacuee({}, { status: to, zone: 'A1' }),
						evacuee({}, { status: from, zone: 'A1' }),
						REGISTRATION
					)
				).not.toThrow();
			});

			it('does not guard a first-write evacuee create (oldDoc null)', () => {
				expect(() =>
					compile()(evacuee({}, { status: 'room_confirmed', zone: 'A1' }), null, REGISTRATION)
				).not.toThrow();
			});

			it('does not guard a stay set on a legacy doc with no current_stay', () => {
				const legacy = evacuee();
				delete legacy.current_stay;
				expect(() =>
					compile()(evacuee({}, { status: 'pre_registered', zone: null }), legacy, REGISTRATION)
				).not.toThrow();
			});

			it('leaves a same-status rezone unaffected for registration_staff', () => {
				expect(() =>
					compile()(
						evacuee({}, { status: 'room_confirmed', zone: 'B2' }),
						evacuee({}, { status: 'room_confirmed', zone: 'A1' }),
						REGISTRATION
					)
				).not.toThrow();
			});
		});
	});

	// Module D (kitchen) was missing from the whitelist entirely — kitchen_staff
	// could never actually write any of these without an _admin session, even
	// though requireKitchen() lets them into the UI (bug found + fixed alongside
	// CR-080).
	describe('kitchen doc types (schema.md §2.5-§2.7.2)', () => {
		it('includes every kitchen doc type in the allowed whitelist', () => {
			const validateFn = buildValidateDocUpdate('SH001');
			for (const type of [
				'meal_plan',
				'kitchen_requisition',
				'meal_service',
				'meal_service_receipt'
			] as const) {
				expect(validateFn).toContain(`'${type}'`);
			}
		});

		// CR-144/CR-145: no role gate documented for this — any authenticated
		// shelter-scoped user may write it (role separation is UI-only via the
		// dedicated /back-office/kitchen/receive-stock page, not CouchDB-enforced).
		it('accepts a new meal_service_receipt from any shelter-scoped role', () => {
			expect(() =>
				compile()(
					{
						_id: 'meal_service_receipt:01J',
						type: 'meal_service_receipt',
						...envelope,
						schema_v: 1,
						meal_service_id: 'meal_service:01J',
						outcome: 'confirmed',
						received_by: 'reg'
					},
					null,
					REGISTRATION
				)
			).not.toThrow();
		});

		it('rejects updating an existing meal_service_receipt (append-only)', () => {
			const receipt = {
				_id: 'meal_service_receipt:01J',
				type: 'meal_service_receipt',
				...envelope,
				schema_v: 1,
				meal_service_id: 'meal_service:01J',
				outcome: 'confirmed',
				received_by: 'reg'
			};
			expectForbidden(
				() => compile()({ ...receipt, outcome: 'rejected' }, receipt, REGISTRATION),
				/Cannot update append-only meal_service_receipt/
			);
		});

		it('accepts a new meal_plan from kitchen_staff', () => {
			expect(() =>
				compile()(
					{
						_id: 'meal_plan:01J',
						type: 'meal_plan',
						...envelope,
						date: '2026-08-22',
						meal: 'lunch',
						headcount: { total: 10, halal: 0, soft_food: 0, infant: 0 },
						recipes: [{ recipe_id: 'ingredient:rice', planned_qty: 1000 }],
						status: 'draft'
					},
					null,
					KITCHEN
				)
			).not.toThrow();
		});

		it.each(['meal_session', 'kitchen_counter'])('includes %s in the allowed whitelist', (type) => {
			expect(buildValidateDocUpdate('SH001')).toContain(`'${type}'`);
		});

		it.each(['meal_service'])('rejects updating an existing %s (append-only)', (type) => {
			const doc = { ...envelope, schema_v: 1, _id: `${type}:01J`, type };
			expectForbidden(
				() => compile()({ ...doc, touched: true }, doc, KITCHEN),
				new RegExp(`Cannot update append-only ${type}`)
			);
		});

		it('allows updating a pending kitchen_requisition', () => {
			const doc = {
				...envelope,
				schema_v: 3,
				_id: 'kitchen_requisition:01J',
				type: 'kitchen_requisition',
				status: 'pending'
			};
			expect(() => compile()({ ...doc, status: 'approved' }, doc, KITCHEN)).not.toThrow();
		});

		it('rejects updating an approved kitchen_requisition', () => {
			const doc = {
				...envelope,
				schema_v: 3,
				_id: 'kitchen_requisition:01J',
				type: 'kitchen_requisition',
				status: 'approved'
			};
			expectForbidden(
				() => compile()({ ...doc, touched: true }, doc, KITCHEN),
				/Cannot update finalized kitchen_requisition/
			);
		});

		it.each(['kitchen_requisition', 'meal_service'])(
			'rejects deleting an existing %s (append-only)',
			(type) => {
				const doc = { ...envelope, schema_v: 1, _id: `${type}:01J`, type };
				expectForbidden(
					() => compile()({ _id: `${type}:01J`, _deleted: true }, doc, KITCHEN),
					new RegExp(`Cannot delete append-only ${type}`)
				);
			}
		);
	});

	// Volunteers (CR-092/CR-094/CR-095) shipped without an entry here — every
	// session-staff write (walk-in registration, job create/dispatch,
	// check-in/out, identity approval) 403'd with "doc type not
	// allowed yet", even though the UI let staff into the flow. Dev testing
	// never caught it because it ran under an _admin session (bug found + fixed
	// as CR-096, same class as the kitchen gap above).
	// `volunteer_transfer` (schema.md §2.20) was cut by CR-104 AC-104-10.
	describe('volunteer doc types (CR-092/CR-094/CR-095, schema.md §2.8/§2.9/§2.17/§2.18)', () => {
		it('includes every volunteer-feature doc type in the allowed whitelist', () => {
			const validateFn = buildValidateDocUpdate('SH001');
			for (const type of ['volunteer', 'job', 'job_application', 'shift_assignment'] as const) {
				expect(validateFn).toContain(`'${type}'`);
			}
		});

		it('accepts a new volunteer from registration staff', () => {
			expect(() =>
				compile()(
					{
						_id: 'volunteer:01J',
						type: 'volunteer',
						...envelope,
						schema_v: 3,
						first_name: 'สมชาย',
						last_name: 'ใจดี',
						phone: '0800000000',
						skills: [],
						status: 'active',
						checked_in: false,
						volunteer_code: 'V-001',
						identity_verified: false,
						source: 'walk_in',
						personnel_type: 'volunteer'
					},
					null,
					REGISTRATION
				)
			).not.toThrow();
		});

		it('accepts a shift_assignment check-in update from registration staff', () => {
			const assignment = {
				...envelope,
				schema_v: 3,
				_id: 'shift_assignment:01J',
				type: 'shift_assignment',
				job_id: 'job:01J',
				volunteer_id: 'volunteer:01J',
				date: '2026-08-29',
				shift: 'morning',
				station: 'Zone A',
				duty_window: { start_ts: '2026-08-29T01:00:00.000Z', end_ts: '2026-08-29T09:00:00.000Z' },
				status: 'assigned',
				check_in_method: 'qr',
				check_in_reason: null
			};
			expect(() =>
				compile()(
					{ ...assignment, status: 'checked_in', check_in_at: '2026-08-29T01:05:00.000Z' },
					assignment,
					REGISTRATION
				)
			).not.toThrow();
		});
	});

	describe('stock_ledger adjust_reason (CR-143 §C, schema_v 6)', () => {
		const adjust = (over: Doc = {}): Doc =>
			ledger({
				schema_v: 6,
				qty: '-2',
				reason: 'adjust',
				ref_id: null,
				adjust_reason: 'damaged',
				...over
			});

		it.each(adjustReasonSchema.options)('accepts adjust with adjust_reason %s', (adjust_reason) => {
			const note =
				adjust_reason === 'other'
					? { note: 'รายละเอียด' }
					: adjust_reason === 'merge'
						? { note: 'item_master:other' }
						: {};
			expect(() => compile()(adjust({ adjust_reason, ...note }), null, WAREHOUSE)).not.toThrow();
		});

		// Keeps the CouchDB validator's hand-written list in step with the Zod enum.
		it('lists exactly the adjustReasonSchema options', () => {
			const source = buildValidateDocUpdate('SH001');
			const match = source.match(/var adjustReasons = \[([^\]]*)\]/);
			expect(match).not.toBeNull();
			const listed = match![1].split(',').map((v) => v.trim().replace(/^'|'$/g, ''));
			expect([...listed].sort()).toEqual([...adjustReasonSchema.options].sort());
		});

		// FR-C9 / AC-C6
		it.each([undefined, '', '   '])("rejects adjust_reason 'other' with note %j", (note) => {
			expectForbidden(
				() => compile()(adjust({ adjust_reason: 'other', note }), null, WAREHOUSE),
				/requires a non-empty note/
			);
		});

		it('accepts an optional note up to 500 characters', () => {
			expect(() => compile()(adjust({ note: 'ก'.repeat(500) }), null, WAREHOUSE)).not.toThrow();
			expectForbidden(
				() => compile()(adjust({ note: 'ก'.repeat(501) }), null, WAREHOUSE),
				/note must be a string of at most 500 characters/
			);
			expectForbidden(
				() => compile()(adjust({ note: 12 }), null, WAREHOUSE),
				/note must be a string of at most 500 characters/
			);
		});

		it('rejects an adjust_reason outside the enum', () => {
			expectForbidden(
				() => compile()(adjust({ adjust_reason: 'stolen' }), null, WAREHOUSE),
				/adjust_reason must be one of/
			);
		});

		it('requires adjust_reason on schema_v >= 6 adjust rows', () => {
			expectForbidden(
				() => compile()(adjust({ adjust_reason: undefined }), null, WAREHOUSE),
				/Adjust stock ledger requires adjust_reason/
			);
		});

		it('still accepts a schema_v <= 5 adjust row without adjust_reason (rollout window)', () => {
			expect(() =>
				compile()(adjust({ schema_v: 5, adjust_reason: undefined }), null, WAREHOUSE)
			).not.toThrow();
		});

		// AC-C2
		it.each([
			['donation', { reason: 'donation', qty: '5', ref_id: 'donation:01J' }],
			['receive', { reason: 'receive', qty: '5', ref_id: 'distribution_log:01J' }],
			[
				'requisition',
				{
					reason: 'requisition',
					qty: '-5',
					ref_id: 'requisition_ticket:01J',
					lot_ref: 'stock_ledger:01J'
				}
			],
			[
				'distribute',
				{
					reason: 'distribute',
					qty: '-5',
					ref_id: 'requisition_ticket:01J',
					lot_ref: 'stock_ledger:01J'
				}
			],
			[
				'distribution_return',
				{
					reason: 'distribution_return',
					qty: '5',
					ref_id: 'distribution_batch:01J',
					lot_ref: 'stock_ledger:01J'
				}
			]
		])('rejects adjust_reason and note on reason=%s', (_name, over) => {
			const row = ledger({ schema_v: 6, ...(over as Doc) });
			expect(() => compile()(row, null, WAREHOUSE)).not.toThrow();
			expectForbidden(
				() => compile()({ ...row, adjust_reason: 'lost' }, null, WAREHOUSE),
				/adjust_reason is only allowed when reason is adjust/
			);
			expectForbidden(
				() => compile()({ ...row, note: 'x' }, null, WAREHOUSE),
				/note is only allowed when reason is adjust/
			);
		});
	});

	// CR-143 §F — FR-F4 is also enforced by the shelter DB, not only by the domain.
	describe('item merge (CR-143 §F)', () => {
		const COORDINATOR: UserCtx = {
			name: 'sc',
			roles: ['shelter:SH001', 'SH001:supply_coordinator']
		};
		const mergeRow = (over: Doc = {}): Doc =>
			ledger({
				schema_v: 6,
				qty: '-6',
				reason: 'adjust',
				ref_id: null,
				adjust_reason: 'merge',
				note: 'item_master:B',
				...over
			});
		const item = (over: Doc = {}): Doc => ({
			_id: 'item_master:A',
			type: 'item_master',
			...envelope,
			schema_v: 5,
			base_unit: 'bottle',
			conversions: [],
			...over
		});

		it.each([
			['warehouse_staff', WAREHOUSE],
			['shelter_manager', MANAGER],
			['system_admin', ADMIN]
		])('accepts a merge ledger row from %s', (_name, user) => {
			expect(() => compile()(mergeRow(), null, user)).not.toThrow();
		});

		it('rejects a merge ledger row from a supply_coordinator, who may otherwise adjust', () => {
			expect(() =>
				compile()(mergeRow({ adjust_reason: 'damaged', note: undefined }), null, COORDINATOR)
			).not.toThrow();
			expectForbidden(
				() => compile()(mergeRow(), null, COORDINATOR),
				/Only warehouse staff, shelter manager, or system admin can write merge stock ledger/
			);
		});

		it('requires note to name the other item_master and forbids a ref_id', () => {
			expectForbidden(
				() => compile()(mergeRow({ note: undefined }), null, WAREHOUSE),
				/note must be the item_master id/
			);
			expectForbidden(
				() => compile()(mergeRow({ note: 'item:rice' }), null, WAREHOUSE),
				/note must be the item_master id/
			);
			expectForbidden(
				() => compile()(mergeRow({ ref_id: 'donation:01J' }), null, WAREHOUSE),
				/must not carry a ref_id/
			);
		});

		it('lets warehouse staff and managers retire a local item_master into another', () => {
			const merged = item({ merged_into: 'item_master:B', deactivated: true });
			expect(() => compile()(merged, item(), WAREHOUSE)).not.toThrow();
			expect(() => compile()(merged, item(), MANAGER)).not.toThrow();
			expect(() => compile()(merged, item(), ADMIN)).not.toThrow();
		});

		it('rejects merged_into from anyone else', () => {
			const merged = item({ merged_into: 'item_master:B', deactivated: true });
			expectForbidden(() => compile()(merged, item(), REGISTRATION), /can merge items/);
			expectForbidden(() => compile()(merged, item(), COORDINATOR), /can merge items/);
		});

		it('rejects merged_into that is not another item_master or leaves the item active', () => {
			expectForbidden(
				() =>
					compile()(item({ merged_into: 'item_master:A', deactivated: true }), item(), WAREHOUSE),
				/merged_into must be another item_master id/
			);
			expectForbidden(
				() => compile()(item({ merged_into: 'item:rice', deactivated: true }), item(), WAREHOUSE),
				/merged_into must be another item_master id/
			);
			expectForbidden(
				() => compile()(item({ merged_into: 'item_master:B' }), item(), WAREHOUSE),
				/must be deactivated/
			);
		});

		it('keeps a merge permanent: no clearing, redirecting or reactivating', () => {
			const merged = item({ merged_into: 'item_master:B', deactivated: true });
			const { merged_into: _drop, ...cleared } = merged;
			void _drop;
			expectForbidden(
				() => compile()({ ...cleared, deactivated: false }, merged, WAREHOUSE),
				/cannot be changed or cleared/
			);
			expectForbidden(
				() => compile()({ ...merged, merged_into: 'item_master:C' }, merged, MANAGER),
				/cannot be changed or cleared/
			);
			expectForbidden(
				() => compile()({ ...merged, deactivated: false }, merged, REGISTRATION),
				/must be deactivated/
			);
		});

		it('does not re-gate edits to an item that is already merged', () => {
			const merged = item({ merged_into: 'item_master:B', deactivated: true });
			expect(() => compile()({ ...merged, description: 'x' }, merged, REGISTRATION)).not.toThrow();
		});
	});

	describe('stock_ledger role gate', () => {
		it('rejects a writer without a warehouse/manager role', () => {
			expectForbidden(
				() => compile()(ledger(), null, REGISTRATION),
				/Only warehouse staff or managers can write stock ledger/
			);
		});

		it('allows shelter_manager', () => {
			expect(() =>
				compile()(ledger(), null, { name: 'sm', roles: ['shelter:SH001', 'shelter_manager'] })
			).not.toThrow();
		});

		it('never blocks the CouchDB server admin (provisioning/seed)', () => {
			expect(() =>
				compile()(ledger({ shelter_code: 'SH999' }), ledger(), {
					name: 'admin',
					roles: ['_admin']
				})
			).not.toThrow();
		});

		it('rejects distribute stock_ledger from shelter_manager (requires warehouse_staff or system_admin)', () => {
			const distLedger = ledger({
				qty: '-10',
				reason: 'distribute',
				ref_id: 'distribution_batch:01J',
				lot_ref: 'stock_ledger:01J'
			});
			expectForbidden(
				() =>
					compile()(distLedger, null, { name: 'sm', roles: ['shelter:SH001', 'shelter_manager'] }),
				/Only warehouse staff or system admin can write distribute stock ledger/
			);
		});

		it('allows distribute stock_ledger from warehouse_staff', () => {
			const distLedger = ledger({
				qty: '-10',
				reason: 'distribute',
				ref_id: 'distribution_batch:01J',
				lot_ref: 'stock_ledger:01J'
			});
			expect(() => compile()(distLedger, null, WAREHOUSE)).not.toThrow();
		});

		describe('direct issue (requisition_ticket:direct-…, #837)', () => {
			const SUPPLY_COORD: UserCtx = { name: 'sc', roles: ['shelter:SH001', 'supply_coordinator'] };
			const directLedger = () =>
				ledger({
					qty: '-10',
					reason: 'distribute',
					ref_id: 'requisition_ticket:direct-01J',
					lot_ref: 'stock_ledger:01J'
				});

			it.each([
				['warehouse_staff', WAREHOUSE],
				['shelter_manager', MANAGER],
				['system_admin', ADMIN]
			])('allows a direct distribute row from %s', (_role, userCtx) => {
				expect(() => compile()(directLedger(), null, userCtx)).not.toThrow();
			});

			it('rejects a direct distribute row from supply_coordinator', () => {
				expectForbidden(
					() => compile()(directLedger(), null, SUPPLY_COORD),
					/Only warehouse staff, shelter manager, or system admin can write direct distribute stock ledger/
				);
			});

			it('still lets supply_coordinator write a requisition ticket distribute row (CR-121)', () => {
				const ticketLedger = ledger({
					qty: '-10',
					reason: 'distribute',
					ref_id: 'requisition_ticket:01J',
					lot_ref: 'stock_ledger:01J'
				});
				expect(() => compile()(ticketLedger, null, SUPPLY_COORD)).not.toThrow();
			});
		});

		it.each([
			['warehouse_staff', WAREHOUSE],
			['system_admin', { name: 'admin', roles: ['system_admin'] }]
		])('allows distribution_return stock_ledger from %s', (_role, userCtx) => {
			const returnLedger = ledger({
				qty: '2',
				reason: 'distribution_return',
				ref_id: 'distribution_batch:01J',
				lot_ref: 'stock_ledger:01J'
			});
			expect(() => compile()(returnLedger, null, userCtx)).not.toThrow();
		});

		it.each([
			['shelter_manager', { name: 'sm', roles: ['shelter:SH001', 'shelter_manager'] }],
			['registration_staff', REGISTRATION],
			['supply_coordinator', { name: 'supply', roles: ['shelter:SH001', 'supply_coordinator'] }]
		])('rejects distribution_return stock_ledger from %s', (_role, userCtx) => {
			const returnLedger = ledger({
				qty: '2',
				reason: 'distribution_return',
				ref_id: 'distribution_batch:01J',
				lot_ref: 'stock_ledger:01J'
			});
			expectForbidden(() => compile()(returnLedger, null, userCtx), /Only warehouse staff/);
		});

		describe('distribution_return from a requisition ticket (CR-208)', () => {
			const ticketReturn = () =>
				ledger({
					qty: '2',
					reason: 'distribution_return',
					ref_id: 'requisition_ticket:01J',
					lot_ref: 'stock_ledger:01J'
				});

			it.each([
				['warehouse_staff', WAREHOUSE],
				['supply_coordinator', { name: 'sc', roles: ['shelter:SH001', 'supply_coordinator'] }],
				['shelter_manager', { name: 'sm', roles: ['shelter:SH001', 'shelter_manager'] }],
				['system_admin', { name: 'admin', roles: ['system_admin'] }]
			])('allows %s', (_role, userCtx) => {
				expect(() => compile()(ticketReturn(), null, userCtx)).not.toThrow();
			});

			it.each([
				['registration_staff', REGISTRATION],
				['distribution_staff', { name: 'dst', roles: ['shelter:SH001', 'distribution_staff'] }]
			])('rejects %s', (_role, userCtx) => {
				expectForbidden(() => compile()(ticketReturn(), null, userCtx), /Only warehouse staff/);
			});

			it('rejects a direct issue ref', () => {
				expectForbidden(
					() =>
						compile()(
							{ ...ticketReturn(), ref_id: 'requisition_ticket:direct-01J' },
							null,
							WAREHOUSE
						),
					/non-direct requisition_ticket ref_id/
				);
			});

			it('keeps the lot_ref and positive qty rules', () => {
				expectForbidden(
					() => compile()({ ...ticketReturn(), lot_ref: undefined }, null, WAREHOUSE),
					/physical stock_ledger lot_ref/
				);
				expectForbidden(
					() => compile()({ ...ticketReturn(), qty: '-2' }, null, WAREHOUSE),
					/positive decimal string/
				);
			});
		});

		it('enforces distribute ref, lot, qty, and old-document append-only invariants', () => {
			const valid = ledger({
				qty: '-1.5',
				reason: 'distribute',
				ref_id: 'distribution_batch:01J',
				lot_ref: 'stock_ledger:01J'
			});
			expectForbidden(
				() => compile()({ ...valid, ref_id: null }, null, WAREHOUSE),
				/distribution_batch ref_id/
			);
			expectForbidden(
				() => compile()({ ...valid, ref_id: 'donation:01J' }, null, WAREHOUSE),
				/distribution_batch ref_id/
			);
			expectForbidden(
				() => compile()({ ...valid, lot_ref: undefined }, null, WAREHOUSE),
				/physical stock_ledger lot_ref/
			);
			expectForbidden(
				() => compile()({ ...valid, lot_ref: 'lot:01J' }, null, WAREHOUSE),
				/physical stock_ledger lot_ref/
			);
			expectForbidden(() => compile()({ ...valid, qty: '1' }, null, WAREHOUSE), /negative decimal/);
			expectForbidden(
				() => compile()({ ...valid, type: 'donation' }, valid, WAREHOUSE),
				/append-only/
			);
		});

		it('enforces distribution_return ref, lot, positive qty, and precision invariants', () => {
			const valid = ledger({
				qty: '2.5',
				reason: 'distribution_return',
				ref_id: 'distribution_batch:01J',
				lot_ref: 'stock_ledger:01J'
			});
			expect(() => compile()(valid, null, WAREHOUSE)).not.toThrow();

			// Valid decimal edge cases
			expect(() => compile()({ ...valid, qty: '1' }, null, WAREHOUSE)).not.toThrow();
			expect(() => compile()({ ...valid, qty: '0.1' }, null, WAREHOUSE)).not.toThrow();
			expect(() => compile()({ ...valid, qty: '0.0001' }, null, WAREHOUSE)).not.toThrow();
			expect(() => compile()({ ...valid, qty: '10.25' }, null, WAREHOUSE)).not.toThrow();

			// REF invariants: missing/null or invalid prefix
			expectForbidden(
				() => compile()({ ...valid, ref_id: null }, null, WAREHOUSE),
				/Distribution return stock ledger requires distribution_batch or non-direct requisition_ticket ref_id/
			);
			expectForbidden(
				() => compile()({ ...valid, ref_id: 'donation:01J' }, null, WAREHOUSE),
				/Distribution return stock ledger requires distribution_batch or non-direct requisition_ticket ref_id/
			);
			expectForbidden(
				() => compile()({ ...valid, ref_id: undefined }, null, WAREHOUSE),
				/Distribution return stock ledger requires distribution_batch or non-direct requisition_ticket ref_id/
			);

			// LOT invariants: missing/null or invalid prefix
			expectForbidden(
				() => compile()({ ...valid, lot_ref: undefined }, null, WAREHOUSE),
				/Distribution return stock ledger requires physical stock_ledger lot_ref/
			);
			expectForbidden(
				() => compile()({ ...valid, lot_ref: null }, null, WAREHOUSE),
				/Distribution return stock ledger requires physical stock_ledger lot_ref/
			);
			expectForbidden(
				() => compile()({ ...valid, lot_ref: 'lot:01J' }, null, WAREHOUSE),
				/Distribution return stock ledger requires physical stock_ledger lot_ref/
			);
			expectForbidden(
				() => compile()({ ...valid, lot_ref: 'distribution_batch:01J' }, null, WAREHOUSE),
				/Distribution return stock ledger requires physical stock_ledger lot_ref/
			);

			// QTY invariants: zero
			expectForbidden(
				() => compile()({ ...valid, qty: '0' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: '0.0' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: '0.0000' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);

			// QTY invariants: negative
			expectForbidden(
				() => compile()({ ...valid, qty: '-1' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: '-0.1' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: '-1.5' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);

			// QTY invariants: malformed / non-string
			expectForbidden(
				() => compile()({ ...valid, qty: 'abc' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: '' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: '1.' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: 2.5 as unknown as string }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);

			// QTY invariants: precision violation (> 4 decimals)
			expectForbidden(
				() => compile()({ ...valid, qty: '0.00001' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: '1.00001' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);
			expectForbidden(
				() => compile()({ ...valid, qty: '0.12345' }, null, WAREHOUSE),
				/Distribution return stock ledger qty must be a positive decimal string/
			);

			// Append-only invariant
			expectForbidden(
				() => compile()({ ...valid, type: 'donation' }, valid, WAREHOUSE),
				/append-only/
			);
		});
	});

	describe('distribution doc types access rules', () => {
		const MANAGER: UserCtx = { name: 'mgr', roles: ['shelter:SH001', 'shelter_manager'] };
		const ADMIN: UserCtx = { name: 'admin', roles: ['system_admin'] };
		const SUPPLY_COORDINATOR: UserCtx = {
			name: 'supply',
			roles: ['shelter:SH001', 'supply_coordinator']
		};
		const SCOPED_WAREHOUSE: UserCtx = { name: 'scoped-ws', roles: ['SH001:warehouse_staff'] };
		const CROSS_SHELTER_WAREHOUSE: UserCtx = {
			name: 'cross-ws',
			roles: ['SH002:warehouse_staff']
		};
		const UNAUTHORIZED: UserCtx = { name: 'unknown', roles: ['shelter:SH001'] };

		const reqDoc = (over: Doc = {}, user: UserCtx = DISTRIBUTION): Doc => ({
			_id: 'distribution_request:01J',
			type: 'distribution_request',
			status: 'pending',
			purpose: 'Flood relief',
			items: [{ item_id: 'item:soap', requested_qty: '10', unit: 'bar' }],
			...envelope,
			created_by: user.name,
			requested_by: user.name,
			schema_v: 1,
			...over
		});

		const batchDoc = (over: Doc = {}): Doc => ({
			_id: 'distribution_batch:01J',
			type: 'distribution_batch',
			request_id: 'distribution_request:01J',
			status: 'activating',
			items: [{ item_id: 'item:soap', allocated_qty: '10', unit: 'bar' }],
			allocations: [{ item_id: 'item:soap', lot_ref: 'stock_ledger:01J', qty: '10' }],
			...envelope,
			schema_v: 1,
			...over
		});

		const resDoc = (over: Doc = {}): Doc => ({
			_id: 'stock_lot_reservation:hash123',
			type: 'stock_lot_reservation',
			lot_ref: 'stock_ledger:01J',
			pending_claims: [],
			...envelope,
			schema_v: 1,
			...over
		});

		it.each([
			['distribution_staff', DISTRIBUTION],
			['shelter_manager', MANAGER],
			['system_admin', ADMIN]
		])(
			'allows %s to create pending distribution_request with matching provenance',
			(_role, userCtx) => {
				expect(() => compile()(reqDoc({}, userCtx), null, userCtx)).not.toThrow();
			}
		);

		it('rejects creating distribution_request with forged created_by', () => {
			expectForbidden(
				() => compile()(reqDoc({ created_by: 'forged_author' }, DISTRIBUTION), null, DISTRIBUTION),
				/created_by must match authenticated user/
			);
		});

		it('rejects creating distribution_request with forged requested_by', () => {
			expectForbidden(
				() =>
					compile()(reqDoc({ requested_by: 'forged_requester' }, DISTRIBUTION), null, DISTRIBUTION),
				/requested_by must match authenticated user/
			);
		});

		it('rejects creating distribution_request with forged created_by and requested_by', () => {
			expectForbidden(
				() =>
					compile()(
						reqDoc({ created_by: 'attacker', requested_by: 'attacker' }, DISTRIBUTION),
						null,
						DISTRIBUTION
					),
				/created_by must match authenticated user/
			);
		});

		it.each([
			['registration_staff (CR-161 R3)', REGISTRATION],
			['supply_coordinator', SUPPLY_COORDINATOR],
			['warehouse_staff', WAREHOUSE],
			['kitchen_staff', KITCHEN],
			['missing role', UNAUTHORIZED]
		])('rejects %s directly creating a distribution_request', (_role, userCtx) => {
			expectForbidden(
				() => compile()(reqDoc({}, userCtx), null, userCtx),
				/can create distribution requests/
			);
		});

		it('rejects creating distribution_request with non-pending status', () => {
			expectForbidden(
				() => compile()(reqDoc({ status: 'approving' }), null, DISTRIBUTION),
				/New distribution_request must start pending/
			);
		});

		it.each([
			['approval_operation_id', { approval_operation_id: 'op-123' }],
			['approved_by', { approved_by: 'admin' }],
			['approved_at', { approved_at: '2026-08-31T12:00:00.000Z' }],
			['batch_id', { batch_id: 'distribution_batch:01J' }],
			['rejected_by', { rejected_by: 'admin' }],
			['rejected_at', { rejected_at: '2026-08-31T12:00:00.000Z' }],
			['rejection_reason', { rejection_reason: 'Not needed' }]
		])('rejects creating distribution_request with injected %s', (_field, over) => {
			expectForbidden(
				() => compile()(reqDoc(over), null, DISTRIBUTION),
				/New distribution_request cannot contain lifecycle metadata/
			);
		});

		it.each([
			['distribution_staff', DISTRIBUTION],
			['shelter_manager', MANAGER],
			['system_admin', ADMIN]
		])('allows %s to cancel a pending distribution_request', (_role, userCtx) => {
			const pending = reqDoc();
			expect(() => compile()(reqDoc({ status: 'cancelled' }), pending, userCtx)).not.toThrow();
		});

		it.each([
			['registration_staff (CR-161 R3)', REGISTRATION],
			['supply_coordinator', SUPPLY_COORDINATOR],
			['warehouse_staff', WAREHOUSE],
			['kitchen_staff', KITCHEN],
			['missing role', UNAUTHORIZED]
		])('rejects %s directly cancelling a pending distribution_request', (_role, userCtx) => {
			const pending = reqDoc();
			expectForbidden(
				() => compile()(reqDoc({ status: 'cancelled' }), pending, userCtx),
				/Only authorized request editors can cancel distribution requests/
			);
		});

		it('allows valid cancellation with preserved request content and provenance', () => {
			const pending = reqDoc({
				purpose: 'Standard Issue',
				note: 'Initial note',
				requested_by: 'staff-1',
				requested_at: '2026-08-30T10:00:00.000Z',
				created_by: 'staff-1',
				created_at: '2026-08-30T10:00:00.000Z',
				active_headcount_snapshot: '100',
				buffer_percent: 10
			});
			expect(() =>
				compile()(
					reqDoc({
						...pending,
						status: 'cancelled',
						updated_at: '2026-08-30T10:30:00.000Z'
					}),
					pending,
					DISTRIBUTION
				)
			).not.toThrow();
		});

		it.each([
			['note', { note: 'Tampered note' }],
			['removing note', { note: undefined }],
			['adding note when previously undefined', { note: 'New note' }],
			['requested_by', { requested_by: 'imposter' }],
			['requested_at', { requested_at: '2026-08-31T00:00:00.000Z' }],
			['created_by', { created_by: 'attacker' }],
			['created_at', { created_at: '2026-08-31T00:00:00.000Z' }],
			['purpose', { purpose: 'Tampered purpose' }],
			['active_headcount_snapshot', { active_headcount_snapshot: '999' }],
			['buffer_percent', { buffer_percent: 5 }],
			[
				'items',
				{
					items: [
						{
							item_id: 'item:tampered',
							requested_qty: '99',
							unit: 'pcs',
							distribution_type_snapshot: 'one_time',
							target_qty_snapshot: '99'
						}
					]
				}
			]
		])('rejects modifying %s during pending -> cancelled', (_field, override) => {
			const pending = reqDoc({
				purpose: 'Original purpose',
				note: _field === 'adding note when previously undefined' ? undefined : 'Original note',
				requested_by: 'original-requester',
				requested_at: '2026-08-30T10:00:00.000Z',
				created_by: 'original-creator',
				created_at: '2026-08-30T10:00:00.000Z',
				active_headcount_snapshot: '100',
				buffer_percent: 10
			});
			const cancelled = reqDoc({
				...pending,
				status: 'cancelled',
				...override
			});
			expectForbidden(
				() => compile()(cancelled, pending, DISTRIBUTION),
				/Cannot modify request content or provenance while cancelling distribution_request/
			);
		});

		it.each([
			['approval_operation_id', { approval_operation_id: '01JOP' }],
			['approved_by', { approved_by: 'warehouse-1' }],
			['approved_at', { approved_at: '2026-08-30T11:00:00.000Z' }],
			['batch_id', { batch_id: 'distribution_batch:01JBATCH' }],
			['rejected_by', { rejected_by: 'warehouse-1' }],
			['rejected_at', { rejected_at: '2026-08-30T11:00:00.000Z' }],
			['rejection_reason', { rejection_reason: 'Tampered reason' }]
		])('rejects injecting %s during pending -> cancelled', (_field, override) => {
			const pending = reqDoc();
			const cancelled = reqDoc({
				...pending,
				status: 'cancelled',
				...override
			});
			expectForbidden(
				() => compile()(cancelled, pending, DISTRIBUTION),
				/Cannot inject approval or rejection metadata while cancelling distribution_request/
			);
		});

		it.each(['approving', 'approved', 'rejected'] as const)('rejects %s -> cancelled', (status) => {
			const current = reqDoc({
				status,
				...(status === 'approving' ? { approval_operation_id: '01JOP' } : {})
			});
			const cancelled = reqDoc({
				...current,
				status: 'cancelled'
			});
			expectForbidden(
				() => compile()(cancelled, current, DISTRIBUTION),
				/Invalid distribution_request transition|Terminal distribution_request/
			);
		});

		it('rejects mutations of a cancelled distribution_request', () => {
			const cancelled = reqDoc({ status: 'cancelled' });
			expectForbidden(
				() => compile()(cancelled, cancelled, DISTRIBUTION),
				/Terminal distribution_request/
			);
		});

		it('rejects registration_staff transitioning distribution_request to approving', () => {
			const pending = reqDoc();
			const approving = reqDoc({ status: 'approving', approval_operation_id: '01JOP' });
			expectForbidden(
				() => compile()(approving, pending, REGISTRATION),
				/Only warehouse staff or system admin can approve or reject distribution requests/
			);
		});

		it('allows warehouse_staff transitioning distribution_request from pending to approving to approved', () => {
			const pending = reqDoc();
			const approving = reqDoc({ status: 'approving', approval_operation_id: '01JOP' });
			const approved = reqDoc({
				status: 'approved',
				approval_operation_id: '01JOP',
				batch_id: 'distribution_batch:01J'
			});
			expect(() => compile()(approving, pending, WAREHOUSE)).not.toThrow();
			expect(() => compile()(approved, approving, WAREHOUSE)).not.toThrow();
		});

		it('rejects illegal transition from pending directly to approved', () => {
			const pending = reqDoc();
			const approved = reqDoc({ status: 'approved', batch_id: 'distribution_batch:01J' });
			expectForbidden(
				() => compile()(approved, pending, WAREHOUSE),
				/Invalid distribution_request transition from pending to approved/
			);
		});

		it('rejects approved distribution_request without batch_id', () => {
			const approving = reqDoc({ status: 'approving', approval_operation_id: '01JOP' });
			const approvedNoBatch = reqDoc({ status: 'approved', approval_operation_id: '01JOP' });
			expectForbidden(
				() => compile()(approvedNoBatch, approving, WAREHOUSE),
				/Approved distribution_request must include valid batch_id/
			);
		});

		it('rejects new duplicate request item rows even when their metadata is compatible', () => {
			const req = reqDoc({
				items: [
					{
						item_id: 'item:rice',
						requested_qty: '30',
						unit: 'kg',
						distribution_type_snapshot: 'consumable',
						target_qty_snapshot: '30'
					},
					{
						item_id: 'item:rice',
						requested_qty: '20',
						unit: 'kg',
						distribution_type_snapshot: 'consumable',
						target_qty_snapshot: '20'
					}
				]
			});
			expectForbidden(
				() => compile()(req, null, DISTRIBUTION),
				/New distribution_request cannot contain duplicate item_id values/
			);
		});

		it('allows existing legacy duplicate rows when unit and distribution type are identical', () => {
			const legacy = reqDoc({
				items: [
					{
						item_id: 'item:rice',
						requested_qty: '30',
						unit: 'kg',
						distribution_type_snapshot: 'consumable',
						target_qty_snapshot: '30'
					},
					{
						item_id: 'item:rice',
						requested_qty: '20',
						unit: 'kg',
						distribution_type_snapshot: 'consumable',
						target_qty_snapshot: '20'
					}
				]
			});
			expect(() => compile()(legacy, legacy, DISTRIBUTION)).not.toThrow();
		});

		it('rejects duplicate request item rows with conflicting units', () => {
			const req = reqDoc({
				items: [
					{
						item_id: 'item:rice',
						requested_qty: '30',
						unit: 'kg',
						distribution_type_snapshot: 'consumable',
						target_qty_snapshot: '30'
					},
					{
						item_id: 'item:rice',
						requested_qty: '20',
						unit: 'bottle',
						distribution_type_snapshot: 'consumable',
						target_qty_snapshot: '20'
					}
				]
			});
			expectForbidden(
				() => compile()(req, req, DISTRIBUTION),
				/Duplicate request item rows must have identical unit and distribution_type_snapshot/
			);
		});

		it('rejects duplicate request item rows with conflicting distribution types', () => {
			const req = reqDoc({
				items: [
					{
						item_id: 'item:rice',
						requested_qty: '30',
						unit: 'kg',
						distribution_type_snapshot: 'one_time',
						target_qty_snapshot: '30'
					},
					{
						item_id: 'item:rice',
						requested_qty: '20',
						unit: 'kg',
						distribution_type_snapshot: 'consumable',
						target_qty_snapshot: '20'
					}
				]
			});
			expectForbidden(
				() => compile()(req, req, DISTRIBUTION),
				/Duplicate request item rows must have identical unit and distribution_type_snapshot/
			);
		});

		it('rejects mutating approved request after approval', () => {
			const approved = reqDoc({
				status: 'approved',
				approval_operation_id: '01JOP',
				batch_id: 'distribution_batch:01J'
			});
			expectForbidden(
				() => compile()({ ...approved, purpose: 'New purpose' }, approved, WAREHOUSE),
				/Terminal distribution_request cannot be modified/
			);
		});

		it('rejects distribution_batch creation from registration_staff', () => {
			expectForbidden(
				() => compile()(batchDoc(), null, REGISTRATION),
				/Only warehouse staff or system admin can manage distribution batches/
			);
		});

		it('allows warehouse_staff to create activating batch and transition to active', () => {
			const activating = batchDoc();
			const active = batchDoc({ status: 'active' });
			expect(() => compile()(activating, null, WAREHOUSE)).not.toThrow();
			expect(() => compile()(active, activating, WAREHOUSE)).not.toThrow();
		});

		it.each([
			['warehouse_staff', WAREHOUSE],
			['system_admin', ADMIN]
		])('allows active to closing transition by %s', (_role, userCtx) => {
			const active = batchDoc({ status: 'active' });
			const closing = batchDoc({ status: 'closing' });
			expect(() => compile()(closing, active, userCtx)).not.toThrow();
		});

		it.each([
			['warehouse_staff', WAREHOUSE],
			['system_admin', ADMIN]
		])('allows closing to closed transition by %s', (_role, userCtx) => {
			const closing = batchDoc({ status: 'closing' });
			const closed = batchDoc({ status: 'closed' });
			expect(() => compile()(closed, closing, userCtx)).not.toThrow();
		});

		it.each([
			['active', 'closed'],
			['closing', 'active'],
			['closing', 'activating']
		])('rejects invalid distribution_batch transition from %s to %s', (from, to) => {
			expectForbidden(
				() => compile()(batchDoc({ status: to }), batchDoc({ status: from }), WAREHOUSE),
				/Invalid distribution_batch transition/
			);
		});

		it.each(['active', 'closing', 'activating'])(
			'rejects closed distribution_batch transition to %s',
			(to) => {
				const closed = batchDoc({ status: 'closed' });
				expectForbidden(
					() => compile()(batchDoc({ status: to }), closed, WAREHOUSE),
					/Closed distribution_batch cannot be modified/
				);
			}
		);

		it('rejects any update to a closed distribution_batch', () => {
			const closed = batchDoc({ status: 'closed', return_ledger_ids: [] });
			expectForbidden(
				() =>
					compile()({ ...closed, return_ledger_ids: ['stock_ledger:return'] }, closed, WAREHOUSE),
				/Closed distribution_batch cannot be modified/
			);
		});

		it('rejects deletion of a closed distribution_batch', () => {
			const closed = batchDoc({ status: 'closed' });
			expectForbidden(
				() => compile()({ _id: closed._id, _deleted: true }, closed, WAREHOUSE),
				/Closed distribution_batch cannot be modified/
			);
		});

		it.each([
			['shelter_manager', MANAGER],
			['registration_staff', REGISTRATION],
			['supply_coordinator', SUPPLY_COORDINATOR]
		])('rejects active to closing transition by %s', (_role, userCtx) => {
			const active = batchDoc({ status: 'active' });
			const closing = batchDoc({ status: 'closing' });
			expectForbidden(
				() => compile()(closing, active, userCtx),
				/Only warehouse staff or system admin can manage distribution batches/
			);
		});

		it('allows same-shelter scoped warehouse_staff to close a batch', () => {
			const active = batchDoc({ status: 'active' });
			const closing = batchDoc({ status: 'closing' });
			expect(() => compile()(closing, active, SCOPED_WAREHOUSE)).not.toThrow();
		});

		it('rejects cross-shelter scoped warehouse_staff closing', () => {
			const active = batchDoc({ status: 'active' });
			const closing = batchDoc({ status: 'closing' });
			expectForbidden(
				() => compile()(closing, active, CROSS_SHELTER_WAREHOUSE),
				/Only warehouse staff or system admin can manage distribution batches/
			);
		});

		it('enforces issue-gate admission, seal, and shelter-scoped role boundaries', () => {
			const gate = {
				...envelope,
				schema_v: 1,
				_id: `distribution_issue_gate:${'a'.repeat(64)}`,
				type: 'distribution_issue_gate',
				batch_id: 'distribution_batch:01J',
				state: 'open',
				pending_claims: []
			};
			const admitted = {
				...gate,
				pending_claims: [
					{
						operation_id: 'distribution_issue_idempotency:op',
						issue_id: 'distribution_issue:01J00000000000000000000000',
						claimed_at: '2026-07-22T00:00:00.000Z'
					}
				]
			};
			const sealed = {
				...gate,
				state: 'sealed',
				closing_operation_id: '01J00000000000000000000000'
			};
			expect(() => compile()(admitted, gate, DISTRIBUTION)).not.toThrow();
			expect(() => compile()(admitted, gate, MANAGER)).not.toThrow();
			expect(() => compile()(sealed, gate, WAREHOUSE)).not.toThrow();
			expectForbidden(() => compile()(sealed, gate, DISTRIBUTION), /seal issue gate/);
			// CR-161 R3: registration_staff and supply_coordinator no longer hold the issue side.
			expectForbidden(() => compile()(admitted, gate, REGISTRATION), /open issue gate claims/);
			expectForbidden(
				() => compile()(admitted, gate, SUPPLY_COORDINATOR),
				/open issue gate claims/
			);
			expectForbidden(() => compile()(admitted, gate, WAREHOUSE), /open issue gate claims/);
			expectForbidden(
				() => compile()(sealed, gate, { name: 'ws2', roles: ['SH002:warehouse_staff'] }),
				/seal issue gate/
			);
		});

		it('rejects modifying request_id on existing batch', () => {
			const activating = batchDoc({ status: 'activating' });
			const tampered = batchDoc({
				status: 'activating',
				request_id: 'distribution_request:01JOTHER'
			});
			expectForbidden(
				() => compile()(tampered, activating, WAREHOUSE),
				/Cannot change request_id on distribution_batch/
			);
		});

		it('rejects stock_lot_reservation mutation from non-warehouse staff', () => {
			expectForbidden(
				() => compile()(resDoc(), null, REGISTRATION),
				/Only warehouse staff, shelter manager, or system admin can manage stock lot reservations/
			);
			expectForbidden(
				() => compile()(resDoc(), null, SUPPLY_COORDINATOR),
				/Only warehouse staff, shelter manager, or system admin can manage stock lot reservations/
			);
		});

		it('allows warehouse_staff to manage stock_lot_reservation', () => {
			expect(() => compile()(resDoc(), null, WAREHOUSE)).not.toThrow();
		});

		it('allows shelter_manager to manage stock_lot_reservation (direct issue, #837)', () => {
			expect(() => compile()(resDoc(), null, MANAGER)).not.toThrow();
		});

		it('rejects malformed reservation claims and non-authorized pending request edits', () => {
			expectForbidden(
				() =>
					compile()(
						resDoc({
							pending_claims: [
								{
									operation_id: 'op',
									request_id: 'distribution_request:01J',
									batch_id: 'distribution_batch:01J',
									item_id: 'item:soap',
									lot_ref: 'stock_ledger:OTHER',
									qty: '1',
									claimed_at: '2026-08-29T00:00:00.000Z'
								}
							]
						}),
						null,
						WAREHOUSE
					),
				/invalid pending claim/
			);
			expectForbidden(() => compile()(reqDoc(), null, KITCHEN), /can create distribution requests/);
		});

		it('rejects modifying purpose, headcount, buffer, or items on non-pending request', () => {
			const approving = reqDoc({
				status: 'approving',
				approval_operation_id: '01JOP',
				purpose: 'Initial',
				active_headcount_snapshot: '50',
				buffer_percent: 10
			});

			expectForbidden(
				() => compile()({ ...approving, purpose: 'Changed' }, approving, WAREHOUSE),
				/Cannot modify purpose on non-pending distribution_request/
			);
			expectForbidden(
				() => compile()({ ...approving, active_headcount_snapshot: '60' }, approving, WAREHOUSE),
				/Cannot modify active_headcount_snapshot on non-pending distribution_request/
			);
			expectForbidden(
				() => compile()({ ...approving, buffer_percent: 20 }, approving, WAREHOUSE),
				/Cannot modify buffer_percent on non-pending distribution_request/
			);
			expectForbidden(
				() =>
					compile()(
						{ ...approving, items: [{ item_id: 'item:other', requested_qty: '10', unit: 'bar' }] },
						approving,
						WAREHOUSE
					),
				/Cannot modify items on non-pending distribution_request/
			);
		});

		it('rejects replacing approval_operation_id during approving', () => {
			const approving = reqDoc({ status: 'approving', approval_operation_id: '01JOP1' });
			const replaced = reqDoc({ status: 'approving', approval_operation_id: '01JOP2' });
			expectForbidden(
				() => compile()(replaced, approving, WAREHOUSE),
				/Cannot replace approval_operation_id once approval is in progress/
			);
		});

		it('keeps payload and approval operation immutable through approval and rollback', () => {
			const approving = reqDoc({
				status: 'approving',
				approval_operation_id: '01JOP1',
				active_headcount_snapshot: '10',
				buffer_percent: 10
			});
			expectForbidden(
				() =>
					compile()({ ...approving, status: 'pending', purpose: 'Changed' }, approving, WAREHOUSE),
				/Cannot modify purpose/
			);
			expectForbidden(
				() =>
					compile()(
						{
							...approving,
							status: 'approved',
							approval_operation_id: '01JOP2',
							batch_id: 'distribution_batch:01J'
						},
						approving,
						WAREHOUSE
					),
				/Cannot replace approval_operation_id/
			);
			expectForbidden(
				() =>
					compile()(
						{ ...approving, status: 'pending', approval_operation_id: '01JOP2' },
						approving,
						WAREHOUSE
					),
				/Cannot replace approval_operation_id during rollback/
			);
		});

		it('rejects modifying items or allocations on distribution_batch after creation', () => {
			const activating = batchDoc();
			const modifiedItems = batchDoc({
				items: [{ item_id: 'item:soap', allocated_qty: '99', unit: 'bar' }]
			});
			const modifiedAllocs = batchDoc({
				allocations: [{ item_id: 'item:soap', lot_ref: 'stock_ledger:01J', qty: '99' }]
			});
			expectForbidden(
				() => compile()(modifiedItems, activating, WAREHOUSE),
				/Cannot modify items on distribution_batch/
			);
			expectForbidden(
				() => compile()(modifiedAllocs, activating, WAREHOUSE),
				/Cannot modify allocations on distribution_batch/
			);
		});

		it('rejects direct active batch creation', () => {
			expectForbidden(
				() => compile()(batchDoc({ status: 'active' }), null, WAREHOUSE),
				/start activating/
			);
		});
	});

	describe('distribution issue doc types access rules (Phase 3B)', () => {
		const MANAGER: UserCtx = { name: 'mgr', roles: ['shelter:SH001', 'shelter_manager'] };
		const ADMIN: UserCtx = { name: 'admin', roles: ['system_admin'] };
		const SUPPLY_COORDINATOR: UserCtx = {
			name: 'supply',
			roles: ['shelter:SH001', 'supply_coordinator']
		};

		const validIssue = {
			_id: 'distribution_issue:01JABCDEFGHJKMNPQRSTVWXYZ0',
			type: 'distribution_issue',
			...envelope,
			batch_id: 'distribution_batch:01JABCDEFGHJKMNPQRSTVWXYZ1',
			evacuee_id: 'evacuee:01JABCDEFGHJKMNPQRSTVWXYZ2',
			item_id: 'item:blanket',
			qty: '1',
			unit: 'ผืน',
			distribution_type_snapshot: 'one_time',
			eligibility_snapshot: {
				eligible: true,
				distribution_type: 'one_time',
				decision: 'first_receipt',
				had_previous_receipt: false,
				previous_receipt_count: 0
			},
			idempotency_key: 'idem-key-1',
			distributed_at: '2026-08-31T00:00:00.000Z',
			distributed_by: 'staff-1'
		};

		const validIdempotency = {
			_id: 'distribution_issue_idempotency:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
			type: 'distribution_issue_idempotency',
			...envelope,
			batch_id: 'distribution_batch:01JABCDEFGHJKMNPQRSTVWXYZ1',
			idempotency_key: 'idem-key-1',
			issue_id: 'distribution_issue:01JABCDEFGHJKMNPQRSTVWXYZ0',
			evacuee_id: 'evacuee:01JABCDEFGHJKMNPQRSTVWXYZ2',
			item_id: 'item:blanket',
			qty: '1'
		};

		const validCapacity = {
			_id: 'distribution_issue_capacity:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
			type: 'distribution_issue_capacity',
			...envelope,
			batch_id: 'distribution_batch:01JABCDEFGHJKMNPQRSTVWXYZ1',
			item_id: 'item:blanket',
			pending_claims: [
				{
					operation_id: 'op-1',
					issue_id: 'distribution_issue:01JABCDEFGHJKMNPQRSTVWXYZ0',
					batch_id: 'distribution_batch:01JABCDEFGHJKMNPQRSTVWXYZ1',
					item_id: 'item:blanket',
					qty: '1',
					claimed_at: '2026-08-31T00:00:00.000Z'
				}
			]
		};

		const validGuard = {
			_id: 'distribution_one_time_guard:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
			type: 'distribution_one_time_guard',
			...envelope,
			evacuee_id: 'evacuee:01JABCDEFGHJKMNPQRSTVWXYZ2',
			item_id: 'item:blanket',
			pending_claims: [
				{
					operation_id: 'op-1',
					issue_id: 'distribution_issue:01JABCDEFGHJKMNPQRSTVWXYZ0',
					evacuee_id: 'evacuee:01JABCDEFGHJKMNPQRSTVWXYZ2',
					item_id: 'item:blanket',
					claimed_at: '2026-08-31T00:00:00.000Z'
				}
			]
		};

		it('allows distribution_staff, shelter_manager, and system_admin to create distribution_issue', () => {
			expect(() => compile()(validIssue, null, DISTRIBUTION)).not.toThrow();
			expect(() => compile()(validIssue, null, MANAGER)).not.toThrow();
			expect(() => compile()(validIssue, null, ADMIN)).not.toThrow();
		});

		it.each([
			['registration_staff', REGISTRATION],
			['supply_coordinator', SUPPLY_COORDINATOR]
		])('rejects %s from creating distribution_issue (CR-161 R3)', (_role, userCtx) => {
			expectForbidden(
				() => compile()(validIssue, null, userCtx),
				/Only distribution staff, shelter manager, or system admin can write distribution issues/
			);
		});

		describe('isRole legacy flat-role scoping (CR-161 R1)', () => {
			const issueWith = (roles: string[]): void =>
				compile()(validIssue, null, { name: 'flat', roles });

			it('accepts a flat role when the only shelter scope is this shelter', () => {
				expect(() => issueWith(['shelter:SH001', 'distribution_staff'])).not.toThrow();
			});

			it('accepts a compound role even with several shelter scopes', () => {
				expect(() =>
					issueWith(['shelter:SH001', 'shelter:SH002', 'SH001:distribution_staff'])
				).not.toThrow();
			});

			it.each([
				['two shelter scopes', ['shelter:SH001', 'shelter:SH002', 'distribution_staff']],
				['no shelter scope', ['distribution_staff']],
				['another shelter scope', ['shelter:SH002', 'distribution_staff']]
			])('rejects a flat role with %s', (_case, roles) => {
				expectForbidden(() => issueWith(roles), /can write distribution issues/);
			});

			it('rejects a flat role scoped to SH002 when compiled for SH001 but accepts it for SH002', () => {
				const roles = ['shelter:SH002', 'distribution_staff'];
				expectForbidden(() => issueWith(roles), /can write distribution issues/);
				expect(() =>
					compile('SH002')({ ...validIssue, shelter_code: 'SH002' }, null, { name: 'flat', roles })
				).not.toThrow();
			});
		});

		it('rejects distribution_staff scoped to another shelter from creating distribution_issue', () => {
			const otherShelter: UserCtx = {
				name: 'dist2',
				roles: ['shelter:SH002', 'SH002:distribution_staff']
			};
			expectForbidden(
				() => compile()(validIssue, null, otherShelter),
				/Only distribution staff, shelter manager, or system admin can write distribution issues/
			);
		});

		it('rejects warehouse_staff from creating distribution_issue', () => {
			expectForbidden(
				() => compile()(validIssue, null, WAREHOUSE),
				/Only distribution staff, shelter manager, or system admin can write distribution issues/
			);
		});

		it('rejects updating an existing distribution_issue (append-only)', () => {
			expectForbidden(
				() => compile()({ ...validIssue, qty: '2' }, validIssue, DISTRIBUTION),
				/Cannot update append-only distribution_issue/
			);
		});

		it('rejects deleting an existing distribution_issue (append-only)', () => {
			expectForbidden(
				() => compile()({ ...validIssue, _deleted: true }, validIssue, DISTRIBUTION),
				/Cannot delete append-only distribution_issue/
			);
		});

		it('rejects type-changing update of distribution_issue', () => {
			expectForbidden(
				() => compile()({ ...validIssue, type: 'audit' }, validIssue, DISTRIBUTION),
				/Cannot update append-only distribution_issue/
			);
		});

		it('rejects distribution_issue with invalid positive qty', () => {
			expectForbidden(
				() => compile()({ ...validIssue, qty: '0' }, null, DISTRIBUTION),
				/positive qty decimal string/
			);
			expectForbidden(
				() => compile()({ ...validIssue, qty: '-1' }, null, DISTRIBUTION),
				/positive qty decimal string/
			);
		});

		it('rejects distribution_issue with invalid batch_id or evacuee_id prefix', () => {
			expectForbidden(
				() => compile()({ ...validIssue, batch_id: 'invalid:123' }, null, DISTRIBUTION),
				/valid batch_id/
			);
			expectForbidden(
				() => compile()({ ...validIssue, evacuee_id: 'invalid:123' }, null, DISTRIBUTION),
				/valid evacuee_id/
			);
		});

		it('rejects distribution_issue with invalid eligibility snapshot', () => {
			expectForbidden(
				() =>
					compile()(
						{
							...validIssue,
							eligibility_snapshot: {
								eligible: false,
								distribution_type: 'one_time',
								decision: 'repeat_rejected'
							}
						},
						null,
						DISTRIBUTION
					),
				/eligibility_snapshot is structurally invalid/
			);
		});

		it('allows valid repeat override snapshot matching repeat_override_reason', () => {
			const overrideIssue = {
				...validIssue,
				repeat_override_reason: 'lost',
				eligibility_snapshot: {
					eligible: true,
					distribution_type: 'one_time',
					decision: 'repeat_override',
					repeat_override_reason: 'lost',
					had_previous_receipt: true,
					previous_receipt_count: 1
				}
			};
			expect(() => compile()(overrideIssue, null, DISTRIBUTION)).not.toThrow();

			const mismatched = {
				...overrideIssue,
				repeat_override_reason: 'damaged'
			};
			expectForbidden(
				() => compile()(mismatched, null, DISTRIBUTION),
				/repeat_override_reason must match/
			);
		});

		it('manages distribution_issue_idempotency and enforces immutability', () => {
			expect(() => compile()(validIdempotency, null, DISTRIBUTION)).not.toThrow();
			for (const userCtx of [WAREHOUSE, REGISTRATION, SUPPLY_COORDINATOR]) {
				expectForbidden(
					() => compile()(validIdempotency, null, userCtx),
					/Only distribution staff, shelter manager, or system admin/
				);
			}
			expectForbidden(
				() => compile()({ ...validIdempotency, qty: '2' }, validIdempotency, DISTRIBUTION),
				/Cannot update append-only distribution_issue_idempotency documents/
			);
			expectForbidden(
				() =>
					compile()({ ...validIdempotency, item_id: 'item:other' }, validIdempotency, DISTRIBUTION),
				/Cannot update append-only distribution_issue_idempotency documents/
			);
		});

		it('manages distribution_issue_capacity and enforces immutability', () => {
			expect(() => compile()(validCapacity, null, DISTRIBUTION)).not.toThrow();
			for (const userCtx of [WAREHOUSE, REGISTRATION, SUPPLY_COORDINATOR]) {
				expectForbidden(
					() => compile()(validCapacity, null, userCtx),
					/Only distribution staff, shelter manager, or system admin/
				);
			}
			const mutated = {
				...validCapacity,
				item_id: 'item:other',
				pending_claims: [
					{
						...validCapacity.pending_claims[0],
						item_id: 'item:other'
					}
				]
			};
			expectForbidden(
				() => compile()(mutated, validCapacity, DISTRIBUTION),
				/Cannot change item_id on capacity record/
			);
		});

		it('manages distribution_one_time_guard and enforces immutability', () => {
			expect(() => compile()(validGuard, null, DISTRIBUTION)).not.toThrow();
			for (const userCtx of [WAREHOUSE, REGISTRATION, SUPPLY_COORDINATOR]) {
				expectForbidden(
					() => compile()(validGuard, null, userCtx),
					/Only distribution staff, shelter manager, or system admin/
				);
			}
			const mutated = {
				...validGuard,
				evacuee_id: 'evacuee:other',
				pending_claims: [
					{
						...validGuard.pending_claims[0],
						evacuee_id: 'evacuee:other'
					}
				]
			};
			expectForbidden(
				() => compile()(mutated, validGuard, DISTRIBUTION),
				/Cannot change evacuee_id on one-time guard/
			);
		});

		it('CR-119: rejects delete and immutable field mutations on protected item_category', () => {
			const protectedCategory: Doc = {
				_id: 'item_category:food',
				type: 'item_category',
				schema_v: 2,
				shelter_code: 'SH001',
				name: 'อาหารและวัตถุดิบ (Food Ingredients)',
				system_key: 'FOOD',
				default_class: 'CONSUMABLE',
				description: 'คำอธิบายเดิม',
				is_protected: true,
				created_at: '2026-09-15T00:00:00.000Z',
				updated_at: '2026-09-15T00:00:00.000Z',
				created_by: 'system'
			};

			const sysAdmin: UserCtx = { name: 'sa', roles: ['system_admin'] };

			// 1. Delete rejection
			expectForbidden(
				() => compile()({ _id: 'item_category:food', _deleted: true }, protectedCategory, sysAdmin),
				/Cannot delete system protected category/
			);

			// 2. system_key immutable
			expectForbidden(
				() => compile()({ ...protectedCategory, system_key: 'WATER' }, protectedCategory, sysAdmin),
				/system_key is immutable on protected categories/
			);

			// 3. default_class is editable (CR-140 amends CR-119 FR-04)
			expect(() =>
				compile()({ ...protectedCategory, default_class: 'DURABLE' }, protectedCategory, sysAdmin)
			).not.toThrow();

			// 4. is_protected flag removal rejected
			expectForbidden(
				() => compile()({ ...protectedCategory, is_protected: false }, protectedCategory, sysAdmin),
				/is_protected flag cannot be removed/
			);

			// 5. Updating name or description is permitted
			expect(() =>
				compile()(
					{
						...protectedCategory,
						name: 'อาหารและวัตถุดิบสด',
						description: 'คำอธิบายปรับปรุงใหม่'
					},
					protectedCategory,
					sysAdmin
				)
			).not.toThrow();

			// 6. _admin bypass
			const adminCtx: UserCtx = { name: 'admin', roles: ['_admin'] };
			expect(() =>
				compile()({ _id: 'item_category:food', _deleted: true }, protectedCategory, adminCtx)
			).not.toThrow();
		});
	});

	describe('requisition_ticket lifecycle and role rules (CR-121/CR-141, kitchen slice)', () => {
		const MANAGER: UserCtx = { name: 'mgr', roles: ['shelter:SH001', 'shelter_manager'] };

		function newTicket(over: Doc = {}): Doc {
			return {
				_id: 'requisition_ticket:01J',
				type: 'requisition_ticket',
				...envelope,
				schema_v: 1,
				created_by: 'kt',
				ticket_no: 'TKT-KITCHEN-0001',
				requisition_type: 'kitchen',
				status: 'PENDING_PICK',
				meal_plan_id: 'meal_plan:01J',
				source_location: 'warehouse:main',
				destination_location: 'kitchen',
				requested_by: 'kt',
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '0'
					}
				],
				...over
			};
		}

		it('accepts a new ticket from kitchen_staff with allocated_qty "0"', () => {
			expect(() => compile()(newTicket(), null, KITCHEN)).not.toThrow();
		});

		it('rejects a new ticket from a non-kitchen role', () => {
			expectForbidden(
				() => compile()(newTicket(), null, WAREHOUSE),
				/Only kitchen staff or system admin can open/
			);
		});

		it('a "food" requisition_type is not rejected by the kitchen-only guard (handled by the general CR-121 rule instead)', () => {
			expectForbidden(
				() => compile()(newTicket({ requisition_type: 'food' }), null, KITCHEN),
				/requisition_ticket id must be requisition_ticket:\{ulid\}/
			);
		});

		it('rejects a genuinely invalid requisition_type', () => {
			expectForbidden(
				() =>
					compile()(
						newTicket({
							_id: 'requisition_ticket:01J8Z9K5N7QXR3T6V8W0Y2A4B6',
							requisition_type: 'bogus'
						}),
						null,
						KITCHEN
					),
				/Invalid requisition_type: bogus/
			);
		});

		it('rejects a new ticket that already carries lifecycle metadata', () => {
			expectForbidden(
				() => compile()(newTicket({ approved_by: 'mgr' }), null, KITCHEN),
				/cannot contain lifecycle metadata/
			);
		});

		it('rejects a new ticket with a non-zero allocated_qty line', () => {
			expectForbidden(
				() =>
					compile()(
						newTicket({
							items: [
								{
									item_id: 'item_master:rice',
									item_name: 'ข้าวสาร',
									unit: 'kg',
									requested_qty: '30',
									allocated_qty: '5'
								}
							]
						}),
						null,
						KITCHEN
					),
				/must start allocated_qty "0"/
			);
		});

		it('warehouse_staff can allocate items while status stays PENDING_PICK', () => {
			const ticket = newTicket();
			const allocated = newTicket({
				items: [{ ...(ticket.items as Doc[])[0], allocated_qty: '30' }]
			});
			expect(() => compile()(allocated, ticket, WAREHOUSE)).not.toThrow();
		});

		it('kitchen_staff can edit its own requested_qty while status stays PENDING_PICK (CR-142)', () => {
			const ticket = newTicket();
			const edited = newTicket({
				items: [{ ...(ticket.items as Doc[])[0], requested_qty: '45' }]
			});
			expect(() => compile()(edited, ticket, KITCHEN)).not.toThrow();
		});

		it('rejects kitchen_staff changing allocated_qty on an existing line', () => {
			const ticket = newTicket();
			const edited = newTicket({
				items: [{ ...(ticket.items as Doc[])[0], allocated_qty: '30' }]
			});
			expectForbidden(
				() => compile()(edited, ticket, KITCHEN),
				/Kitchen staff cannot change allocated_qty/
			);
		});

		it('rejects kitchen_staff adding a new line with non-zero allocated_qty', () => {
			const ticket = newTicket();
			const edited = newTicket({
				items: [
					...(ticket.items as Doc[]),
					{
						item_id: 'item_master:oil',
						item_name: 'น้ำมัน',
						unit: 'l',
						requested_qty: '5',
						allocated_qty: '5'
					}
				]
			});
			expectForbidden(
				() => compile()(edited, ticket, KITCHEN),
				/new requisition_ticket items with allocated_qty "0"/
			);
		});

		it('kitchen_staff can add a new line with allocated_qty "0" and keep existing allocations', () => {
			const ticket = newTicket({
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '20'
					}
				]
			});
			const edited = newTicket({
				items: [
					{ ...(ticket.items as Doc[])[0], requested_qty: '40' },
					{
						item_id: 'item_master:oil',
						item_name: 'น้ำมัน',
						unit: 'l',
						requested_qty: '5',
						allocated_qty: '0'
					}
				]
			});
			expect(() => compile()(edited, ticket, KITCHEN)).not.toThrow();
		});

		it.each([
			['system_admin', ADMIN],
			[
				'warehouse_staff + kitchen_staff',
				{ name: 'both', roles: ['shelter:SH001', 'warehouse_staff', 'kitchen_staff'] }
			]
		] as [string, UserCtx][])('%s can change allocated_qty while PENDING_PICK', (_role, ctx) => {
			const ticket = newTicket();
			const allocated = newTicket({
				items: [{ ...(ticket.items as Doc[])[0], allocated_qty: '30' }]
			});
			expect(() => compile()(allocated, ticket, ctx)).not.toThrow();
		});

		it('rejects PENDING_PICK item updates from a role with neither warehouse_staff nor kitchen_staff', () => {
			const ticket = newTicket();
			const allocated = newTicket({
				items: [{ ...(ticket.items as Doc[])[0], allocated_qty: '30' }]
			});
			expectForbidden(
				() => compile()(allocated, ticket, REGISTRATION),
				/Only warehouse staff, supply coordinator, kitchen staff, or system admin can update requisition_ticket items/
			);
		});

		it('shelter_manager approves PENDING_PICK → READY_FOR_DISPATCH once every line is allocated', () => {
			const ticket = newTicket({
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '30'
					}
				]
			});
			const approved = { ...ticket, status: 'READY_FOR_DISPATCH', approved_by: 'mgr' };
			expect(() => compile()(approved, ticket, MANAGER)).not.toThrow();
		});

		it.each([
			['shelter_manager', MANAGER],
			['warehouse_staff', WAREHOUSE]
		])(
			'%s can approve and set allocated_qty in the same write (one-write approve)',
			(_name, user) => {
				const ticket = newTicket();
				const approved = {
					...ticket,
					status: 'READY_FOR_DISPATCH',
					approved_by: user.name,
					items: [{ ...(ticket.items as Doc[])[0], allocated_qty: '20' }]
				};
				expect(() => compile()(approved, ticket, user)).not.toThrow();
			}
		);

		it('rejects a one-write approve from kitchen_staff', () => {
			const ticket = newTicket();
			const approved = {
				...ticket,
				status: 'READY_FOR_DISPATCH',
				approved_by: KITCHEN.name,
				items: [{ ...(ticket.items as Doc[])[0], allocated_qty: '20' }]
			};
			expectForbidden(
				() => compile()(approved, ticket, KITCHEN),
				/Only warehouse staff, supply coordinator, shelter manager or system admin can approve/
			);
		});

		it('allows warehouse_staff to approve PENDING_PICK → READY_FOR_DISPATCH', () => {
			const ticket = newTicket({
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '30'
					}
				]
			});
			const approved = { ...ticket, status: 'READY_FOR_DISPATCH', approved_by: 'ws' };
			expect(() => compile()(approved, ticket, WAREHOUSE)).not.toThrow();
		});

		it('rejects approval from kitchen_staff', () => {
			const ticket = newTicket({
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '30'
					}
				]
			});
			const approved = { ...ticket, status: 'READY_FOR_DISPATCH', approved_by: 'kt' };
			expectForbidden(
				() => compile()(approved, ticket, KITCHEN),
				/Only warehouse staff, supply coordinator, shelter manager or system admin can approve/
			);
		});

		describe('approve with zero-allocated lines ("ไม่มีให้")', () => {
			const twoLines = (a: string, b: string) => {
				const base = (newTicket().items as Doc[])[0];
				return [
					{ ...base, allocated_qty: a },
					{ ...base, item_id: 'item_master:salt', item_name: 'เกลือ', allocated_qty: b }
				];
			};
			const pending = () => newTicket({ items: twoLines('0', '0') });
			const approveWith = (items: Doc[]) => ({
				...pending(),
				status: 'READY_FOR_DISPATCH',
				approved_by: 'mgr',
				items
			});

			it('allows approval when one line is 0 and another is > 0', () => {
				expect(() => compile()(approveWith(twoLines('20', '0')), pending(), MANAGER)).not.toThrow();
			});

			it('rejects approval when every line is 0', () => {
				expectForbidden(
					() => compile()(approveWith(twoLines('0', '0')), pending(), MANAGER),
					/At least one requisition_ticket item needs allocated_qty > 0/
				);
			});

			it.each(['-1', 'abc', '', '1.23456'])('rejects invalid allocated_qty %j', (bad) => {
				expectForbidden(
					() => compile()(approveWith(twoLines('20', bad)), pending(), MANAGER),
					/valid allocated_qty >= 0/
				);
			});
		});

		it('warehouse_staff dispatches READY_FOR_DISPATCH → IN_TRANSIT', () => {
			const ready = newTicket({
				status: 'READY_FOR_DISPATCH',
				approved_by: 'mgr',
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '30'
					}
				]
			});
			const dispatched = { ...ready, status: 'IN_TRANSIT', dispatched_by: 'ws' };
			expect(() => compile()(dispatched, ready, WAREHOUSE)).not.toThrow();
		});

		it('rejects dispatch from a non-warehouse role', () => {
			const ready = newTicket({ status: 'READY_FOR_DISPATCH', approved_by: 'mgr' });
			const dispatched = { ...ready, status: 'IN_TRANSIT', dispatched_by: 'kt' };
			expectForbidden(
				() => compile()(dispatched, ready, KITCHEN),
				/Only warehouse staff, supply coordinator or system admin can dispatch/
			);
		});

		it('kitchen_staff receives IN_TRANSIT → COMPLETED', () => {
			const inTransit = newTicket({
				status: 'IN_TRANSIT',
				approved_by: 'mgr',
				dispatched_by: 'ws'
			});
			const received = { ...inTransit, status: 'COMPLETED', received_by: 'kt' };
			expect(() => compile()(received, inTransit, KITCHEN)).not.toThrow();
		});

		it('rejects a double-receive (COMPLETED is terminal)', () => {
			const completed = newTicket({
				status: 'COMPLETED',
				approved_by: 'mgr',
				dispatched_by: 'ws',
				received_by: 'kt'
			});
			expectForbidden(
				() => compile()({ ...completed, received_by: 'kt2' }, completed, KITCHEN),
				/Invalid requisition_ticket transition from COMPLETED to COMPLETED/
			);
		});

		it('rejects a direct PENDING_PICK → COMPLETED jump (no one-click approve)', () => {
			const ticket = newTicket({
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '30'
					}
				]
			});
			const completed = {
				...ticket,
				status: 'COMPLETED',
				approved_by: 'mgr',
				dispatched_by: 'mgr',
				received_by: 'mgr'
			};
			expectForbidden(
				() => compile()(completed, ticket, MANAGER),
				/Invalid requisition_ticket transition from PENDING_PICK to COMPLETED/
			);
		});

		// supply_coordinator is the warehouse alias on the client (isWarehouseStaff) — the
		// kitchen carve-out must accept it at every warehouse step.
		describe('supply_coordinator acts as warehouse on kitchen tickets', () => {
			const SC: UserCtx = { name: 'sc', roles: ['shelter:SH001', 'supply_coordinator'] };
			const allocatedLine = {
				item_id: 'item_master:rice',
				item_name: 'ข้าวสาร',
				unit: 'kg',
				requested_qty: '30',
				allocated_qty: '30'
			};

			it('can allocate while PENDING_PICK', () => {
				const ticket = newTicket();
				expect(() => compile()(newTicket({ items: [allocatedLine] }), ticket, SC)).not.toThrow();
			});

			it('can approve PENDING_PICK → READY_FOR_DISPATCH (one write with allocations)', () => {
				const ticket = newTicket();
				const approved = newTicket({
					items: [allocatedLine],
					status: 'READY_FOR_DISPATCH',
					approved_by: 'sc'
				});
				expect(() => compile()(approved, ticket, SC)).not.toThrow();
			});

			it('can dispatch READY_FOR_DISPATCH → IN_TRANSIT', () => {
				const ready = newTicket({
					status: 'READY_FOR_DISPATCH',
					approved_by: 'mgr',
					items: [allocatedLine]
				});
				const dispatched = { ...ready, status: 'IN_TRANSIT', dispatched_by: 'sc' };
				expect(() => compile()(dispatched, ready, SC)).not.toThrow();
			});

			it('can cancel while PENDING_PICK and READY_FOR_DISPATCH', () => {
				const pending = newTicket();
				expect(() => compile()({ ...pending, status: 'CANCELLED' }, pending, SC)).not.toThrow();
				const ready = newTicket({
					status: 'READY_FOR_DISPATCH',
					approved_by: 'mgr',
					items: [allocatedLine]
				});
				expect(() => compile()({ ...ready, status: 'CANCELLED' }, ready, SC)).not.toThrow();
			});

			it('a kitchen_staff + supply_coordinator user may change allocated_qty', () => {
				const both: UserCtx = {
					name: 'ks',
					roles: ['shelter:SH001', 'kitchen_staff', 'supply_coordinator']
				};
				const ticket = newTicket();
				expect(() => compile()(newTicket({ items: [allocatedLine] }), ticket, both)).not.toThrow();
			});

			it('still cannot receive (kitchen only)', () => {
				const transit = newTicket({
					status: 'IN_TRANSIT',
					approved_by: 'mgr',
					dispatched_by: 'ws',
					items: [allocatedLine]
				});
				expectForbidden(
					() => compile()({ ...transit, status: 'COMPLETED', received_by: 'sc' }, transit, SC),
					/Only kitchen staff or system admin can receive/
				);
			});
		});

		it('kitchen_staff can cancel while PENDING_PICK', () => {
			const ticket = newTicket();
			const cancelled = { ...ticket, status: 'CANCELLED' };
			expect(() => compile()(cancelled, ticket, KITCHEN)).not.toThrow();
		});

		it('rejects cancel from a role with no ticket authority', () => {
			const ticket = newTicket();
			const cancelled = { ...ticket, status: 'CANCELLED' };
			expectForbidden(() => compile()(cancelled, ticket, REGISTRATION), /Not authorized to cancel/);
		});

		it('rejects changing meal_plan_id once created', () => {
			const ticket = newTicket();
			expectForbidden(
				() => compile()({ ...ticket, meal_plan_id: 'meal_plan:other' }, ticket, WAREHOUSE),
				/Cannot change meal_plan_id/
			);
		});

		it('rejects modifying items while dispatching (items freeze once past PENDING_PICK)', () => {
			const ready = newTicket({
				status: 'READY_FOR_DISPATCH',
				approved_by: 'mgr',
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '30'
					}
				]
			});
			const tampered = {
				...ready,
				status: 'IN_TRANSIT',
				dispatched_by: 'ws',
				items: [{ ...(ready.items as Doc[])[0], allocated_qty: '999' }]
			};
			expectForbidden(
				() => compile()(tampered, ready, WAREHOUSE),
				/Cannot modify requisition_ticket items once past PENDING_PICK/
			);
		});

		it.each(['requisition_ticket'])('includes %s in the allowed whitelist', (type) => {
			expect(buildValidateDocUpdate('SH001')).toContain(`'${type}'`);
		});
	});

	describe('Ticket-era Flow 2 VDU rules (Rules 12-14 / CR-121)', () => {
		const SUPPLY_COORD: UserCtx = { name: 'sc', roles: ['shelter:SH001', 'supply_coordinator'] };

		const validTicket = {
			_id: 'requisition_ticket:01J00000000000000000000001',
			type: 'requisition_ticket',
			schema_v: 1,
			shelter_code: 'SH001',
			created_at: '2026-09-01T00:00:00.000Z',
			updated_at: '2026-09-01T00:00:00.000Z',
			created_by: WAREHOUSE.name,
			ticket_no: 'TKT-FOOD-0001',
			requisition_type: 'food',
			status: 'PENDING_PICK',
			meal: 'lunch',
			source_location: 'warehouse:main',
			destination_location: 'distribution_point:tent_a',
			requested_by: WAREHOUSE.name,
			items: [
				{
					item_id: 'item:cooked_rice',
					item_name: 'Rice',
					type_class: 'CONSUMABLE',
					requested_qty: '50',
					allocated_qty: '50'
				}
			]
		};

		const validFoodLog = {
			_id: 'distribution_log:01J00000000000000000000001',
			type: 'distribution_log',
			schema_v: 1,
			shelter_code: 'SH001',
			created_at: '2026-09-01T00:00:00.000Z',
			updated_at: '2026-09-01T00:00:00.000Z',
			created_by: DISTRIBUTION.name,
			ticket_id: 'requisition_ticket:01J00000000000000000000001',
			item_id: 'item:cooked_rice',
			qty: '2',
			recipient_type: 'evacuee',
			recipient_id: 'evacuee:01J00000000000000000000001',
			household_id: 'household:01J00000000000000000000001',
			meal: 'lunch',
			is_returnable: false,
			status: 'fulfilled',
			is_override: false,
			distributed_at: '2026-09-01T00:00:00.000Z',
			distributed_by: DISTRIBUTION.name
		};

		const validReturnableLog = {
			...validFoodLog,
			_id: 'distribution_log:01J00000000000000000000002',
			item_id: 'item:wheelchair',
			is_returnable: true,
			status: 'active'
		};

		const validPool = {
			_id: 'bulk_return_pool:01J00000000000000000000001',
			type: 'bulk_return_pool',
			schema_v: 1,
			shelter_code: 'SH001',
			created_at: '2026-09-01T00:00:00.000Z',
			updated_at: '2026-09-01T00:00:00.000Z',
			created_by: 'user:wh1',
			item_id: 'item:cot',
			stock_ledger_id: 'stock_ledger:01J00000000000000000000001',
			total_received_qty: '20',
			claimed_qty: '0',
			unclaimed_quota: '20',
			status: 'ACTIVE'
		};

		describe('requisition_ticket VDU validation', () => {
			const ticketFor = (creator: UserCtx, over: Doc = {}): Doc => ({
				...validTicket,
				created_by: creator.name,
				requested_by: creator.name,
				...over
			});

			it('allows creating valid requisition_ticket in PENDING_PICK', () => {
				expect(() => compile()(validTicket, null, WAREHOUSE)).not.toThrow();
			});

			describe('service_date (draft-food-ticket-service-date)', () => {
				const v2Food = { ...validTicket, schema_v: 2, service_date: '2026-09-02' };

				it('accepts a schema_v 2 food ticket with its service day', () => {
					expect(() => compile()(v2Food, null, WAREHOUSE)).not.toThrow();
				});

				it('requires a well-formed service day on a schema_v 2 food ticket', () => {
					const { service_date: _omit, ...missing } = v2Food;
					void _omit;
					expectForbidden(
						() => compile()(missing, null, WAREHOUSE),
						/Food requisition_ticket requires service_date/
					);
					expectForbidden(
						() => compile()({ ...v2Food, service_date: '2/9/2026' }, null, WAREHOUSE),
						/must be YYYY-MM-DD/
					);
				});

				it('keeps transfer tickets on schema_v 1', () => {
					const { service_date: _omit, ...noDay } = v2Food;
					void _omit;
					expectForbidden(
						() =>
							compile()(
								{
									...noDay,
									ticket_no: 'TKT-TRANSFER-0001',
									requisition_type: 'transfer',
									meal: undefined
								},
								null,
								WAREHOUSE
							),
						/Unsupported requisition_ticket schema version/
					);
				});

				it('keeps service_date off non-food tickets', () => {
					expectForbidden(
						() =>
							compile()(
								{
									...v2Food,
									ticket_no: 'TKT-SUPPLIES-0001',
									requisition_type: 'supplies',
									meal: undefined
								},
								null,
								WAREHOUSE
							),
						/Only food requisition_ticket carries service_date/
					);
				});

				it('keeps the service day fixed once the ticket exists', () => {
					expectForbidden(
						() => compile()({ ...v2Food, service_date: '2026-09-03' }, v2Food, WAREHOUSE),
						/requisition_ticket.service_date is immutable/
					);
				});
			});

			it('rejects creating ticket with non-PENDING_PICK status', () => {
				expectForbidden(
					() => compile()({ ...validTicket, status: 'DISTRIBUTING' }, null, WAREHOUSE),
					/Initial requisition_ticket status must be PENDING_PICK/
				);
			});

			it('rejects invalid requisition_type or empty items', () => {
				expectForbidden(
					() => compile()({ ...validTicket, requisition_type: 'invalid' }, null, WAREHOUSE),
					/Invalid requisition_type/
				);
				expectForbidden(
					() => compile()({ ...validTicket, items: [] }, null, WAREHOUSE),
					/must have at least one item/
				);
			});

			it('rejects duplicate item_id lines', () => {
				expectForbidden(
					() =>
						compile()(
							{
								...validTicket,
								items: [
									validTicket.items[0],
									{ ...validTicket.items[0], item_name: 'Rice duplicate' }
								]
							},
							null,
							WAREHOUSE
						),
					/requisition_ticket item_id values must be unique/
				);
			});

			it('allows legal status transition and rejects illegal transition', () => {
				const ready = { ...validTicket, status: 'READY_FOR_DISPATCH', approved_by: MANAGER.name };
				expect(() => compile()(ready, validTicket, MANAGER)).not.toThrow();

				const illegal = { ...validTicket, status: 'DISTRIBUTING' };
				expectForbidden(
					() => compile()(illegal, validTicket, WAREHOUSE),
					/Illegal requisition_ticket transition/
				);
			});

			it('rejects mutating immutable ticket fields', () => {
				expectForbidden(
					() => compile()({ ...validTicket, ticket_no: 'FORGED' }, validTicket, WAREHOUSE),
					/requisition_ticket.ticket_no is immutable/
				);
				expectForbidden(
					() => compile()({ ...validTicket, requisition_type: 'supplies' }, validTicket, WAREHOUSE),
					/requisition_ticket.requisition_type is immutable/
				);
			});

			it('rejects decreasing requested_qty post DISTRIBUTING', () => {
				const distributing = { ...validTicket, status: 'DISTRIBUTING' };
				const decreased = {
					...distributing,
					items: [{ ...distributing.items[0], requested_qty: '20' }]
				};
				expectForbidden(
					() => compile()(decreased, distributing, WAREHOUSE),
					/requested_qty cannot be decreased or removed after DISTRIBUTING/
				);
			});

			it('allows only allocation changes during a PENDING_PICK self-update', () => {
				const allocated = {
					...validTicket,
					items: [{ ...validTicket.items[0], allocated_qty: '40' }]
				};
				expect(() => compile()(allocated, validTicket, WAREHOUSE)).not.toThrow();
				expectForbidden(
					() =>
						compile()(
							{ ...allocated, items: [{ ...allocated.items[0], requested_qty: '40' }] },
							validTicket,
							WAREHOUSE
						),
					/PENDING_PICK allocation cannot change ticket item content/
				);
				expectForbidden(
					() =>
						compile()(
							{ ...allocated, destination_location: 'distribution_point:other' },
							validTicket,
							WAREHOUSE
						),
					/PENDING_PICK self-updates may only change item allocation quantities/
				);
				expectForbidden(
					() =>
						compile()(
							{
								...allocated,
								items: [{ ...allocated.items[0], item_id: 'item:other' }]
							},
							validTicket,
							WAREHOUSE
						),
					/PENDING_PICK allocation cannot change ticket item content/
				);
			});

			it('allows PENDING_PICK allocation update when oldDoc contains CouchDB _revisions metadata', () => {
				// CouchDB injects `_revisions` into oldDoc during validate_doc_update,
				// whereas client PUT payloads omit it.
				const oldDocWithRevisions = {
					...validTicket,
					items: [{ ...validTicket.items[0], requested_qty: '120', allocated_qty: '120' }],
					_revisions: {
						start: 1,
						ids: ['9f074e91ec73990aedb5e46a117186d0']
					}
				};
				const newDocWithoutRevisions = {
					...validTicket,
					updated_at: '2026-09-01T00:05:00.000Z',
					items: [{ ...validTicket.items[0], requested_qty: '120', allocated_qty: '100' }]
				};

				// Valid allocation 120 -> 100 must be accepted
				expect(() =>
					compile()(newDocWithoutRevisions, oldDocWithRevisions, WAREHOUSE)
				).not.toThrow();

				// Unrelated business field mutation (e.g. destination_location) must still be rejected
				expectForbidden(
					() =>
						compile()(
							{ ...newDocWithoutRevisions, destination_location: 'distribution_point:other' },
							oldDocWithRevisions,
							WAREHOUSE
						),
					/PENDING_PICK self-updates may only change item allocation quantities/
				);
			});

			it('enforces ticket-create roles and binds both creation actors', () => {
				expect(() => compile()(ticketFor(MANAGER), null, MANAGER)).not.toThrow();
				expect(() => compile()(ticketFor(ADMIN), null, ADMIN)).not.toThrow();
				expectForbidden(
					() => compile()(ticketFor(REGISTRATION), null, REGISTRATION),
					/can create requisition_tickets/
				);
				expectForbidden(
					() => compile()(ticketFor(KITCHEN), null, KITCHEN),
					/can create requisition_tickets/
				);
				expectForbidden(
					() => compile()({ ...ticketFor(WAREHOUSE), created_by: 'mallory' }, null, WAREHOUSE),
					/created_by and requested_by must match/
				);
			});

			describe('CR-179 Step 2 approve roles (non-kitchen)', () => {
				const pending = () => ticketFor(WAREHOUSE);
				const approvedBy = (user: UserCtx) => ({
					...pending(),
					status: 'READY_FOR_DISPATCH',
					approved_by: user.name
				});

				it.each([
					['warehouse_staff', WAREHOUSE],
					['supply_coordinator', SUPPLY_COORD],
					['shelter_manager', MANAGER],
					['system_admin', ADMIN]
				] as [string, UserCtx][])(
					'allows %s to approve PENDING_PICK -> READY_FOR_DISPATCH',
					(_r, user) => {
						expect(() => compile()(approvedBy(user), pending(), user)).not.toThrow();
					}
				);

				it.each([
					['kitchen_staff', KITCHEN],
					['registration_staff', REGISTRATION],
					['distribution_staff', DISTRIBUTION]
				] as [string, UserCtx][])('rejects %s approving', (_r, user) => {
					expectForbidden(
						() => compile()(approvedBy(user), pending(), user),
						/can approve requisition_tickets/
					);
				});

				it('rejects warehouse_staff scoped to another shelter', () => {
					const other: UserCtx = { name: 'ws2', roles: ['shelter:SH999', 'warehouse_staff'] };
					expectForbidden(() => compile()(approvedBy(other), pending(), other), /.+/);
				});
			});

			it('gates ticket transitions, binds newly introduced actors, and preserves prior provenance', () => {
				const pending = ticketFor(WAREHOUSE);
				const ready = { ...pending, status: 'READY_FOR_DISPATCH', approved_by: MANAGER.name };
				expect(() => compile()(ready, pending, MANAGER)).not.toThrow();
				expectForbidden(
					() => compile()(ready, pending, REGISTRATION),
					/can approve requisition_tickets/
				);
				expectForbidden(
					() => compile()({ ...ready, approved_by: 'mallory' }, pending, MANAGER),
					/approved_by must match/
				);
				expectForbidden(
					() => compile()({ ...ready, created_by: 'mallory' }, pending, MANAGER),
					/created_by is immutable/
				);

				const inTransit = { ...ready, status: 'IN_TRANSIT', dispatched_by: WAREHOUSE.name };
				expect(() => compile()(inTransit, ready, WAREHOUSE)).not.toThrow();
				expectForbidden(
					() => compile()(inTransit, ready, REGISTRATION),
					/can dispatch requisition_tickets/
				);
				expectForbidden(
					() => compile()({ ...inTransit, dispatched_by: 'mallory' }, ready, WAREHOUSE),
					/dispatched_by must match/
				);

				const distributing = {
					...inTransit,
					status: 'DISTRIBUTING',
					received_by: DISTRIBUTION.name
				};
				expect(() => compile()(distributing, inTransit, DISTRIBUTION)).not.toThrow();
				expect(() =>
					compile()({ ...distributing, received_by: MANAGER.name }, inTransit, MANAGER)
				).not.toThrow();
				// CR-161 R3: registration_staff and supply_coordinator no longer receive at points.
				for (const actor of [REGISTRATION, SUPPLY_COORD]) {
					expectForbidden(
						() => compile()({ ...distributing, received_by: actor.name }, inTransit, actor),
						/can receive requisition_tickets at distribution points/
					);
				}
				expectForbidden(
					() => compile()(distributing, inTransit, WAREHOUSE),
					/can receive requisition_tickets at distribution points/
				);
				expectForbidden(
					() => compile()({ ...distributing, received_by: 'mallory' }, inTransit, DISTRIBUTION),
					/received_by must match/
				);
				expect(() =>
					compile()(
						{ ...pending, status: 'READY_FOR_DISPATCH', approved_by: ADMIN.name },
						pending,
						ADMIN
					)
				).not.toThrow();
			});

			it('keeps amendment history append-only and binds appended amendment actors', () => {
				const distributing = {
					...ticketFor(WAREHOUSE, { status: 'DISTRIBUTING' }),
					approved_by: MANAGER.name,
					dispatched_by: WAREHOUSE.name,
					received_by: DISTRIBUTION.name,
					items: [{ ...validTicket.items[0], allocated_qty: '51' }],
					amendments: [
						{
							amendment_id: '01J00000000000000000000002',
							item_id: 'item:cooked_rice',
							added_qty: '1',
							amended_at: '2026-09-01T01:00:00.000Z',
							amended_by: WAREHOUSE.name
						}
					]
				};
				const appended = {
					...distributing,
					items: [{ ...distributing.items[0], allocated_qty: '52' }],
					amendments: [
						...distributing.amendments,
						{
							amendment_id: '01J00000000000000000000003',
							item_id: 'item:cooked_rice',
							added_qty: '1',
							amended_at: '2026-09-01T02:00:00.000Z',
							amended_by: WAREHOUSE.name
						}
					]
				};
				expect(() => compile()(appended, distributing, WAREHOUSE)).not.toThrow();
				expectForbidden(
					() =>
						compile()(
							{
								...appended,
								amendments: [{ ...appended.amendments[0], added_qty: '2' }, appended.amendments[1]]
							},
							distributing,
							WAREHOUSE
						),
					/amendment history is immutable/
				);
				expectForbidden(
					() =>
						compile()(
							{
								...appended,
								amendments: [
									...distributing.amendments,
									{ ...appended.amendments[1], amended_by: 'mallory' }
								]
							},
							distributing,
							WAREHOUSE
						),
					/New requisition_ticket amendments must bind/
				);
				const noAmendment = {
					...distributing,
					items: [{ ...distributing.items[0], allocated_qty: '53' }]
				};
				expectForbidden(
					() => compile()(noAmendment, distributing, WAREHOUSE),
					/must append exactly one amendment/
				);
				const mismatchedDelta = {
					...distributing,
					items: [{ ...distributing.items[0], allocated_qty: '53' }],
					amendments: [...distributing.amendments, { ...appended.amendments[1], added_qty: '1' }]
				};
				expectForbidden(
					() => compile()(mismatchedDelta, distributing, WAREHOUSE),
					/allocated_qty delta must equal appended amendment added_qty/
				);
				expectForbidden(
					() => compile()({ ...appended, amendments: [] }, distributing, WAREHOUSE),
					/amendments must be append-only/
				);
			});

			it('authorizes warehouse return and transfer completion with the physical-receipt capability', () => {
				const distributing = ticketFor(WAREHOUSE, { status: 'DISTRIBUTING' });
				const shiftClosed = { ...distributing, status: 'SHIFT_CLOSED' };
				expect(() => compile()(shiftClosed, distributing, DISTRIBUTION)).not.toThrow();
				for (const actor of [REGISTRATION, SUPPLY_COORD]) {
					expectForbidden(
						() => compile()(shiftClosed, distributing, actor),
						/can close requisition_ticket shifts/
					);
				}
				expectForbidden(
					() => compile()(shiftClosed, distributing, WAREHOUSE),
					/can close requisition_ticket shifts/
				);
				const returnPending = { ...shiftClosed, status: 'RETURN_PENDING_RECEIPT' };
				expect(() => compile()(returnPending, shiftClosed, DISTRIBUTION)).not.toThrow();
				for (const actor of [REGISTRATION, SUPPLY_COORD]) {
					expectForbidden(
						() => compile()(returnPending, shiftClosed, actor),
						/can submit or complete requisition_ticket shifts/
					);
				}
				const pendingReceipt = ticketFor(WAREHOUSE, { status: 'RETURN_PENDING_RECEIPT' });
				const receiptComplete = { ...pendingReceipt, status: 'RETURN_COMPLETED' };
				expect(() => compile()(receiptComplete, pendingReceipt, WAREHOUSE)).not.toThrow();
				expectForbidden(
					() => compile()(receiptComplete, pendingReceipt, DISTRIBUTION),
					/can receive warehouse returns/
				);
				const transfer = ticketFor(WAREHOUSE, {
					requisition_type: 'transfer',
					status: 'IN_TRANSIT'
				});
				expect(() =>
					compile()({ ...transfer, status: 'COMPLETED' }, transfer, WAREHOUSE)
				).not.toThrow();
				expectForbidden(
					() => compile()({ ...transfer, status: 'COMPLETED' }, transfer, REGISTRATION),
					/can complete transfer requisition_tickets/
				);
				expect(() =>
					compile()({ ...receiptComplete, status: 'COMPLETED' }, receiptComplete, WAREHOUSE)
				).not.toThrow();
			});
		});

		describe('distribution_log VDU validation', () => {
			const logFor = (issuer: UserCtx, over: Doc = {}): Doc => ({
				...validFoodLog,
				created_by: issuer.name,
				distributed_by: issuer.name,
				...over
			});

			it('allows valid consumable and returnable distribution_log creation', () => {
				expect(() => compile()(validFoodLog, null, DISTRIBUTION)).not.toThrow();
				expect(() => compile()(validReturnableLog, null, DISTRIBUTION)).not.toThrow();
			});

			describe('recipient_qr_override (CR-233 A1, schema_v 3)', () => {
				const audit = {
					issued_at: '2026-11-08T06:52:00.000Z',
					current_printed_at: '2026-11-08T06:53:00.000Z',
					overridden_by: DISTRIBUTION.name,
					overridden_at: '2026-11-08T07:00:00.000Z'
				};
				const overridden = (over: Doc = {}): Doc => ({
					...validFoodLog,
					schema_v: 3,
					recipient_qr_override: audit,
					...over
				});

				it('allows an evacuee handout with the audit on schema_v 3, null issued_at included', () => {
					expect(() => compile()(overridden(), null, DISTRIBUTION)).not.toThrow();
					expect(() =>
						compile()(
							overridden({ recipient_qr_override: { ...audit, issued_at: null } }),
							null,
							DISTRIBUTION
						)
					).not.toThrow();
				});

				it('rejects the audit below schema_v 3, on a non-evacuee and when malformed', () => {
					expectForbidden(
						() => compile()(overridden({ schema_v: 2 }), null, DISTRIBUTION),
						/recipient_qr_override requires schema_v 3/
					);
					const outside: Doc = overridden({ recipient_type: 'outside' });
					delete outside.recipient_id;
					delete outside.household_id;
					expectForbidden(
						() => compile()(outside, null, DISTRIBUTION),
						/applies to evacuee recipients only/
					);
					expectForbidden(
						() =>
							compile()(
								overridden({ recipient_qr_override: { ...audit, overridden_by: '' } }),
								null,
								DISTRIBUTION
							),
						/recipient_qr_override must be/
					);
				});

				it('rejects an overridden_by that is not the creating actor (FR-EQR-48)', () => {
					expectForbidden(
						() =>
							compile()(
								overridden({ recipient_qr_override: { ...audit, overridden_by: 'someone-else' } }),
								null,
								DISTRIBUTION
							),
						/overridden_by must match the current actor/
					);
				});

				it('refuses to edit or remove the audit after issuance', () => {
					const stored = overridden();
					expectForbidden(
						() =>
							compile()(
								{ ...stored, recipient_qr_override: { ...audit, overridden_by: 'x' } },
								stored,
								DISTRIBUTION
							),
						/recipient_qr_override is immutable/
					);
					const stripped: Doc = { ...stored };
					delete stripped.recipient_qr_override;
					expectForbidden(
						() => compile()(stripped, stored, DISTRIBUTION),
						/recipient_qr_override is immutable/
					);
				});

				it('does not allow an existing log to gain the audit later (2 -> 3)', () => {
					const stored = { ...validFoodLog, schema_v: 2 };
					expectForbidden(
						() => compile()(overridden(), stored, DISTRIBUTION),
						/recipient_qr_override is immutable/
					);
				});
			});

			it('accepts a staff recipient only with a user: recipient_id', () => {
				const staffLog = (recipient_id?: string | null): Doc => {
					const log: Doc = { ...validFoodLog, recipient_type: 'staff' };
					delete log.household_id;
					if (recipient_id === undefined) delete log.recipient_id;
					else log.recipient_id = recipient_id;
					return log;
				};
				expect(() => compile()(staffLog('user:somchai'), null, DISTRIBUTION)).not.toThrow();
				for (const bad of [undefined, null, 'user:', 'volunteer:x', 'evacuee:x']) {
					expectForbidden(
						() => compile()(staffLog(bad), null, DISTRIBUTION),
						/staff recipient_id is required/
					);
				}
			});

			it('accepts collected_by_recipient_id only as another evacuee and keeps it immutable (#1154)', () => {
				const collector = 'evacuee:01J0000000000000000000000C';
				const collected = { ...validFoodLog, collected_by_recipient_id: collector };
				expect(() => compile()(collected, null, DISTRIBUTION)).not.toThrow();
				for (const bad of [validFoodLog.recipient_id, 'volunteer:x', 42]) {
					expectForbidden(
						() =>
							compile()({ ...validFoodLog, collected_by_recipient_id: bad }, null, DISTRIBUTION),
						/collected_by_recipient_id must be another evacuee/
					);
				}
				expectForbidden(
					() =>
						compile()(
							{ ...collected, collected_by_recipient_id: 'evacuee:01J0000000000000000000000D' },
							collected,
							DISTRIBUTION
						),
					/collected_by_recipient_id is immutable/
				);
			});

			it('rejects hard-delete of distribution_log', () => {
				expectForbidden(
					() => compile()({ _id: validFoodLog._id, _deleted: true }, validFoodLog, DISTRIBUTION),
					/Cannot delete distribution_log documents/
				);
			});

			it('rejects mutating immutable issuance fields', () => {
				expectForbidden(
					() => compile()({ ...validFoodLog, qty: '5' }, validFoodLog, DISTRIBUTION),
					/distribution_log.qty is immutable after issuance/
				);
				expectForbidden(
					() =>
						compile()(
							{ ...validFoodLog, ticket_id: 'requisition_ticket:01J99999999999999999999999' },
							validFoodLog,
							DISTRIBUTION
						),
					/distribution_log.ticket_id is immutable after issuance/
				);
			});

			it('allows valid return on returnable log and rejects invalid return', () => {
				const returned = {
					...validReturnableLog,
					status: 'returned',
					qty_returned: '2',
					clear_reason: 'routine',
					returned_at: '2026-09-01T01:00:00.000Z',
					returned_by: WAREHOUSE.name
				};
				expect(() => compile()(returned, validReturnableLog, WAREHOUSE)).not.toThrow();

				// Missing returned_at
				expectForbidden(
					() => compile()({ ...returned, returned_at: undefined }, validReturnableLog, WAREHOUSE),
					/Loan clear status requires return audit fields/
				);
			});

			it('allows void with audit fields and rejects void without audit fields', () => {
				const voided = {
					...validFoodLog,
					status: 'voided',
					voided_at: '2026-09-01T01:00:00.000Z',
					voided_by: DISTRIBUTION.name
				};
				expect(() => compile()(voided, validFoodLog, DISTRIBUTION)).not.toThrow();
				for (const actor of [REGISTRATION, SUPPLY_COORD]) {
					expectForbidden(
						() => compile()({ ...voided, voided_by: actor.name }, validFoodLog, actor),
						/can void distribution logs/
					);
				}

				expectForbidden(
					() => compile()({ ...voided, voided_at: undefined }, validFoodLog, DISTRIBUTION),
					/Voided logs require void audit fields/
				);
			});

			it('rejects voiding loans once return or clear activity has begun', () => {
				const partiallyReturned = {
					...validReturnableLog,
					status: 'partially_returned',
					qty_returned: '1',
					clear_reason: 'routine',
					returned_at: '2026-09-01T01:00:00.000Z',
					returned_by: WAREHOUSE.name
				};
				const voided = {
					...partiallyReturned,
					status: 'voided',
					voided_at: '2026-09-01T02:00:00.000Z',
					voided_by: 'user:staff1'
				};
				expectForbidden(
					() => compile()(voided, partiallyReturned, DISTRIBUTION),
					/Cannot void a distribution_log after return or clear activity has begun/
				);
			});

			it('enforces log creation roles and issuance actor binding', () => {
				expect(() => compile()(logFor(ADMIN), null, ADMIN)).not.toThrow();
				expect(() => compile()(logFor(DISTRIBUTION), null, DISTRIBUTION)).not.toThrow();
				expect(() => compile()(logFor(MANAGER), null, MANAGER)).not.toThrow();
				// CR-161 R3: registration_staff and supply_coordinator no longer issue.
				for (const actor of [WAREHOUSE, REGISTRATION, SUPPLY_COORD]) {
					expectForbidden(
						() => compile()(logFor(actor), null, actor),
						/can create distribution logs/
					);
				}
				expectForbidden(
					() =>
						compile()({ ...logFor(DISTRIBUTION), distributed_by: 'mallory' }, null, DISTRIBUTION),
					/created_by and distributed_by must match/
				);
			});

			it('enforces transition-specific log roles and preserves issuance actors', () => {
				const active = logFor(DISTRIBUTION, {
					_id: 'distribution_log:01J00000000000000000000003',
					item_id: 'item:wheelchair',
					is_returnable: true,
					status: 'active'
				});
				const routineReturn = {
					...active,
					status: 'returned',
					qty_returned: '2',
					clear_reason: 'routine',
					returned_at: '2026-09-01T01:00:00.000Z',
					returned_by: WAREHOUSE.name
				};
				expect(() => compile()(routineReturn, active, WAREHOUSE)).not.toThrow();
				expectForbidden(
					() => compile()({ ...routineReturn, returned_by: DISTRIBUTION.name }, active, WAREHOUSE),
					/returned_by must match/
				);
				// CR-161 R3: distribution_staff may record routine physical returns; REG may not.
				expect(() =>
					compile()({ ...routineReturn, returned_by: DISTRIBUTION.name }, active, DISTRIBUTION)
				).not.toThrow();
				expect(() =>
					compile()({ ...routineReturn, returned_by: SUPPLY_COORD.name }, active, SUPPLY_COORD)
				).not.toThrow();
				expectForbidden(
					() =>
						compile()({ ...routineReturn, returned_by: REGISTRATION.name }, active, REGISTRATION),
					/record routine physical returns/
				);
				expectForbidden(
					() => compile()({ ...routineReturn, created_by: 'mallory' }, active, WAREHOUSE),
					/created_by is immutable after issuance/
				);

				const bulkReturned = {
					...active,
					status: 'returned',
					qty_returned: '2',
					clear_reason: 'bulk_dropoff',
					bulk_pool_id: 'bulk_return_pool:01J00000000000000000000001',
					returned_at: '2026-09-01T01:00:00.000Z',
					returned_by: DISTRIBUTION.name
				};
				expect(() => compile()(bulkReturned, active, DISTRIBUTION)).not.toThrow();
				expect(() =>
					compile()({ ...bulkReturned, returned_by: MANAGER.name }, active, MANAGER)
				).not.toThrow();
				expectForbidden(
					() => compile()(bulkReturned, active, WAREHOUSE),
					/can clear distribution logs/
				);
				// CR-161 R3: bulk / non-physical clears are DST, SM, SA only.
				for (const actor of [REGISTRATION, SUPPLY_COORD]) {
					expectForbidden(
						() => compile()({ ...bulkReturned, returned_by: actor.name }, active, actor),
						/can clear distribution logs/
					);
				}
			});

			it('allows successive partial returns by different physical-receipt actors only when quantity advances', () => {
				const partial = logFor(DISTRIBUTION, {
					_id: 'distribution_log:01J00000000000000000000004',
					item_id: 'item:wheelchair',
					is_returnable: true,
					status: 'partially_returned',
					qty_returned: '1',
					clear_reason: 'routine',
					returned_at: '2026-09-01T01:00:00.000Z',
					returned_by: 'previous-warehouse-user'
				});
				const advanced = {
					...partial,
					qty_returned: '1.5',
					returned_at: '2026-09-01T02:00:00.000Z',
					returned_by: WAREHOUSE.name
				};
				expect(() => compile()(advanced, partial, WAREHOUSE)).not.toThrow();
				expectForbidden(
					() => compile()({ ...partial, returned_by: WAREHOUSE.name }, partial, WAREHOUSE),
					/qty_returned must increase/
				);
			});

			it('rejects forged void actors and terminal reopens', () => {
				const forgedVoided = {
					...logFor(DISTRIBUTION),
					status: 'voided',
					voided_at: '2026-09-01T01:00:00.000Z',
					voided_by: 'mallory'
				};
				expectForbidden(
					() => compile()(forgedVoided, validFoodLog, DISTRIBUTION),
					/voided_by must match/
				);
				const voided = { ...forgedVoided, voided_by: DISTRIBUTION.name };
				const returned = {
					...logFor(DISTRIBUTION, { is_returnable: true, status: 'active' }),
					status: 'returned',
					qty_returned: '2',
					clear_reason: 'routine',
					returned_at: '2026-09-01T01:00:00.000Z',
					returned_by: WAREHOUSE.name
				};
				expectForbidden(
					() => compile()({ ...returned, status: 'active' }, returned, WAREHOUSE),
					/Illegal distribution_log transition/
				);
				const lost = {
					...logFor(DISTRIBUTION, { is_returnable: true, status: 'active' }),
					status: 'lost',
					clear_reason: 'lost',
					returned_at: '2026-09-01T01:00:00.000Z',
					returned_by: DISTRIBUTION.name,
					notes: 'Not returned'
				};
				expect(() =>
					compile()(
						lost,
						{
							...lost,
							status: 'active',
							clear_reason: undefined,
							returned_at: undefined,
							returned_by: undefined,
							notes: undefined
						},
						DISTRIBUTION
					)
				).not.toThrow();
				expectForbidden(
					() =>
						compile()(
							lost,
							{
								...lost,
								status: 'active',
								clear_reason: undefined,
								returned_at: undefined,
								returned_by: undefined,
								notes: undefined
							},
							WAREHOUSE
						),
					/can clear distribution logs/
				);
				expectForbidden(
					() => compile()({ ...lost, status: 'active' }, lost, DISTRIBUTION),
					/Illegal distribution_log transition/
				);
				expectForbidden(
					() => compile()({ ...voided, status: 'fulfilled' }, voided, DISTRIBUTION),
					/Illegal distribution_log transition/
				);
				const waived = {
					...lost,
					status: 'waived',
					clear_reason: 'waived',
					notes: 'Approved waiver'
				};
				expectForbidden(
					() => compile()({ ...waived, status: 'partially_returned' }, waived, DISTRIBUTION),
					/Illegal distribution_log transition/
				);
			});
		});

		describe('distribution_log v3 bulk entry path (schema_v 2, #658)', () => {
			const E1 = 'bulk_return_entry:01J00000000000000000000041';
			const E2 = 'bulk_return_entry:01J00000000000000000000042';
			const E3 = 'bulk_return_entry:01J00000000000000000000043';
			const LEGACY_POOL = 'bulk_return_pool:01J00000000000000000000001';
			const AT = '2026-09-01T01:00:00.000Z';
			const ALLOWED = [WAREHOUSE, SUPPLY_COORD, MANAGER, DISTRIBUTION, ADMIN];
			const DENIED = [REGISTRATION, KITCHEN, { name: 'nobody', roles: [] }];
			const active: Doc = {
				...validReturnableLog,
				_id: 'distribution_log:01J00000000000000000000009',
				item_id: 'item:cot',
				qty: '10',
				status: 'active'
			};
			const v2Active: Doc = { ...active, schema_v: 2 };
			const applied = (
				base: Doc,
				user: UserCtx,
				ids: string[],
				qty: string,
				status: string
			): Doc => ({
				...base,
				schema_v: 2,
				status,
				qty_returned: qty,
				clear_reason: 'bulk_dropoff',
				returned_at: AT,
				returned_by: user.name,
				applied_bulk_entry_ids: ids
			});
			const partialOne = applied(active, WAREHOUSE, [E1], '4', 'partially_returned');
			const partialTwo = applied(active, WAREHOUSE, [E1, E2], '7', 'partially_returned');
			const fullThree = applied(active, WAREHOUSE, [E1, E2, E3], '10', 'returned');

			describe('apply', () => {
				it('allows WH, SC, SM, DST and SA to apply the first entry (partial, v1 -> v2 upgrade)', () => {
					for (const user of ALLOWED) {
						const next = applied(active, user, [E1], '4', 'partially_returned');
						expect(() => compile()(next, active, user)).not.toThrow();
					}
				});

				it('denies registration_staff, kitchen_staff and role-less users', () => {
					for (const user of DENIED) {
						expectForbidden(
							() => compile()(applied(active, user, [E1], '4', 'partially_returned'), active, user),
							/can apply bulk return entries to loans/
						);
					}
				});

				it('allows a further partial apply and the final full apply', () => {
					const next = applied(partialOne, WAREHOUSE, [E1, E2], '7', 'partially_returned');
					expect(() => compile()(next, partialOne, WAREHOUSE)).not.toThrow();
					expect(() =>
						compile()(
							applied(partialTwo, DISTRIBUTION, [E1, E2, E3], '10', 'returned'),
							partialTwo,
							DISTRIBUTION
						)
					).not.toThrow();
					expect(() =>
						compile()(applied(v2Active, MANAGER, [E1], '10', 'returned'), v2Active, MANAGER)
					).not.toThrow();
				});

				it('requires qty_returned to strictly increase, stay whole and not exceed the issued qty', () => {
					expectForbidden(
						() =>
							compile()(
								applied(partialOne, WAREHOUSE, [E1, E2], '4', 'partially_returned'),
								partialOne,
								WAREHOUSE
							),
						/qty_returned must increase/
					);
					expectForbidden(
						() =>
							compile()(
								applied(partialOne, WAREHOUSE, [E1, E2], '11', 'returned'),
								partialOne,
								WAREHOUSE
							),
						/must not exceed issued qty/
					);
					expectForbidden(
						() =>
							compile()(
								applied(active, WAREHOUSE, [E1], '1.5', 'partially_returned'),
								active,
								WAREHOUSE
							),
						/qty_returned must be a whole number/
					);
				});

				it('requires status returned exactly when fully returned', () => {
					expectForbidden(
						() =>
							compile()(
								applied(active, WAREHOUSE, [E1], '10', 'partially_returned'),
								active,
								WAREHOUSE
							),
						/status must be returned when fully returned/
					);
					expectForbidden(
						() => compile()(applied(active, WAREHOUSE, [E1], '4', 'returned'), active, WAREHOUSE),
						/status must be returned when fully returned/
					);
				});

				it('adds exactly one new id and keeps every previous id', () => {
					expectForbidden(
						() =>
							compile()(
								applied(partialOne, WAREHOUSE, [E1, E2, E3], '8', 'partially_returned'),
								partialOne,
								WAREHOUSE
							),
						/can only gain or lose exactly one id/
					);
					expectForbidden(
						() =>
							compile()(
								applied(partialOne, WAREHOUSE, [E2, E3], '8', 'partially_returned'),
								partialOne,
								WAREHOUSE
							),
						/can only gain or lose exactly one id|keep every previously applied id/
					);
					expectForbidden(
						() =>
							compile()(
								applied(partialOne, WAREHOUSE, [E2, E3], '8', 'partially_returned'),
								{ ...partialOne, applied_bulk_entry_ids: [E1, E3] },
								WAREHOUSE
							),
						/can only gain or lose exactly one id/
					);
				});

				it('rejects apply from returned, voided or lost logs', () => {
					const returned = applied(active, WAREHOUSE, [E1], '10', 'returned');
					expectForbidden(
						() => compile()({ ...returned, applied_bulk_entry_ids: [E1, E2] }, returned, WAREHOUSE),
						/Illegal distribution_log transition/
					);
				});

				it('requires clear_reason bulk_dropoff, the actor as returned_by, returned_at and schema_v 2', () => {
					const ok = applied(active, WAREHOUSE, [E1], '4', 'partially_returned');
					expectForbidden(
						() => compile()({ ...ok, clear_reason: 'routine' }, active, WAREHOUSE),
						/require clear_reason bulk_dropoff/
					);
					expectForbidden(
						() => compile()({ ...ok, returned_by: 'mallory' }, active, WAREHOUSE),
						/returned_by must match the current actor/
					);
					expectForbidden(
						() => compile()({ ...ok, returned_at: undefined }, active, WAREHOUSE),
						/returned_by must match the current actor/
					);
					expectForbidden(
						() => compile()({ ...ok, schema_v: 1 }, active, WAREHOUSE),
						/applied_bulk_entry_ids requires schema_v 2/
					);
				});

				it('carries bulk_pool_id unchanged on the v3 path', () => {
					const legacyLinked = { ...active, bulk_pool_id: LEGACY_POOL };
					const next = applied(legacyLinked, WAREHOUSE, [E1], '4', 'partially_returned');
					expect(() => compile()(next, legacyLinked, WAREHOUSE)).not.toThrow();
					expectForbidden(
						() => compile()({ ...next, bulk_pool_id: undefined }, legacyLinked, WAREHOUSE),
						/bulk_pool_id is immutable on the v3 bulk path/
					);
					expectForbidden(
						() =>
							compile()(
								{ ...partialOne, bulk_pool_id: LEGACY_POOL, applied_bulk_entry_ids: [E1] },
								active,
								WAREHOUSE
							),
						/bulk_pool_id is immutable on the v3 bulk path/
					);
				});

				it('rejects duplicate or malformed applied ids and ids on a v1 log', () => {
					expectForbidden(
						() =>
							compile()({ ...partialTwo, applied_bulk_entry_ids: [E1, E1] }, partialOne, WAREHOUSE),
						/Duplicate id in distribution_log.applied_bulk_entry_ids/
					);
					expectForbidden(
						() =>
							compile()(
								{ ...partialOne, applied_bulk_entry_ids: ['bulk_return_entry:x'] },
								active,
								WAREHOUSE
							),
						/must contain bulk_return_entry:\{ulid\} ids/
					);
					expectForbidden(
						() => compile()({ ...partialOne, applied_bulk_entry_ids: 'x' }, active, WAREHOUSE),
						/must be an array/
					);
					expectForbidden(
						() => compile()({ ...active, applied_bulk_entry_ids: [] }, active, WAREHOUSE),
						/applied_bulk_entry_ids requires schema_v 2/
					);
				});
			});

			describe('revert (entry void)', () => {
				it('reverts one entry to partially_returned for WH, SC, SM, DST and SA', () => {
					for (const user of ALLOWED) {
						const next = applied(partialTwo, user, [E1], '4', 'partially_returned');
						expect(() => compile()(next, partialTwo, user)).not.toThrow();
					}
				});

				it('reverts a fully returned log to partially_returned', () => {
					const next = applied(fullThree, DISTRIBUTION, [E1, E2], '7', 'partially_returned');
					expect(() => compile()(next, fullThree, DISTRIBUTION)).not.toThrow();
				});

				it('reverts the last entry back to active with qty_returned 0', () => {
					for (const user of ALLOWED) {
						const next = applied(partialOne, user, [], '0', 'active');
						expect(() => compile()(next, partialOne, user)).not.toThrow();
					}
				});

				it('denies registration_staff, kitchen_staff and role-less users', () => {
					for (const user of DENIED) {
						expectForbidden(
							() =>
								compile()(
									applied(partialTwo, user, [E1], '4', 'partially_returned'),
									partialTwo,
									user
								),
							/can apply bulk return entries to loans/
						);
					}
				});

				it('requires qty_returned to strictly decrease and the status to follow it', () => {
					expectForbidden(
						() =>
							compile()(
								applied(partialTwo, WAREHOUSE, [E1], '7', 'partially_returned'),
								partialTwo,
								WAREHOUSE
							),
						/qty_returned must decrease/
					);
					expectForbidden(
						() =>
							compile()(
								applied(partialOne, WAREHOUSE, [], '0', 'partially_returned'),
								partialOne,
								WAREHOUSE
							),
						/status must be active when nothing is returned/
					);
					expectForbidden(
						() =>
							compile()(applied(partialTwo, WAREHOUSE, [E1], '4', 'active'), partialTwo, WAREHOUSE),
						/status must be active when nothing is returned|qty_returned must decrease/
					);
				});

				it('only removes ids that were applied and only from partially_returned or returned logs', () => {
					expectForbidden(
						() =>
							compile()(
								applied(partialOne, WAREHOUSE, [E3], '2', 'partially_returned'),
								{ ...partialOne, applied_bulk_entry_ids: [E1, E2] },
								WAREHOUSE
							),
						/can only lose ids when reverting/
					);
					expectForbidden(
						() =>
							compile()(
								applied(v2Active, WAREHOUSE, [], '0', 'active'),
								{ ...v2Active, applied_bulk_entry_ids: [E1] },
								WAREHOUSE
							),
						/Illegal distribution_log transition/
					);
				});
			});

			describe('schema_v and unchanged ids on other paths', () => {
				it('allows a 1 -> 2 upgrade on the apply path and rejects 2 -> 1', () => {
					expect(() =>
						compile()(
							applied(active, WAREHOUSE, [E1], '4', 'partially_returned'),
							active,
							WAREHOUSE
						)
					).not.toThrow();
					expectForbidden(
						() =>
							compile()(
								{ ...partialOne, schema_v: 1, applied_bulk_entry_ids: undefined },
								partialOne,
								WAREHOUSE
							),
						/schema_v can only stay the same or upgrade from 1 to 2/
					);
					expectForbidden(
						() => compile()({ ...active, schema_v: 4 }, active, DISTRIBUTION),
						/Unsupported distribution_log schema version/
					);
					// schema_v 3 is only written at issuance (CR-233 A1): no later 2 -> 3 upgrade.
					expectForbidden(
						() => compile()({ ...active, schema_v: 3 }, active, DISTRIBUTION),
						/schema_v can only stay the same or upgrade from 1 to 2/
					);
				});

				it('keeps applied_bulk_entry_ids unchanged on routine returns, voids and non-physical clears', () => {
					const routine = {
						...partialOne,
						qty_returned: '6',
						clear_reason: 'routine',
						returned_by: WAREHOUSE.name
					};
					expect(() => compile()(routine, partialOne, WAREHOUSE)).not.toThrow();
					expectForbidden(
						() =>
							compile()({ ...routine, applied_bulk_entry_ids: [E1, E2] }, partialOne, WAREHOUSE),
						/require clear_reason bulk_dropoff/
					);
					expectForbidden(
						() => compile()({ ...routine, applied_bulk_entry_ids: [E2] }, partialOne, WAREHOUSE),
						/can only gain or lose exactly one id/
					);
					const lost = {
						...partialOne,
						status: 'lost',
						clear_reason: 'lost',
						notes: 'gone',
						returned_by: DISTRIBUTION.name
					};
					expect(() => compile()(lost, partialOne, DISTRIBUTION)).not.toThrow();
					expectForbidden(
						() => compile()({ ...lost, applied_bulk_entry_ids: [] }, partialOne, DISTRIBUTION),
						/require clear_reason bulk_dropoff/
					);
				});

				it('keeps the legacy bulk_pool_id path DST/SM only and leaves v1 logs working', () => {
					const legacy = {
						...active,
						status: 'returned',
						qty_returned: '10',
						clear_reason: 'bulk_dropoff',
						bulk_pool_id: LEGACY_POOL,
						returned_at: AT,
						returned_by: DISTRIBUTION.name
					};
					expect(() => compile()(legacy, active, DISTRIBUTION)).not.toThrow();
					expect(() =>
						compile()({ ...legacy, returned_by: MANAGER.name }, active, MANAGER)
					).not.toThrow();
					for (const user of [WAREHOUSE, SUPPLY_COORD, REGISTRATION]) {
						expectForbidden(
							() => compile()({ ...legacy, returned_by: user.name }, active, user),
							/can clear distribution logs/
						);
					}
				});

				it('requires bulk_dropoff to carry a bulk_pool_id or applied_bulk_entry_ids', () => {
					const noRef = {
						...active,
						status: 'returned',
						qty_returned: '10',
						clear_reason: 'bulk_dropoff',
						returned_at: AT,
						returned_by: DISTRIBUTION.name
					};
					expectForbidden(
						() => compile()(noRef, active, DISTRIBUTION),
						/bulk_dropoff requires bulk_pool_id or applied_bulk_entry_ids/
					);
				});
			});

			describe('create and void', () => {
				it('allows creating a schema_v 2 log without ids and rejects ids on create', () => {
					expect(() =>
						compile()({ ...validReturnableLog, schema_v: 2 }, null, DISTRIBUTION)
					).not.toThrow();
					expect(() =>
						compile()(
							{ ...validReturnableLog, schema_v: 2, applied_bulk_entry_ids: [] },
							null,
							DISTRIBUTION
						)
					).not.toThrow();
					expectForbidden(
						() =>
							compile()(
								{ ...validReturnableLog, schema_v: 2, applied_bulk_entry_ids: [E1] },
								null,
								DISTRIBUTION
							),
						/cannot carry applied_bulk_entry_ids/
					);
				});

				it('blocks voiding a log whose applied_bulk_entry_ids is non-empty', () => {
					const withIds = { ...v2Active, applied_bulk_entry_ids: [E1] };
					expectForbidden(
						() =>
							compile()(
								{
									...withIds,
									status: 'voided',
									voided_at: AT,
									voided_by: DISTRIBUTION.name
								},
								withIds,
								DISTRIBUTION
							),
						/Cannot void a distribution_log after return or clear activity has begun/
					);
					// An untouched v2 log (no ids) can still be voided.
					expect(() =>
						compile()(
							{ ...v2Active, status: 'voided', voided_at: AT, voided_by: DISTRIBUTION.name },
							v2Active,
							DISTRIBUTION
						)
					).not.toThrow();
				});
			});
		});

		describe('bulk_return_pool VDU validation', () => {
			const firstClaimId = 'bulk_return_claim:01J00000000000000000000003';
			const activeV2Pool = {
				...validPool,
				schema_v: 2,
				claimed_qty: '4',
				unclaimed_quota: '16',
				claim_ids: [firstClaimId]
			};
			const POOL_ID = 'bulk_return_pool:01J00000000000000000000010';
			const POOL_ID_2 = 'bulk_return_pool:01J00000000000000000000011';
			const OP_ID = '01J00000000000000000000020';
			const SUMMARY = [{ item_id: 'item_master:cot', qty: '3' }];
			const ENTRY_1 = 'bulk_return_entry:01J00000000000000000000031';
			const ENTRY_2 = 'bulk_return_entry:01J00000000000000000000032';
			const lock = {
				op: 'SUBMIT',
				op_id: OP_ID,
				locked_at: '2026-10-01T00:00:00.000Z',
				locked_by: 'ws'
			};
			const openV3Pool: Doc = {
				_id: POOL_ID,
				type: 'bulk_return_pool',
				schema_v: 3,
				shelter_code: 'SH001',
				created_at: '2026-10-01T00:00:00.000Z',
				updated_at: '2026-10-01T00:00:00.000Z',
				created_by: 'ws',
				name: 'Zone A drop-off',
				location_storage_point_id: 'sp-1',
				location_storage_zone: 'Gate 1',
				status: 'OPEN'
			};
			const submittedV3Pool: Doc = {
				...openV3Pool,
				status: 'SUBMITTED',
				items_summary: SUMMARY,
				entry_ids: [ENTRY_1, ENTRY_2],
				submitted_at: '2026-10-01T02:00:00.000Z',
				submitted_by: 'ws'
			};
			const receivedItems = [{ item_id: 'item_master:cot', expected_qty: '3', received_qty: '3' }];
			const receivedV3Pool: Doc = {
				...submittedV3Pool,
				status: 'RECEIVED',
				received_at: '2026-10-01T03:00:00.000Z',
				received_by: 'ws',
				received_items: receivedItems
			};
			const cancelledV3Pool: Doc = {
				...openV3Pool,
				status: 'CANCELLED',
				cancelled_at: '2026-10-01T01:00:00.000Z',
				cancelled_by: 'ws'
			};
			const without = (doc: Doc, ...keys: string[]): Doc => {
				const copy = { ...doc };
				for (const key of keys) delete copy[key];
				return copy;
			};
			// Pool writers (WH, SC, SM, SA via isRole); actor-bound fields follow the caller.
			const POOL_WRITERS = [WAREHOUSE, SUPPLY_COORD, MANAGER, ADMIN];
			const POOL_DENIED = [DISTRIBUTION, REGISTRATION, KITCHEN, { name: 'nobody', roles: [] }];
			const by = (doc: Doc, user: UserCtx, ...fields: string[]): Doc => {
				const copy = { ...doc };
				for (const field of fields) copy[field] = user.name;
				return copy;
			};

			describe('legacy v1/v2 pools are frozen', () => {
				it('rejects every update of an existing v1 or v2 pool, whatever the role', () => {
					for (const user of [WAREHOUSE, REGISTRATION, MANAGER]) {
						expectForbidden(
							() => compile()({ ...validPool, notes: 'edit' }, validPool, user),
							/schema_v 1 documents are frozen/
						);
						expectForbidden(
							() => compile()({ ...activeV2Pool, notes: 'edit' }, activeV2Pool, user),
							/schema_v 2 documents are frozen/
						);
					}
				});

				it('rejects the old claim, close and v1 to v2 upgrade paths', () => {
					const claimed = {
						...activeV2Pool,
						claimed_qty: '5',
						unclaimed_quota: '15',
						claim_ids: [firstClaimId, 'bulk_return_claim:01J00000000000000000000004']
					};
					expectForbidden(
						() => compile()(claimed, activeV2Pool, REGISTRATION),
						/schema_v 2 documents are frozen/
					);
					expectForbidden(
						() =>
							compile()(
								{
									...validPool,
									status: 'CLOSED',
									closed_at: '2026-09-01T02:00:00.000Z',
									closed_by: 'x'
								},
								validPool,
								WAREHOUSE
							),
						/schema_v 1 documents are frozen/
					);
					expectForbidden(
						() => compile()({ ...activeV2Pool, schema_v: 3 }, validPool, REGISTRATION),
						/schema_v 1 documents are frozen/
					);
				});

				it('rejects downgrading a v3 pool and creating new v1/v2 pools', () => {
					expectForbidden(
						() => compile()({ ...openV3Pool, schema_v: 2 }, openV3Pool, WAREHOUSE),
						/must be schema_v 3/
					);
					expectForbidden(() => compile()(validPool, null, WAREHOUSE), /must be schema_v 3/);
					expectForbidden(() => compile()(activeV2Pool, null, WAREHOUSE), /must be schema_v 3/);
				});
			});

			describe('v3 pool create', () => {
				it('allows an OPEN pool with only name (+ optional location pair/notes)', () => {
					expect(() => compile()(openV3Pool, null, WAREHOUSE)).not.toThrow();
					expect(() =>
						compile()(
							without(openV3Pool, 'location_storage_point_id', 'location_storage_zone'),
							null,
							WAREHOUSE
						)
					).not.toThrow();
					expect(() => compile()({ ...openV3Pool, notes: 'n' }, null, WAREHOUSE)).not.toThrow();
				});

				it('allows WH, SC, SM and SA to create and denies every other role', () => {
					for (const user of POOL_WRITERS) {
						expect(() => compile()(by(openV3Pool, user, 'created_by'), null, user)).not.toThrow();
					}
					for (const user of POOL_DENIED) {
						expectForbidden(
							() => compile()(by(openV3Pool, user, 'created_by'), null, user),
							/can write bulk return pools/
						);
					}
				});

				it('requires created_by to be the current actor', () => {
					expectForbidden(
						() => compile()({ ...openV3Pool, created_by: 'mallory' }, null, WAREHOUSE),
						/created_by must match the current actor/
					);
				});

				it('requires a trimmed name of 1 to 80 characters', () => {
					expect(() =>
						compile()({ ...openV3Pool, name: 'a'.repeat(80) }, null, WAREHOUSE)
					).not.toThrow();
					expectForbidden(
						() => compile()({ ...openV3Pool, name: 'a'.repeat(81) }, null, WAREHOUSE),
						/name must be 1 to 80 characters/
					);
					for (const name of [undefined, '', '  ', 5]) {
						expectForbidden(
							() => compile()({ ...openV3Pool, name }, null, WAREHOUSE),
							/name must be 1 to 80 characters/
						);
					}
					expectForbidden(
						() => compile()(without(openV3Pool, 'name'), null, WAREHOUSE),
						/name must be 1 to 80 characters/
					);
				});

				it('rejects an empty notes', () => {
					expectForbidden(() => compile()({ ...openV3Pool, notes: ' ' }, null, WAREHOUSE), /notes/);
				});

				it('requires the location storage point id and zone together', () => {
					expectForbidden(
						() => compile()(without(openV3Pool, 'location_storage_zone'), null, WAREHOUSE),
						/location storage point id and zone must be set together/
					);
					expectForbidden(
						() => compile()(without(openV3Pool, 'location_storage_point_id'), null, WAREHOUSE),
						/location storage point id and zone must be set together/
					);
					expectForbidden(
						() => compile()({ ...openV3Pool, location_storage_point_id: ' ' }, null, WAREHOUSE),
						/storage point id must be a non-empty string/
					);
					expectForbidden(
						() => compile()({ ...openV3Pool, location_storage_zone: ' ' }, null, WAREHOUSE),
						/storage zone must be a non-empty string/
					);
					expectForbidden(
						() =>
							compile()({ ...openV3Pool, location_storage_zone: 'z'.repeat(101) }, null, WAREHOUSE),
						/at most 100 characters/
					);
					expect(() =>
						compile()({ ...openV3Pool, location_storage_zone: 'z'.repeat(100) }, null, WAREHOUSE)
					).not.toThrow();
				});

				it('ignores the removed free-text location and return_ticket_id fields', () => {
					expect(() =>
						compile()(
							{ ...openV3Pool, location: 'Gate 1', return_ticket_id: 'T-1' },
							null,
							WAREHOUSE
						)
					).not.toThrow();
				});

				it('requires a bulk_return_pool ULID id and the OPEN initial status', () => {
					expectForbidden(
						() => compile()({ ...openV3Pool, _id: 'bulk_return_pool:short' }, null, WAREHOUSE),
						/id must be bulk_return_pool:\{ulid\}/
					);
					expectForbidden(
						() => compile()(submittedV3Pool, null, WAREHOUSE),
						/Initial bulk_return_pool status must be OPEN/
					);
					expectForbidden(
						() => compile()(cancelledV3Pool, null, WAREHOUSE),
						/Initial bulk_return_pool status must be OPEN/
					);
					expectForbidden(
						() => compile()({ ...openV3Pool, status: 'ACTIVE' }, null, WAREHOUSE),
						/Invalid bulk_return_pool status/
					);
				});

				it('rejects snapshot, cancel and receive fields while OPEN', () => {
					for (const field of [
						'items_summary',
						'entry_ids',
						'submitted_at',
						'submitted_by',
						'cancelled_at',
						'cancelled_by',
						'received_at',
						'received_by',
						'received_storage_point_id',
						'received_storage_zone',
						'received_items'
					]) {
						expectForbidden(
							() => compile()({ ...openV3Pool, [field]: 'x' }, null, WAREHOUSE),
							new RegExp(`OPEN bulk_return_pool must not have ${field}`)
						);
					}
				});
			});

			describe('v3 pool lock', () => {
				it('accepts a null/absent lock and a well-formed SUBMIT or CANCEL lock while OPEN', () => {
					expect(() => compile()({ ...openV3Pool, lock: null }, null, WAREHOUSE)).not.toThrow();
					expect(() => compile()({ ...openV3Pool, lock }, openV3Pool, WAREHOUSE)).not.toThrow();
					expect(() =>
						compile()({ ...openV3Pool, lock: { ...lock, op: 'CANCEL' } }, openV3Pool, WAREHOUSE)
					).not.toThrow();
				});

				it('lets WH, SC, SM and SA set and clear the lock and denies other roles', () => {
					for (const user of POOL_WRITERS) {
						const locked = { ...openV3Pool, lock: { ...lock, locked_by: user.name } };
						expect(() => compile()(locked, openV3Pool, user)).not.toThrow();
						expect(() => compile()(openV3Pool, locked, user)).not.toThrow();
					}
					for (const user of POOL_DENIED) {
						expectForbidden(
							() =>
								compile()(
									{ ...openV3Pool, lock: { ...lock, locked_by: user.name } },
									openV3Pool,
									user
								),
							/can write bulk return pools/
						);
					}
				});

				it('requires a newly written lock to be held by the current actor', () => {
					expectForbidden(
						() =>
							compile()(
								{ ...openV3Pool, lock: { ...lock, locked_by: 'mallory' } },
								openV3Pool,
								WAREHOUSE
							),
						/lock.locked_by must match the current actor/
					);
					// An existing lock held by someone else may stay as it is while another writer edits.
					const heldByOther = { ...openV3Pool, lock: { ...lock, locked_by: 'sm' } };
					expect(() =>
						compile()({ ...heldByOther, notes: 'edit' }, heldByOther, WAREHOUSE)
					).not.toThrow();
				});

				it('rejects the old DELETE lock op and other malformed locks', () => {
					expectForbidden(
						() => compile()({ ...openV3Pool, lock: { ...lock, op: 'DELETE' } }, null, WAREHOUSE),
						/lock.op must be SUBMIT or CANCEL/
					);
					expectForbidden(
						() => compile()({ ...openV3Pool, lock: { ...lock, op_id: 'nope' } }, null, WAREHOUSE),
						/lock.op_id must be a ULID/
					);
					expectForbidden(
						() => compile()({ ...openV3Pool, lock: { ...lock, locked_by: '' } }, null, WAREHOUSE),
						/lock requires locked_at and locked_by/
					);
					expectForbidden(
						() =>
							compile()(
								{ ...openV3Pool, lock: { ...lock, locked_at: undefined } },
								null,
								WAREHOUSE
							),
						/lock requires locked_at and locked_by/
					);
				});

				it('rejects a lock on a SUBMITTED or RECEIVED pool', () => {
					expectForbidden(
						() => compile()({ ...submittedV3Pool, lock }, null, WAREHOUSE),
						/lock is only allowed while OPEN/
					);
					expectForbidden(
						() => compile()({ ...receivedV3Pool, lock }, submittedV3Pool, WAREHOUSE),
						/lock is only allowed while OPEN/
					);
					expect(() =>
						compile()({ ...submittedV3Pool, lock: null }, { ...openV3Pool, lock }, WAREHOUSE)
					).not.toThrow();
				});
			});

			describe('v3 pool transitions', () => {
				it('allows OPEN -> SUBMITTED with snapshot and submit audit, clearing the lock', () => {
					expect(() =>
						compile()({ ...submittedV3Pool, lock: null }, { ...openV3Pool, lock }, WAREHOUSE)
					).not.toThrow();
				});

				it('allows submit, receive and cancel for WH, SC, SM and SA, and denies other roles', () => {
					for (const user of POOL_WRITERS) {
						expect(() =>
							compile()(by(submittedV3Pool, user, 'submitted_by'), openV3Pool, user)
						).not.toThrow();
						expect(() =>
							compile()(by(receivedV3Pool, user, 'received_by'), submittedV3Pool, user)
						).not.toThrow();
						expect(() =>
							compile()(by(cancelledV3Pool, user, 'cancelled_by'), openV3Pool, user)
						).not.toThrow();
						expect(() =>
							compile()({ ...openV3Pool, notes: 'edit' }, openV3Pool, user)
						).not.toThrow();
					}
					for (const user of POOL_DENIED) {
						const attempts: [Doc, Doc][] = [
							[by(submittedV3Pool, user, 'submitted_by'), openV3Pool],
							[by(receivedV3Pool, user, 'received_by'), submittedV3Pool],
							[by(cancelledV3Pool, user, 'cancelled_by'), openV3Pool],
							[{ ...openV3Pool, notes: 'edit' }, openV3Pool]
						];
						for (const [next, prev] of attempts) {
							expectForbidden(() => compile()(next, prev, user), /can write bulk return pools/);
						}
					}
				});

				it('requires the submit, receive and cancel actor fields to be the current actor', () => {
					expectForbidden(
						() => compile()({ ...submittedV3Pool, submitted_by: 'mallory' }, openV3Pool, WAREHOUSE),
						/submitted_by must match the current actor/
					);
					expectForbidden(
						() =>
							compile()({ ...receivedV3Pool, received_by: 'mallory' }, submittedV3Pool, WAREHOUSE),
						/received_by must match the current actor/
					);
					expectForbidden(
						() => compile()({ ...cancelledV3Pool, cancelled_by: 'mallory' }, openV3Pool, WAREHOUSE),
						/cancelled_by must match the current actor/
					);
				});

				it('allows OPEN -> CANCELLED with cancel audit and no snapshot, lock or receive fields', () => {
					expect(() =>
						compile()(
							cancelledV3Pool,
							{ ...openV3Pool, lock: { ...lock, op: 'CANCEL' } },
							WAREHOUSE
						)
					).not.toThrow();
					expectForbidden(
						() => compile()(without(cancelledV3Pool, 'cancelled_at'), openV3Pool, WAREHOUSE),
						/requires cancelled_at and cancelled_by/
					);
					expectForbidden(
						() => compile()(without(cancelledV3Pool, 'cancelled_by'), openV3Pool, WAREHOUSE),
						/requires cancelled_at and cancelled_by/
					);
					expectForbidden(
						() =>
							compile()({ ...cancelledV3Pool, cancelled_at: 'not a date' }, openV3Pool, WAREHOUSE),
						/requires cancelled_at and cancelled_by/
					);
					for (const field of ['items_summary', 'entry_ids', 'submitted_at', 'received_items']) {
						expectForbidden(
							() => compile()({ ...cancelledV3Pool, [field]: SUMMARY }, openV3Pool, WAREHOUSE),
							new RegExp(`CANCELLED bulk_return_pool must not have ${field}`)
						);
					}
					expectForbidden(
						() => compile()({ ...cancelledV3Pool, lock }, openV3Pool, WAREHOUSE),
						/lock is only allowed while OPEN/
					);
				});

				it('rejects cancel audit on SUBMITTED and RECEIVED pools', () => {
					expectForbidden(
						() =>
							compile()(
								{
									...submittedV3Pool,
									cancelled_at: '2026-10-01T01:00:00.000Z',
									cancelled_by: 'ws'
								},
								openV3Pool,
								WAREHOUSE
							),
						/SUBMITTED bulk_return_pool must not have cancelled_at/
					);
				});

				it('allows SUBMITTED -> RECEIVED', () => {
					expect(() => compile()(receivedV3Pool, submittedV3Pool, WAREHOUSE)).not.toThrow();
				});

				it('allows an untouched same-status update of a frozen pool (e.g. a no-op rewrite)', () => {
					for (const pool of [submittedV3Pool, receivedV3Pool, cancelledV3Pool]) {
						expect(() => compile()(pool, pool, WAREHOUSE)).not.toThrow();
					}
				});

				it('rejects submitting without snapshot or submit audit', () => {
					expectForbidden(
						() => compile()(without(submittedV3Pool, 'items_summary'), openV3Pool, WAREHOUSE),
						/requires a non-empty items_summary array/
					);
					expectForbidden(
						() => compile()({ ...submittedV3Pool, items_summary: 'x' }, openV3Pool, WAREHOUSE),
						/requires a non-empty items_summary array/
					);
					expectForbidden(
						() => compile()({ ...submittedV3Pool, items_summary: [] }, openV3Pool, WAREHOUSE),
						/requires a non-empty items_summary array/
					);
					expectForbidden(
						() => compile()(without(submittedV3Pool, 'entry_ids'), openV3Pool, WAREHOUSE),
						/requires a non-empty entry_ids array/
					);
					expectForbidden(
						() => compile()({ ...submittedV3Pool, entry_ids: [] }, openV3Pool, WAREHOUSE),
						/requires a non-empty entry_ids array/
					);
					expectForbidden(
						() =>
							compile()(
								{ ...submittedV3Pool, entry_ids: [ENTRY_1, ENTRY_1] },
								openV3Pool,
								WAREHOUSE
							),
						/Duplicate id in bulk_return_pool entry_ids/
					);
					expectForbidden(
						() =>
							compile()(
								{ ...submittedV3Pool, entry_ids: ['bulk_return_entry:x'] },
								openV3Pool,
								WAREHOUSE
							),
						/entry_ids must contain bulk_return_entry:\{ulid\} ids/
					);
					expectForbidden(
						() => compile()(without(submittedV3Pool, 'submitted_at'), openV3Pool, WAREHOUSE),
						/requires submitted_at and submitted_by/
					);
					expectForbidden(
						() => compile()(without(submittedV3Pool, 'submitted_by'), openV3Pool, WAREHOUSE),
						/requires submitted_at and submitted_by/
					);
				});

				it('rejects every transition that is not forward-only', () => {
					const cases: { from: Doc; to: Doc; label: string }[] = [
						{ from: submittedV3Pool, to: openV3Pool, label: 'SUBMITTED -> OPEN' },
						{ from: submittedV3Pool, to: cancelledV3Pool, label: 'SUBMITTED -> CANCELLED' },
						{ from: receivedV3Pool, to: submittedV3Pool, label: 'RECEIVED -> SUBMITTED' },
						{ from: receivedV3Pool, to: openV3Pool, label: 'RECEIVED -> OPEN' },
						{ from: receivedV3Pool, to: cancelledV3Pool, label: 'RECEIVED -> CANCELLED' },
						{ from: cancelledV3Pool, to: openV3Pool, label: 'CANCELLED -> OPEN' },
						{ from: cancelledV3Pool, to: submittedV3Pool, label: 'CANCELLED -> SUBMITTED' },
						{ from: cancelledV3Pool, to: receivedV3Pool, label: 'CANCELLED -> RECEIVED' },
						{ from: openV3Pool, to: receivedV3Pool, label: 'OPEN -> RECEIVED' }
					];
					for (const { from, to, label } of cases) {
						for (const user of [WAREHOUSE, ADMIN]) {
							expectForbidden(
								() => compile()(to, from, user),
								new RegExp(`Invalid bulk_return_pool status transition ${label}$`)
							);
						}
					}
				});

				it('allows OPEN edits of name, location pair and notes', () => {
					expect(() =>
						compile()(
							{
								...openV3Pool,
								name: 'Renamed',
								location_storage_point_id: 'sp-2',
								location_storage_zone: 'Gate 2',
								notes: 'n'
							},
							openV3Pool,
							WAREHOUSE
						)
					).not.toThrow();
				});

				it('keeps name and location unchanged across every transition', () => {
					for (const next of [submittedV3Pool, cancelledV3Pool]) {
						for (const patch of [
							{ name: 'Renamed' },
							{ location_storage_point_id: 'sp-2' },
							{ location_storage_zone: 'Gate 2' }
						]) {
							expectForbidden(
								() => compile()({ ...next, ...patch }, openV3Pool, WAREHOUSE),
								/name and location are immutable once the pool has left OPEN/
							);
						}
					}
				});

				it('allows a notes edit on every transition and in every status', () => {
					for (const next of [submittedV3Pool, cancelledV3Pool]) {
						expect(() =>
							compile()({ ...next, notes: 'new note' }, openV3Pool, WAREHOUSE)
						).not.toThrow();
					}
					for (const pool of [submittedV3Pool, receivedV3Pool, cancelledV3Pool]) {
						expect(() => compile()({ ...pool, notes: 'edit' }, pool, WAREHOUSE)).not.toThrow();
					}
				});

				it('freezes name, location and every written snapshot field once not OPEN', () => {
					for (const pool of [submittedV3Pool, receivedV3Pool, cancelledV3Pool]) {
						for (const patch of [
							{ name: 'Renamed' },
							{ location_storage_point_id: 'sp-2' },
							{ location_storage_zone: 'Gate 2' }
						]) {
							expectForbidden(
								() => compile()({ ...pool, ...patch }, pool, WAREHOUSE),
								/name and location are immutable once the pool has left OPEN/
							);
						}
					}
					expectForbidden(
						() =>
							compile()(
								{ ...submittedV3Pool, items_summary: [{ item_id: 'item_master:cot', qty: '4' }] },
								submittedV3Pool,
								WAREHOUSE
							),
						/items_summary is immutable once written/
					);
					for (const patch of [
						{ entry_ids: [ENTRY_1] },
						{ entry_ids: [ENTRY_2, ENTRY_1] },
						{ submitted_at: '2026-10-02T00:00:00.000Z' },
						{ submitted_by: 'someone-else' }
					]) {
						for (const pool of [submittedV3Pool, receivedV3Pool]) {
							expectForbidden(
								() => compile()({ ...pool, ...patch }, pool, WAREHOUSE),
								/is immutable once written/
							);
						}
					}
					for (const patch of [
						{ received_at: '2026-10-02T00:00:00.000Z' },
						{ received_by: 'someone-else' },
						{ received_storage_point_id: 'sp-9', received_storage_zone: 'Z' },
						{
							received_items: [
								{ ...receivedItems[0], received_qty: '2', discrepancy_reason: 'missing' }
							]
						}
					]) {
						expectForbidden(
							() => compile()({ ...receivedV3Pool, ...patch }, receivedV3Pool, WAREHOUSE),
							/is immutable once written/
						);
					}
					expectForbidden(
						() =>
							compile()(
								{ ...cancelledV3Pool, cancelled_by: 'someone-else' },
								cancelledV3Pool,
								WAREHOUSE
							),
						/cancelled_by is immutable once written/
					);
				});

				it('rejects changing identity fields of an existing v3 pool', () => {
					for (const patch of [
						{ _id: POOL_ID_2 },
						{ shelter_code: 'SH002' },
						{ created_at: '2026-01-01T00:00:00.000Z' }
					]) {
						expect(() => compile()({ ...openV3Pool, ...patch }, openV3Pool, WAREHOUSE)).toThrow();
					}
					expectForbidden(
						() => compile()({ ...openV3Pool, created_by: 'other' }, openV3Pool, WAREHOUSE),
						/created_by is immutable/
					);
				});
			});

			describe('v3 items_summary shape', () => {
				const submittedWith = (items_summary: unknown): Doc => ({
					...submittedV3Pool,
					items_summary
				});

				it('rejects an empty summary and accepts several unique items', () => {
					expectForbidden(
						() => compile()(submittedWith([]), openV3Pool, WAREHOUSE),
						/requires a non-empty items_summary array/
					);
					expect(() =>
						compile()(
							submittedWith([
								{ item_id: 'item_master:a', qty: '1' },
								{ item_id: 'item_master:b', qty: '12' }
							]),
							openV3Pool,
							WAREHOUSE
						)
					).not.toThrow();
				});

				it('rejects duplicate item_id', () => {
					expectForbidden(
						() =>
							compile()(
								submittedWith([
									{ item_id: 'item_master:a', qty: '1' },
									{ item_id: 'item_master:a', qty: '2' }
								]),
								openV3Pool,
								WAREHOUSE
							),
						/Duplicate item_id in bulk_return_pool items_summary/
					);
				});

				it('rejects non-positive, decimal, numeric or empty qty and missing item_id', () => {
					for (const qty of ['0', '-1', '1.5', 'abc', '', 2]) {
						expectForbidden(
							() =>
								compile()(
									submittedWith([{ item_id: 'item_master:a', qty }]),
									openV3Pool,
									WAREHOUSE
								),
							/items_summary qty must be a positive whole number string/
						);
					}
					expectForbidden(
						() => compile()(submittedWith([{ item_id: '', qty: '1' }]), openV3Pool, WAREHOUSE),
						/items_summary row requires item_id/
					);
					expectForbidden(
						() => compile()(submittedWith([null]), openV3Pool, WAREHOUSE),
						/items_summary row requires item_id/
					);
				});
			});

			describe('v3 receive inspection', () => {
				const TWO_ITEMS = [
					{ item_id: 'item_master:cot', qty: '3' },
					{ item_id: 'item_master:blanket', qty: '10' }
				];
				const submittedTwo: Doc = { ...submittedV3Pool, items_summary: TWO_ITEMS };
				const rows = [
					{ item_id: 'item_master:cot', expected_qty: '3', received_qty: '3' },
					{ item_id: 'item_master:blanket', expected_qty: '10', received_qty: '10' }
				];
				const receiveWith = (received_items: unknown, over: Doc = {}): Doc => ({
					...submittedTwo,
					status: 'RECEIVED',
					received_at: '2026-10-01T03:00:00.000Z',
					received_by: 'ws',
					received_items,
					...over
				});
				const receive = (doc: Doc) => () => compile()(doc, submittedTwo, WAREHOUSE);
				const patchRow = (index: number, patch: Doc) =>
					rows.map((row, i) => (i === index ? { ...row, ...patch } : row));

				it('accepts a row per summary item that matches (any order)', () => {
					expect(receive(receiveWith(rows))).not.toThrow();
					expect(receive(receiveWith([rows[1], rows[0]]))).not.toThrow();
				});

				it('requires receipt audit and accepts an optional storage point pair', () => {
					expectForbidden(
						receive(without(receiveWith(rows), 'received_at')),
						/requires received_at and received_by/
					);
					expectForbidden(
						receive(without(receiveWith(rows), 'received_by')),
						/requires received_at and received_by/
					);
					expect(
						receive(
							receiveWith(rows, {
								received_storage_point_id: 'sp-3',
								received_storage_zone: 'Zone 3'
							})
						)
					).not.toThrow();
					expectForbidden(
						receive(receiveWith(rows, { received_storage_point_id: 'sp-3' })),
						/received storage point id and zone must be set together/
					);
					expectForbidden(
						receive(receiveWith(rows, { received_storage_zone: 'Zone 3' })),
						/received storage point id and zone must be set together/
					);
				});

				it('rejects receive fields on a SUBMITTED pool', () => {
					expectForbidden(
						() =>
							compile()(
								{ ...submittedTwo, received_at: '2026-10-01T03:00:00.000Z' },
								submittedTwo,
								WAREHOUSE
							),
						/SUBMITTED bulk_return_pool must not have received_at/
					);
				});

				it('requires exactly one row per items_summary item_id', () => {
					for (const items of [undefined, 'x', [], [rows[0]], [...rows, rows[0]]]) {
						expectForbidden(
							receive(receiveWith(items)),
							/received_items must have exactly one row per items_summary item/
						);
					}
					expectForbidden(
						receive(receiveWith([rows[0], rows[0]])),
						/Duplicate item_id in bulk_return_pool received_items/
					);
					expectForbidden(
						receive(receiveWith([rows[0], { ...rows[1], item_id: 'item_master:extra' }])),
						/must reference an items_summary item_id/
					);
					expectForbidden(
						receive(receiveWith([rows[0], null])),
						/must reference an items_summary item_id/
					);
				});

				it('requires expected_qty to equal the items_summary qty', () => {
					for (const expected_qty of ['4', '03x', '', 3]) {
						expectForbidden(
							receive(receiveWith(patchRow(0, { expected_qty }))),
							/expected_qty must equal the items_summary qty/
						);
					}
				});

				it('requires received_qty to be a non-negative whole number not above expected_qty', () => {
					for (const received_qty of ['-1', '1.5', 'x', '', 3]) {
						expectForbidden(
							receive(receiveWith(patchRow(0, { received_qty }))),
							/received_qty must be a non-negative whole number string/
						);
					}
					expectForbidden(
						receive(receiveWith(patchRow(0, { received_qty: '4' }))),
						/received_qty must not exceed expected_qty/
					);
				});

				it('requires a reason when received_qty is below expected_qty', () => {
					expectForbidden(
						receive(receiveWith(patchRow(0, { received_qty: '2' }))),
						/requires discrepancy_reason/
					);
					for (const discrepancy_reason of ['damaged', 'missing', 'miscount']) {
						expect(
							receive(receiveWith(patchRow(0, { received_qty: '0', discrepancy_reason })))
						).not.toThrow();
					}
					expect(
						receive(
							receiveWith(
								patchRow(0, {
									received_qty: '2',
									discrepancy_reason: 'damaged',
									discrepancy_note: 'wet'
								})
							)
						)
					).not.toThrow();
					expectForbidden(
						receive(receiveWith(patchRow(0, { received_qty: '2', discrepancy_reason: 'broken' }))),
						/discrepancy_reason is invalid/
					);
				});

				it('requires a note when the reason is other', () => {
					expectForbidden(
						receive(receiveWith(patchRow(0, { received_qty: '2', discrepancy_reason: 'other' }))),
						/requires discrepancy_note when the reason is other/
					);
					expect(
						receive(
							receiveWith(
								patchRow(0, {
									received_qty: '2',
									discrepancy_reason: 'other',
									discrepancy_note: 'left at gate'
								})
							)
						)
					).not.toThrow();
					expectForbidden(
						receive(
							receiveWith(
								patchRow(0, {
									received_qty: '2',
									discrepancy_reason: 'other',
									discrepancy_note: '  '
								})
							)
						),
						/discrepancy_note must be a non-empty string/
					);
				});

				it('rejects a reason or note when received_qty equals expected_qty', () => {
					expectForbidden(
						receive(receiveWith(patchRow(0, { discrepancy_reason: 'damaged' }))),
						/must not carry a discrepancy/
					);
					expectForbidden(
						receive(receiveWith(patchRow(0, { discrepancy_note: 'x' }))),
						/must not carry a discrepancy/
					);
				});
			});

			it('keeps the pool delete ban', () => {
				for (const pool of [validPool, activeV2Pool, openV3Pool, submittedV3Pool]) {
					expectForbidden(
						() => compile()({ _id: pool._id, _deleted: true }, pool, ADMIN),
						/Cannot delete bulk_return_pool documents/
					);
				}
			});
		});

		describe('bulk_return_entry VDU validation (Rule 14b)', () => {
			const ENTRY_ID = 'bulk_return_entry:01J00000000000000000000030';
			const POOL = 'bulk_return_pool:01J00000000000000000000010';
			const LOG_A = 'distribution_log:01J0000000000000000000000A';
			const LOG_B = 'distribution_log:01J0000000000000000000000B';
			const entry: Doc = {
				_id: ENTRY_ID,
				type: 'bulk_return_entry',
				schema_v: 1,
				shelter_code: 'SH001',
				created_at: '2026-10-01T00:00:00.000Z',
				updated_at: '2026-10-01T00:00:00.000Z',
				created_by: 'dist',
				pool_id: POOL,
				item_id: 'item_master:cot',
				qty: '5',
				returner_type: 'unspecified',
				returner_id: null,
				loan_refs: []
			};
			const evacueeEntry: Doc = {
				...entry,
				returner_type: 'evacuee',
				returner_id: 'evacuee:01J'
			};
			const ENTRY_WRITERS = [WAREHOUSE, SUPPLY_COORD, MANAGER, DISTRIBUTION, ADMIN];
			const ENTRY_DENIED = [REGISTRATION, KITCHEN, { name: 'nobody', roles: [] }];
			const without = (doc: Doc, ...keys: string[]): Doc => {
				const copy = { ...doc };
				for (const key of keys) delete copy[key];
				return copy;
			};

			it('allows WH, SC, SM, DST and SA to create an entry and denies other roles', () => {
				for (const user of ENTRY_WRITERS) {
					expect(() => compile()({ ...entry, created_by: user.name }, null, user)).not.toThrow();
				}
				for (const user of ENTRY_DENIED) {
					expectForbidden(
						() => compile()({ ...entry, created_by: user.name }, null, user),
						/can record bulk return entries/
					);
				}
			});

			it('requires created_by to be the current actor', () => {
				expectForbidden(
					() => compile()({ ...entry, created_by: 'mallory' }, null, DISTRIBUTION),
					/created_by must match the current actor/
				);
			});

			it('rejects a bad schema_v, id, pool_id, item_id and qty', () => {
				expectForbidden(
					() => compile()({ ...entry, schema_v: 2 }, null, DISTRIBUTION),
					/schema version/
				);
				expectForbidden(
					() => compile()({ ...entry, _id: 'bulk_return_entry:short' }, null, DISTRIBUTION),
					/id must be bulk_return_entry:\{ulid\}/
				);
				expectForbidden(
					() => compile()({ ...entry, pool_id: 'bulk_return_pool:x' }, null, DISTRIBUTION),
					/requires pool_id/
				);
				expectForbidden(
					() => compile()({ ...entry, item_id: '' }, null, DISTRIBUTION),
					/requires item_id/
				);
				for (const qty of ['0', '-1', '1.5', 'abc', '', 5]) {
					expectForbidden(
						() => compile()({ ...entry, qty }, null, DISTRIBUTION),
						/qty must be a positive whole number string/
					);
				}
			});

			it('requires a valid returner_type', () => {
				for (const returner_type of [undefined, '', 'staff', 5]) {
					expectForbidden(
						() => compile()({ ...entry, returner_type }, null, DISTRIBUTION),
						/returner_type must be evacuee, volunteer or unspecified/
					);
				}
				expectForbidden(
					() => compile()(without(entry, 'returner_type'), null, DISTRIBUTION),
					/returner_type must be evacuee, volunteer or unspecified/
				);
			});

			it('requires returner_id null and no loan_refs for an unspecified returner', () => {
				expect(() => compile()(entry, null, DISTRIBUTION)).not.toThrow();
				for (const returner_id of [undefined, 'evacuee:01J', '']) {
					expectForbidden(
						() => compile()({ ...entry, returner_id }, null, DISTRIBUTION),
						/unspecified bulk_return_entry requires returner_id null/
					);
				}
				expectForbidden(
					() => compile()(without(entry, 'returner_id'), null, DISTRIBUTION),
					/unspecified bulk_return_entry requires returner_id null/
				);
				expectForbidden(
					() =>
						compile()(
							{ ...entry, loan_refs: [{ distribution_log_id: LOG_A, qty: '1' }] },
							null,
							DISTRIBUTION
						),
					/unspecified bulk_return_entry must not have loan_refs/
				);
			});

			it('requires an evacuee: or volunteer: returner_id matching the returner_type', () => {
				for (const [returner_type, returner_id] of [
					['evacuee', 'evacuee:01J'],
					['volunteer', 'volunteer:01J']
				]) {
					expect(() =>
						compile()({ ...entry, returner_type, returner_id }, null, DISTRIBUTION)
					).not.toThrow();
				}
				for (const [returner_type, returner_id] of [
					['evacuee', 'volunteer:01J'],
					['volunteer', 'evacuee:01J'],
					['evacuee', null],
					['evacuee', undefined],
					['volunteer', 'staff:01J'],
					['evacuee', 5]
				]) {
					expectForbidden(
						() => compile()({ ...entry, returner_type, returner_id }, null, DISTRIBUTION),
						/returner_id must start with (evacuee|volunteer):/
					);
				}
			});

			it('requires loan_refs to be an array that may be empty', () => {
				expect(() => compile()({ ...entry, loan_refs: [] }, null, DISTRIBUTION)).not.toThrow();
				expectForbidden(
					() => compile()(without(entry, 'loan_refs'), null, DISTRIBUTION),
					/requires loan_refs array/
				);
			});

			it('allows loan_refs summing to at most the entry qty', () => {
				const refs = [
					{ distribution_log_id: LOG_A, qty: '2' },
					{ distribution_log_id: LOG_B, qty: '3' }
				];
				expect(() =>
					compile()({ ...evacueeEntry, loan_refs: refs }, null, DISTRIBUTION)
				).not.toThrow();
				expect(() =>
					compile()({ ...evacueeEntry, loan_refs: [refs[0]] }, null, DISTRIBUTION)
				).not.toThrow();
				// A returner with no outstanding loan has empty loan_refs (UI warning only).
				expect(() => compile()(evacueeEntry, null, DISTRIBUTION)).not.toThrow();
			});

			it('rejects loan_refs summing above the entry qty', () => {
				expectForbidden(
					() =>
						compile()(
							{
								...evacueeEntry,
								loan_refs: [
									{ distribution_log_id: LOG_A, qty: '3' },
									{ distribution_log_id: LOG_B, qty: '3' }
								]
							},
							null,
							DISTRIBUTION
						),
					/must not exceed entry qty/
				);
			});

			it('rejects duplicate and malformed loan_refs', () => {
				expectForbidden(
					() =>
						compile()(
							{
								...evacueeEntry,
								loan_refs: [
									{ distribution_log_id: LOG_A, qty: '1' },
									{ distribution_log_id: LOG_A, qty: '1' }
								]
							},
							null,
							DISTRIBUTION
						),
					/Duplicate distribution_log_id/
				);
				expectForbidden(
					() =>
						compile()(
							{
								...evacueeEntry,
								loan_refs: [{ distribution_log_id: 'distribution_log:x', qty: '1' }]
							},
							null,
							DISTRIBUTION
						),
					/loan_refs require distribution_log_id/
				);
				for (const qty of ['0', '1.5', 1]) {
					expectForbidden(
						() =>
							compile()(
								{ ...evacueeEntry, loan_refs: [{ distribution_log_id: LOG_A, qty }] },
								null,
								DISTRIBUTION
							),
						/loan_refs qty must be a positive whole number string/
					);
				}
			});

			it('is append-only: no update and no delete, even for system_admin', () => {
				for (const user of [DISTRIBUTION, WAREHOUSE, MANAGER, ADMIN]) {
					expectForbidden(
						() => compile()({ ...entry, notes: 'edit' }, entry, user),
						/Cannot update append-only bulk_return_entry documents/
					);
					expectForbidden(
						() => compile()({ _id: ENTRY_ID, _deleted: true }, entry, user),
						/Cannot delete append-only bulk_return_entry documents/
					);
				}
			});

			it('rejects an entry with a mismatched shelter_code', () => {
				expectForbidden(
					() => compile()({ ...entry, shelter_code: 'SH002' }, null, DISTRIBUTION),
					/shelter_code must be SH001/
				);
			});
		});

		describe('bulk_return_entry_move VDU validation (Rule 14c)', () => {
			const ENTRY_ULID = '01J00000000000000000000030';
			const MOVE_ID = `bulk_return_entry_move:${ENTRY_ULID}:0001`;
			const move: Doc = {
				_id: MOVE_ID,
				type: 'bulk_return_entry_move',
				schema_v: 1,
				shelter_code: 'SH001',
				created_at: '2026-10-01T00:00:00.000Z',
				updated_at: '2026-10-01T00:00:00.000Z',
				created_by: 'dist',
				entry_id: `bulk_return_entry:${ENTRY_ULID}`,
				seq: 1,
				from_pool_id: 'bulk_return_pool:01J00000000000000000000010',
				to_pool_id: 'bulk_return_pool:01J00000000000000000000011',
				item_id: 'item_master:cot',
				qty: '5'
			};
			const without = (doc: Doc, ...keys: string[]): Doc => {
				const copy = { ...doc };
				for (const key of keys) delete copy[key];
				return copy;
			};

			it('allows WH, SC, SM, DST and SA to move an entry and denies other roles', () => {
				for (const user of [WAREHOUSE, SUPPLY_COORD, MANAGER, DISTRIBUTION, ADMIN]) {
					expect(() => compile()({ ...move, created_by: user.name }, null, user)).not.toThrow();
				}
				for (const user of [REGISTRATION, KITCHEN, { name: 'nobody', roles: [] }]) {
					expectForbidden(
						() => compile()({ ...move, created_by: user.name }, null, user),
						/can move bulk return entries/
					);
				}
				expect(() => compile()({ ...move, notes: 'n' }, null, DISTRIBUTION)).not.toThrow();
			});

			it('requires created_by to be the current actor', () => {
				expectForbidden(
					() => compile()({ ...move, created_by: 'mallory' }, null, DISTRIBUTION),
					/created_by must match the current actor/
				);
			});

			it('requires the id to be bulk_return_entry_move:{entryUlid}:{4-digit seq}', () => {
				for (const _id of [
					'bulk_return_entry_move:short:0001',
					`bulk_return_entry_move:${ENTRY_ULID}:1`,
					`bulk_return_entry_move:${ENTRY_ULID}`
				]) {
					expectForbidden(
						() => compile()({ ...move, _id }, null, DISTRIBUTION),
						/id must be bulk_return_entry_move/
					);
				}
			});

			it('requires entry_id and seq to match the id', () => {
				expectForbidden(
					() =>
						compile()(
							{ ...move, entry_id: 'bulk_return_entry:01J00000000000000000000099' },
							null,
							DISTRIBUTION
						),
					/entry_id must match the entry ULID/
				);
				expectForbidden(
					() => compile()({ ...move, seq: 2 }, null, DISTRIBUTION),
					/seq must be an integer/
				);
				expectForbidden(
					() => compile()({ ...move, seq: '1' }, null, DISTRIBUTION),
					/seq must be an integer/
				);
				expectForbidden(
					() =>
						compile()(
							{ ...move, _id: `bulk_return_entry_move:${ENTRY_ULID}:0000`, seq: 0 },
							null,
							DISTRIBUTION
						),
					/seq must be an integer/
				);
			});

			it('requires distinct, well-formed pool ids', () => {
				expectForbidden(
					() => compile()({ ...move, to_pool_id: move.from_pool_id }, null, DISTRIBUTION),
					/must differ/
				);
				expectForbidden(
					() => compile()({ ...move, from_pool_id: 'bulk_return_pool:x' }, null, DISTRIBUTION),
					/requires from_pool_id and to_pool_id/
				);
				expectForbidden(
					() => compile()(without(move, 'to_pool_id'), null, DISTRIBUTION),
					/requires from_pool_id and to_pool_id/
				);
			});

			it('requires item_id and a positive whole qty, and rejects a bad schema_v', () => {
				expectForbidden(
					() => compile()({ ...move, item_id: '' }, null, DISTRIBUTION),
					/requires item_id/
				);
				for (const qty of ['0', '1.5', '', 5]) {
					expectForbidden(
						() => compile()({ ...move, qty }, null, DISTRIBUTION),
						/qty must be a positive whole number string/
					);
				}
				expectForbidden(
					() => compile()({ ...move, schema_v: 2 }, null, DISTRIBUTION),
					/schema version/
				);
			});

			it('is append-only: no update and no delete, even for system_admin', () => {
				for (const user of [DISTRIBUTION, WAREHOUSE, MANAGER, ADMIN]) {
					expectForbidden(
						() => compile()({ ...move, notes: 'edit' }, move, user),
						/Cannot update append-only bulk_return_entry_move documents/
					);
					expectForbidden(
						() => compile()({ _id: MOVE_ID, _deleted: true }, move, user),
						/Cannot delete append-only bulk_return_entry_move documents/
					);
				}
			});
		});

		describe('bulk_return_entry_void VDU validation (Rule 14d)', () => {
			const ENTRY_ULID = '01J00000000000000000000030';
			const VOID_ID = `bulk_return_entry_void:${ENTRY_ULID}`;
			const voidDoc: Doc = {
				_id: VOID_ID,
				type: 'bulk_return_entry_void',
				schema_v: 1,
				shelter_code: 'SH001',
				created_at: '2026-10-01T00:00:00.000Z',
				updated_at: '2026-10-01T00:00:00.000Z',
				created_by: 'dist',
				entry_id: `bulk_return_entry:${ENTRY_ULID}`,
				pool_id: 'bulk_return_pool:01J00000000000000000000010',
				item_id: 'item_master:cot',
				qty: '5'
			};
			const without = (doc: Doc, ...keys: string[]): Doc => {
				const copy = { ...doc };
				for (const key of keys) delete copy[key];
				return copy;
			};

			it('allows WH, SC, SM, DST and SA to void an entry and denies other roles', () => {
				for (const user of [WAREHOUSE, SUPPLY_COORD, MANAGER, DISTRIBUTION, ADMIN]) {
					expect(() => compile()({ ...voidDoc, created_by: user.name }, null, user)).not.toThrow();
				}
				for (const user of [REGISTRATION, KITCHEN, { name: 'nobody', roles: [] }]) {
					expectForbidden(
						() => compile()({ ...voidDoc, created_by: user.name }, null, user),
						/can void bulk return entries/
					);
				}
				expect(() =>
					compile()({ ...voidDoc, notes: 'wrong item' }, null, DISTRIBUTION)
				).not.toThrow();
			});

			it('requires created_by to be the current actor', () => {
				expectForbidden(
					() => compile()({ ...voidDoc, created_by: 'mallory' }, null, DISTRIBUTION),
					/created_by must match the current actor/
				);
			});

			it('requires the id to be bulk_return_entry_void:{entryUlid} and entry_id to match it', () => {
				for (const _id of [
					'bulk_return_entry_void:short',
					`bulk_return_entry_void:${ENTRY_ULID}:0001`,
					`bulk_return_entry:${ENTRY_ULID}`
				]) {
					expectForbidden(
						() => compile()({ ...voidDoc, _id }, null, DISTRIBUTION),
						/id must be bulk_return_entry_void:\{entryUlid\}/
					);
				}
				expectForbidden(
					() =>
						compile()(
							{ ...voidDoc, entry_id: 'bulk_return_entry:01J00000000000000000000099' },
							null,
							DISTRIBUTION
						),
					/entry_id must match the entry ULID/
				);
			});

			it('requires pool_id, item_id, a positive whole qty, a non-empty notes and schema_v 1', () => {
				expectForbidden(
					() => compile()({ ...voidDoc, pool_id: 'bulk_return_pool:x' }, null, DISTRIBUTION),
					/requires pool_id/
				);
				expectForbidden(
					() => compile()(without(voidDoc, 'pool_id'), null, DISTRIBUTION),
					/requires pool_id/
				);
				expectForbidden(
					() => compile()({ ...voidDoc, item_id: '' }, null, DISTRIBUTION),
					/requires item_id/
				);
				for (const qty of ['0', '1.5', '', 5]) {
					expectForbidden(
						() => compile()({ ...voidDoc, qty }, null, DISTRIBUTION),
						/qty must be a positive whole number string/
					);
				}
				expectForbidden(
					() => compile()({ ...voidDoc, notes: ' ' }, null, DISTRIBUTION),
					/notes must be a non-empty string/
				);
				expectForbidden(
					() => compile()({ ...voidDoc, schema_v: 2 }, null, DISTRIBUTION),
					/schema version/
				);
			});

			it('is append-only: no update and no delete, even for system_admin', () => {
				for (const user of [DISTRIBUTION, WAREHOUSE, MANAGER, ADMIN]) {
					expectForbidden(
						() => compile()({ ...voidDoc, notes: 'edit' }, voidDoc, user),
						/Cannot update append-only bulk_return_entry_void documents/
					);
					expectForbidden(
						() => compile()({ _id: VOID_ID, _deleted: true }, voidDoc, user),
						/Cannot delete append-only bulk_return_entry_void documents/
					);
				}
			});
		});

		describe('bulk_return_loan_reopen VDU validation (Rule 14e)', () => {
			const ENTRY_ULID = '01J00000000000000000000040';
			const REOPEN_ID = `bulk_return_loan_reopen:${ENTRY_ULID}`;
			const reopenDoc: Doc = {
				_id: REOPEN_ID,
				type: 'bulk_return_loan_reopen',
				schema_v: 1,
				shelter_code: 'SH001',
				created_at: '2026-10-01T00:00:00.000Z',
				updated_at: '2026-10-01T00:00:00.000Z',
				created_by: 'mgr',
				entry_id: `bulk_return_entry:${ENTRY_ULID}`,
				pool_id: 'bulk_return_pool:01J00000000000000000000010',
				reason: 'wrong pool closed',
				loan_ids: [
					'distribution_log:01J00000000000000000000051',
					'distribution_log:01J00000000000000000000052'
				]
			};
			const asUser = (user: UserCtx, over: Doc = {}): Doc => ({
				...reopenDoc,
				created_by: user.name,
				...over
			});

			it('accepts a valid doc from shelter_manager, warehouse_staff and system_admin', () => {
				for (const user of [MANAGER, WAREHOUSE, ADMIN]) {
					expect(() => compile()(asUser(user), null, user)).not.toThrow();
				}
			});

			it('rejects supply coordinator and distribution staff', () => {
				for (const user of [SUPPLY_COORD, DISTRIBUTION]) {
					expectForbidden(
						() => compile()(asUser(user), null, user),
						/Only shelter managers, warehouse staff or system admins can reopen bulk return loans/
					);
				}
			});

			it('rejects a warehouse_staff or shelter_manager of another shelter', () => {
				for (const roles of [['SH002:warehouse_staff'], ['SH002:shelter_manager']]) {
					const user: UserCtx = { name: 'other', roles };
					expectForbidden(
						() => compile()(asUser(user), null, user),
						/Only shelter managers, warehouse staff or system admins can reopen bulk return loans/
					);
				}
			});

			it('rejects a wrong schema_v', () => {
				expectForbidden(
					() => compile()(asUser(MANAGER, { schema_v: 2 }), null, MANAGER),
					/schema version/
				);
			});

			it('requires created_by to be the current actor', () => {
				expectForbidden(
					() => compile()(asUser(MANAGER, { created_by: 'mallory' }), null, MANAGER),
					/created_by must match the current actor/
				);
			});

			it('requires a well-formed id and an entry_id matching its ULID', () => {
				for (const _id of [
					'bulk_return_loan_reopen:short',
					`bulk_return_loan_reopen:${ENTRY_ULID}:0001`,
					`bulk_return_entry:${ENTRY_ULID}`
				]) {
					expectForbidden(
						() => compile()(asUser(MANAGER, { _id }), null, MANAGER),
						/id must be bulk_return_loan_reopen:\{entryUlid\}/
					);
				}
				expectForbidden(
					() =>
						compile()(
							asUser(MANAGER, { entry_id: 'bulk_return_entry:01J00000000000000000000099' }),
							null,
							MANAGER
						),
					/entry_id must match the entry ULID/
				);
			});

			it('requires a valid pool_id', () => {
				expectForbidden(
					() => compile()(asUser(MANAGER, { pool_id: 'bulk_return_pool:x' }), null, MANAGER),
					/requires pool_id/
				);
			});

			it('requires a reason of 1-500 trimmed characters', () => {
				for (const reason of ['', '   ', 'x'.repeat(501), 5]) {
					expectForbidden(
						() => compile()(asUser(MANAGER, { reason }), null, MANAGER),
						/reason must be 1-500 characters/
					);
				}
				expect(() =>
					compile()(asUser(MANAGER, { reason: 'x'.repeat(500) }), null, MANAGER)
				).not.toThrow();
			});

			it('requires loan_ids to be a non-empty array', () => {
				for (const loan_ids of [[], undefined, 'distribution_log:01J00000000000000000000051']) {
					expectForbidden(
						() => compile()(asUser(MANAGER, { loan_ids }), null, MANAGER),
						/loan_ids must be a non-empty array/
					);
				}
			});

			it('rejects duplicate loan_ids', () => {
				const dup = 'distribution_log:01J00000000000000000000051';
				expectForbidden(
					() => compile()(asUser(MANAGER, { loan_ids: [dup, dup] }), null, MANAGER),
					/Duplicate id in bulk_return_loan_reopen.loan_ids/
				);
			});

			it('rejects loan_ids that are not distribution_log ids', () => {
				for (const bad of [
					'bulk_return_entry:01J00000000000000000000051',
					'distribution_log:x',
					5
				]) {
					expectForbidden(
						() => compile()(asUser(MANAGER, { loan_ids: [bad] }), null, MANAGER),
						/loan_ids must contain distribution_log:\{ulid\} ids/
					);
				}
			});

			it('is append-only: no update and no delete, even for system_admin', () => {
				for (const user of [MANAGER, ADMIN]) {
					expectForbidden(
						() => compile()(asUser(user, { reason: 'edit' }), asUser(user), user),
						/Cannot update append-only bulk_return_loan_reopen documents/
					);
					expectForbidden(
						() => compile()({ _id: REOPEN_ID, _deleted: true }, asUser(user), user),
						/Cannot delete append-only bulk_return_loan_reopen documents/
					);
				}
			});
		});

		describe('bulk_return_claim VDU validation (Rule 15)', () => {
			const STAFF_A: UserCtx = { name: 'staff_a', roles: ['shelter:SH001', 'registration_staff'] };
			const STAFF_B: UserCtx = { name: 'staff_b', roles: ['shelter:SH001', 'supply_coordinator'] };

			const claimFor = (creator: UserCtx, over: Doc = {}): Doc => ({
				_id: 'bulk_return_claim:01J00000000000000000000002',
				type: 'bulk_return_claim',
				schema_v: 1,
				shelter_code: 'SH001',
				created_at: '2026-09-01T00:00:00.000Z',
				updated_at: '2026-09-01T00:00:00.000Z',
				created_by: creator.name,
				operation_id: '01J00000000000000000000001',
				distribution_log_id: 'distribution_log:01J00000000000000000000002',
				bulk_pool_id: 'bulk_return_pool:01J00000000000000000000001',
				item_id: 'item:wheelchair',
				claimed_qty: '1',
				status: 'CLAIM_INTENT',
				...over
			});

			it('allows claim create when created_by matches userCtx.name', () => {
				const claim = claimFor(STAFF_A);
				expect(() => compile()(claim, null, STAFF_A)).not.toThrow();
			});

			it('still allows REG, SC, DST, SM, and SA to create claims (CR-161 R3 exception)', () => {
				const dist: UserCtx = {
					name: 'dist',
					roles: ['shelter:SH001', 'SH001:distribution_staff']
				};
				const mgr: UserCtx = { name: 'sm', roles: ['shelter:SH001', 'shelter_manager'] };
				const admin: UserCtx = { name: 'admin', roles: ['system_admin'] };
				for (const actor of [STAFF_A, STAFF_B, dist, mgr, admin]) {
					expect(() => compile()(claimFor(actor), null, actor)).not.toThrow();
				}
				const wh: UserCtx = { name: 'ws', roles: ['shelter:SH001', 'warehouse_staff'] };
				expectForbidden(() => compile()(claimFor(wh), null, wh), /can manage bulk return claims/);
			});

			it('rejects claim create when created_by is forged', () => {
				const claim = claimFor(STAFF_A);
				expectForbidden(
					() => compile()(claim, null, STAFF_B),
					/bulk_return_claim\.created_by must match the current actor/
				);
			});

			it('allows recovery/advance by Staff B while preserving original created_by', () => {
				const originalClaim = claimFor(STAFF_A);
				const advancedClaim = {
					...originalClaim,
					status: 'POOL_CLAIMED',
					updated_at: '2026-09-01T01:00:00.000Z'
				};
				expect(() => compile()(advancedClaim, originalClaim, STAFF_B)).not.toThrow();
			});

			it('rejects modifying created_by during claim update', () => {
				const originalClaim = claimFor(STAFF_A);
				const hijackedClaim = {
					...originalClaim,
					created_by: STAFF_B.name,
					status: 'POOL_CLAIMED',
					updated_at: '2026-09-01T01:00:00.000Z'
				};
				expectForbidden(
					() => compile()(hijackedClaim, originalClaim, STAFF_B),
					/bulk_return_claim\.created_by is permanently immutable/
				);
			});
		});

		describe('loan_return_reservation VDU validation (Rule 16)', () => {
			const WAREHOUSE_ACTOR: UserCtx = { name: 'wh1', roles: ['shelter:SH001', 'warehouse_staff'] };
			const REG_ACTOR: UserCtx = { name: 'reg1', roles: ['shelter:SH001', 'registration_staff'] };
			const COORD_ACTOR: UserCtx = {
				name: 'coord1',
				roles: ['shelter:SH001', 'supply_coordinator']
			};
			const MGR_ACTOR: UserCtx = { name: 'mgr1', roles: ['shelter:SH001', 'shelter_manager'] };
			const DIST_ACTOR: UserCtx = {
				name: 'dist1',
				roles: ['shelter:SH001', 'SH001:distribution_staff']
			};
			const ADMIN_ACTOR: UserCtx = { name: 'admin1', roles: ['system_admin'] };
			const UNAUTH_ACTOR: UserCtx = { name: 'unauth1', roles: ['shelter:SH001', 'kitchen_staff'] };

			const resFor = (
				creator: UserCtx,
				mode: 'PHYSICAL' | 'BULK' | 'NON_PHYSICAL' = 'PHYSICAL',
				over: Doc = {}
			): Doc => ({
				_id: 'loan_return_reservation:01J00000000000000000000002',
				type: 'loan_return_reservation',
				schema_v: 1,
				shelter_code: 'SH001',
				created_at: '2026-09-01T00:00:00.000Z',
				updated_at: '2026-09-01T00:00:00.000Z',
				created_by: creator.name,
				operation_by: creator.name,
				operation_id: '01J00000000000000000000001',
				distribution_log_id: 'distribution_log:01J00000000000000000000002',
				mode,
				status: 'RESERVED',
				...(mode === 'PHYSICAL'
					? { qty_returned: '1', return_condition: 'READY' }
					: mode === 'BULK'
						? { bulk_pool_id: 'bulk_return_pool:01J00000000000000000000001', claimed_qty: '1' }
						: { clear_reason: 'lost' }),
				...over
			});

			it('enforces mode-specific RBAC for PHYSICAL reservation create (WH/SC/DST/SM/SA allowed; REG rejected)', () => {
				for (const actor of [WAREHOUSE_ACTOR, COORD_ACTOR, DIST_ACTOR, MGR_ACTOR, ADMIN_ACTOR]) {
					const res = resFor(actor, 'PHYSICAL');
					expect(() => compile()(res, null, actor)).not.toThrow();
				}
				const regRes = resFor(REG_ACTOR, 'PHYSICAL');
				expectForbidden(
					() => compile()(regRes, null, REG_ACTOR),
					/Role cannot manage loan return reservations in PHYSICAL mode/
				);
			});

			it('enforces mode-specific RBAC for BULK reservation create (DST/SM/SA allowed; REG, SC, WH rejected)', () => {
				for (const actor of [DIST_ACTOR, MGR_ACTOR, ADMIN_ACTOR]) {
					const res = resFor(actor, 'BULK');
					expect(() => compile()(res, null, actor)).not.toThrow();
				}
				for (const actor of [REG_ACTOR, COORD_ACTOR, WAREHOUSE_ACTOR]) {
					const res = resFor(actor, 'BULK');
					expectForbidden(
						() => compile()(res, null, actor),
						/Role cannot manage loan return reservations in BULK mode/
					);
				}
			});

			it('enforces mode-specific RBAC for NON_PHYSICAL reservation create (DST/SM/SA allowed; REG, SC, WH rejected)', () => {
				for (const actor of [DIST_ACTOR, MGR_ACTOR, ADMIN_ACTOR]) {
					const res = resFor(actor, 'NON_PHYSICAL');
					expect(() => compile()(res, null, actor)).not.toThrow();
				}
				for (const actor of [REG_ACTOR, COORD_ACTOR, WAREHOUSE_ACTOR]) {
					const res = resFor(actor, 'NON_PHYSICAL');
					expectForbidden(
						() => compile()(res, null, actor),
						/Role cannot manage loan return reservations in NON_PHYSICAL mode/
					);
				}
			});

			it('rejects reservation create when created_by is forged', () => {
				const res = resFor(WAREHOUSE_ACTOR, 'PHYSICAL');
				expectForbidden(
					() => compile()(res, null, COORD_ACTOR),
					/loan_return_reservation\.created_by must match the current actor/
				);
			});

			it('rejects reservation create from unauthorized role', () => {
				const res = resFor(UNAUTH_ACTOR, 'PHYSICAL');
				expectForbidden(
					() => compile()(res, null, UNAUTH_ACTOR),
					/Role cannot manage loan return reservations in PHYSICAL mode/
				);
			});

			it('allows cross-actor advance to FENCED and COMMITTED while preserving original created_by', () => {
				const original = resFor(WAREHOUSE_ACTOR, 'PHYSICAL');
				const fenced = {
					...original,
					status: 'FENCED',
					updated_at: '2026-09-01T00:30:00.000Z'
				};
				expect(() => compile()(fenced, original, WAREHOUSE_ACTOR)).not.toThrow();

				const committed = {
					...fenced,
					status: 'COMMITTED',
					updated_at: '2026-09-01T01:00:00.000Z'
				};
				expect(() => compile()(committed, fenced, COORD_ACTOR)).not.toThrow();
			});

			it('enforces mode RBAC on FENCE and COMMIT transitions', () => {
				const original = resFor(WAREHOUSE_ACTOR, 'PHYSICAL');
				const fenced = {
					...original,
					status: 'FENCED',
					updated_at: '2026-09-01T00:30:00.000Z'
				};
				// REG actor cannot FENCE a PHYSICAL reservation
				expectForbidden(
					() => compile()(fenced, original, REG_ACTOR),
					/Role cannot manage loan return reservations in PHYSICAL mode/
				);

				// WH actor can FENCE
				expect(() => compile()(fenced, original, WAREHOUSE_ACTOR)).not.toThrow();
				// CR-161 R3: DST may also run a PHYSICAL loan return
				expect(() => compile()(fenced, original, DIST_ACTOR)).not.toThrow();

				const committed = {
					...fenced,
					status: 'COMMITTED',
					updated_at: '2026-09-01T01:00:00.000Z'
				};
				// REG actor cannot COMMIT a PHYSICAL reservation
				expectForbidden(
					() => compile()(committed, fenced, REG_ACTOR),
					/Role cannot manage loan return reservations in PHYSICAL mode/
				);
			});

			it('forbids aborting a FENCED reservation (must proceed forward)', () => {
				const original = resFor(WAREHOUSE_ACTOR, 'PHYSICAL');
				const fenced = {
					...original,
					status: 'FENCED',
					updated_at: '2026-09-01T00:30:00.000Z'
				};
				expectForbidden(
					() => compile()({ ...fenced, status: 'ABORTED' }, fenced, WAREHOUSE_ACTOR),
					/Invalid loan_return_reservation transition from FENCED to ABORTED/
				);
			});

			it('rejects mutating created_by during reservation transition', () => {
				const original = resFor(WAREHOUSE_ACTOR, 'PHYSICAL');
				const hijacked = {
					...original,
					created_by: COORD_ACTOR.name,
					status: 'COMMITTED',
					updated_at: '2026-09-01T01:00:00.000Z'
				};
				expectForbidden(
					() => compile()(hijacked, original, COORD_ACTOR),
					/loan_return_reservation\.created_by is permanently immutable/
				);
			});

			it('rejects changing mode or operation_id while reservation is active', () => {
				const original = resFor(MGR_ACTOR, 'PHYSICAL');
				const modeChanged = {
					...original,
					mode: 'BULK',
					bulk_pool_id: 'bulk_return_pool:01J00000000000000000000001',
					claimed_qty: '1',
					status: 'FENCED',
					updated_at: '2026-09-01T00:30:00.000Z'
				};
				expectForbidden(
					() => compile()(modeChanged, original, MGR_ACTOR),
					/loan_return_reservation\.mode cannot be changed while active/
				);

				const opIdChanged = {
					...original,
					operation_id: '01J00000000000000000000099',
					status: 'FENCED',
					updated_at: '2026-09-01T00:30:00.000Z'
				};
				expectForbidden(
					() => compile()(opIdChanged, original, MGR_ACTOR),
					/loan_return_reservation\.operation_id cannot be changed while active/
				);
			});

			it('enforces valid status transitions and allows reinitialization from ABORTED and COMMITTED with mode-specific RBAC', () => {
				const original = resFor(WAREHOUSE_ACTOR, 'PHYSICAL');
				const committed = {
					...original,
					status: 'COMMITTED',
					updated_at: '2026-09-01T01:00:00.000Z'
				};
				// COMMITTED -> ABORTED is invalid
				expectForbidden(
					() => compile()({ ...committed, status: 'ABORTED' }, committed, WAREHOUSE_ACTOR),
					/Invalid loan_return_reservation transition from COMMITTED to ABORTED/
				);

				// COMMITTED -> RESERVED as BULK is valid for DIST_ACTOR
				const reinitFromCommitted = {
					...committed,
					operation_id: '01J00000000000000000000099',
					operation_by: DIST_ACTOR.name,
					mode: 'BULK',
					bulk_pool_id: 'bulk_return_pool:01J00000000000000000000001',
					claimed_qty: '1',
					status: 'RESERVED',
					updated_at: '2026-09-01T02:00:00.000Z'
				};
				expect(() => compile()(reinitFromCommitted, committed, DIST_ACTOR)).not.toThrow();

				// CR-161 R3: REG_ACTOR can no longer reinitialize as BULK
				expectForbidden(
					() =>
						compile()(
							{ ...reinitFromCommitted, operation_by: REG_ACTOR.name },
							committed,
							REG_ACTOR
						),
					/Role cannot manage loan return reservations in BULK mode/
				);

				// COMMITTED -> RESERVED as BULK is rejected for WAREHOUSE_ACTOR (WH cannot do BULK)
				const whReinitBulk = {
					...committed,
					operation_id: '01J00000000000000000000099',
					operation_by: WAREHOUSE_ACTOR.name,
					mode: 'BULK',
					bulk_pool_id: 'bulk_return_pool:01J00000000000000000000001',
					claimed_qty: '1',
					status: 'RESERVED',
					updated_at: '2026-09-01T02:00:00.000Z'
				};
				expectForbidden(
					() => compile()(whReinitBulk, committed, WAREHOUSE_ACTOR),
					/Role cannot manage loan return reservations in BULK mode/
				);
			});

			it('validates canonical return_condition (READY, MAINTENANCE, BROKEN) and rejects legacy conditions', () => {
				for (const cond of ['READY', 'MAINTENANCE', 'BROKEN']) {
					const valid = resFor(WAREHOUSE_ACTOR, 'PHYSICAL', { return_condition: cond });
					expect(() => compile()(valid, null, WAREHOUSE_ACTOR)).not.toThrow();
				}
				for (const legacy of ['good', 'damaged', 'unusable', 'OTHER']) {
					const invalid = resFor(WAREHOUSE_ACTOR, 'PHYSICAL', { return_condition: legacy });
					expectForbidden(
						() => compile()(invalid, null, WAREHOUSE_ACTOR),
						/PHYSICAL loan_return_reservation requires valid return_condition/
					);
				}
			});

			it('allows pre-effect abort from RESERVED only by operation owner, shelter_manager, or system_admin', () => {
				const original = resFor(WAREHOUSE_ACTOR, 'PHYSICAL');
				const aborted = {
					...original,
					status: 'ABORTED',
					updated_at: '2026-09-01T00:15:00.000Z'
				};

				// Original creator/operation owner can abort
				expect(() => compile()(aborted, original, WAREHOUSE_ACTOR)).not.toThrow();

				// Shelter manager can abort
				expect(() => compile()(aborted, original, MGR_ACTOR)).not.toThrow();

				// System admin can abort
				expect(() => compile()(aborted, original, ADMIN_ACTOR)).not.toThrow();

				// Another warehouse staff (different actor, not manager/admin) cannot abort
				const otherWhActor: UserCtx = { name: 'wh2', roles: ['shelter:SH001', 'warehouse_staff'] };
				expectForbidden(
					() => compile()(aborted, original, otherWhActor),
					/Only operation owner, shelter_manager, or system_admin can abort a RESERVED reservation/
				);

				// Supply coordinator (not manager/admin, not owner) cannot abort
				expectForbidden(
					() => compile()(aborted, original, COORD_ACTOR),
					/Only operation owner, shelter_manager, or system_admin can abort a RESERVED reservation/
				);
			});

			it('rejects deleting loan_return_reservation documents', () => {
				const doc = resFor(WAREHOUSE_ACTOR, 'PHYSICAL');
				expectForbidden(
					() => compile()({ _id: doc._id, _deleted: true }, doc, ADMIN_ACTOR),
					/Cannot delete loan_return_reservation documents/
				);
			});
		});

		describe('stock_ledger reason/ref VDU alignment (Rule 13)', () => {
			const SHELTER_MGR: UserCtx = { name: 'sm', roles: ['shelter:SH001', 'shelter_manager'] };
			const SYS_ADMIN: UserCtx = { name: 'admin', roles: ['system_admin'] };

			it.each([
				['warehouse_staff', WAREHOUSE],
				['supply_coordinator', SUPPLY_COORD],
				['shelter_manager', SHELTER_MGR],
				['system_admin', SYS_ADMIN]
			])('allows distribute referencing requisition_ticket from %s', (_role, userCtx) => {
				const distTicket = ledger({
					qty: '-5',
					reason: 'distribute',
					ref_id: 'requisition_ticket:01J00000000000000000000001',
					lot_ref: 'stock_ledger:01J00000000000000000000001'
				});
				expect(() => compile()(distTicket, null, userCtx)).not.toThrow();
			});

			it('rejects distribute referencing requisition_ticket from unauthorized role', () => {
				const distTicket = ledger({
					qty: '-5',
					reason: 'distribute',
					ref_id: 'requisition_ticket:01J00000000000000000000001',
					lot_ref: 'stock_ledger:01J00000000000000000000001'
				});
				expectForbidden(
					() => compile()(distTicket, null, REGISTRATION),
					/Only warehouse staff or managers can write stock ledger/
				);
			});

			it('preserves legacy distribute authorization for distribution_batch', () => {
				const distBatch = ledger({
					qty: '-5',
					reason: 'distribute',
					ref_id: 'distribution_batch:01J00000000000000000000001',
					lot_ref: 'stock_ledger:01J00000000000000000000001'
				});
				expect(() => compile()(distBatch, null, WAREHOUSE)).not.toThrow();
				expect(() => compile()(distBatch, null, SYS_ADMIN)).not.toThrow();

				expectForbidden(
					() => compile()(distBatch, null, SUPPLY_COORD),
					/Only warehouse staff or system admin can write distribute stock ledger/
				);
				expectForbidden(
					() => compile()(distBatch, null, SHELTER_MGR),
					/Only warehouse staff or system admin can write distribute stock ledger/
				);
			});

			it('allows requisition referencing requisition_ticket or kitchen_requisition', () => {
				const reqTicket = ledger({
					qty: '-10',
					reason: 'requisition',
					ref_id: 'requisition_ticket:01J00000000000000000000001',
					lot_ref: 'stock_ledger:01J00000000000000000000001'
				});
				expect(() => compile()(reqTicket, null, WAREHOUSE)).not.toThrow();

				const reqKitchen = ledger({
					qty: '-10',
					reason: 'requisition',
					ref_id: 'kitchen_requisition:01J00000000000000000000001'
				});
				expect(() => compile()(reqKitchen, null, WAREHOUSE)).not.toThrow();
			});

			describe('requisition per-lot rule (CR-178)', () => {
				const TICKET_REF = 'requisition_ticket:01J00000000000000000000001';
				const LOT = 'stock_ledger:01J00000000000000000000002';

				it('rejects a requisition_ticket row without lot_ref', () => {
					expectForbidden(
						() =>
							compile()(
								ledger({ qty: '-10', reason: 'requisition', ref_id: TICKET_REF }),
								null,
								WAREHOUSE
							),
						/requires physical stock_ledger lot_ref/
					);
				});

				it('rejects a requisition_ticket row with a malformed lot_ref', () => {
					expectForbidden(
						() =>
							compile()(
								ledger({ qty: '-10', reason: 'requisition', ref_id: TICKET_REF, lot_ref: 'bogus' }),
								null,
								WAREHOUSE
							),
						/requires physical stock_ledger lot_ref/
					);
				});

				it.each(['10', '0', '-1.12345', '-abc'])(
					'rejects a requisition_ticket row with non-negative/invalid qty %s',
					(qty) => {
						expectForbidden(
							() =>
								compile()(
									ledger({ qty, reason: 'requisition', ref_id: TICKET_REF, lot_ref: LOT }),
									null,
									WAREHOUSE
								),
							/qty must be a negative decimal string/
						);
					}
				);

				it('accepts a requisition_ticket row with lot_ref and a negative decimal qty', () => {
					expect(() =>
						compile()(
							ledger({ qty: '-2.5', reason: 'requisition', ref_id: TICKET_REF, lot_ref: LOT }),
							null,
							WAREHOUSE
						)
					).not.toThrow();
				});

				it('keeps legacy kitchen_requisition rows unrestricted (no lot_ref needed)', () => {
					expect(() =>
						compile()(
							ledger({
								qty: '-10',
								reason: 'requisition',
								ref_id: 'kitchen_requisition:01J00000000000000000000001'
							}),
							null,
							WAREHOUSE
						)
					).not.toThrow();
				});
			});

			it('allows receive referencing meal_service, requisition_ticket, distribution_log, or bulk_return_pool', () => {
				const receiveMeal = ledger({
					qty: '50',
					reason: 'receive',
					ref_id: 'meal_service:01J00000000000000000000001'
				});
				expect(() => compile()(receiveMeal, null, WAREHOUSE)).not.toThrow();

				const receiveTicket = ledger({
					qty: '10',
					reason: 'receive',
					ref_id: 'requisition_ticket:01J00000000000000000000001'
				});
				expect(() => compile()(receiveTicket, null, WAREHOUSE)).not.toThrow();

				const receiveLog = ledger({
					qty: '1',
					reason: 'receive',
					ref_id: 'distribution_log:01J00000000000000000000001'
				});
				expect(() => compile()(receiveLog, null, WAREHOUSE)).not.toThrow();

				const receivePool = ledger({
					qty: '1',
					reason: 'receive',
					ref_id: 'bulk_return_pool:01J00000000000000000000001'
				});
				expect(() => compile()(receivePool, null, WAREHOUSE)).not.toThrow();
			});

			describe('bulk return pool v3 receive row (#660)', () => {
				const SUPPLY_COORD: UserCtx = {
					name: 'sc',
					roles: ['shelter:SH001', 'SH001:supply_coordinator']
				};
				// Shape written by receiveBulkReturnPool (bulk-return-pool-v3-workflow.ts).
				const poolReceive = (over: Doc = {}): Doc =>
					ledger({
						_id: 'stock_ledger:01J00000000000000000000009',
						schema_v: 6,
						qty: '2',
						reason: 'receive',
						ref_id: 'bulk_return_pool:01J00000000000000000000001',
						lot_ref: 'stock_ledger:01J00000000000000000000009',
						lot: {
							note: 'bulk_return_pool',
							storage_point_id: 'sp-1',
							storage_zone: 'Gate 1',
							produced_at: '2026-10-11T00:00:00.000Z'
						},
						created_by: 'ws',
						...over
					});

				it.each([
					['warehouse_staff', WAREHOUSE],
					['supply_coordinator', SUPPLY_COORD],
					['shelter_manager', MANAGER]
				])('allows %s to write the receive row with a v5 storage lot', (_role, user) => {
					expect(() => compile()(poolReceive({ created_by: user.name }), null, user)).not.toThrow();
				});

				it('rejects distribution_staff writing the pool receive row', () => {
					expectForbidden(
						() => compile()(poolReceive({ created_by: 'dist' }), null, DISTRIBUTION),
						/Only warehouse staff or managers can write stock ledger/
					);
				});
			});

			describe('distribution_staff loan-return receipt (CR-161 R3)', () => {
				const DIST: UserCtx = {
					name: 'dist',
					roles: ['shelter:SH001', 'SH001:distribution_staff']
				};

				// Shape written by returnLoanAtCounter (return-workflow.ts).
				const counterReturn = (over: Doc = {}): Doc =>
					ledger({
						_id: 'stock_ledger:01J00000000000000000000009',
						qty: '1',
						reason: 'receive',
						ref_id: 'distribution_log:01J00000000000000000000001',
						lot: { note: 'counter_loan_return' },
						created_by: 'dist',
						...over
					});

				it('allows a counter loan-return receive referencing distribution_log', () => {
					expect(() => compile()(counterReturn(), null, DIST)).not.toThrow();
				});

				it('allows the produced_at stamp that createStockLedger adds to the lot', () => {
					const doc = counterReturn({
						lot: { note: 'counter_loan_return', produced_at: '2026-10-11T00:00:00.000Z' }
					});
					expect(() => compile()(doc, null, DIST)).not.toThrow();
				});

				it.each([
					['another actor', { created_by: 'someone-else' }, /created_by must match/],
					['a fractional qty', { qty: '1.5' }, /positive whole number/],
					['a zero qty', { qty: '0' }, /positive whole number/],
					['a missing lot note', { lot: undefined }, /counter_loan_return lot note/],
					[
						'another lot note',
						{ lot: { note: 'bulk_return_pool' } },
						/counter_loan_return lot note/
					],
					['a short id', { _id: 'stock_ledger:01J' }, /26-char id/],
					[
						'extra lot metadata',
						{ lot: { note: 'counter_loan_return', expiry: '2099-01-01T00:00:00.000Z' } },
						/only carry note and produced_at/
					]
				])('rejects a distribution_staff receipt with %s', (_case, over, match) => {
					expectForbidden(() => compile()(counterReturn(over), null, DIST), match);
				});

				it('keeps the warehouse receive shape unchanged for warehouse staff', () => {
					expect(() =>
						compile()(counterReturn({ created_by: 'ws', lot: undefined }), null, WAREHOUSE)
					).not.toThrow();
				});

				it.each([
					['donation', ledger({ reason: 'donation' })],
					[
						'receive referencing requisition_ticket',
						ledger({
							qty: '10',
							reason: 'receive',
							ref_id: 'requisition_ticket:01J00000000000000000000001'
						})
					],
					[
						'receive referencing bulk_return_pool',
						ledger({
							qty: '1',
							reason: 'receive',
							ref_id: 'bulk_return_pool:01J00000000000000000000001'
						})
					],
					[
						'distribute referencing requisition_ticket',
						ledger({
							qty: '-5',
							reason: 'distribute',
							ref_id: 'requisition_ticket:01J00000000000000000000001',
							lot_ref: 'stock_ledger:01J00000000000000000000001'
						})
					],
					[
						'distribution_return',
						ledger({
							qty: '2',
							reason: 'distribution_return',
							ref_id: 'distribution_batch:01J',
							lot_ref: 'stock_ledger:01J'
						})
					]
				])('rejects %s', (_case, doc) => {
					expectForbidden(
						() => compile()(doc, null, DIST),
						/Only warehouse staff or managers can write stock ledger/
					);
				});

				it('rejects registration_staff writing the same distribution_log receive', () => {
					const receiveLog = ledger({
						qty: '1',
						reason: 'receive',
						ref_id: 'distribution_log:01J00000000000000000000001'
					});
					expectForbidden(
						() => compile()(receiveLog, null, REGISTRATION),
						/Only warehouse staff or managers can write stock ledger/
					);
				});
			});

			it('rejects distribute with invalid ref_id', () => {
				const invalid = ledger({
					qty: '-5',
					reason: 'distribute',
					ref_id: 'donation:01J00000000000000000000001',
					lot_ref: 'stock_ledger:01J00000000000000000000001'
				});
				expectForbidden(
					() => compile()(invalid, null, WAREHOUSE),
					/Distribute stock ledger requires distribution_batch ref_id or requisition_ticket ref_id/
				);
			});
		});

		describe('Tenancy isolation', () => {
			it('rejects cross-shelter documents', () => {
				expectForbidden(
					() => compile()({ ...validTicket, shelter_code: 'SH002' }, null, WAREHOUSE),
					/shelter_code must be SH001/
				);
				expectForbidden(
					() => compile()({ ...validFoodLog, shelter_code: 'SH002' }, null, DISTRIBUTION),
					/shelter_code must be SH001/
				);
				expectForbidden(
					() => compile()({ ...validPool, shelter_code: 'SH002' }, null, WAREHOUSE),
					/shelter_code must be SH001/
				);
			});
		});
	});

	describe('shelter_readiness_assessment VDU validation', () => {
		const validAssessment: Doc = {
			_id: 'shelter_readiness_assessment:SH001:2026-09-30T10-00-00Z',
			type: 'shelter_readiness_assessment',
			schema_v: 1,
			shelter_code: 'SH001',
			tier: 'community',
			header: {
				shelter_name: 'ศูนย์ 1',
				operating_agency: 'อบต.',
				max_capacity: 100,
				phone_contact: '012',
				building_type: 'โรงเรียน',
				location_address: '123',
				assessor_name: 'test',
				assessed_date: '2026-09-30'
			},
			status: 'draft',
			verdict: null,
			justification_note: '',
			summary: {
				total_items: 38,
				answered_items: 0,
				fully_ready_count: 0,
				partial_count: 0,
				none_count: 0,
				unassessed_count: 38,
				mandatory_unanswered_count: 38,
				mandatory_none_count: 0
			},
			items: [],
			created_by: 'reg',
			created_at: '2026-09-30T10:00:00.000Z',
			updated_at: '2026-09-30T10:00:00.000Z',
			edit_history: []
		};

		it('allows creating valid shelter_readiness_assessment', () => {
			expect(() => compile()(validAssessment, null, REGISTRATION)).not.toThrow();
		});

		it('rejects cross-shelter readiness assessment', () => {
			expectForbidden(
				() => compile()({ ...validAssessment, shelter_code: 'SH002' }, null, REGISTRATION),
				/shelter_code must be SH001/
			);
		});

		it('rejects assessment with mismatched id prefix', () => {
			expectForbidden(
				() =>
					compile()({ ...validAssessment, _id: 'assessment:SH001:2026-09-30' }, null, REGISTRATION),
				/Shelter readiness assessment id must start with shelter_readiness_assessment:SH001:/
			);
		});

		it('rejects assessment when created_at or created_by is modified', () => {
			expectForbidden(
				() =>
					compile()({ ...validAssessment, created_by: 'hacker' }, validAssessment, REGISTRATION),
				/Shelter readiness assessment identity and creation metadata cannot change/
			);
		});
	});

	describe('bulk_return_claim / bulk_return_pool VDU rules (moved from return-workflow)', () => {
		it('23. v2 → v1 rejected by VDU (legacy v2 pools are frozen, #658)', () => {
			const vduCode = buildValidateDocUpdate('SH001');
			const validate = new Function(`return ${vduCode}`)();

			const v2Pool = {
				_id: 'bulk_return_pool:01J00000000000000000000150',
				type: 'bulk_return_pool',
				schema_v: 2,
				shelter_code: 'SH001',
				item_id: 'item:cot',
				stock_ledger_id: 'stock_ledger:01J00000000000000000000150',
				total_received_qty: '10',
				claimed_qty: '0',
				unclaimed_quota: '10',
				claim_ids: [],
				status: 'ACTIVE',
				created_at: new Date().toISOString(),
				created_by: 'wh_user',
				updated_at: new Date().toISOString()
			};

			const downgraded = { ...v2Pool, schema_v: 1 };
			expectForbidden(
				() =>
					validate(downgraded, v2Pool, {
						name: 'wh_user',
						roles: ['shelter:SH001', 'warehouse_staff']
					}),
				/bulk_return_pool schema_v 2 documents are frozen/
			);
		});

		it('24. bulk_return_claim hard delete rejected by VDU', () => {
			const vduCode = buildValidateDocUpdate('SH001');
			const validate = new Function(`return ${vduCode}`)();

			const claimDoc = {
				_id: 'bulk_return_claim:01J00000000000000000000151',
				type: 'bulk_return_claim',
				schema_v: 1,
				shelter_code: 'SH001',
				operation_id: '01J00000000000000000000152',
				distribution_log_id: 'distribution_log:01J00000000000000000000151',
				bulk_pool_id: 'bulk_return_pool:01J00000000000000000000153',
				item_id: 'item:cot',
				claimed_qty: '1',
				status: 'CLAIM_INTENT',
				created_at: new Date().toISOString(),
				created_by: 'reg_user',
				updated_at: new Date().toISOString()
			};

			expectForbidden(
				() =>
					validate({ _id: claimDoc._id, _deleted: true }, claimDoc, {
						name: 'reg_user',
						roles: ['shelter:SH001', 'registration_staff']
					}),
				/Cannot delete bulk_return_claim documents/
			);
		});

		it('24a. VDU permits all canonical frontline claim roles including system_admin and rejects unauthorized scope', () => {
			const vduCode = buildValidateDocUpdate('SH001');
			const validate = new Function(`return ${vduCode}`)();
			const claimDoc = {
				_id: 'bulk_return_claim:01J00000000000000000000170',
				type: 'bulk_return_claim',
				schema_v: 1,
				shelter_code: 'SH001',
				operation_id: '01J00000000000000000000171',
				distribution_log_id: 'distribution_log:01J00000000000000000000170',
				bulk_pool_id: 'bulk_return_pool:01J00000000000000000000172',
				item_id: 'item:cot',
				claimed_qty: '1',
				status: 'CLAIM_INTENT',
				created_at: new Date().toISOString(),
				created_by: 'frontline_user',
				updated_at: new Date().toISOString()
			};

			for (const userCtx of [
				{ name: 'reg', roles: ['shelter:SH001', 'registration_staff'] },
				{ name: 'sc', roles: ['shelter:SH001', 'supply_coordinator'] },
				{ name: 'mgr', roles: ['shelter:SH001', 'shelter_manager'] },
				{ name: 'admin', roles: ['system_admin'] }
			]) {
				expect(() =>
					validate({ ...claimDoc, created_by: userCtx.name }, null, userCtx)
				).not.toThrow();
			}

			expectForbidden(
				() =>
					validate({ ...claimDoc, created_by: 'unauth' }, null, {
						name: 'unauth',
						roles: ['shelter:SH001', 'kitchen_staff']
					}),
				/Only registration staff, distribution staff, supply coordinator, shelter manager, or system admin can manage bulk return claims/
			);
			expectForbidden(
				() =>
					validate({ ...claimDoc, created_by: 'reg', shelter_code: 'SH002' }, null, {
						name: 'reg',
						roles: ['shelter:SH001', 'registration_staff']
					}),
				/shelter_code must be SH001/
			);
		});

		it('25. immutable fields on bulk_return_claim rejected by VDU', () => {
			const vduCode = buildValidateDocUpdate('SH001');
			const validate = new Function(`return ${vduCode}`)();

			const claimDoc = {
				_id: 'bulk_return_claim:01J00000000000000000000154',
				type: 'bulk_return_claim',
				schema_v: 1,
				shelter_code: 'SH001',
				operation_id: '01J00000000000000000000155',
				distribution_log_id: 'distribution_log:01J00000000000000000000154',
				bulk_pool_id: 'bulk_return_pool:01J00000000000000000000156',
				item_id: 'item:cot',
				claimed_qty: '1',
				status: 'CLAIM_INTENT',
				created_at: new Date().toISOString(),
				created_by: 'reg_user',
				updated_at: new Date().toISOString()
			};

			// Mutating permanent immutable fields
			expectForbidden(
				() =>
					validate(
						{ ...claimDoc, distribution_log_id: 'distribution_log:01J00000000000000000000999' },
						claimDoc,
						{
							name: 'reg_user',
							roles: ['shelter:SH001', 'registration_staff']
						}
					),
				/bulk_return_claim id must derive from distribution_log_id/
			);

			expectForbidden(
				() =>
					validate({ ...claimDoc, item_id: 'item:other' }, claimDoc, {
						name: 'reg_user',
						roles: ['shelter:SH001', 'registration_staff']
					}),
				/bulk_return_claim.item_id is permanently immutable/
			);
		});

		it('26. attempt fields change only ABORTED → CLAIM_INTENT', () => {
			const vduCode = buildValidateDocUpdate('SH001');
			const validate = new Function(`return ${vduCode}`)();

			const claimDoc = {
				_id: 'bulk_return_claim:01J00000000000000000000157',
				type: 'bulk_return_claim',
				schema_v: 1,
				shelter_code: 'SH001',
				operation_id: '01J00000000000000000000158',
				distribution_log_id: 'distribution_log:01J00000000000000000000157',
				bulk_pool_id: 'bulk_return_pool:01J00000000000000000000159',
				item_id: 'item:cot',
				claimed_qty: '1',
				status: 'CLAIM_INTENT',
				created_at: new Date().toISOString(),
				created_by: 'reg_user',
				updated_at: new Date().toISOString()
			};

			// Changing operation_id during CLAIM_INTENT -> POOL_CLAIMED is forbidden
			expectForbidden(
				() =>
					validate(
						{
							...claimDoc,
							operation_id: '01J00000000000000000000888',
							status: 'POOL_CLAIMED'
						},
						claimDoc,
						{ name: 'reg_user', roles: ['shelter:SH001', 'registration_staff'] }
					),
				/bulk_return_claim.operation_id is immutable during transition CLAIM_INTENT to POOL_CLAIMED/
			);

			// Changing operation_id from ABORTED -> CLAIM_INTENT is permitted
			const abortedClaim = { ...claimDoc, status: 'ABORTED' };
			expect(() =>
				validate(
					{
						...abortedClaim,
						operation_id: '01J00000000000000000000999',
						status: 'CLAIM_INTENT'
					},
					abortedClaim,
					{ name: 'reg_user', roles: ['shelter:SH001', 'registration_staff'] }
				)
			).not.toThrow();
		});
	});
});

// CR-227: donation_staff records donation receipts and nothing else that moves stock.
describe('buildValidateDocUpdate — donation_staff (CR-227)', () => {
	const DONATION: UserCtx = {
		name: 'don',
		roles: ['shelter:SH001', 'SH001:donation_staff']
	};
	const OTHER_SHELTER: UserCtx = {
		name: 'don',
		roles: ['shelter:SH002', 'SH002:donation_staff']
	};
	const GATE = /Only warehouse staff or managers can write stock ledger/;
	const don = (over: Doc = {}): Doc => ledger({ created_by: 'don', ...over });

	describe('allowed: positive donation receipt in its own shelter', () => {
		it.each([
			['compound role', DONATION],
			[
				'flat role with a single shelter scope',
				{ name: 'don', roles: ['shelter:SH001', 'donation_staff'] }
			]
		])('lets a %s write a donation stock_ledger row', (_label, userCtx) => {
			expect(() => compile()(don(), null, userCtx)).not.toThrow();
		});

		it('accepts a decimal quantity and a donation ref_id, lot included', () => {
			expect(() =>
				compile()(
					don({
						qty: '2.5',
						ref_id: 'donation:01J',
						lot: { lot_no: 'L-0001', expiry: '2026-12-31' }
					}),
					null,
					DONATION
				)
			).not.toThrow();
		});
	});

	describe('refused: anything else on stock_ledger', () => {
		it.each([
			['a donation row in another shelter', () => don(), OTHER_SHELTER],
			['a zero donation quantity', () => don({ qty: '0' }), DONATION],
			['a negative donation quantity', () => don({ qty: '-5' }), DONATION],
			['a non-string donation quantity', () => don({ qty: 5 }), DONATION],
			[
				'an adjust row',
				() => don({ schema_v: 6, qty: '-3', reason: 'adjust', adjust_reason: 'count_mismatch' }),
				DONATION
			],
			[
				'a positive adjust row (found)',
				() => don({ schema_v: 6, qty: '3', reason: 'adjust', adjust_reason: 'found' }),
				DONATION
			],
			[
				'an item merge row',
				() =>
					don({
						schema_v: 6,
						qty: '-6',
						reason: 'adjust',
						ref_id: null,
						adjust_reason: 'merge',
						note: 'item_master:B'
					}),
				DONATION
			],
			[
				'a direct distribute row',
				() =>
					don({
						qty: '-10',
						reason: 'distribute',
						ref_id: 'requisition_ticket:direct-01J',
						lot_ref: 'stock_ledger:01J'
					}),
				DONATION
			],
			[
				'a batch distribute row',
				() =>
					don({
						qty: '-10',
						reason: 'distribute',
						ref_id: 'distribution_batch:01J',
						lot_ref: 'stock_ledger:01J'
					}),
				DONATION
			],
			[
				'a requisition row',
				() =>
					don({
						qty: '-10',
						reason: 'requisition',
						ref_id: 'requisition_ticket:01J',
						lot_ref: 'stock_ledger:01J'
					}),
				DONATION
			],
			['a manual receive row', () => don({ reason: 'receive', ref_id: null }), DONATION],
			[
				'a loan-return receive row',
				() =>
					don({
						reason: 'receive',
						ref_id: 'distribution_log:01J',
						lot: { note: 'counter_loan_return' }
					}),
				DONATION
			]
		] as [string, () => Doc, UserCtx][])('rejects %s', (_label, make, userCtx) => {
			expectForbidden(() => compile()(make(), null, userCtx), GATE);
		});

		it('does not let a donation row carry adjust-only fields', () => {
			expectForbidden(
				() => compile()(don({ schema_v: 6, adjust_reason: 'found' }), null, DONATION),
				/adjust_reason is only allowed when reason is adjust/
			);
			expectForbidden(
				() => compile()(don({ note: 'x' }), null, DONATION),
				/note is only allowed when reason is adjust/
			);
		});

		it('keeps stock_ledger append-only for it', () => {
			expectForbidden(
				() => compile()(don({ qty: '99' }), don(), DONATION),
				/Cannot update append-only stock_ledger/
			);
		});
	});

	describe('refused: other stock-side documents', () => {
		it('refuses distribution_batch', () => {
			expectForbidden(
				() =>
					compile()(
						{
							_id: 'distribution_batch:01J',
							type: 'distribution_batch',
							request_id: 'distribution_request:01J',
							status: 'activating',
							items: [{ item_id: 'item:soap', allocated_qty: '10', unit: 'bar' }],
							allocations: [{ item_id: 'item:soap', lot_ref: 'stock_ledger:01J', qty: '10' }],
							...envelope,
							schema_v: 1
						},
						null,
						DONATION
					),
				/Only warehouse staff or system admin can manage distribution batches/
			);
		});

		it('refuses stock_lot_reservation', () => {
			expectForbidden(
				() =>
					compile()(
						{
							_id: 'stock_lot_reservation:hash123',
							type: 'stock_lot_reservation',
							lot_ref: 'stock_ledger:01J',
							pending_claims: [],
							...envelope,
							schema_v: 1
						},
						null,
						DONATION
					),
				/Only warehouse staff, shelter manager, or system admin can manage stock lot reservations/
			);
		});

		it('refuses opening, allocating and dispatching a requisition_ticket', () => {
			const ticket = (over: Doc = {}): Doc => ({
				_id: 'requisition_ticket:01J',
				type: 'requisition_ticket',
				...envelope,
				schema_v: 1,
				created_by: 'don',
				ticket_no: 'TKT-KITCHEN-0001',
				requisition_type: 'kitchen',
				status: 'PENDING_PICK',
				meal_plan_id: 'meal_plan:01J',
				source_location: 'warehouse:main',
				destination_location: 'kitchen',
				requested_by: 'don',
				items: [
					{
						item_id: 'item_master:rice',
						item_name: 'ข้าวสาร',
						unit: 'kg',
						requested_qty: '30',
						allocated_qty: '0'
					}
				],
				...over
			});
			expectForbidden(
				() => compile()(ticket(), null, DONATION),
				/Only kitchen staff or system admin can open/
			);
			const open = ticket();
			const allocated = ticket({
				items: [{ ...(open.items as Doc[])[0], allocated_qty: '30' }]
			});
			expectForbidden(
				() => compile()(allocated, open, DONATION),
				/Only warehouse staff, supply coordinator, kitchen staff, or system admin can update requisition_ticket items/
			);
			expectForbidden(
				() => compile()({ ...allocated, status: 'READY_FOR_DISPATCH' }, allocated, DONATION),
				/can approve a requisition_ticket/
			);
		});

		it('refuses retiring an item_master into another (merge)', () => {
			const item = (over: Doc = {}): Doc => ({
				_id: 'item_master:A',
				type: 'item_master',
				...envelope,
				schema_v: 5,
				name: 'ข้าวสาร',
				base_unit: 'kg',
				...over
			});
			const merged = item({ merged_into: 'item_master:B', deactivated: true });
			expectForbidden(() => compile()(merged, item(), DONATION), /can merge items/);
		});
	});

	describe('warehouse_staff keeps every right (not a regression)', () => {
		it('still writes donation, adjust and distribute rows', () => {
			expect(() => compile()(ledger(), null, WAREHOUSE)).not.toThrow();
			expect(() =>
				compile()(
					ledger({ schema_v: 6, qty: '-3', reason: 'adjust', adjust_reason: 'count_mismatch' }),
					null,
					WAREHOUSE
				)
			).not.toThrow();
			expect(() =>
				compile()(
					ledger({
						qty: '-10',
						reason: 'distribute',
						ref_id: 'distribution_batch:01J',
						lot_ref: 'stock_ledger:01J'
					}),
					null,
					WAREHOUSE
				)
			).not.toThrow();
		});

		it('a user holding both roles keeps the warehouse rights', () => {
			const both: UserCtx = {
				name: 'both',
				roles: ['shelter:SH001', 'SH001:donation_staff', 'SH001:warehouse_staff']
			};
			expect(() =>
				compile()(
					ledger({ schema_v: 6, qty: '-3', reason: 'adjust', adjust_reason: 'count_mismatch' }),
					null,
					both
				)
			).not.toThrow();
		});
	});
});

// CR-244: lot_counter — per-day lot-number counter. Monotonic/_id rules run before the _admin bypass.
describe('buildValidateDocUpdate — lot_counter (CR-244 FR-11–FR-13)', () => {
	const COUCH_ADMIN: UserCtx = { name: 'server', roles: ['_admin'] };
	const DONATION_STAFF: UserCtx = {
		name: 'don',
		roles: ['shelter:SH001', 'SH001:donation_staff']
	};
	const SUPPLY_COORD: UserCtx = {
		name: 'sc',
		roles: ['shelter:SH001', 'SH001:supply_coordinator']
	};
	const OTHER_SHELTER_WAREHOUSE: UserCtx = {
		name: 'ws2',
		roles: ['shelter:SH002', 'SH002:warehouse_staff']
	};
	const counter = (last: unknown, over: Doc = {}): Doc => ({
		...envelope,
		schema_v: 1,
		_id: 'lot_counter:L-261102',
		type: 'lot_counter',
		last,
		...over
	});

	it('is in the allowed whitelist (generated source)', () => {
		expect(buildValidateDocUpdate('SH001')).toContain("'stock_ledger', 'lot_counter'");
	});

	it.each([
		['warehouse_staff', WAREHOUSE],
		['supply_coordinator', SUPPLY_COORD],
		['shelter_manager', MANAGER],
		['donation_staff', DONATION_STAFF],
		['couch _admin (BFF / repl user)', COUCH_ADMIN]
	])('FR-13: %s may create and bump the counter', (_n, ctx) => {
		expect(() => compile()(counter(0), null, ctx)).not.toThrow();
		expect(() => compile()(counter(3), counter(0), ctx)).not.toThrow();
	});

	it.each([
		['distribution_staff', DISTRIBUTION],
		['kitchen_staff', KITCHEN],
		['registration_staff', REGISTRATION],
		['warehouse_staff of another shelter', OTHER_SHELTER_WAREHOUSE]
	])('AC-5: rejects %s', (_n, ctx) => {
		expectForbidden(() => compile()(counter(1), null, ctx), /stock-receiving staff/);
	});

	it('FR-12: last must increase — equal and lower are rejected, also for _admin', () => {
		for (const ctx of [WAREHOUSE, COUCH_ADMIN]) {
			expectForbidden(() => compile()(counter(5), counter(5), ctx), /only increase/);
			expectForbidden(() => compile()(counter(4), counter(5), ctx), /only increase/);
		}
	});

	it.each([[-1], [1.5], ['7'], [null], [undefined], [NaN]])(
		'AC-5: rejects last = %s (also for _admin)',
		(last) => {
			for (const ctx of [WAREHOUSE, COUCH_ADMIN]) {
				expectForbidden(() => compile()(counter(last), null, ctx), /integer >= 0/);
			}
		}
	);

	it.each([
		['lot_counter:L-26110'],
		['lot_counter:L-2611021'],
		['lot_counter:261102'],
		['lot_counter:L-26110A'],
		['lot_counter:']
	])('AC-5: rejects malformed _id %s (also for _admin)', (_id) => {
		for (const ctx of [WAREHOUSE, COUCH_ADMIN]) {
			expectForbidden(() => compile()(counter(1, { _id }), null, ctx), /_id must match/);
		}
	});

	it('reserves the lot_counter: _id prefix for lot_counter documents', () => {
		expectForbidden(
			() =>
				compile()({ ...envelope, _id: 'lot_counter:L-261102', type: 'audit' }, null, COUCH_ADMIN),
			/prefix is reserved/
		);
	});

	it('rejects deleting from a non-admin session but lets couch _admin unseed', () => {
		const del = { _id: 'lot_counter:L-261102', _rev: '1-a', _deleted: true };
		for (const ctx of [WAREHOUSE, MANAGER, ADMIN]) {
			expectForbidden(() => compile()(del, counter(3), ctx), /Cannot delete lot_counter/);
		}
		expect(() => compile()(del, counter(3), COUCH_ADMIN)).not.toThrow();
	});
});

describe('updated_by must be the writer (CR-260 FR-C10)', () => {
	const evacuee = (over: Doc = {}): Doc => ({
		_id: 'evacuee:01J',
		type: 'evacuee',
		...envelope,
		created_by: 'reg',
		...over
	});

	it('rejects a member who stamps someone else', () => {
		expectForbidden(
			() => compile()(evacuee({ updated_by: 'sm' }), evacuee(), REGISTRATION),
			/updated_by must match/
		);
	});

	it('rejects a tombstone that names someone else', () => {
		expectForbidden(
			() =>
				compile()(
					{ _id: 'evacuee:01J', _deleted: true, updated_by: 'sm' },
					evacuee(),
					REGISTRATION
				),
			/updated_by must match/
		);
	});

	it('lets admin and the shelter replication account write any updated_by', () => {
		const admin: UserCtx = { name: 'admin', roles: ['_admin'] };
		const repl: UserCtx = { name: 'repl_sh001_x', roles: ['repl:SH001'] };
		expect(() => compile()(evacuee({ updated_by: 'worker' }), evacuee(), admin)).not.toThrow();
		expect(() => compile()(evacuee({ updated_by: 'reg' }), evacuee(), repl)).not.toThrow();
	});

	it.each([
		['matches the user', { updated_by: 'reg' }],
		['is absent', {}]
	])('accepts a write when updated_by %s', (_label, fields) => {
		expect(() => compile()(evacuee(fields), evacuee(), REGISTRATION)).not.toThrow();
	});
});

// CR-274 FR-16 (D-2a, D-2b): central-warehouse receipts are SA / SM / warehouse_staff / donation_staff
// only (donation_staff added by decision sync 2026-12-15) — never supply_coordinator.
describe('buildValidateDocUpdate — central warehouse (m6) receipts (CR-274 AC-6b)', () => {
	const DONATION_STAFF: UserCtx = { name: 'don', roles: ['shelter:SH001', 'SH001:donation_staff'] };
	const SUPPLY: UserCtx = { name: 'sc', roles: ['shelter:SH001', 'SH001:supply_coordinator'] };
	const WS: UserCtx = { name: 'ws', roles: ['shelter:SH001', 'SH001:warehouse_staff'] };
	const SM: UserCtx = { name: 'sm', roles: ['shelter:SH001', 'SH001:shelter_manager'] };
	const COUCH_ADMIN: UserCtx = { name: 'admin', roles: ['_admin'] };
	const EDGE: UserCtx = { name: 'edge', roles: ['repl:SH001'] };
	const OTHER_EDGE: UserCtx = { name: 'edge2', roles: ['repl:SH002'] };

	const m6 = (over: Doc = {}): Doc =>
		donation({ _id: 'donation:m6-REQ-1', channel: 'm6', status: 'declared', ...over });
	const m6Rev = (over: Doc = {}): Doc => m6({ _rev: '1-a', ...over });
	const m6Ledger = (over: Doc = {}): Doc =>
		ledger({ ref_id: 'donation:m6-REQ-1', created_by: 'x', ...over });
	const deleted = (doc: Doc): Doc => ({ _id: doc._id, _rev: '2-b', _deleted: true });

	describe.each([['supply_coordinator', SUPPLY]])('%s writing CouchDB directly', (_label, user) => {
		it('cannot update an m6 donation', () => {
			expectForbidden(
				() => compile()(m6Rev({ status: 'received' }), m6Rev(), user),
				/central warehouse \(m6\)/
			);
		});

		it('cannot delete an m6 donation', () => {
			expectForbidden(() => compile()(deleted(m6()), m6Rev(), user), /cannot be deleted/);
		});

		it('cannot create an m6 donation, by channel or by _id', () => {
			expectForbidden(() => compile()(m6(), null, user), /created by the server only/);
			expectForbidden(
				() => compile()(donation({ _id: 'donation:m6-X', channel: 'walk_in' }), null, user),
				/created by the server only/
			);
		});

		it('cannot turn another donation into channel m6', () => {
			const walkIn = donation({ _rev: '1-a', channel: 'walk_in' });
			expectForbidden(
				() => compile()({ ...walkIn, channel: 'm6' }, walkIn, user),
				/created by the server only/
			);
		});

		it('cannot write a stock_ledger row of an m6 donation', () => {
			expectForbidden(
				() => compile()(m6Ledger({ created_by: user.name }), null, user),
				/central warehouse \(m6\) stock ledger/
			);
		});
	});

	it('donation_staff still writes a donation stock_ledger row of another channel', () => {
		expect(() =>
			compile()(ledger({ ref_id: 'donation:01J', created_by: 'don' }), null, DONATION_STAFF)
		).not.toThrow();
	});

	describe.each([
		['warehouse_staff', WS],
		['shelter_manager', SM],
		['donation_staff', DONATION_STAFF],
		['system_admin', ADMIN]
	])('%s', (_label, user) => {
		it('updates an m6 donation and writes its stock_ledger row', () => {
			expect(() => compile()(m6Rev({ status: 'received' }), m6Rev(), user)).not.toThrow();
			expect(() => compile()(m6Ledger({ created_by: user.name }), null, user)).not.toThrow();
		});

		it('still cannot delete, create or re-channel an m6 donation', () => {
			expectForbidden(() => compile()(deleted(m6()), m6Rev(), user), /cannot be deleted/);
			expectForbidden(() => compile()(m6(), null, user), /created by the server only/);
			expectForbidden(
				() => compile()(m6Rev({ channel: 'walk_in' }), m6Rev(), user),
				/type and channel cannot change/
			);
		});
	});

	it.each([
		['warehouse_staff', 'SH002:warehouse_staff'],
		['donation_staff', 'SH002:donation_staff']
	])('%s of another shelter cannot update one', (_label, role) => {
		const other: UserCtx = { name: 'x2', roles: ['shelter:SH002', role] };
		expectForbidden(() => compile()(m6Rev({ status: 'received' }), m6Rev(), other), /m6/);
	});

	describe.each([
		['_admin (BFF, worker)', COUCH_ADMIN],
		['repl:SH001 (edge replication)', EDGE]
	])('%s', (_label, user) => {
		it('creates, updates, deletes m6 donations and writes their stock_ledger rows', () => {
			expect(() => compile()(m6(), null, user)).not.toThrow();
			expect(() => compile()(m6Rev({ status: 'received' }), m6Rev(), user)).not.toThrow();
			expect(() => compile()(deleted(m6()), m6Rev(), user)).not.toThrow();
			expect(() => compile()(m6Ledger(), null, user)).not.toThrow();
		});
	});

	it('repl of another shelter is not the bypass', () => {
		expectForbidden(() => compile()(m6(), null, OTHER_EDGE), /created by the server only/);
	});
});
