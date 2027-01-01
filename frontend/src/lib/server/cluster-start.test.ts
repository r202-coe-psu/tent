import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';

/** The cluster entry with `app` in the place of the SvelteKit server. */
function runCluster(app: string) {
	const dir = mkdtempSync(join(tmpdir(), 'cluster-'));
	onTestFinished(() => rmSync(dir, { recursive: true }));
	cpSync('server', join(dir, 'server'), { recursive: true });
	mkdirSync(join(dir, 'build'));
	writeFileSync(join(dir, 'build/index.js'), app);
	writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
	return spawnSync(process.execPath, ['server/cluster.mjs'], {
		cwd: dir,
		env: { ...process.env, WEB_CONCURRENCY: '2' },
		encoding: 'utf8',
		timeout: 10_000
	});
}

// With one CPU the entry runs without a cluster.
it.skipIf(availableParallelism() < 2)(
	'stops when no worker can start, instead of starting new ones forever',
	() => {
		const { status, stderr } = runCluster(`throw new Error('MODULE_ROUTES is wrong');`);

		expect(status).toBe(1);
		expect(stderr).toContain('MODULE_ROUTES is wrong');
		expect(stderr).not.toContain('restarting');
	},
	15_000
);

it.skipIf(availableParallelism() < 2)(
	'replaces a worker that stops after it has served',
	() => {
		const { status, stderr, stdout } = runCluster(`
			import cluster from 'node:cluster';
			import http from 'node:http';
			http.createServer().listen(0, '127.0.0.1', () => {
				if (cluster.worker.id <= 2) setTimeout(() => process.exit(3), 100);
				else if (cluster.worker.id === 4) setTimeout(() => process.kill(process.ppid, 'SIGTERM'), 100);
			});`);

		expect(stdout).toContain('starting 2 workers');
		expect(stderr.match(/restarting/g)).toHaveLength(2);
		expect(status).toBe(0);
	},
	15_000
);
