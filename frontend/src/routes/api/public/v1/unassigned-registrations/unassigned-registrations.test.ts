import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from './+server';

type PostEvent = Parameters<typeof POST>[0];

const { mockEnv, mockAppEnv, adminRaw } = vi.hoisted(() => ({
	mockEnv: {
		SECRET_RECAPTCHA_KEY: 'test-recaptcha-secret',
		FASTAPI_INTERNAL_URL: 'http://localhost:9000',
		EXTERNAL_API_SECRET: 'test-external-secret'
	},
	mockAppEnv: { dev: false },
	adminRaw: vi.fn()
}));

vi.mock('$env/dynamic/private', () => ({ env: mockEnv }));
vi.mock('$app/environment', () => ({
	get browser() {
		return false;
	},
	get dev() {
		return mockAppEnv.dev;
	}
}));

vi.mock('$lib/server/couch-admin', () => ({
	adminRaw
}));

const verifyToken = vi.fn<(token: string, ip?: string, action?: string) => Promise<boolean>>();
vi.mock('$lib/server/security/captcha', () => ({
	ReCaptchaProvider: class {
		verifyToken(token: string, ip?: string, action?: string) {
			return verifyToken(token, ip, action);
		}
	}
}));

const VALID_BODY = {
	members: [
		{
			first_name: 'สมชาย',
			last_name: 'ใจดี',
			gender: 'male',
			phone: '0812345678',
			nickname: 'ชาย',
			religion: 'buddhist',
			person_id: { cardType: 'national_id', number: '1234567890121' },
			country: 'THAILAND',
			vulnerable_groups: [],
			special_needs: [],
			emergency_contact: { name: 'สมหญิง', phone: '0899999999', relation: 'คู่สมรส' },
			photo: null,
			medical_conditions: [],
			medical_allergies: [],
			medical_medications: []
		}
	],
	household: {
		housing_type: 'owned_house',
		residence_landmark: null,
		address_no: '123/45',
		village_no: 'หมู่ 4',
		subdistrict: 'คอหงส์',
		district: 'หาดใหญ่',
		province: 'สงขลา',
		postal_code: '90110',
		pets: [],
		vehicles: [],
		assets: null
	},
	captchaToken: 'tok',
	disclaimerAcknowledged: true
};

function webConsentBody(memberCount: number, decision: Record<string, unknown> = {}) {
	const shared = {
		guardian_for: [],
		verbal: false,
		ref: 'CS-7K3QZ9MD',
		given_at: '2026-10-25T03:15:00.000Z',
		notice_version: '2026-10-25'
	};
	return {
		consent:
			decision.mode === 'basic'
				? { mode: 'basic', ...shared, ...decision }
				: { mode: 'full', health: true, search_visible: true, ...shared, ...decision },
		consent_member_keys: Array.from({ length: memberCount }, (_, i) => `m${i}`)
	};
}

function withConsent(body: unknown): unknown {
	if (!body || typeof body !== 'object' || 'consent' in body) return body;
	const members = (body as { members?: unknown }).members;
	if (!Array.isArray(members)) return body;
	return { ...webConsentBody(members.length), ...body };
}

function event(body: unknown, ip = '203.0.113.5'): PostEvent {
	return {
		request: new Request('http://localhost/api/public/v1/unassigned-registrations', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(withConsent(body))
		}),
		getClientAddress: () => ip,
		fetch: globalThis.fetch
	} as unknown as PostEvent;
}

describe('POST /api/public/v1/unassigned-registrations', () => {
	beforeEach(() => {
		verifyToken.mockReset();
		verifyToken.mockResolvedValue(true);
		adminRaw.mockReset();
		adminRaw.mockResolvedValue({
			status: 200,
			data: { _id: 'config:app', type: 'config', recaptcha_enabled: true }
		});
		vi.unstubAllGlobals();
	});

	it('forwards UnifiedRegistrationInput via executor to FastAPI (no Couch write)', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			status: 201,
			json: async () => ({
				success: true,
				id: '01HTEST000000000000000000',
				schema_v: 2,
				reserved_household_id: 'household:01HTEST000000000000000001',
				members: [
					{
						reserved_evacuee_id: 'evacuee:01HTEST000000000000000002',
						status: 'open',
						first_name: 'สมชาย',
						last_name: 'ใจดี'
					}
				],
				registered_via: 'web',
				status: 'open',
				created_at: '2026-09-09T00:00:00Z'
			})
		});
		vi.stubGlobal('fetch', fetchMock);

		const res = await POST(event(VALID_BODY));
		expect(res.status).toBe(201);
		const body = await res.json();
		expect(body.schema_v).toBe(2);
		expect(body.id).toBe('01HTEST000000000000000000');

		expect(fetchMock).toHaveBeenCalledOnce();
		const [url, init] = fetchMock.mock.calls[0]!;
		expect(String(url)).toContain('/public/v1/unassigned-registrations');
		const upstream = JSON.parse(init.body as string);
		expect(upstream.registered_via).toBe('web');
		expect(upstream.members[0].emergency_contact).toEqual({
			name: 'สมหญิง',
			phone: '0899999999',
			relation: 'คู่สมรส'
		});
		expect(upstream.members[0].nickname).toBe('ชาย');
	});

	it('strips a client-supplied member booking_ref before forwarding (CR-169 FR-61)', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			status: 201,
			json: async () => ({
				success: true,
				id: '01HTEST000000000000000000',
				schema_v: 2,
				reserved_household_id: 'household:01HTEST000000000000000001',
				members: [],
				registered_via: 'web',
				status: 'open',
				created_at: '2026-09-09T00:00:00Z'
			})
		});
		vi.stubGlobal('fetch', fetchMock);

		const res = await POST(
			event({
				...VALID_BODY,
				members: VALID_BODY.members.map((m) => ({ ...m, booking_ref: 'BK-SPOOF01' }))
			})
		);
		expect(res.status).toBe(201);

		const [, init] = fetchMock.mock.calls[0]!;
		const upstream = JSON.parse(init.body as string);
		expect(upstream.members.length).toBeGreaterThan(0);
		for (const m of upstream.members) expect(m).not.toHaveProperty('booking_ref');
	});

	it('422s without the consent decision', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		const res = await POST(event({ ...VALID_BODY, consent: undefined }));
		expect(res.status).toBe(422);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('forwards one id-free consent grant per member (FR-42)', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			status: 201,
			json: async () => ({ id: '01HTEST000000000000000000', members: [] })
		});
		vi.stubGlobal('fetch', fetchMock);

		const res = await POST(
			event({ ...VALID_BODY, ...webConsentBody(1, { mode: 'full', search_visible: false }) })
		);
		expect(res.status).toBe(201);
		const upstream = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
		expect(upstream.members[0].consent).toEqual({
			mode: 'full',
			health: true,
			ref: 'CS-7K3QZ9MD',
			given_at: '2026-10-25T03:15:00.000Z',
			notice_version: '2026-10-25',
			given_by: 'self'
		});
		expect(upstream.members[0].search_excluded).toBe(true);
	});

	it.each([
		['a basic-mode decision', { mode: 'basic' }],
		['a guardian-for decision', { guardian_for: ['m0'] }]
	])('422s %s without forwarding it', async (_name, decision) => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		const res = await POST(event({ ...VALID_BODY, ...webConsentBody(1, decision) }));
		expect(res.status).toBe(422);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('422s a decision without health consent and does not forward it', async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal('fetch', fetchMock);
		const res = await POST(event({ ...VALID_BODY, ...webConsentBody(1, { health: false }) }));
		expect(res.status).toBe(422);
		expect((await res.json()).error).toBe('INVALID_INPUT');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('rejects invalid input', async () => {
		const res = await POST(event({ ...VALID_BODY, members: [] }));
		expect(res.status).toBe(422);
	});
});
