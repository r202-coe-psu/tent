import { describe, expect, it } from 'vitest';
import type { Evacuee } from './people';
import { consentGiverRelations } from './consent-giver-relations';

type ConsentOver =
	| { given_by: 'self' | 'backfill'; giver_evacuee_id: null }
	| { given_by: 'guardian' | 'household_member'; giver_evacuee_id: string };

function person(id: string, consent?: ConsentOver): Evacuee {
	return {
		_id: id,
		type: 'evacuee',
		first_name: id,
		last_name: 'X',
		...(consent
			? {
					consent: {
						ref: 'CS-ABCDEFGH',
						given_at: '2026-12-01T10:00:00+07:00',
						notice_version: 'v1',
						channel: consent.given_by === 'backfill' ? 'backfill' : 'staff',
						recorded_verbally_by: null,
						mode: 'basic',
						health: false,
						...consent
					}
				}
			: {})
	} as unknown as Evacuee;
}

describe('consentGiverRelations', () => {
	it('reports self when the person consented for themselves', () => {
		const me = person('evacuee:me', { given_by: 'self', giver_evacuee_id: null });
		expect(consentGiverRelations(me, [me])).toEqual({
			givenBy: { kind: 'self' },
			givesFor: []
		});
	});

	it('reports backfill when the consent was imported', () => {
		const me = person('evacuee:me', { given_by: 'backfill', giver_evacuee_id: null });
		expect(consentGiverRelations(me, [me]).givenBy).toEqual({ kind: 'backfill' });
	});

	it('resolves the guardian from the household members', () => {
		const mom = person('evacuee:mom', { given_by: 'self', giver_evacuee_id: null });
		const kid = person('evacuee:kid', { given_by: 'guardian', giver_evacuee_id: 'evacuee:mom' });
		expect(consentGiverRelations(kid, [mom, kid]).givenBy).toEqual({
			kind: 'guardian',
			giver: mom
		});
	});

	it('keeps the kind without a giver when the household member is not loaded', () => {
		const kid = person('evacuee:kid', {
			given_by: 'household_member',
			giver_evacuee_id: 'evacuee:gone'
		});
		expect(consentGiverRelations(kid, [kid]).givenBy).toEqual({ kind: 'household_member' });
	});

	it('lists the household members this person consented for, with how they are related', () => {
		const mom = person('evacuee:mom', { given_by: 'self', giver_evacuee_id: null });
		const kid = person('evacuee:kid', { given_by: 'guardian', giver_evacuee_id: 'evacuee:mom' });
		const aunt = person('evacuee:aunt', {
			given_by: 'household_member',
			giver_evacuee_id: 'evacuee:mom'
		});
		const other = person('evacuee:other', { given_by: 'guardian', giver_evacuee_id: 'evacuee:x' });
		const result = consentGiverRelations(mom, [mom, kid, aunt, other]);
		expect(result.givesFor).toEqual([kid, aunt]);
	});

	it('treats a person without a consent block as having no recorded giver', () => {
		const me = person('evacuee:me');
		expect(consentGiverRelations(me, [me])).toEqual({ givenBy: { kind: 'none' }, givesFor: [] });
	});
});
