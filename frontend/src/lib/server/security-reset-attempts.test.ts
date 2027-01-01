import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as couchAdmin from './couch-admin';
import {
	clearResetAttempts,
	reserveResetAttempt,
	SECURITY_RESET_DB,
	SECURITY_RESET_LOCK_MS,
	SECURITY_RESET_MAX_ATTEMPTS,
	securityResetAttemptId
} from './security-reset-attempts';
import { FakeCouchServer } from './test-support/fake-couch-multi-db';

const USER = 'staff+one@example.com';
const LOCKED = { code: 'TOO_MANY_ATTEMPTS' };

describe('security reset attempts (#1801)', () => {
	let couch: FakeCouchServer;
	const counter = (name = USER) => couch.get(SECURITY_RESET_DB, securityResetAttemptId(name));
	const reserve = async (times: number, name = USER) => {
		for (let i = 0; i < times; i++) await reserveResetAttempt(name);
	};

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T00:00:00.000Z') });
		couch = new FakeCouchServer();
		couch.createDb(SECURITY_RESET_DB);
		vi.spyOn(couchAdmin, 'adminRaw').mockImplementation((path, method, body) =>
			couch.req(method, path, body)
		);
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('stores one doc per account and locks with the attempt that fills the quota', async () => {
		await reserve(SECURITY_RESET_MAX_ATTEMPTS - 1);
		expect(counter()).toMatchObject({ attempt_count: 4, locked_until: null });
		await reserve(1);
		expect(counter()).toMatchObject({
			type: 'security_reset_attempt',
			schema_v: 1,
			username: USER,
			attempt_count: 5,
			last_attempt_at: '2027-01-01T00:00:00.000Z',
			locked_until: '2027-01-01T00:15:00.000Z'
		});
		await expect(reserveResetAttempt(USER)).rejects.toMatchObject(LOCKED);
		expect(couch.docs(SECURITY_RESET_DB)).toHaveLength(1);
	});

	it('stays locked until the time is up, then starts from 1', async () => {
		await reserve(SECURITY_RESET_MAX_ATTEMPTS);
		vi.setSystemTime(Date.now() + SECURITY_RESET_LOCK_MS - 1);
		await expect(reserveResetAttempt(USER)).rejects.toMatchObject(LOCKED);
		vi.setSystemTime(Date.now() + 1);
		await reserve(1);
		expect(counter()).toMatchObject({ attempt_count: 1, locked_until: null });
	});

	it('does not extend the lock while it refuses', async () => {
		await reserve(SECURITY_RESET_MAX_ATTEMPTS);
		const before = counter();
		vi.setSystemTime(Date.now() + 60_000);
		await expect(reserveResetAttempt(USER)).rejects.toMatchObject(LOCKED);
		expect(counter()).toEqual(before);
	});

	it('forgets attempts older than the window', async () => {
		await reserve(SECURITY_RESET_MAX_ATTEMPTS - 1);
		vi.setSystemTime(Date.now() + SECURITY_RESET_LOCK_MS);
		await reserve(1);
		expect(counter()).toMatchObject({ attempt_count: 1, locked_until: null });
	});

	it('keeps accounts apart', async () => {
		await reserve(SECURITY_RESET_MAX_ATTEMPTS);
		await reserve(1, 'staff02');
		expect(counter('staff02')).toMatchObject({ attempt_count: 1 });
	});

	it('lets at most the quota through when requests arrive together', async () => {
		const results = await Promise.allSettled(
			Array.from({ length: 20 }, () => reserveResetAttempt(USER))
		);
		expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
		expect(counter()).toMatchObject({ attempt_count: 5 });
	});

	it('clears the counter, and can count again afterwards', async () => {
		await reserve(3);
		await clearResetAttempts(USER);
		expect(counter()).toBeUndefined();
		await clearResetAttempts(USER);
		await reserve(1);
		expect(counter()).toMatchObject({ attempt_count: 1 });
	});

	it('creates central_ops when it is missing, also under parallel requests', async () => {
		couch.dbs.clear();
		await Promise.all([reserveResetAttempt(USER), reserveResetAttempt(USER)]);
		expect(counter()).toMatchObject({ attempt_count: 2 });
	});

	it.each(['GET', 'PUT'])('refuses the attempt when CouchDB fails on %s', async (failing) => {
		couch.hook = ({ method }) =>
			method === failing ? { status: 500, data: { error: 'internal' } } : undefined;
		await expect(reserveResetAttempt(USER)).rejects.toMatchObject({
			code: 'DEPENDENCY_UNAVAILABLE',
			description: undefined
		});
	});

	it('gives up, refusing, when every write conflicts', async () => {
		couch.hook = ({ method }) =>
			method === 'PUT' ? { status: 409, data: { error: 'conflict' } } : undefined;
		await expect(reserveResetAttempt(USER)).rejects.toMatchObject(LOCKED);
	});

	it('never throws when clearing fails', async () => {
		await reserve(1);
		couch.hook = () => ({ status: 500, data: null });
		await expect(clearResetAttempts(USER)).resolves.toBeUndefined();
		vi.mocked(couchAdmin.adminRaw).mockRejectedValue(new Error('timeout'));
		await expect(clearResetAttempts(USER)).resolves.toBeUndefined();
	});
});
