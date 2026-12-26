import { describe, expect, it } from 'vitest';
import {
	LEDGER_GROUP_BY_REASON,
	toLedgerRow
} from '$lib/features/operations/ui/ledger/ledger-view';
import { adjustReasonSchema, type StockLedger } from '$lib/features/operations/domain/operations';
import { hasPendingControlledSkill } from '$lib/features/volunteers/domain/verification';
import { SHELTER_VIEW_MANIFEST } from './view-manifest';
import { SHELTER_DASHBOARD_VIEWS } from './views';

type Row = { key: unknown[]; value: unknown };
type PagingView =
	| 'distribution_log_by_ticket'
	| 'distribution_log_by_ticket_item'
	| 'distribution_log_by_item_recipient'
	| 'stock_ledger_movements'
	| 'volunteer_people';

/** Runs a view's map over one document, the way CouchDB does. */
function rows(view: PagingView, doc: Record<string, unknown>): Row[] {
	const out: Row[] = [];
	new Function('doc', 'emit', `(${SHELTER_DASHBOARD_VIEWS.views[view].map})(doc);`)(
		doc,
		(key: unknown[], value: unknown) => out.push({ key, value })
	);
	return out;
}
const keys = (view: PagingView, doc: Record<string, unknown>) => rows(view, doc).map((r) => r.key);

/** Personal data that must never reach an index. */
const PERSONAL = {
	first_name: 'สมหญิง',
	last_name: 'ใจดี',
	phone: '0812345678',
	notes: 'บันทึกส่วนตัว',
	override_reason: 'แพ้อาหาร',
	allergen_conflicts: ['ถั่ว'],
	household_id: 'household:1',
	created_by: 'staff01'
};
function expectNothingPersonal(view: PagingView, doc: Record<string, unknown>) {
	const emitted = JSON.stringify(rows(view, { ...doc, ...PERSONAL }));
	for (const value of Object.values(PERSONAL).flat()) expect(emitted).not.toContain(value);
}

describe('paging views (CR-281)', () => {
	it('ship together in one manifest bump with the reduces the pages rely on', () => {
		expect(SHELTER_VIEW_MANIFEST.version).toBe(15);
		const reduce = (view: PagingView) => SHELTER_VIEW_MANIFEST.views[view]?.reduce;
		expect(reduce('distribution_log_by_ticket')).toBe('_count');
		expect(reduce('distribution_log_by_ticket_item')).toBe('_sum');
		expect(reduce('distribution_log_by_item_recipient')).toBe('_sum');
		expect(reduce('stock_ledger_movements')).toBe('_count');
		expect(reduce('volunteer_people')).toBe('_count');
	});

	const log = {
		_id: 'distribution_log:1',
		type: 'distribution_log',
		ticket_id: 'requisition_ticket:1',
		item_id: 'item_master:rice',
		qty: '2',
		recipient_type: 'evacuee',
		recipient_id: 'evacuee:1',
		status: 'given'
	};

	describe('distribution_log_by_ticket', () => {
		const view = 'distribution_log_by_ticket';
		const T = log.ticket_id;

		it('emits the total and the person of a log', () => {
			expect(rows(view, log)).toEqual([
				{ key: [T, 'all'], value: null },
				{ key: [T, 'person', 'evacuee', 'evacuee:1'], value: null }
			]);
		});

		it('emits a row per flag', () => {
			expect(keys(view, { ...log, is_override: true, is_expired_warning: true })).toEqual([
				[T, 'all'],
				[T, 'override'],
				[T, 'expired'],
				[T, 'person', 'evacuee', 'evacuee:1']
			]);
		});

		it('counts a voided log as voided, not as a person', () => {
			expect(keys(view, { ...log, status: 'voided' })).toEqual([
				[T, 'all'],
				[T, 'voided']
			]);
		});

		it('uses the log itself for a recipient without an id', () => {
			expect(keys(view, { ...log, recipient_type: 'outside', recipient_id: null })).toContainEqual([
				T,
				'person',
				'outside',
				log._id
			]);
		});

		it('ignores a log without a ticket and other types, and emits nothing personal', () => {
			expect(rows(view, { ...log, ticket_id: null })).toEqual([]);
			expect(rows(view, { ...log, type: 'stock_ledger' })).toEqual([]);
			expectNothingPersonal(view, log);
		});
	});

	describe.each([
		['distribution_log_by_ticket_item', (units: number) => units],
		['distribution_log_by_item_recipient', (units: number) => [units, 1]]
	] as const)('quantities of %s', (view, value) => {
		it.each([
			['2', 20_000],
			['0.1', 1_000],
			['12.3456', 123_456],
			['0.0001', 1],
			['007.50', 75_000],
			[1.5, 15_000],
			['1.23456', 0],
			['-1', 0],
			['abc', 0],
			[undefined, 0]
		])('reads qty %s as %i units and still emits the row', (qty, units) => {
			expect(rows(view, { ...log, qty }).map((r) => r.value)).toEqual([value(units)]);
		});

		it('skips a voided log, a log without an item and other types', () => {
			expect(rows(view, { ...log, status: 'voided' })).toEqual([]);
			expect(rows(view, { ...log, item_id: '' })).toEqual([]);
			expect(rows(view, { ...log, item_id: null })).toEqual([]);
			expect(rows(view, { ...log, type: 'other' })).toEqual([]);
		});

		it('emits nothing personal', () => expectNothingPersonal(view, log));
	});

	it('distribution_log_by_ticket_item is keyed by ticket and item, without the recipient', () => {
		expect(keys('distribution_log_by_ticket_item', log)).toEqual([[log.ticket_id, log.item_id]]);
		expect(rows('distribution_log_by_ticket_item', { ...log, ticket_id: null })).toEqual([]);
	});

	it('distribution_log_by_item_recipient keys a missing recipient as null', () => {
		const view = 'distribution_log_by_item_recipient';
		expect(keys(view, log)).toEqual([[log.item_id, 'evacuee:1']]);
		expect(keys(view, { ...log, recipient_id: '' })).toEqual([[log.item_id, null]]);
		expect(keys(view, { ...log, recipient_id: undefined })).toEqual([[log.item_id, null]]);
		expect(keys(view, { ...log, ticket_id: null })).toEqual([[log.item_id, 'evacuee:1']]);
	});

	describe('stock_ledger_movements', () => {
		const view = 'stock_ledger_movements';
		const entry = {
			_id: 'stock_ledger:1',
			type: 'stock_ledger',
			item_id: 'item_master:rice',
			qty: '5',
			reason: 'receive',
			occurred_at: '2026-12-01T03:00:00.000Z'
		};
		const D = '2026-12-01';

		it('groups every reason and adjust reason the way the page does', () => {
			const lookup = { itemName: () => '', unitLabel: () => '' };
			const entries = [
				...Object.keys(LEDGER_GROUP_BY_REASON).map((reason) => ({ ...entry, reason })),
				...[...adjustReasonSchema.options, undefined, 'gone'].flatMap((adjust_reason) =>
					['5', '-5'].flatMap((qty) =>
						[true, false].map((self_purchased) => ({
							...entry,
							reason: 'adjust',
							adjust_reason,
							qty,
							lot: { self_purchased }
						}))
					)
				)
			];
			for (const e of entries) {
				const group = toLedgerRow(e as unknown as StockLedger, lookup as never).group;
				expect(keys(view, e)[0]).toEqual([group, '', D]);
			}
		});

		it('emits a reason row for every adjust reason, and "other" for an unknown one', () => {
			for (const adjust_reason of adjustReasonSchema.options) {
				expect(keys(view, { ...entry, reason: 'adjust', adjust_reason })).toContainEqual([
					'adjust',
					`reason:${adjust_reason}`,
					D
				]);
			}
			for (const adjust_reason of [undefined, 'gone']) {
				expect(keys(view, { ...entry, reason: 'adjust', adjust_reason })).toContainEqual([
					'adjust',
					'reason:other',
					D
				]);
			}
		});

		it('emits the hint rows of each card', () => {
			expect(keys(view, { ...entry, reason: 'requisition', qty: '-5' })).toEqual([
				['out', '', D],
				['out', 'requisition', D]
			]);
			expect(keys(view, { ...entry, reason: 'transfer_out', qty: '-5' })).toEqual([
				['transfer', '', D],
				['transfer', 'transfer_out', D]
			]);
			expect(keys(view, { ...entry, reason: 'donation', ref_id: 'donation:1' })).toEqual([
				['in', '', D],
				['in', 'donation_source', D, 'donation:1']
			]);
			expect(
				keys(view, { ...entry, reason: 'adjust', adjust_reason: 'expired', qty: '-5' })
			).toEqual([
				['adjust', '', D],
				['adjust', 'written_off', D],
				['adjust', 'reason:expired', D]
			]);
			expect(
				keys(view, {
					...entry,
					reason: 'adjust',
					adjust_reason: 'found',
					lot: { self_purchased: true }
				})
			).toEqual([
				['self_purchased', '', D],
				['self_purchased', 'item', entry.item_id]
			]);
		});

		it('cuts the day at midnight in Bangkok', () => {
			const at = (occurred_at: string) => keys(view, { ...entry, occurred_at })[0]?.[2];
			expect(at('2026-11-30T16:59:59.999Z')).toBe('2026-11-30');
			expect(at('2026-11-30T17:00:00.000Z')).toBe('2026-12-01');
		});

		it('ignores a bad date, an unknown reason and other types, and emits nothing personal', () => {
			expect(rows(view, { ...entry, occurred_at: 'soon' })).toEqual([]);
			expect(rows(view, { ...entry, occurred_at: null })).toEqual([]);
			expect(rows(view, { ...entry, reason: 'toString' })).toEqual([]);
			expect(rows(view, { ...entry, type: 'donation' })).toEqual([]);
			expectNothingPersonal(view, entry);
		});
	});

	describe('volunteer_people', () => {
		const view = 'volunteer_people';
		const ID = 'volunteer:1';
		const ready = {
			_id: ID,
			type: 'volunteer',
			status: 'active',
			identity_verified: true,
			skills: [] as string[]
		};

		it.each([
			['ready', {}, 1, 'ready', 0],
			['identity open', { identity_verified: false }, 0, 'pending', 0],
			['closed and ready', { status: 'inactive' }, 2, 'ready', 1],
			['closed and open', { status: 'inactive', identity_verified: false }, 2, 'pending', 1]
		])('ranks a profile that is %s', (_name, patch, rank, group, closed) => {
			const emitted = keys(view, { ...ready, ...patch });
			expect(emitted).toContainEqual(['all', rank, ID]);
			expect(emitted).toContainEqual([group, closed, ID]);
		});

		it('takes the review record over the old flag', () => {
			const record = { status: 'rejected' };
			expect(keys(view, { ...ready, identity_verification: record })).toEqual([
				['all', 0, ID],
				['pending', 0, ID],
				['pending:identity', 0, ID]
			]);
		});

		it('waits for a pending skill only while the volunteer still lists it', () => {
			const cases: [string[], Record<string, { status: string }>][] = [
				[['medical'], { medical: { status: 'pending' } }],
				[[' Medical '], { medical: { status: 'pending' } }],
				[['medical'], { medical: { status: 'verified' } }],
				[['medical'], { medical: { status: 'rejected' } }],
				[['cooking'], { medical: { status: 'pending' } }]
			];
			for (const [skills, skill_verifications] of cases) {
				const doc = { ...ready, skills, skill_verifications };
				const waits = keys(view, doc).some(([group]) => group === 'pending:skill');
				// The same answer as the card's badge for a skill the catalog controls.
				expect(waits).toBe(hasPendingControlledSkill(doc as never, skills, ['medical']));
				expect(keys(view, doc)).toContainEqual([waits ? 'pending' : 'ready', 0, ID]);
			}
		});

		it('ignores other types and emits nothing personal', () => {
			expect(rows(view, { ...ready, type: 'evacuee' })).toEqual([]);
			expectNothingPersonal(view, ready);
			expect(rows(view, ready).every((r) => r.value === null)).toBe(true);
		});
	});
});
