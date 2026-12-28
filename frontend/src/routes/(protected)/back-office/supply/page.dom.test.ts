// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';

const env = vi.hoisted(() => ({ search: '' }));
const repo = vi.hoisted(() => ({
	listLedger: vi.fn(async () => []),
	getBalance: vi.fn(async () => new Map()),
	findLedgerPage: vi.fn(async () => ({ entries: [], rowCount: 0, bookmark: null })),
	findLedgerBookmark: vi.fn(async () => ({ rowCount: 0, bookmark: null })),
	countLedgerMovements: vi.fn(async () => null),
	listTransfers: vi.fn(async () => [])
}));

vi.mock('$lib/features/operations/data/operations.remote', () => ({
	operationsRepository: () => repo,
	OperationsRemoteRepository: class {
		listTransfers = repo.listTransfers;
	}
}));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(`http://localhost/back-office/supply${env.search}`);
		}
	}
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { user: { name: 'sa01', roles: ['system_admin'] }, needsReauth: false }
}));
// Everything else on the page reads CouchDB too; only the ledger reads are under test.
beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('{"rows":[],"docs":[]}', { status: 200 }))
	);
	vi.clearAllMocks();
});

const SupplyPage = (await import('./+page.svelte')).default;

let app: ReturnType<typeof mount> | undefined;
let client: QueryClient;
afterEach(async () => {
	if (app) await unmount(app);
	client.clear();
	vi.unstubAllGlobals();
	document.body.innerHTML = '';
});

function open(tab: string) {
	env.search = `?tab=${tab}`;
	client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	app = mount(QueryClientProvider, {
		target: document.body,
		props: { client, children: ((anchor: never) => SupplyPage(anchor, {} as never)) as never }
	});
	flushSync();
}

describe('supply page (CR-281 part C)', () => {
	it('never reads the whole ledger on the movements tab', async () => {
		open('movements');
		await vi.waitFor(() => expect(repo.findLedgerPage).toHaveBeenCalled());
		await vi.waitFor(() => expect(client.isFetching()).toBe(0));
		expect(repo.listLedger).not.toHaveBeenCalled();
		expect(repo.getBalance).not.toHaveBeenCalled();
	});

	it('still reads the balance on the catalog tab', async () => {
		open('catalog');
		await vi.waitFor(() => expect(repo.getBalance).toHaveBeenCalled());
		expect(repo.findLedgerPage).not.toHaveBeenCalled();
	});
});
