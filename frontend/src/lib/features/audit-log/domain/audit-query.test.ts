import { describe, expect, it } from 'vitest';
import type { AuditEventData } from './audit-event';
import {
	auditLogSearchParams,
	auditViewKeys,
	chooseAuditView,
	cursorWithinQuery,
	decodeAuditCursor,
	encodeAuditCursor,
	matchesAuditQuery,
	parseAuditLogQuery
} from './audit-query';

const parse = (q: Record<string, string>) => parseAuditLogQuery(new URLSearchParams(q));

const event = (over: Partial<AuditEventData> = {}): AuditEventData => ({
	_id: 'audit:01',
	occurred_at: '2026-11-17T03:00:00.000Z',
	actor: { name: 'sm', kind: 'user' },
	action: 'update',
	event: 'shelter.updated',
	entity: { type: 'shelter', id: 'SH001', label: 'A' },
	shelter_code: 'SH001',
	reason: null,
	source: 'bff',
	...over
});

describe('parseAuditLogQuery', () => {
	it('defaults the limit and drops empty values', () => {
		expect(parse({ actor: '', limit: '' })).toMatchObject({ limit: 50, actor: undefined });
	});

	it('rejects a limit above 200 and an unknown action', () => {
		expect(() => parse({ limit: '500' })).toThrow();
		expect(() => parse({ action: 'hack' })).toThrow();
	});

	it('widens a bare to-date to the end of that day so its events stay in range', () => {
		const query = parse({ from: '2026-11-17', to: '2026-11-18' });
		expect(query.from).toBe('2026-11-17T00:00:00.000Z');
		expect(query.to).toBe('2026-11-18T23:59:59.999Z');
		expect(matchesAuditQuery(event({ occurred_at: '2026-11-18T16:30:00.000Z' }), query)).toBe(true);
	});

	it('normalises an offset to UTC so the string compare is sound', () => {
		const query = parse({ to: '2026-11-18T23:59:59.999+07:00' });
		expect(query.to).toBe('2026-11-18T16:59:59.999Z');
		expect(matchesAuditQuery(event({ occurred_at: '2026-11-18T16:00:00.000Z' }), query)).toBe(true);
		expect(matchesAuditQuery(event({ occurred_at: '2026-11-18T17:00:00.000Z' }), query)).toBe(
			false
		);
	});

	it('rejects an invalid date', () => {
		expect(() => parse({ from: 'yesterday' })).toThrow();
	});
});

describe('chooseAuditView', () => {
	it('reads one target from the target view', () => {
		expect(chooseAuditView(parse({ entity_type: 'shelter', entity_id: 'SH001' }))).toEqual({
			view: 'audit_by_target',
			prefix: ['shelter', 'SH001']
		});
	});

	it('reads one actor from the actor view', () => {
		expect(chooseAuditView(parse({ actor: 'sm', entity_type: 'user' }))).toEqual({
			view: 'audit_by_actor',
			prefix: ['sm']
		});
	});

	it('falls back to the time view, also for an entity type alone', () => {
		expect(chooseAuditView(parse({ entity_type: 'user' }))).toEqual({
			view: 'audit_by_occurred_at',
			prefix: []
		});
	});
});

describe('auditViewKeys', () => {
	const range = { view: 'audit_by_target' as const, prefix: ['shelter', 'SH001'] };

	it('bounds the prefix by the date range, newest first', () => {
		const query = parse({ from: '2026-11-01T00:00:00.000Z', to: '2026-11-30T00:00:00.000Z' });
		expect(auditViewKeys(range, query, query.to)).toEqual({
			startkey: ['shelter', 'SH001', '2026-11-30T00:00:00.000Z'],
			endkey: ['shelter', 'SH001', '2026-11-01T00:00:00.000Z']
		});
		expect(auditViewKeys(range, parse({}), undefined)).toEqual({
			startkey: ['shelter', 'SH001', {}],
			endkey: ['shelter', 'SH001']
		});
	});

	it('uses plain keys on the time view', () => {
		const time = { view: 'audit_by_occurred_at' as const, prefix: [] };
		expect(auditViewKeys(time, parse({}), undefined)).toEqual({ startkey: {}, endkey: '' });
	});
});

describe('matchesAuditQuery', () => {
	it('filters on every given field', () => {
		expect(matchesAuditQuery(event(), parse({ action: 'update', actor: 'sm' }))).toBe(true);
		expect(matchesAuditQuery(event(), parse({ action: 'create' }))).toBe(false);
		expect(matchesAuditQuery(event(), parse({ actor: 'sa' }))).toBe(false);
		expect(matchesAuditQuery(event(), parse({ entity_type: 'user' }))).toBe(false);
		expect(matchesAuditQuery(event(), parse({ to: '2026-11-16T00:00:00.000Z' }))).toBe(false);
	});

	it('trusts the target view for a related target (medical under its evacuee)', () => {
		const medical = event({ entity: { type: 'medical', id: 'medical:1', label: null } });
		expect(matchesAuditQuery(medical, parse({ entity_type: 'evacuee', entity_id: 'e' }))).toBe(
			true
		);
	});
});

describe('cursor and search params', () => {
	const cursor = { at: '2026-11-17T03:00:00.000Z', db: 'shelter_sh001', id: 'audit:01' };

	it('round-trips the cursor and ignores garbage', () => {
		expect(decodeAuditCursor(encodeAuditCursor(cursor))).toEqual(cursor);
		expect(decodeAuditCursor('not json')).toBeNull();
		expect(decodeAuditCursor('null')).toBeNull();
		expect(decodeAuditCursor(JSON.stringify({ ...cursor, at: 42 }))).toBeNull();
		expect(decodeAuditCursor(undefined)).toBeNull();
	});

	it('rejects a cursor outside the requested date range', () => {
		const bounded = parse({ from: '2026-11-01', to: '2026-11-18' });
		expect(cursorWithinQuery(bounded, cursor)).toBe(true);
		expect(cursorWithinQuery(bounded, { ...cursor, at: '2026-12-25T00:00:00.000Z' })).toBe(false);
		expect(cursorWithinQuery(bounded, { ...cursor, at: '2026-10-25T00:00:00.000Z' })).toBe(false);
	});

	it('writes only filled filters', () => {
		expect(
			auditLogSearchParams({ actor: 'sm', action: undefined, entity_type: '' }).toString()
		).toBe('actor=sm');
	});
});
