import type { Evacuee } from './people';

/** How this person's consent was given. `none` = no consent block on the doc (legacy / paper). */
export type ConsentGivenBy =
	| { kind: 'self' | 'backfill' | 'none' }
	| { kind: 'guardian' | 'household_member'; giver?: Evacuee };

export type ConsentGiverRelations = {
	/** Who gave the consent recorded on this person. */
	givenBy: ConsentGivenBy;
	/** Household members whose consent was given by this person (guardian / household member). */
	givesFor: Evacuee[];
};

/**
 * Both directions of the consent-giver link, resolved from the same-household member list
 * (no index on `consent.giver_evacuee_id`; the giver is always in the same household).
 */
export function consentGiverRelations(
	evacuee: Evacuee,
	householdMembers: readonly Evacuee[]
): ConsentGiverRelations {
	const consent = evacuee.consent;
	let givenBy: ConsentGivenBy;
	if (!consent) {
		givenBy = { kind: 'none' };
	} else if (consent.given_by === 'self' || consent.given_by === 'backfill') {
		givenBy = { kind: consent.given_by };
	} else {
		const giver = householdMembers.find((m) => m._id === consent.giver_evacuee_id);
		givenBy = giver ? { kind: consent.given_by, giver } : { kind: consent.given_by };
	}

	const givesFor = householdMembers.filter(
		(m) => m._id !== evacuee._id && m.consent?.giver_evacuee_id === evacuee._id
	);
	return { givenBy, givesFor };
}
