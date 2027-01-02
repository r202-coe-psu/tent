import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { COUCH_URL } from '$lib/db/couch';
import { putDocStrict } from '$lib/db/couch-db';
import { createRemoteRepository } from '$lib/db/repository';
import { OTHER, RULES, RULES_ACCOUNTS } from '$lib/testing/contract/accounts';
import { couchAdmin } from '$lib/testing/contract/couch';
import { CONTRACT_API_URL, signIn, signOut } from '$lib/testing/contract/session';
import { CouchAuthError, CouchDocumentPolicyError } from '$lib/utils/errors';
import { ACCESS_CASES, NOT_COVERED, type AccessCase } from './access.contract-cases';
import { buildValidateDocUpdate } from './shelter-access-design';

/**
 * Who may do what, as the database decides it today: every account tries every write in
 * {@link ACCESS_CASES} and every database. The answers are kept in `access.contract.json`, so a
 * new path that lets one more account in, or keeps one out, shows up as a diff of that file.
 *
 * After an intended change: `UPDATE_ACCESS=1 pnpm test:contract src/lib/server`, then review the diff.
 * Only without `CONTRACT_APP_URL`: the file records CouchDB itself, not a service in front of it.
 */
const FILE = new URL('./access.contract.json', import.meta.url);
const UPDATE = process.env.UPDATE_ACCESS === '1';
if (UPDATE && process.env.CONTRACT_APP_URL) {
	throw new Error('UPDATE_ACCESS=1 records CouchDB itself: unset CONTRACT_APP_URL');
}
const ANONYMOUS = 'anonymous';
const ULID = /[0-9A-HJKMNP-TV-Z]{26}/g;

/** Answer (`ok` or the reason given for refusing) → the accounts that got it, space-separated. */
type Answers = Record<string, string>;
type Operation = 'create' | 'update' | 'delete';
type Recorded = { read: Record<string, Answers>; write: Record<string, Record<string, Answers>> };

const recorded = JSON.parse(readFileSync(FILE, 'utf8')) as Recorded;
const actual: Recorded = { read: {}, write: {} };
const expected = UPDATE ? actual : throughGateway(recorded);

/**
 * `/api/couch` (the FastAPI gateway) does not open `audit_log`: the browser never reads it, so the
 * one account CouchDB lets in is refused before CouchDB is asked. Nothing else may differ.
 */
function throughGateway(direct: Recorded): Recorded {
	if (!new URL(COUCH_URL).pathname.startsWith('/api/couch')) return direct;
	const { ok, 403: refused, ...rest } = direct.read.audit_log;
	if (ok !== 'system_admin') throw new Error('audit_log is no longer read by system_admin only');
	return {
		...direct,
		read: { ...direct.read, audit_log: { ...rest, 403: `${ok} ${refused}` } }
	};
}

const DATABASES = [
	RULES.db,
	OTHER.db,
	'registry',
	'catalog',
	'central_ops',
	'audit_log',
	'scanner_secrets',
	'thailand_locations'
];
const OPERATIONS: readonly Operation[] = ['create', 'update', 'delete'];

async function answer(attempt: () => Promise<unknown>): Promise<string> {
	try {
		await attempt();
		return 'ok';
	} catch (err) {
		if (err instanceof CouchDocumentPolicyError) return String(err.reason).replace(ULID, '{id}');
		if (err instanceof CouchAuthError) return String(err.status);
		throw err;
	}
}

function note(answers: Answers, given: string, account: string): void {
	answers[given] = given in answers ? `${answers[given]} ${account}` : account;
}

/** The document an account finds when it edits or deletes: written by the admin, by someone else. */
const targets = new Map<string, Record<string, unknown> & { _id: string }>();
const key = (name: string, op: Operation, account: string) => `${name}|${op}|${account}`;

async function arrangeTargets(): Promise<void> {
	const byDb = new Map<string, { key: string; doc: Record<string, unknown> & { _id: string } }[]>();
	for (const { name, db = RULES.db, doc, existing } of ACCESS_CASES) {
		for (const { name: account } of RULES_ACCOUNTS) {
			for (const op of ['update', 'delete'] as const) {
				const row = { key: key(name, op, account), doc: { ...doc('someone_else'), ...existing } };
				byDb.set(db, [...(byDb.get(db) ?? []), row]);
			}
		}
	}
	for (const [db, rows] of byDb) {
		const { data } = await couchAdmin<{ rev?: string; reason?: string }[]>(
			'POST',
			`/${db}/_bulk_docs`,
			{ docs: rows.map((row) => row.doc) }
		);
		data.forEach(({ rev, reason }, i) => {
			if (!rev) throw new Error(`Cannot arrange ${rows[i].key}: ${reason}`);
			targets.set(rows[i].key, { ...rows[i].doc, _rev: rev });
		});
	}
}

async function attemptWrite(
	{ name, db = RULES.db, doc, change = {} }: AccessCase,
	op: Operation,
	account: string
): Promise<string> {
	if (op === 'create') return answer(() => putDocStrict(db, doc(account)));
	const target = targets.get(key(name, op, account))!;
	if (op === 'delete') return answer(() => createRemoteRepository(db).remove(target));
	const changed = typeof change === 'function' ? change(account) : change;
	return answer(() =>
		putDocStrict(db, { ...target, updated_at: new Date().toISOString(), ...changed })
	);
}

beforeAll(async () => {
	await arrangeTargets();
	for (const db of DATABASES) actual.read[db] = {};
	for (const { name } of ACCESS_CASES) actual.write[name] = { create: {}, update: {}, delete: {} };

	for (const account of [...RULES_ACCOUNTS, null]) {
		await (account ? signIn(account) : signOut());
		const who = account?.name ?? ANONYMOUS;
		const reads = await Promise.all(
			DATABASES.map((db) => answer(() => createRemoteRepository(db).get('nothing:here')))
		);
		reads.forEach((given, i) => note(actual.read[DATABASES[i]], given, who));
		if (!account) break;

		for (const op of OPERATIONS) {
			const given = await Promise.all(ACCESS_CASES.map((c) => attemptWrite(c, op, who)));
			given.forEach((g, i) => note(actual.write[ACCESS_CASES[i].name][op], g, who));
		}
	}
	if (UPDATE) writeFileSync(FILE, `${JSON.stringify(actual, null, '\t')}\n`);
});

describe('who can read a database', () => {
	it.each(DATABASES)('%s', (db) => {
		expect(actual.read[db]).toEqual(expected.read[db]);
	});
});

/** A service that has `incidents` in FastAPI writes them there only (FR-25, `incident.contract.ts`). */
const MOVED = CONTRACT_API_URL ? ['shelter_incident'] : [];

describe('who can create, change and delete', () => {
	it.each(ACCESS_CASES.map((c) => c.name))('%s', (name) => {
		if (!MOVED.includes(name)) return expect(actual.write[name]).toEqual(expected.write[name]);
		for (const answers of Object.values(actual.write[name])) {
			expect(Object.keys(answers)).toEqual(['403']);
		}
	});
});

describe('what this file proves', () => {
	it('has a case for every document type a shelter database accepts, but those named', () => {
		const list = /var allowed = \[([^\]]+)\]/.exec(buildValidateDocUpdate(RULES.code))![1];
		const types = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
		const covered = new Set(ACCESS_CASES.filter((c) => !c.db).map((c) => c.doc('x').type));
		expect(types.filter((type) => !covered.has(type))).toEqual(NOT_COVERED);
	});

	it('gets a yes from somebody for every create, except where nobody may', () => {
		const refusedToAll = ACCESS_CASES.filter((c) => !actual.write[c.name].create.ok);
		expect(refusedToAll.map((c) => c.name)).toEqual(
			ACCESS_CASES.filter((c) => c.nobodyCreates || MOVED.includes(c.name)).map((c) => c.name)
		);
	});
});
