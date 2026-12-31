import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

/**
 * Contract suites (`*.contract.ts`): the app's data layer against a real CouchDB.
 *
 * Kept out of `vite.config.ts` on purpose — they need a server, so they are not unit tests and do
 * not run in the git hooks. Start them with `pnpm test:contract` (see `scripts/test-contract.sh`).
 */
export default defineConfig({
	plugins: [sveltekit()],
	ssr: { noExternal: ['decimal.js', 'jsonwebtoken', 'openapi-fetch'] },
	test: {
		globals: true,
		environment: 'node',
		include: ['src/**/*.contract.ts'],
		setupFiles: ['./src/lib/testing/vitest-setup.ts', './src/lib/testing/contract/setup.ts'],
		// Safe with a changing endpoint: `setup.ts` fails when a cached module points elsewhere.
		experimental: { fsModuleCache: process.env.VITEST_NO_FS_CACHE !== '1' },
		testTimeout: 30_000,
		hookTimeout: 120_000
	}
});
