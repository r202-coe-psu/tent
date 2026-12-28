import { lastGrantEndings } from './volunteer-access-grant';
import { shelterRefsStrict } from './public-schedule-action';

/**
 * Why a signed-in account holds no role (#1077, draft CR amending CR-221): the newest grant that
 * ended for it in any shelter, or `none` when no grant of it ever ended (never given one, or a
 * self-signup account). Only the account's own history is read; nothing names who ended it.
 *
 * Throws when the shelter registry cannot be read, so `/portal` offers a retry: with shelters
 * missing, access that ended in one of them would read as never given (A3-4).
 */
export type MyAccessNotice =
	| { kind: 'none' }
	| {
			kind: 'ended';
			shelter_code: string;
			shelter_name: string;
			role: string;
			reason: 'expired' | 'revoked' | 'verification_revoked';
			ended_at: string;
	  };

type Deps = {
	shelters: () => Promise<{ code: string; name: string }[]>;
	endings: typeof lastGrantEndings;
};

const defaultDeps: Deps = { shelters: shelterRefsStrict, endings: lastGrantEndings };

export async function readMyAccessNotice(
	name: string,
	deps: Deps = defaultDeps
): Promise<MyAccessNotice> {
	const shelters = await deps.shelters();
	// One shelter whose audits cannot be read must not hide an ending found in another.
	const found = await Promise.all(
		shelters.map(async (shelter) => {
			try {
				const ending = (await deps.endings(shelter.code, [name])).get(name);
				return ending ? { shelter, ending } : null;
			} catch (err) {
				console.error('[access-notice] grant audits not read', {
					shelter_code: shelter.code,
					error: err instanceof Error ? err.message : String(err)
				});
				return null;
			}
		})
	);
	let newest: NonNullable<(typeof found)[number]> | null = null;
	for (const hit of found) {
		if (hit && (!newest || hit.ending.at > newest.ending.at)) newest = hit;
	}
	if (!newest) return { kind: 'none' };
	return {
		kind: 'ended',
		shelter_code: newest.shelter.code,
		shelter_name: newest.shelter.name,
		role: newest.ending.role,
		reason: newest.ending.reason,
		ended_at: newest.ending.at
	};
}
