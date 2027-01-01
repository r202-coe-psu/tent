/**
 * Production entry for adapter-node behind node:cluster.
 *
 * - WEB_CONCURRENCY (default 3) selects worker count, clamped to available CPUs.
 * - When the resolved count is 1, skips cluster and loads the SvelteKit server directly.
 * - Workers share the TCP listen port (do not set SOCKET_PATH with this entrypoint).
 *
 * Scale map (where to turn the dial):
 * 1. Frontend Node — this file / WEB_CONCURRENCY (BFF + SPA in one container)
 * 2. FastAPI — public/external API (uvicorn workers separately)
 * 3. Docker replicas + nginx upstream — when one host / one container is not enough
 * 4. CouchDB / Mongo — data plane; more Node workers will not help a DB bottleneck
 */
import cluster from 'node:cluster';
import { availableParallelism } from 'node:os';
import process from 'node:process';
import { resolveWorkerCount } from './resolve-worker-count.mjs';
import { STAFF_PIN_TURN_TOPIC, StaffPinTurns } from './staff-pin-turns.mjs';

const cpus = availableParallelism();
const raw = process.env.WEB_CONCURRENCY;
const workers = resolveWorkerCount(raw, cpus);

async function startServer() {
	await import('../build/index.js');
}

if (workers === 1) {
	if (raw !== undefined && String(raw).trim() !== '' && String(raw).trim() !== '1') {
		console.info(
			`[cluster] WEB_CONCURRENCY=${raw} clamped to 1 worker (cpus=${cpus}); running without cluster`
		);
	}
	await startServer();
} else if (cluster.isPrimary) {
	let shuttingDown = false;
	const activeSessions = new Map();
	// Kiosk staff-PIN turns live here so a device gets one check at a time across all workers.
	const staffPinTurns = new StaffPinTurns();
	const grantStaffPinTurn = (device, turn) => {
		const w = cluster.workers?.[turn.owner];
		if (w?.isConnected()) {
			w.send({ topic: STAFF_PIN_TURN_TOPIC, action: 'granted', device, req: turn.req });
		}
	};

	console.info(
		`[cluster] primary ${process.pid}: starting ${workers} workers` +
			` (WEB_CONCURRENCY=${raw ?? 'default'}, cpus=${cpus})`
	);

	for (let i = 0; i < workers; i++) {
		cluster.fork();
	}

	// Relay ThaiD scan sessions across workers so SSE and polling work on any worker
	cluster.on('message', (worker, message) => {
		if (
			message?.topic === STAFF_PIN_TURN_TOPIC &&
			typeof message.device === 'string' &&
			typeof message.req === 'string'
		) {
			const turn = { owner: worker.id, req: message.req };
			if (message.action === 'acquire') {
				const state = staffPinTurns.acquire(message.device, turn);
				if (state === 'granted') grantStaffPinTurn(message.device, turn);
				else if (state === 'busy' && worker.isConnected()) {
					worker.send({
						topic: STAFF_PIN_TURN_TOPIC,
						action: 'busy',
						device: message.device,
						req: message.req
					});
				}
			} else if (message.action === 'release') {
				const next = staffPinTurns.release(message.device, turn, message.outcome);
				if (next) grantStaffPinTurn(message.device, next);
			}
			return;
		}
		if (message && message.topic === 'thaid-scan-session') {
			const now = Date.now();
			if (message.action === 'create' && message.session) {
				activeSessions.set(message.session.id, message.session);
			} else if (message.action === 'complete' && message.id && message.citizen) {
				const s = activeSessions.get(message.id);
				if (s && s.kind === 'kiosk_check_in' && s.status === 'pending') {
					s.status = 'completed';
					s.citizen = message.citizen;
					if (message.expiresAt) s.expiresAt = message.expiresAt;
				}
			} else if (message.action === 'complete' && message.id && message.profile) {
				const s = activeSessions.get(message.id);
				if (s && (s.kind ?? 'member_scan') === 'member_scan' && s.status === 'pending') {
					s.status = 'completed';
					s.profile = message.profile;
				}
			} else if (message.action === 'cancel' && message.id) {
				const s = activeSessions.get(message.id);
				if (
					s &&
					s.kind === 'kiosk_check_in' &&
					(s.status === 'pending' || s.status === 'completed')
				) {
					s.status = 'cancelled';
				}
			} else if (message.action === 'consume' && message.id) {
				const s = activeSessions.get(message.id);
				if (s && s.kind === 'kiosk_check_in' && s.status === 'completed') s.status = 'consumed';
			} else if (message.action === 'release' && message.id) {
				const s = activeSessions.get(message.id);
				if (s && s.kind === 'kiosk_check_in' && s.status === 'consumed') s.status = 'completed';
			} else if (message.action === 'expire' && message.id) {
				activeSessions.delete(message.id);
			} else if (message.action === 'init') {
				for (const [id, s] of activeSessions.entries()) {
					if (s.expiresAt <= now) activeSessions.delete(id);
				}
				if (worker.isConnected()) {
					worker.send({
						topic: 'thaid-scan-session',
						action: 'init_sync',
						sessions: Array.from(activeSessions.values())
					});
				}
				return;
			}

			for (const id in cluster.workers) {
				const w = cluster.workers[id];
				if (w && w !== worker && w.isConnected()) {
					w.send(message);
				}
			}
		}
	});

	// A worker that stops before any of them could serve has a wrong setting (MODULE_ROUTES, the port):
	// another one would stop too, so exit and let the log and the container's restart show it.
	let hasServed = false;
	cluster.on('listening', () => (hasServed = true));

	cluster.on('exit', (worker, code, signal) => {
		for (const { device, turn } of staffPinTurns.dropOwner(worker.id)) {
			grantStaffPinTurn(device, turn);
		}
		if (shuttingDown) return;
		if (!hasServed) {
			console.error(`[cluster] worker ${worker.process.pid} could not start (${signal || code})`);
			process.exit(1);
		}
		console.warn(`[cluster] worker ${worker.process.pid} exited (${signal || code}); restarting`);
		cluster.fork();
	});

	const shutdown = (signal) => {
		if (shuttingDown) return;
		shuttingDown = true;
		console.info(`[cluster] primary received ${signal}; stopping workers`);

		const live = Object.values(cluster.workers ?? {}).filter(Boolean);
		if (live.length === 0) {
			process.exit(0);
			return;
		}

		let exited = 0;
		const done = () => {
			exited += 1;
			if (exited >= live.length) process.exit(0);
		};
		cluster.on('exit', done);

		for (const w of live) {
			w.process.kill(signal);
		}

		// adapter-node SHUTDOWN_TIMEOUT defaults to 30s — give a little headroom
		setTimeout(() => {
			console.error('[cluster] shutdown timed out; forcing exit');
			process.exit(1);
		}, 35_000).unref();
	};

	process.on('SIGTERM', () => shutdown('SIGTERM'));
	process.on('SIGINT', () => shutdown('SIGINT'));
} else {
	await startServer();
}
