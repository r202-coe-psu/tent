import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSession } from '$lib/db/couch';
import { createRemoteRepository } from '$lib/db/repository';
import { ulid } from '$lib/db/ulid';
import { createUser } from '$lib/server/user-service';
import { CONTRACT_PASSWORD, HOME, type ContractAccount } from '$lib/testing/contract/accounts';
import { couchAdmin } from '$lib/testing/contract/couch';
import { signIn, signOut } from '$lib/testing/contract/session';
import { authStore } from './auth.svelte';

/**
 * What signing in means today. Where accounts will live is still open; whatever is chosen, a
 * session already open must lose what is taken from its account, as it does here.
 */
async function newStaff(...roles: string[]): Promise<ContractAccount> {
	const name = `staff_${ulid().toLowerCase()}`;
	await createUser({ name, password: CONTRACT_PASSWORD, display_name: 'สมหญิง', roles });
	return { name, roles };
}

const accountPath = ({ name }: ContractAccount) => `/_users/org.couchdb.user:${name}`;
const readShelter = () => createRemoteRepository(HOME.db).get('evacuee:any');
const failureOf = (attempt: Promise<unknown>) =>
	attempt.then(
		() => null,
		(err: unknown) => err
	);

/** CouchDB keeps accounts in memory and notices a change a moment later. */
const refusedWith = (status: number) =>
	vi.waitFor(
		async () => {
			const refused = await failureOf(readShelter());
			expect(refused).toMatchObject({ status });
			return refused;
		},
		{ timeout: 5_000, interval: 50 }
	);

describe('session', () => {
	afterEach(signOut);

	it('gives the account its name and roles, and access to its shelter', async () => {
		const staff = await newStaff('shelter:SH001', 'SH001:kitchen_staff');
		await signIn(staff);
		expect(authStore.user).toMatchObject({ name: staff.name, roles: staff.roles });
		expect(await getSession()).toEqual({ name: staff.name, roles: staff.roles });
		expect(await readShelter()).toBeNull();
	});

	it('refuses a wrong password and an unknown account alike', async () => {
		const { name } = await newStaff('shelter:SH001');
		const wrong = await failureOf(authStore.login({ name, password: 'not-it' }));
		const unknown = await failureOf(authStore.login({ name: 'nobody', password: 'not-it' }));
		expect(wrong).toBeInstanceOf(Error);
		expect((unknown as Error).message).toBe((wrong as Error).message);
		expect(await getSession()).toBeNull();
	});

	it('ends with a sign-out', async () => {
		await signIn(await newStaff('shelter:SH001'));
		await signOut();
		expect(await getSession()).toBeNull();
		await expect(readShelter()).rejects.toMatchObject({ status: 401 });
	});

	it('follows a change of roles without a new sign-in', async () => {
		const staff = await newStaff('shelter:SH001', 'SH001:kitchen_staff');
		await signIn(staff);
		expect(await readShelter()).toBeNull();

		const { data: account } = await couchAdmin<object>('GET', accountPath(staff));
		const changed = { ...account, roles: ['shelter:SH002'] };
		expect(await couchAdmin('PUT', accountPath(staff), changed)).toMatchObject({ status: 201 });

		expect(await authStore.handleAuthFailure(await refusedWith(403))).toBe('permission-denied');
	});

	it('ends when the account is deleted', async () => {
		const staff = await newStaff('shelter:SH001');
		await signIn(staff);
		const { data: account } = await couchAdmin<{ _rev: string }>('GET', accountPath(staff));
		const target = `${accountPath(staff)}?rev=${account._rev}`;
		expect(await couchAdmin('DELETE', target)).toMatchObject({ status: 200 });

		expect(await authStore.handleAuthFailure(await refusedWith(401))).toBe('expired');
	});
});
