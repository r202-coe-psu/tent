import { describe, expect, it } from 'vitest';
import {
	buildRegistryDesignDoc,
	buildRegistryValidateDocUpdate,
	KIOSK_BANNER_MANGO_INDEX,
	KIOSK_BANNER_TV_CODE_MANGO_INDEX,
	REGISTRY_MANGO_INDEXES,
	REGISTRY_DESIGN_VERSION,
	registryByNamePath
} from './registry-design';

describe('registry shelter lookup design', () => {
	it('contains the indexed normalized-name view used by import duplicate checks', () => {
		const design = buildRegistryDesignDoc();

		expect(design.version).toBe(REGISTRY_DESIGN_VERSION);
		expect(REGISTRY_DESIGN_VERSION).toBe(11);
		expect(design.views.by_normalized_name.map).toContain("doc.type === 'shelter'");
		expect(design.views.by_normalized_name.map).toContain("replace(/\\s+/g, ' ')");
	});

	it('normalizes the lookup key before generating the CouchDB view query', () => {
		const path = registryByNamePath('  ศูนย์   A  ');

		expect(path).toContain('by_normalized_name');
		expect(path).toContain(encodeURIComponent(JSON.stringify('ศูนย์ a')));
	});
});

type Vdu = (
	newDoc: Record<string, unknown>,
	oldDoc: Record<string, unknown> | null,
	userCtx: { roles: string[] },
	secObj: Record<string, unknown>
) => void;

function compileVdu(): Vdu {
	return new Function(`return ${buildRegistryValidateDocUpdate()}`)() as Vdu;
}

const ADMIN = { roles: ['_admin'] };

function validBanner(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		_id: 'kiosk_banner:01H',
		type: 'kiosk_banner',
		schema_v: 1,
		shelter_code: 'SH001',
		title: 'Welcome',
		order: 1,
		duration_sec: 10,
		status: 'active',
		start_at: '2026-10-01T00:00:00.000Z',
		end_at: '2026-10-31T00:00:00.000Z',
		...overrides
	};
}

function v4Banner(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return validBanner({ schema_v: 4, group_id: 'kiosk_banner_group:01H', ...overrides });
}

function validTemplate(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		heading: 'Welcome',
		body: 'Please take a queue ticket',
		align: 'center',
		bg_color: '#0a1b2c',
		text_color: '#ffffff',
		image: 'template_image',
		...overrides
	};
}

function runVdu(doc: Record<string, unknown>, userCtx = ADMIN): void {
	compileVdu()(doc, null, userCtx, {});
}

describe('registry kiosk_banner validate_doc_update', () => {
	it('accepts a valid kiosk_banner', () => {
		expect(() => runVdu(validBanner())).not.toThrow();
		expect(() => runVdu(validBanner({ caption: 'hello' }))).not.toThrow();
	});

	it('still rejects non-admin writers', () => {
		expect(() => runVdu(validBanner(), { roles: ['staff'] })).toThrow();
	});

	it.each([['repl:SH001'], ['repl:SH002']])(
		'rejects every write from the edge replication role %s (#1298 FR-7)',
		(role) => {
			expect(() => runVdu(validBanner(), { roles: [role] })).toThrow(
				expect.objectContaining({ forbidden: expect.stringContaining('Replication accounts') })
			);
			expect(() => runVdu({ _id: 'x', _deleted: true }, { roles: [role, 'system_admin'] })).toThrow(
				expect.objectContaining({ forbidden: expect.stringContaining('Replication accounts') })
			);
		}
	);

	it('accepts legacy schema_v 1 banners without a group_id', () => {
		expect(() => runVdu(validBanner({ schema_v: 1 }))).not.toThrow();
	});

	it('accepts schema_v 2 banners with a kiosk_banner_group group_id', () => {
		expect(() =>
			runVdu(validBanner({ schema_v: 2, group_id: 'kiosk_banner_group:01H' }))
		).not.toThrow();
	});

	it.each([
		['schema_v 5', { schema_v: 5 }],
		['schema_v 0', { schema_v: 0 }],
		['missing schema_v', { schema_v: undefined }],
		['schema_v 2 without group_id', { schema_v: 2 }],
		['schema_v 2 with null group_id', { schema_v: 2, group_id: null }],
		['schema_v 2 with non-string group_id', { schema_v: 2, group_id: 5 }],
		['schema_v 2 with wrong-prefix group_id', { schema_v: 2, group_id: 'shelter:01H' }]
	])('rejects %s', (_label, overrides) => {
		expect(() => runVdu(validBanner(overrides))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it("accepts schema_v 3 banners with screen_type 'tv', compact or portrait", () => {
		for (const screen_type of ['tv', 'compact', 'portrait']) {
			expect(() =>
				runVdu(validBanner({ schema_v: 3, group_id: 'kiosk_banner_group:01H', screen_type }))
			).not.toThrow();
		}
	});

	it.each([
		['schema_v 1', { schema_v: 1 }],
		['schema_v 2', { schema_v: 2, group_id: 'kiosk_banner_group:01H' }]
	])("rejects screen_type 'tv' on a %s banner", (_label, overrides) => {
		expect(() => runVdu(validBanner({ ...overrides, screen_type: 'tv' }))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it("accepts schema_v 4 banners without a template, including screen_type 'tv'", () => {
		for (const screen_type of ['tv', 'compact', 'portrait', undefined]) {
			expect(() =>
				runVdu(validBanner({ schema_v: 4, group_id: 'kiosk_banner_group:01H', screen_type }))
			).not.toThrow();
		}
	});

	it('accepts a schema_v 4 banner with a valid template', () => {
		for (const template of [
			validTemplate(),
			validTemplate({ image: null, body: '' }),
			validTemplate({ heading: '', body: 'only body', align: 'right' }),
			validTemplate({ heading: 'x'.repeat(120), body: 'y'.repeat(600), align: 'left' })
		]) {
			expect(() => runVdu(v4Banner({ template }))).not.toThrow();
		}
	});

	it('reports the supported schema_v values in the rejection message', () => {
		expect(() => runVdu(validBanner({ schema_v: 5 }))).toThrow(
			expect.objectContaining({ forbidden: 'kiosk_banner schema_v must be 1, 2, 3 or 4' })
		);
	});

	it.each([
		['schema_v 1', { schema_v: 1 }],
		['schema_v 2', { schema_v: 2, group_id: 'kiosk_banner_group:01H' }],
		['schema_v 3', { schema_v: 3, group_id: 'kiosk_banner_group:01H' }]
	])('rejects a template on a %s banner', (_label, overrides) => {
		expect(() => runVdu(validBanner({ ...overrides, template: validTemplate() }))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it.each([
		['null template', null],
		['string template', 'hello'],
		['array template', []],
		['extra key', { ...validTemplate(), font: 'serif' }],
		['missing key', { ...validTemplate(), bg_color: undefined }],
		['non-string heading', validTemplate({ heading: 5 })],
		['heading over 120 chars', validTemplate({ heading: 'x'.repeat(121) })],
		['non-string body', validTemplate({ body: 5 })],
		['body over 600 chars', validTemplate({ body: 'x'.repeat(601) })],
		['blank heading and body', validTemplate({ heading: '  ', body: '\n ' })],
		['unknown align', validTemplate({ align: 'justify' })],
		['non-string align', validTemplate({ align: 1 })],
		['bg_color without #', validTemplate({ bg_color: '112233' })],
		['bg_color short hex', validTemplate({ bg_color: '#123' })],
		['bg_color non-hex digits', validTemplate({ bg_color: '#12345g' })],
		['bg_color too long', validTemplate({ bg_color: '#1234567' })],
		['non-string bg_color', validTemplate({ bg_color: 123456 })],
		['text_color named', validTemplate({ text_color: 'white' })],
		['text_color non-hex digits', validTemplate({ text_color: '#zzzzzz' })],
		['text_color uppercase (the app stores lowercase)', validTemplate({ text_color: '#FFFFFF' })],
		['image url', validTemplate({ image: 'https://x/y.png' })],
		['image other string', validTemplate({ image: 'banner_image' })],
		['numeric image', validTemplate({ image: 1 })]
	])('rejects a schema_v 4 banner with %s', (_label, template) => {
		expect(() => runVdu(v4Banner({ template }))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it('still applies the other banner checks to schema_v 2', () => {
		expect(() =>
			runVdu(validBanner({ schema_v: 2, group_id: 'kiosk_banner_group:01H', title: '  ' }))
		).toThrow(expect.objectContaining({ forbidden: expect.any(String) }));
	});

	it.each([
		['missing shelter_code', { shelter_code: undefined }],
		['empty shelter_code', { shelter_code: '' }],
		['non-string shelter_code', { shelter_code: 5 }],
		['non-string title', { title: 5 }],
		['blank title', { title: '   ' }],
		['title over 120 chars', { title: 'x'.repeat(121) }],
		['non-string caption', { caption: 5 }],
		['caption over 200 chars', { caption: 'x'.repeat(201) }]
	])('rejects %s', (_label, overrides) => {
		expect(() => runVdu(validBanner(overrides))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it('accepts boundary title/caption lengths and null caption', () => {
		expect(() =>
			runVdu(validBanner({ title: 'x'.repeat(120), caption: 'y'.repeat(200) }))
		).not.toThrow();
		expect(() => runVdu(validBanner({ caption: null }))).not.toThrow();
	});

	it.each([
		['order 0', { order: 0 }],
		['fractional order', { order: 1.5 }],
		['string order', { order: '1' }],
		['duration_sec 2', { duration_sec: 2 }],
		['duration_sec 61', { duration_sec: 61 }],
		['fractional duration_sec', { duration_sec: 5.5 }],
		['string duration_sec', { duration_sec: '10' }],
		['unknown status', { status: 'draft' }],
		['missing status', { status: undefined }],
		['unknown screen_type', { screen_type: 'landscape' }],
		['null screen_type', { screen_type: null }],
		['numeric screen_type', { screen_type: 1 }]
	])('rejects %s', (_label, overrides) => {
		expect(() => runVdu(validBanner(overrides))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it('accepts compact, portrait and an absent screen_type', () => {
		for (const screen_type of ['compact', 'portrait', undefined]) {
			expect(() => runVdu(validBanner({ screen_type }))).not.toThrow();
		}
	});

	it('accepts boundary order/duration and inactive status', () => {
		expect(() => runVdu(validBanner({ order: 1, duration_sec: 3 }))).not.toThrow();
		expect(() =>
			runVdu(validBanner({ order: 99, duration_sec: 60, status: 'inactive' }))
		).not.toThrow();
	});

	it.each([
		['missing start_at', { start_at: undefined }],
		['unparseable start_at', { start_at: 'not-a-date' }],
		['non-string end_at', { end_at: 12 }],
		['unparseable end_at', { end_at: 'nope' }],
		['end_at equal to start_at', { end_at: '2026-10-01T00:00:00.000Z' }],
		['end_at before start_at', { end_at: '2026-09-01T00:00:00.000Z' }]
	])('rejects %s', (_label, overrides) => {
		expect(() => runVdu(validBanner(overrides))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it('lets a _deleted kiosk_banner through even when fields are missing', () => {
		expect(() =>
			runVdu({ _id: 'kiosk_banner:01H', type: 'kiosk_banner', _deleted: true })
		).not.toThrow();
	});

	it('does not apply banner rules to other doc types', () => {
		expect(() =>
			runVdu({ _id: 'shelter:01H', type: 'shelter', code: 'SH001', name: 'A' })
		).not.toThrow();
	});
});

function validGroup(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		_id: 'kiosk_banner_group:01H',
		type: 'kiosk_banner_group',
		schema_v: 1,
		shelter_code: 'SH001',
		name: 'Lobby',
		created_at: '2026-10-01T00:00:00.000Z',
		updated_at: '2026-10-01T00:00:00.000Z',
		created_by: 'staff1',
		...overrides
	};
}

describe('registry kiosk_banner_group validate_doc_update', () => {
	it('accepts a valid group, with or without description', () => {
		expect(() => runVdu(validGroup())).not.toThrow();
		expect(() => runVdu(validGroup({ description: 'front desk' }))).not.toThrow();
		expect(() => runVdu(validGroup({ description: null }))).not.toThrow();
	});

	it('accepts boundary name and description lengths', () => {
		expect(() =>
			runVdu(validGroup({ name: 'x'.repeat(60), description: 'y'.repeat(200) }))
		).not.toThrow();
		expect(() => runVdu(validGroup({ name: ' a ' }))).not.toThrow();
	});

	it('still rejects non-admin writers', () => {
		expect(() => runVdu(validGroup(), { roles: ['staff'] })).toThrow();
	});

	it.each([
		['schema_v 3', { schema_v: 3, tv_code: '000123' }],
		['missing schema_v', { schema_v: undefined }],
		['wrong _id prefix', { _id: 'kiosk_banner:01H' }],
		['missing shelter_code', { shelter_code: undefined }],
		['empty shelter_code', { shelter_code: '' }],
		['non-string shelter_code', { shelter_code: 5 }],
		['non-string name', { name: 5 }],
		['blank name', { name: '   ' }],
		['name over 60 chars', { name: 'x'.repeat(61) }],
		['non-string description', { description: 5 }],
		['description over 200 chars', { description: 'x'.repeat(201) }],
		['missing created_at', { created_at: undefined }],
		['empty updated_at', { updated_at: '' }],
		['non-string created_by', { created_by: 5 }]
	])('rejects %s', (_label, overrides) => {
		expect(() => runVdu(validGroup(overrides))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it('accepts a schema_v 2 group with a six-digit tv_code, and a v1 group without one', () => {
		expect(() => runVdu(validGroup({ schema_v: 2, tv_code: '000123' }))).not.toThrow();
		expect(() => runVdu(validGroup({ schema_v: 1 }))).not.toThrow();
	});

	it.each([
		['missing tv_code', { tv_code: undefined }],
		['null tv_code', { tv_code: null }],
		['five-digit tv_code', { tv_code: '12345' }],
		['seven-digit tv_code', { tv_code: '1234567' }],
		['non-digit tv_code', { tv_code: '12a456' }],
		['numeric tv_code', { tv_code: 123456 }]
	])('rejects a schema_v 2 group with %s', (_label, overrides) => {
		expect(() => runVdu(validGroup({ schema_v: 2, ...overrides }))).toThrow(
			expect.objectContaining({ forbidden: expect.any(String) })
		);
	});

	it('lets a _deleted group through even when fields are missing', () => {
		expect(() =>
			runVdu({ _id: 'kiosk_banner_group:01H', type: 'kiosk_banner_group', _deleted: true })
		).not.toThrow();
	});
});

describe('registry Mango indexes', () => {
	// CouchDB only picks a json index when the selector names every indexed field, so the index
	// must match the banner list selector `{ type, shelter_code }` exactly.
	it('indexes exactly the fields the shelter banner list selects on', () => {
		expect(KIOSK_BANNER_MANGO_INDEX.index.fields).toEqual(['type', 'shelter_code']);
	});

	it('indexes tv_code for the system-wide lookup and deploys it with the registry', () => {
		expect(KIOSK_BANNER_TV_CODE_MANGO_INDEX.name).toBe('kiosk-banner-group-by-tv-code');
		expect(KIOSK_BANNER_TV_CODE_MANGO_INDEX.index.fields).toEqual(['type', 'tv_code']);
		expect(REGISTRY_MANGO_INDEXES).toContain(KIOSK_BANNER_TV_CODE_MANGO_INDEX);
	});
});

describe('registry audit entries (#1693)', () => {
	type AuditVdu = (
		newDoc: Record<string, unknown>,
		oldDoc: Record<string, unknown> | null,
		userCtx: { name?: string; roles: string[] },
		secObj: Record<string, unknown>
	) => void;
	const vdu = compileVdu() as AuditVdu;
	const BFF = { name: 'admin', roles: ['_admin'] };
	const audit = (over: Record<string, unknown> = {}) => ({
		_id: 'audit:01J',
		type: 'audit',
		schema_v: 2,
		created_at: '2026-12-15T00:00:00.000Z',
		updated_at: '2026-12-15T00:00:00.000Z',
		created_by: 'sa',
		action: 'created',
		target_type: 'api_key',
		target_id: '1',
		occurred_at: '2026-12-15T00:00:00.000Z',
		event: 'api_key.created',
		source: 'bff',
		...over
	});
	const reject = (run: () => void) => {
		try {
			run();
		} catch (e) {
			return (e as { forbidden?: string }).forbidden;
		}
		return null;
	};

	it('lets the BFF append an entry without a shelter_code', () => {
		expect(reject(() => vdu(audit(), null, BFF, {}))).toBeNull();
	});

	it('never updates or deletes an entry, even for admins', () => {
		expect(reject(() => vdu(audit({ reason: 'x' }), audit(), BFF, {}))).toMatch(/append-only/);
		expect(reject(() => vdu({ _id: 'audit:01J', _deleted: true }, audit(), BFF, {}))).toMatch(
			/append-only/
		);
	});

	it('binds a system_admin session to its own name and refuses source bff', () => {
		const SA = { name: 'sa', roles: ['system_admin'] };
		expect(reject(() => vdu(audit(), null, SA, {}))).toMatch(/source bff/);
		expect(reject(() => vdu(audit({ source: undefined, created_by: 'x' }), null, SA, {}))).toMatch(
			/created_by/
		);
	});

	it('rejects a malformed entry and ordinary staff', () => {
		expect(reject(() => vdu(audit({ created_by: '' }), null, BFF, {}))).toMatch(/created_by/);
		expect(
			reject(() => vdu(audit(), null, { name: 'sm', roles: ['shelter_manager'] }, {}))
		).toMatch(/Only system administrators/);
	});

	it('ships the audit views', () => {
		expect(Object.keys(buildRegistryDesignDoc().views)).toEqual(
			expect.arrayContaining(['audit_by_occurred_at', 'audit_by_target', 'audit_by_actor'])
		);
	});
});
