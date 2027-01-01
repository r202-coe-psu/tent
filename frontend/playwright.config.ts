/// <reference types="node" />
import { defineConfig, devices } from '@playwright/test';

const APP_BASE_URL = process.env.PLAYWRIGHT_TEST_BASE_URL ?? 'http://localhost:4173';
const APP_PORT = (() => {
	try {
		return new URL(APP_BASE_URL).port || '4173';
	} catch {
		return '4173';
	}
})();

/**
 * Server under test. Default: `vite preview`. `E2E_SERVER=node` starts what production runs instead,
 * the adapter-node build (`node build`): only that one gives a request its `event.platform.req`, so
 * faults in code that reads it stay hidden on the preview server. Both serve the same `vite build`.
 */
const E2E_SERVER = process.env.E2E_SERVER || 'preview';
if (!['preview', 'node'].includes(E2E_SERVER)) {
	throw new Error(`E2E_SERVER is '${E2E_SERVER}'; accepted values: preview, node`);
}
const SERVER_COMMAND =
	E2E_SERVER === 'node'
		? // `vite preview` reads .env by itself. As there, variables that are already set win.
			'node --env-file-if-exists=.env build'
		: `COUCHDB_ADMIN_URL=${process.env.COUCHDB_ADMIN_URL ?? 'http://admin:password@localhost:5984'} node_modules/.bin/vite preview --port ${APP_PORT} --strictPort`;

export default defineConfig({
	testDir: './e2e',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	// User management access-control tests call CouchDB directly (no parallelism
	// issues since each test uses unique usernames with a RUN_ID suffix).
	workers: 1,
	reporter: 'html',
	// §3 / §9.B — suites tagged @quarantine (e.g. SH001 live writers) stay out of default runs.
	grepInvert: /@quarantine/,
	use: {
		baseURL: APP_BASE_URL,
		trace: 'on-first-retry',
		video: process.env.PW_VIDEO ? 'on' : 'off',
		launchOptions: {
			args: ['--no-sandbox', '--disable-setuid-sandbox'],
			slowMo: process.env.PW_SLOWMO ? parseInt(process.env.PW_SLOWMO, 10) : 0
		}
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: [
		{
			command: 'node e2e/mock-api.js',
			url: 'http://localhost:9001/v1/health',
			reuseExistingServer: !process.env.CI,
			timeout: 15_000
		},
		{
			// Pass the admin URL so the SvelteKit BFF can reach CouchDB.
			// COUCHDB_ADMIN_URL can be overridden via CI env; defaults to local dev value.
			// Preview port follows PLAYWRIGHT_TEST_BASE_URL so parallel worktrees do not collide.
			// Call the vite binary directly, not `pnpm preview`/`pnpm exec`: pnpm runs the script in
			// its own process group, so Playwright's process-group kill at teardown misses it and the
			// run hangs forever after the last test, waiting on the orphan's stdout.
			command: SERVER_COMMAND,
			url: APP_BASE_URL,
			reuseExistingServer: !process.env.CI,
			timeout: 60_000,
			env: {
				COUCHDB_ADMIN_URL: process.env.COUCHDB_ADMIN_URL ?? 'http://admin:password@localhost:5984',
				// Staff login goes through FastAPI staff (backend/scripts/run-dev-staff, or the dev compose
				// file). MODULE_ROUTES=couch=legacy runs the suite without it.
				FASTAPI_STAFF_URL: process.env.FASTAPI_STAFF_URL ?? 'http://localhost:9002',
				// A built server does not start without it (FR-9).
				DEPLOY_PROFILE: process.env.DEPLOY_PROFILE ?? 'central',
				SECRET_RECAPTCHA_KEY: process.env.SECRET_RECAPTCHA_KEY ?? 'e2e-recaptcha-secret',
				// Public shelter bookings write as the limited `public_writer` user (production mode
				// has no admin fallback) — pre-register W5 needs it, see .env.example.
				...(process.env.COUCHDB_PUBLIC_WRITER_URL
					? { COUCHDB_PUBLIC_WRITER_URL: process.env.COUCHDB_PUBLIC_WRITER_URL }
					: {}),
				// What the compose files give the built server; the preview server gets its port by flag.
				...(E2E_SERVER === 'node'
					? { NODE_ENV: 'production', PORT: APP_PORT, ORIGIN: APP_BASE_URL, BODY_SIZE_LIMIT: '10M' }
					: {})
			}
		}
	]
});
