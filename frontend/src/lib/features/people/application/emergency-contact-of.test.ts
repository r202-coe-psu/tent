import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Evacuee } from '../domain/people';

const listByEmergencyContactPhone = vi.fn<(phone: string) => Promise<Evacuee[]>>();

vi.mock('@tanstack/svelte-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/svelte-query')>()),
	// The hook's options are what is under test, not svelte-query's reactivity.
	createQuery: (options: () => unknown) => options()
}));
vi.mock('$lib/db/shelter', () => ({
	getShelterCode: () => 'SH001',
	getShelterDb: () => 'shelter_sh001'
}));
vi.mock('../data/people.remote', () => ({
	peopleRepository: () => ({ listByEmergencyContactPhone })
}));

const { useEvacueesNamingAsEmergencyContact, peopleKeys } = await import('./queries');

type Options = {
	queryKey: readonly unknown[];
	queryFn: () => Promise<Evacuee[]>;
	select: (rows: Evacuee[]) => Evacuee[];
	enabled: boolean;
};

const me = { _id: 'evacuee:me', phone: '089-111-2233' };
const row = (id: string) => ({ _id: id }) as Evacuee;

describe('useEvacueesNamingAsEmergencyContact', () => {
	beforeEach(() => listByEmergencyContactPhone.mockReset());

	it('looks up evacuees by this evacuee phone under a key nested in the evacuees keys', async () => {
		listByEmergencyContactPhone.mockResolvedValue([row('evacuee:a')]);
		const options = useEvacueesNamingAsEmergencyContact(() => me) as unknown as Options;

		expect(options.queryKey).toEqual(peopleKeys.evacueesNamingAsEmergencyContact(me._id, me.phone));
		expect(options.queryKey.slice(0, peopleKeys.evacuees().length)).toEqual(peopleKeys.evacuees());
		expect(await options.queryFn()).toEqual([row('evacuee:a')]);
		expect(listByEmergencyContactPhone).toHaveBeenCalledWith('089-111-2233');
	});

	it('leaves the evacuee itself out of the result', () => {
		const options = useEvacueesNamingAsEmergencyContact(() => me) as unknown as Options;
		expect(options.select([row('evacuee:me'), row('evacuee:a')])).toEqual([row('evacuee:a')]);
	});

	it('does not run when the evacuee has no phone', () => {
		const options = useEvacueesNamingAsEmergencyContact(() => ({
			_id: 'evacuee:me',
			phone: null
		})) as unknown as Options;
		expect(options.enabled).toBe(false);
	});
});
