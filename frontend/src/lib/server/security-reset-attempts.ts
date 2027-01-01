/**
 * Per-account lockout of the security-question password reset (#1801, CR-105 Amendment A1).
 *
 * One `security_reset_attempt:<username>` doc per account in `central_ops`, so the count survives a
 * restart and is shared by every Node process without adding revisions to `_users` (which
 * replicates to `edge_users_<code>`). Keyed by account, never by IP: a whole shelter shares one
 * address (CR-188).
 */
import { adminRaw, ServiceError } from './couch-admin';

export const SECURITY_RESET_DB = 'central_ops';
export const SECURITY_RESET_MAX_ATTEMPTS = 5;
export const SECURITY_RESET_LOCK_MS = 15 * 60_000;

/** A lost CAS means another attempt was counted, so a loser sees the lock well before this. */
const MAX_WRITE_TRIES = 10;

export interface SecurityResetAttempt {
	_id: string;
	_rev?: string;
	type: 'security_reset_attempt';
	schema_v: 1;
	username: string;
	attempt_count: number;
	last_attempt_at: string;
	locked_until: string | null;
	created_at: string;
	updated_at: string;
}

export const securityResetAttemptId = (username: string) => `security_reset_attempt:${username}`;

const docPath = (username: string) =>
	`/${SECURITY_RESET_DB}/${encodeURIComponent(securityResetAttemptId(username))}`;

function tooManyAttempts(): ServiceError {
	return new ServiceError(
		'TOO_MANY_ATTEMPTS',
		'ตอบผิดเกินจำนวนที่กำหนด กรุณาลองใหม่ภายหลัง หรือติดต่อผู้จัดการศูนย์พักพิง'
	);
}

function storeUnavailable(action: string, status: number): ServiceError {
	// Logged, not sent as `description`: the page that shows this error is public.
	console.error(`[users] could not ${action} the security reset attempt counter (${status})`);
	return new ServiceError(
		'DEPENDENCY_UNAVAILABLE',
		'ไม่สามารถตั้งรหัสผ่านใหม่ได้ในขณะนี้ กรุณาลองใหม่ภายหลัง'
	);
}

async function readAttempt(username: string): Promise<SecurityResetAttempt | null> {
	const res = await adminRaw(docPath(username), 'GET');
	if (res.status === 404) return null;
	if (res.status >= 400) throw storeUnavailable('read', res.status);
	return res.data as SecurityResetAttempt;
}

function nextAttempt(
	username: string,
	current: SecurityResetAttempt | null,
	now: number
): SecurityResetAttempt {
	const iso = new Date(now).toISOString();
	// The caller already refused an active lock, so a `locked_until` still here has passed.
	const startOver =
		!current ||
		current.locked_until !== null ||
		now - Date.parse(current.last_attempt_at) >= SECURITY_RESET_LOCK_MS;
	const attempt_count = startOver ? 1 : current.attempt_count + 1;
	return {
		_id: securityResetAttemptId(username),
		...(current?._rev ? { _rev: current._rev } : {}),
		type: 'security_reset_attempt',
		schema_v: 1,
		username,
		attempt_count,
		last_attempt_at: iso,
		locked_until:
			attempt_count >= SECURITY_RESET_MAX_ATTEMPTS
				? new Date(now + SECURITY_RESET_LOCK_MS).toISOString()
				: null,
		created_at: current?.created_at ?? iso,
		updated_at: iso
	};
}

/**
 * Count one attempt BEFORE its answer is checked; throws `TOO_MANY_ATTEMPTS` while the account is
 * locked. Counting first is what stops parallel requests from checking more answers than the
 * quota. Any failure to record the attempt refuses it.
 */
export async function reserveResetAttempt(username: string): Promise<void> {
	for (let tries = 0; tries < MAX_WRITE_TRIES; tries++) {
		const now = Date.now();
		const current = await readAttempt(username);
		if (current?.locked_until && Date.parse(current.locked_until) > now) throw tooManyAttempts();

		const res = await adminRaw(docPath(username), 'PUT', nextAttempt(username, current, now));
		if (res.status < 300) return;
		if (res.status === 409) continue;
		if (res.status !== 404) throw storeUnavailable('write', res.status);

		// 404 on a PUT: `central_ops` itself is missing. 412 = another request just created it.
		const db = await adminRaw(`/${SECURITY_RESET_DB}`, 'PUT');
		if (db.status >= 300 && db.status !== 412) throw storeUnavailable('create', db.status);
	}
	throw tooManyAttempts();
}

/**
 * Forget the account's attempts after a right answer. Best effort: a counter left behind expires on
 * its own, so a failure here must not stop the reset.
 */
export async function clearResetAttempts(username: string): Promise<void> {
	try {
		const current = await readAttempt(username);
		if (!current?._rev) return;
		const rev = encodeURIComponent(current._rev);
		const res = await adminRaw(`${docPath(username)}?rev=${rev}`, 'DELETE');
		if (res.status >= 400 && res.status !== 404) throw storeUnavailable('clear', res.status);
	} catch (e) {
		if (!(e instanceof ServiceError)) {
			console.error('[users] could not clear the security reset attempt counter', e);
		}
	}
}
