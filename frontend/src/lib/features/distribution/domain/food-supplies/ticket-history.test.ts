import { describe, expect, it } from 'vitest';
import { DISTRIBUTION_LOG_TICKET_MANGO_INDEX } from '$lib/server/shelter-access-design';
import { distributionHistoryRowSchema } from './distribution-log';
import {
	buildTicketHistoryFindBody,
	historySearchText,
	readTicketCounts,
	readTicketItemTotals,
	TICKET_HISTORY_FIELDS,
	TICKET_HISTORY_INDEX,
	type HistoryFilter,
	type TicketHistorySearch
} from './ticket-history';

const T = 'requisition_ticket:01J00000000000000000000000';
const conditions = (filter: HistoryFilter, search: TicketHistorySearch | null = null) =>
	buildTicketHistoryFindBody({ ticketId: T, filter, search }).selector.$and.slice(2);

describe('buildTicketHistoryFindBody (CR-281 part A)', () => {
	it('asks for 20 rows of the ticket, newest first, on the deployed index', () => {
		const body = buildTicketHistoryFindBody({ ticketId: T, filter: 'all', search: null });
		expect(body).toEqual({
			selector: { $and: [{ type: 'distribution_log' }, { ticket_id: T }] },
			sort: [{ type: 'desc' }, { ticket_id: 'desc' }, { distributed_at: 'desc' }],
			use_index: TICKET_HISTORY_INDEX,
			fields: TICKET_HISTORY_FIELDS,
			limit: 20
		});
		const { index, ddoc, name } = DISTRIBUTION_LOG_TICKET_MANGO_INDEX;
		expect(body.sort.flatMap((field) => Object.keys(field))).toEqual(index.fields);
		expect([ddoc, name]).toEqual([TICKET_HISTORY_INDEX, TICKET_HISTORY_INDEX]);
	});

	it('continues from a bookmark, never by skipping', () => {
		const query = { ticketId: T, filter: 'all', search: null } as const;
		expect(buildTicketHistoryFindBody(query, 'b20')).toMatchObject({ bookmark: 'b20' });
		expect(buildTicketHistoryFindBody(query, null)).not.toHaveProperty('bookmark');
		expect(buildTicketHistoryFindBody(query, 'b20')).not.toHaveProperty('skip');
	});

	it('never asks for health data, other people or who recorded it', () => {
		for (const field of [
			'allergen_conflicts',
			'household_id',
			'collected_by_recipient_id',
			'recipient_qr_override',
			'notes',
			'distributed_by',
			'voided_by',
			'returned_by',
			'meal_service_id',
			'recipe_id'
		]) {
			expect(TICKET_HISTORY_FIELDS).not.toContain(field);
		}
		expect(Object.keys(distributionHistoryRowSchema.shape)).toEqual([...TICKET_HISTORY_FIELDS]);
	});

	it.each([
		['all', []],
		['override', [{ is_override: true }]],
		['expired', [{ is_expired_warning: true }]],
		['voided', [{ status: 'voided' }]]
	] as const)('narrows to the %s chip', (filter, expected) => {
		expect(conditions(filter)).toEqual(expected);
	});

	it('searches the reason and the named recipients, inside the chosen chip', () => {
		expect(conditions('override', { text: 'มาลี', recipientIds: ['evacuee:a', 'user:b'] })).toEqual(
			[
				{ is_override: true },
				{
					$or: [
						{ override_reason: { $regex: '(?i)มาลี' } },
						{ recipient_id: { $in: ['evacuee:a', 'user:b'] } }
					]
				}
			]
		);
	});

	it.each(['evacuee:a', 'volunteer:a', 'user:a'])('matches the whole id %s', (text) => {
		expect(conditions('all', { text, recipientIds: [] })).toEqual([
			{ $or: [{ override_reason: { $regex: `(?i)${text}` } }, { recipient_id: text }] }
		]);
	});

	it('matches typed text as text, never as a pattern', () => {
		const text = '(a+)+$ .*[x]{2}|\\d^?/-';
		const [{ $or }] = conditions('all', { text, recipientIds: [] }) as [
			{ $or: [{ override_reason: { $regex: string } }] }
		];
		const pattern = $or[0].override_reason.$regex.replace('(?i)', '');
		expect(new RegExp(`^${pattern}$`).test(text)).toBe(true);
		expect(pattern).toBe('\\(a\\+\\)\\+\\$ \\.\\*\\[x\\]\\{2\\}\\|\\\\d\\^\\?\\/\\-');
	});
});

it('trims the search text and caps it at 100 characters', () => {
	expect(historySearchText('  มาลี ')).toBe('มาลี');
	expect(historySearchText('   ')).toBe('');
	expect(historySearchText('ก'.repeat(150))).toHaveLength(100);
});

describe('view answers', () => {
	it('reads the chips and the handouts; a kind without a row has none', () => {
		const rows = [
			{ key: [T, 'all'], value: 45 },
			{ key: [T, 'override'], value: 3 },
			{ key: [T, 'person'], value: 43 },
			{ key: [T, 'voided'], value: 2 }
		];
		expect(readTicketCounts(rows)).toEqual({
			chips: { all: 45, override: 3, expired: 0, voided: 2 },
			handouts: 43
		});
	});

	it('turns the summed units back into exact quantities', () => {
		expect(
			readTicketItemTotals([
				{ key: [T, 'item:rice'], value: 120000 },
				{ key: [T, 'item:oil'], value: 1000 + 2000 }
			])
		).toEqual({ 'item:rice': '12', 'item:oil': '0.3' });
	});
});
