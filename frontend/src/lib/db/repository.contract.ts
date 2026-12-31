import { beforeAll, describe, expect, it } from 'vitest';
import {
	homeStaff,
	HOME,
	OTHER,
	otherManager,
	type ContractAccount
} from '$lib/testing/contract/accounts';
import { couchAdmin, storedDoc } from '$lib/testing/contract/couch';
import { signIn, signOut } from '$lib/testing/contract/session';
import { CouchAuthError, CouchDocumentPolicyError } from '$lib/utils/errors';
import { makeDoc } from './model';
import { createRemoteRepository } from './repository';
import { describeRepositoryContract } from './repository.contract-cases';

const manager = homeStaff.shelter_manager;

describe('signed in as the shelter manager', () => {
	beforeAll(() => signIn(manager));
	describeRepositoryContract('app endpoint', () => createRemoteRepository(HOME.db));
});

/** Behaviour that needs a server: who is writing, and how a refusal reaches the caller. */
describe('Repository on the app endpoint', () => {
	const repo = createRemoteRepository(HOME.db);
	const doc = (by: ContractAccount, type = 'daily_calc') =>
		makeDoc(type, 1, { text: 'hello' }, { shelterCode: HOME.code, createdBy: by.name });

	it('stores the signed-in account as updated_by on create, update, bulk and delete', async () => {
		await signIn(manager);
		const created = await repo.put(doc(manager));
		expect(await storedDoc(HOME.db, created._id)).toMatchObject({ updated_by: manager.name });

		await signIn(homeStaff.kitchen_staff);
		const [updated] = await repo.bulkDocs([{ ...created, text: 'edited' }]);
		expect(await storedDoc(HOME.db, created._id)).toMatchObject({
			text: 'edited',
			created_by: manager.name,
			updated_by: homeStaff.kitchen_staff.name
		});

		await signIn(manager);
		await repo.remove(updated);
		const { data } = await couchAdmin<{ results: { doc: Record<string, unknown> }[] }>(
			'POST',
			`/${HOME.db}/_changes?filter=_doc_ids&include_docs=true`,
			{ doc_ids: [created._id] }
		);
		expect(data.results[0].doc).toMatchObject({
			_deleted: true,
			updated_by: manager.name,
			updated_at: expect.any(String)
		});
	});

	it('stores exactly the document that was sent, plus updated_by', async () => {
		await signIn(manager);
		const sent = doc(manager);
		const saved = await repo.put(sent);
		expect(await storedDoc(HOME.db, sent._id)).toEqual({
			...sent,
			_rev: saved._rev,
			updated_by: manager.name
		});
	});

	it('reports a refused document with the reason and does not store it', async () => {
		await signIn(manager);
		const refused = doc(manager, 'not_a_type');
		await expect(repo.put(refused)).rejects.toMatchObject({
			name: 'CouchDocumentPolicyError',
			status: 403,
			reason: 'doc type not allowed yet: not_a_type',
			docId: refused._id,
			docType: 'not_a_type'
		} satisfies Partial<CouchDocumentPolicyError>);
		expect(await storedDoc(HOME.db, refused._id)).toBeNull();
	});

	it('stores the accepted documents of a bulk write even when another one is refused', async () => {
		await signIn(manager);
		const [good, bad] = [doc(manager), doc(manager, 'not_a_type')];
		await expect(repo.bulkDocs([good, bad])).rejects.toThrow('doc type not allowed yet');
		expect(await storedDoc(HOME.db, good._id)).not.toBeNull();
		expect(await storedDoc(HOME.db, bad._id)).toBeNull();
	});

	it('refuses an account of another shelter with 403, reading and writing', async () => {
		await signIn(otherManager);
		const forbidden = { name: 'CouchAuthError', status: 403 } satisfies Partial<CouchAuthError>;
		await expect(repo.get('daily_calc:any')).rejects.toMatchObject(forbidden);
		await expect(repo.find({ selector: { type: 'evacuee' } })).rejects.toMatchObject(forbidden);
		await expect(repo.put(doc(otherManager))).rejects.toMatchObject(forbidden);

		await signIn(manager);
		await expect(
			createRemoteRepository(OTHER.db).allByType('evacuee', (d): d is never => !!d)
		).rejects.toMatchObject(forbidden);
	});

	it('answers a request without a session with 401', async () => {
		await signOut();
		const unauthenticated = { name: 'CouchAuthError', status: 401 };
		await expect(repo.get('daily_calc:any')).rejects.toMatchObject(unauthenticated);
		await expect(repo.put(doc(manager))).rejects.toMatchObject(unauthenticated);
	});
});
