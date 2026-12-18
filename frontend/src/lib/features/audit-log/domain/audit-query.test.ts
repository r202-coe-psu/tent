import { describe, expect, it } from 'vitest';
import type { AuditEventData } from './audit-event';
import {
	auditLogSearchParams,
	auditViewKeys,
	chooseAuditView,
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
		expect(parse({ actor: '', limit: '' })).toMatchObject({
			limit: 50,
			page: 1,
			actor: undefined
		});
	});

	it('rejects a limit above 200 and an unknown action', () => {
		expect(() => parse({ limit: '500' })).toThrow();
		expect(() => parse({ action: 'hack' })).toThrow();
		expect(() => parse({ page: '0' })).toThrow();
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

	it('rejects a range that ends before it starts', () => {
		expect(() => parse({ from: '2026-11-18', to: '2026-11-17' })).toThrow('วันที่');
		expect(parse({ from: '2026-11-18', to: '2026-11-18' }).page).toBe(1);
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

	it('reads one module from the module view, after a target or an actor', () => {
		expect(chooseAuditView(parse({ module: 'kitchen' }))).toEqual({
			view: 'audit_by_module',
			prefix: ['kitchen']
		});
		expect(chooseAuditView(parse({ module: 'kitchen', actor: 'sm' })).view).toBe('audit_by_actor');
	});

	it('falls back to the time view, also for an entity type alone', () => {
		expect(chooseAuditView(parse({ entity_type: 'user' }))).toEqual({
			view: 'audit_by_occurred_at',
			prefix: []
		});
	});
});

describe('module filter', () => {
	it('rejects a module that is not a department', () => {
		expect(() => parse({ module: 'billing' })).toThrow();
		expect(parse({ module: '' }).module).toBeUndefined();
	});

	it('matches the entry module', () => {
		expect(matchesAuditQuery(event({ module: 'kitchen' }), parse({ module: 'kitchen' }))).toBe(
			true
		);
		expect(matchesAuditQuery(event({ module: 'pr' }), parse({ module: 'kitchen' }))).toBe(false);
		expect(matchesAuditQuery(event(), parse({ module: 'kitchen' }))).toBe(false);
	});
});

describe('auditViewKeys', () => {
	const range = { view: 'audit_by_target' as const, prefix: ['shelter', 'SH001'] };

	it('bounds the prefix by the date range, newest first', () => {
		const query = parse({ from: '2026-11-01T00:00:00.000Z', to: '2026-11-30T00:00:00.000Z' });
		expect(auditViewKeys(range, query)).toEqual({
			startkey: ['shelter', 'SH001', '2026-11-30T00:00:00.000Z'],
			endkey: ['shelter', 'SH001', '2026-11-01T00:00:00.000Z']
		});
		expect(auditViewKeys(range, parse({}))).toEqual({
			startkey: ['shelter', 'SH001', {}],
			endkey: ['shelter', 'SH001']
		});
	});

	it('uses plain keys on the time view', () => {
		const time = { view: 'audit_by_occurred_at' as const, prefix: [] };
		expect(auditViewKeys(time, parse({}))).toEqual({ startkey: {}, endkey: '' });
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

describe('auditLogSearchParams', () => {
	it('writes only filled filters', () => {
		expect(
			auditLogSearchParams({ actor: 'sm', action: undefined, entity_type: '' }).toString()
		).toBe('actor=sm');
	});
});
