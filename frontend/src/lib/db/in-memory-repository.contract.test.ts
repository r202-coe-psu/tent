import { createInMemoryRepository } from './in-memory-repository';
import { describeRepositoryContract } from './repository.contract-cases';

/**
 * The fake behind the `*.remote.test.ts` files, held to the same list as CouchDB
 * (`repository.contract.ts`). Listed here is what it gets wrong today: a feature test that passes
 * on the fake proves nothing about these.
 */
describeRepositoryContract('in-memory fake', createInMemoryRepository, [
	'refuses a stale _rev with ConflictError and keeps the winner',
	'lets exactly one of several writers of the same _rev through',
	'answers a repeated create with the stored document instead of overwriting it',
	'refuses to remove a stale revision',
	'lists one type in _id order',
	'returns at most `limit` documents, and 25 when no limit is given',
	'returns only the requested fields',
	'accepts a repeated bulk create without changing what is stored'
]);
