// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SopMasterRemoteRepository, SopOverrideRemoteRepository } from './sop-ratio.remote';

const audit = (id: string, target: string) => ({ _id: id, type: 'audit', target_id: target });

function stubCouch(viewStatus: number) {
	const posts: { path: string; body: Record<string, unknown> }[] = [];
	vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
		const path = String(url instanceof Request ? url.url : url);
		posts.push({ path, body: JSON.parse(String(init?.body)) });
		if (!path.includes('/_view/')) {
			return new Response(JSON.stringify({ docs: [audit('audit:F', 'a')] }), { status: 200 });
		}
		const data = {
			results: [
				{ rows: [{ doc: audit('audit:1', 'a') }] },
				{ rows: [{ doc: audit('audit:2', 'b') }] }
			]
		};
		return new Response(JSON.stringify(viewStatus === 200 ? data : { error: 'not_found' }), {
			status: viewStatus
		});
	});
	return posts;
}

describe('SOP version audits', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('reads shelter override audits through audit_by_target', async () => {
		const posts = stubCouch(200);
		const found = await new SopOverrideRemoteRepository('SH001').listAuditsByTargetIds(['a', 'b']);
		expect(found.map((a) => a._id)).toEqual(['audit:1', 'audit:2']);
		expect(posts).toHaveLength(1);
		expect(posts[0].path).toMatch(
			/\/shelter_sh001\/_design\/app\/_view\/audit_by_target\/queries$/
		);
		expect(posts[0].body).toEqual({
			queries: ['a', 'b'].map((id) => ({
				startkey: ['sop_override', id],
				endkey: ['sop_override', id, {}],
				include_docs: true
			}))
		});
	});

	it('falls back to _find in a shelter database without the view', async () => {
		stubCouch(404);
		const found = await new SopOverrideRemoteRepository('SH001').listAuditsByTargetIds(['a']);
		expect(found.map((a) => a._id)).toEqual(['audit:F']);
	});

	it('reads catalog audits with _find, which has its own index', async () => {
		const posts = stubCouch(200);
		await new SopMasterRemoteRepository().listAuditsByTargetIds(['a']);
		expect(posts.map((p) => p.path.endsWith('/catalog/_find'))).toEqual([true]);
	});
});
