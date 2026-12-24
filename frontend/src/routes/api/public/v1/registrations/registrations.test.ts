import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from './+server';
import { findMasterByCode } from '$lib/server/shelters.admin';
import { bulkAsPublicWriter, rollbackAsPublicWriter } from '$lib/server/couch-public-writer';
import {
	findConflictingHold,
	readForecastOccupancy
} from '$lib/features/public-register/booking-gate.server';

type PostEvent = Parameters<typeof POST>[0];

// vi.mock factories are hoisted above module scope — the mutable state they close
// over has to be hoisted with them.
const { mockEnv, mockAppEnv, adminRaw } = vi.hoisted(() => ({
	mockEnv: { SECRET_RECAPTCHA_KEY: 'test-recaptcha-secret' },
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

vi.mock('$lib/server/shelters.admin', () => ({ findMasterByCode: vi.fn() }));
vi.mock('$lib/server/couch-public-writer', () => ({
	bulkAsPublicWriter: vi.fn(),
	rollbackAsPublicWriter: vi.fn()
}));
vi.mock('$lib/features/public-register/booking-gate.server', () => ({
	readForecastOccupancy: vi.fn(async () => 0),
	findConflictingHold: vi.fn(async () => null)
}));

const verifyResidenceMatchToken = vi.fn();
vi.mock('$lib/features/public-register/residence-match-token.server', () => ({
	verifyResidenceMatchToken: (...args: unknown[]) => verifyResidenceMatchToken(...args)
}));

const verifyToken = vi.fn<(token: string, ip?: string, action?: string) => Promise<boolean>>();
vi.mock('$lib/server/security/captcha', () => ({
	ReCaptchaProvider: class {
		verifyToken(token: string, ip?: string, action?: string) {
			return verifyToken(token, ip, action);
		}
	}
}));

const OPEN_SHELTER = {
	code: 'SH001',
	name: 'ศูนย์ทดสอบ',
	operation_status: 'active',
	feature_flags: { accepts_pre_registration: true }
};

const CONTACT = { first_name: 'สมชาย', last_name: 'ใจดี', gender: 'male', special_needs: [] };

/** Domicile address of the household head — required since CR-107. */
const ADDRESS = {
	address_no: '123/45',
	village_no: 'หมู่ 4',
	subdistrict: 'คอหงส์',
	district: 'หาดใหญ่',
	province: 'สงขลา',
	postal_code: '90110'
};

const VALID_BODY = {
	shelter_code: 'SH001',
	phone: '0812345678',
	address: ADDRESS,
	members: [CONTACT],
	pets: [],
	captchaToken: 'tok'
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
		request: new Request('http://localhost/api/public/v1/registrations', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(withConsent(body))
		}),
		getClientAddress: () => ip
	} as unknown as PostEvent;
}

/** The docs handed to CouchDB, split by type. */
function writtenDocs() {
	const [, docs] = vi.mocked(bulkAsPublicWriter).mock.calls[0];
	const all = docs as unknown as Record<string, unknown>[];
	return {
		all,
		household: all.find((d) => d.type === 'household')!,
		evacuees: all.filter((d) => d.type === 'evacuee')
	};
}

describe('POST /api/public/v1/registrations', () => {
	beforeEach(() => {
		vi.mocked(findMasterByCode).mockReset();
		vi.mocked(bulkAsPublicWriter).mockReset();
		vi.mocked(bulkAsPublicWriter).mockResolvedValue({ status: 201, failed: [], written: [] });
		vi.mocked(rollbackAsPublicWriter).mockReset();
		vi.mocked(rollbackAsPublicWriter).mockResolvedValue({ rolledBack: [], orphaned: [] });
		verifyToken.mockReset();
		verifyToken.mockResolvedValue(true);
		adminRaw.mockReset();
		adminRaw.mockResolvedValue({
			status: 200,
			data: { _id: 'config:app', type: 'config', recaptcha_enabled: true }
		});
		mockEnv.SECRET_RECAPTCHA_KEY = 'test-recaptcha-secret';
		mockAppEnv.dev = false;
		vi.mocked(readForecastOccupancy).mockReset();
		vi.mocked(readForecastOccupancy).mockResolvedValue(0);
		vi.mocked(findConflictingHold).mockReset();
		vi.mocked(findConflictingHold).mockResolvedValue(null);
		verifyResidenceMatchToken.mockReset();
		verifyResidenceMatchToken.mockReturnValue(null);
	});

	it('422 when the contact first name is blank', async () => {
		const res = await POST(event({ ...VALID_BODY, members: [{ ...CONTACT, first_name: '  ' }] }));
		expect(res.status).toBe(422);
		expect((await res.json()).error).toBe('INVALID_INPUT');
		expect(bulkAsPublicWriter).not.toHaveBeenCalled();
	});

	it('accepts a blank last name for mononym evacuees (CR-106 FR-18)', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
		const res = await POST(event({ ...VALID_BODY, members: [{ ...CONTACT, last_name: '  ' }] }));
		expect(res.status).toBe(201);
		expect(bulkAsPublicWriter).toHaveBeenCalled();
	});

	it('422 when the phone is not 10 digits — it is the lookup second factor', async () => {
		const res = await POST(event({ ...VALID_BODY, phone: '081234' }));
		expect(res.status).toBe(422);
		expect(bulkAsPublicWriter).not.toHaveBeenCalled();
	});

	it('422 with no members at all', async () => {
		const res = await POST(event({ ...VALID_BODY, members: [] }));
		expect(res.status).toBe(422);
		expect(bulkAsPublicWriter).not.toHaveBeenCalled();
	});

	it('400 without a captcha token', async () => {
		const { captchaToken: _drop, ...noToken } = VALID_BODY;
		void _drop;
		const res = await POST(event(noToken));
		expect(res.status).toBe(400);
		expect((await res.json()).error).toBe('CAPTCHA_REQUIRED');
	});

	it('403 when the captcha does not verify', async () => {
		verifyToken.mockResolvedValue(false);
		const res = await POST(event(VALID_BODY));
		expect(res.status).toBe(403);
		expect((await res.json()).error).toBe('CAPTCHA_FAILED');
	});

	it('404 for a shelter code that is not in the registry', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue(null);
		const res = await POST(event(VALID_BODY));
		expect(res.status).toBe(404);
		expect((await res.json()).error).toBe('SHELTER_NOT_FOUND');
		expect(bulkAsPublicWriter).not.toHaveBeenCalled();
	});

	it('409 for a closed shelter (T-71: ศูนย์ closed จองไม่ได้)', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue({
			...OPEN_SHELTER,
			operation_status: 'closed'
		} as never);
		const res = await POST(event(VALID_BODY));
		expect(res.status).toBe(409);
		expect((await res.json()).error).toBe('SHELTER_CLOSED');
		expect(bulkAsPublicWriter).not.toHaveBeenCalled();
	});

	it('409 when accepts_pre_registration is off', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue({
			...OPEN_SHELTER,
			feature_flags: { accepts_pre_registration: false }
		} as never);
		const res = await POST(event(VALID_BODY));
		expect(res.status).toBe(409);
		expect((await res.json()).error).toBe('SHELTER_CLOSED');
		expect(bulkAsPublicWriter).not.toHaveBeenCalled();
	});

	it('409 when accepts_pre_registration is missing (default off)', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue({
			code: 'SH001',
			name: 'ศูนย์ทดสอบ',
			operation_status: 'active'
		} as never);
		const res = await POST(event(VALID_BODY));
		expect(res.status).toBe(409);
		expect((await res.json()).error).toBe('SHELTER_CLOSED');
		expect(bulkAsPublicWriter).not.toHaveBeenCalled();
	});

	it('still books a full shelter — FR-72 says warn, not block', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue({
			...OPEN_SHELTER,
			operation_status: 'full_capacity'
		} as never);
		const res = await POST(event(VALID_BODY));
		expect(res.status).toBe(201);
	});

	describe('a solo booking', () => {
		beforeEach(() => {
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
		});

		it('writes a one-person household plus its member (CR-076)', async () => {
			const res = await POST(event(VALID_BODY));
			expect(res.status).toBe(201);

			const [dbName] = vi.mocked(bulkAsPublicWriter).mock.calls[0];
			expect(dbName).toBe('shelter_sh001');

			const { all, household, evacuees } = writtenDocs();
			expect(all).toHaveLength(2);
			expect(evacuees).toHaveLength(1);
			// Nobody is household-less, not even a solo booker.
			expect(household.label).toBe('ครอบครัวสมชาย ใจดี');
			expect(household.status).toBe('pre_registered');
			expect(household.head_evacuee_id).toBe(evacuees[0]._id);
			expect(evacuees[0].household_id).toBe(household._id);
		});

		it('stamps the envelope the same way staff registration does', async () => {
			await POST(event(VALID_BODY));
			const { evacuees } = writtenDocs();
			const e = evacuees[0];

			expect(e._id).toMatch(/^evacuee:[0-9A-HJKMNP-TV-Z]{26}$/);
			expect(e.schema_v).toBe(15);
			expect(e.shelter_code).toBe('SH001');

			expect(e.created_by).toBe('public');
			expect(e.registered_via).toBe('web');
			expect(e.current_stay).toMatchObject({ status: 'pre_registered', zone: null });
			// Create-only: a _rev would turn an id collision into an overwrite.
			expect(e).not.toHaveProperty('_rev');
		});

		it('splits the single name box into first and last name', async () => {
			await POST(event(VALID_BODY));
			const { evacuees } = writtenDocs();
			expect(evacuees[0].first_name).toBe('สมชาย');
			expect(evacuees[0].last_name).toBe('ใจดี');
		});

		it('ignores client-supplied _id, _rev, current_stay and registered_via', async () => {
			await POST(
				event({
					...VALID_BODY,
					_id: 'evacuee:ATTACKERCHOSENID0000000000',
					_rev: '9-deadbeef',
					current_stay: { status: 'active', zone: 'A' },
					registered_via: 'app'
				})
			);
			const { evacuees } = writtenDocs();
			expect(evacuees[0]._id).not.toBe('evacuee:ATTACKERCHOSENID0000000000');
			expect(evacuees[0]).not.toHaveProperty('_rev');
			expect(evacuees[0].registered_via).toBe('web');
			expect(evacuees[0].current_stay).toMatchObject({ status: 'pre_registered' });
		});
	});

	describe('a family booking', () => {
		const FAMILY = {
			...VALID_BODY,
			national_id: '1234567890121',
			members: [
				CONTACT,
				{
					first_name: 'สมหญิง',
					last_name: 'ใจดี',
					gender: 'female',
					special_needs: ['ผู้สูงอายุ']
				},
				{ first_name: 'เล็ก', last_name: 'ใจดี', gender: 'male', special_needs: ['เด็กเล็ก'] }
			],
			pets: [{ species: 'dog', notes: 'โกโก้', has_cage: true }]
		};

		beforeEach(() => {
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
		});

		it('ignores a client-supplied member booking_ref on the legacy booking shape (CR-169 FR-61)', async () => {
			const res = await POST(
				event({
					...FAMILY,
					members: FAMILY.members.map((m) => ({ ...m, booking_ref: 'BK-SPOOF01' }))
				})
			);
			expect(res.status).toBe(201);

			const { evacuees } = writtenDocs();
			expect(evacuees).toHaveLength(3);
			for (const e of evacuees) expect(e).not.toHaveProperty('booking_ref');
		});

		it('writes one evacuee per member, all pointing at the same household', async () => {
			const res = await POST(event(FAMILY));
			expect(res.status).toBe(201);

			const { household, evacuees } = writtenDocs();
			expect(evacuees).toHaveLength(3);
			for (const e of evacuees) {
				expect(e.household_id).toBe(household._id);
				expect(e.current_stay).toMatchObject({ status: 'pre_registered' });
				expect(e.registered_via).toBe('web');
			}
			expect((await res.json()).member_count).toBe(3);
		});

		it('writes the PDPA block decision onto every evacuee (FR-42)', async () => {
			const res = await POST(
				event({
					...FAMILY,
					...webConsentBody(3, { search_visible: false })
				})
			);
			expect(res.status).toBe(201);

			const { evacuees } = writtenDocs();
			expect(evacuees.map((e) => (e.consent as { given_by: string }).given_by)).toEqual([
				'self',
				'household_member',
				'household_member'
			]);
			for (const e of evacuees) {
				expect(e.schema_v).toBe(15);
				expect(e.consent).toMatchObject({ mode: 'full', health: true, channel: 'web' });
				expect(e.privacy).toEqual({ search_excluded: true });
			}
		});

		it('422s a decision without health consent and writes nothing', async () => {
			const res = await POST(event({ ...FAMILY, ...webConsentBody(3, { health: false }) }));
			expect(res.status).toBe(422);
			expect((await res.json()).error).toBe('INVALID_INPUT');
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});

		it('422s a basic-mode decision and writes nothing (D17)', async () => {
			const res = await POST(event({ ...FAMILY, ...webConsentBody(3, { mode: 'basic' }) }));
			expect(res.status).toBe(422);
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});

		it('422s a guardian-for decision and writes nothing (D21)', async () => {
			const res = await POST(event({ ...FAMILY, ...webConsentBody(3, { guardian_for: ['m2'] }) }));
			expect(res.status).toBe(422);
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});

		it('422s without the consent decision and writes nothing', async () => {
			const res = await POST(event({ ...FAMILY, consent: undefined }));
			expect(res.status).toBe(422);
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});

		it('422s when consent member keys do not match the members', async () => {
			const res = await POST(event({ ...FAMILY, ...webConsentBody(2) }));
			expect(res.status).toBe(422);
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});

		it('gives the phone and national id to the contact only', async () => {
			await POST(event(FAMILY));
			const { evacuees } = writtenDocs();

			expect(evacuees[0].phone).toBe('0812345678');
			expect(evacuees[0].person_id).toEqual({
				cardType: 'national_id',
				number: '1234567890121'
			});
			expect(evacuees[1].phone).toBeNull();
			expect((evacuees[1].person_id as { number?: string })?.number ?? '').toBe('');
		});

		it('keeps each member’s own vulnerability tags', async () => {
			await POST(event(FAMILY));
			const { evacuees } = writtenDocs();
			expect(evacuees[0].special_needs).toEqual([]);
			expect(evacuees[1].special_needs).toEqual(['ผู้สูงอายุ']);
			expect(evacuees[2].special_needs).toEqual(['เด็กเล็ก']);
		});

		it('records pets on the household (CR-016)', async () => {
			await POST(event(FAMILY));
			const { household } = writtenDocs();
			expect(household.pets).toEqual([
				{ species: 'dog', count: 1, notes: 'โกโก้', has_cage: true }
			]);
		});

		it('records assets on the household', async () => {
			await POST(event({ ...FAMILY, asset_description: 'สมุดบัญชีธนาคาร' }));
			const { household } = writtenDocs();
			expect(household.assets).toEqual({
				description: 'สมุดบัญชีธนาคาร',
				image_url: null
			});
		});

		// Species is a closed domain enum dog|cat|other (CR-137) — values outside
		// that set must 422 at the public booking boundary.
		it('422 when a pet species is outside dog|cat|other', async () => {
			const res = await POST(
				event({ ...FAMILY, pets: [{ species: 'rabbit', notes: 'กระต่าย', has_cage: false }] })
			);
			expect(res.status).toBe(422);
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});

		it('422 when a pet has no species selected', async () => {
			const res = await POST(event({ ...FAMILY, pets: [{ species: '', has_cage: false }] }));
			expect(res.status).toBe(422);
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});
	});

	it('502 when CouchDB rejects any row of the bulk write', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
		vi.mocked(bulkAsPublicWriter).mockResolvedValue({
			status: 201,
			failed: [{ id: 'evacuee:X', reason: 'forbidden' }],
			written: []
		});
		const res = await POST(event(VALID_BODY));
		expect(res.status).toBe(502);
		expect((await res.json()).error).toBe('WRITE_FAILED');
	});

	// `_bulk_docs` is per-row, not atomic. Without this, a rejected member leaves
	// the household (and any accepted member) durable — an orphan household, and
	// an evacuee holding occupancy for a booking reported as failed.
	it('rolls back the rows that did land when part of the bulk write is rejected', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
		vi.mocked(bulkAsPublicWriter).mockResolvedValue({
			status: 201,
			failed: [{ id: 'evacuee:X', reason: 'forbidden' }],
			written: [
				{ id: 'household:H1', rev: '1-a' },
				{ id: 'evacuee:E1', rev: '1-b' }
			]
		});

		const res = await POST(event(VALID_BODY));

		expect(res.status).toBe(502);
		expect(rollbackAsPublicWriter).toHaveBeenCalledWith('shelter_sh001', [
			{ id: 'household:H1', rev: '1-a' },
			{ id: 'evacuee:E1', rev: '1-b' }
		]);
	});

	it('does not attempt a rollback when nothing landed', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
		vi.mocked(bulkAsPublicWriter).mockResolvedValue({
			status: 503,
			failed: [{ id: 'household:H1', reason: 'HTTP 503' }],
			written: []
		});

		const res = await POST(event(VALID_BODY));

		expect(res.status).toBe(502);
		expect(rollbackAsPublicWriter).toHaveBeenCalledWith('shelter_sh001', []);
	});

	// CR-070 requires CAPTCHA on the public plane. A developer without Google keys
	// must still be able to run the flow, but a production deploy that forgets the
	// secret must be rejected rather than silently unguarded.
	describe('when SECRET_RECAPTCHA_KEY is a placeholder', () => {
		beforeEach(() => {
			mockEnv.SECRET_RECAPTCHA_KEY = 'google_secret_key';
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
		});

		it('500s in production rather than accepting an unguarded booking', async () => {
			mockAppEnv.dev = false;
			const res = await POST(event(VALID_BODY));
			expect(res.status).toBe(500);
			expect((await res.json()).error).toBe('SERVER_MISCONFIGURED');
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});

		it('skips verification in dev so the form is usable without Google keys', async () => {
			mockAppEnv.dev = true;
			const { captchaToken: _drop, ...noToken } = VALID_BODY;
			void _drop;

			const res = await POST(event(noToken));
			expect(res.status).toBe(201);
			expect(verifyToken).not.toHaveBeenCalled();
		});
	});

	it('never returns PII on the ticket (Public task DoD)', async () => {
		vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
		const body = await (await POST(event({ ...VALID_BODY, national_id: '1234567890121' }))).json();

		expect(Object.keys(body).sort()).toEqual([
			'booked_at',
			'code',
			'first_name',
			'member_count',
			'pet_count',
			'shelter_code',
			'shelter_name',
			'status',
			'success'
		]);
		const serialized = JSON.stringify(body);
		expect(serialized).not.toContain('0812345678');
		expect(serialized).not.toContain('1234567890121');
		expect(serialized).not.toContain('ใจดี'); // last name stays off the public ticket
	});

	describe('CR-112 Forecast gate + duplicate holds', () => {
		it('409 CAPACITY_EXCEEDED when Forecast + party exceeds capacity', async () => {
			vi.mocked(findMasterByCode).mockResolvedValue({
				...OPEN_SHELTER,
				capacity: 100
			} as never);
			vi.mocked(readForecastOccupancy).mockResolvedValue(99);

			const res = await POST(event({ ...VALID_BODY, members: [CONTACT, { ...CONTACT }] }));
			expect(res.status).toBe(409);
			expect((await res.json()).error).toBe('CAPACITY_EXCEEDED');
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});

		it('still books when Forecast fits under capacity', async () => {
			vi.mocked(findMasterByCode).mockResolvedValue({
				...OPEN_SHELTER,
				capacity: 100
			} as never);
			vi.mocked(readForecastOccupancy).mockResolvedValue(97);

			const res = await POST(event({ ...VALID_BODY, members: [CONTACT, { ...CONTACT }] }));
			expect(res.status).toBe(201);
			expect(bulkAsPublicWriter).toHaveBeenCalled();
		});

		it('201 when only the phone matches an existing hold (#1049 — shared phones allowed)', async () => {
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
			// The gate only reports a hold for the identity fields it is asked about.
			vi.mocked(findConflictingHold).mockImplementation(async (_code, identity) =>
				identity.phone === '0812345678'
					? { current_stay: { status: 'pre_registered' }, phone: '0812345678' }
					: null
			);

			const res = await POST(event(VALID_BODY));
			expect(res.status).toBe(201);
			expect(bulkAsPublicWriter).toHaveBeenCalled();
		});

		it('409 DUPLICATE_HOLD when a non-cancelled hold already matches the national id', async () => {
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
			vi.mocked(findConflictingHold).mockImplementation(async (_code, identity) =>
				identity.cardNumber === '1234567890121'
					? { current_stay: { status: 'pre_registered' }, phone: null }
					: null
			);

			const res = await POST(event({ ...VALID_BODY, national_id: '1234567890121' }));
			expect(res.status).toBe(409);
			expect((await res.json()).error).toBe('DUPLICATE_HOLD');
			expect(bulkAsPublicWriter).not.toHaveBeenCalled();
		});
	});

	describe('Issue #254 unified multi-person registration payload', () => {
		it('accepts shared unified payload and writes Couch Household + N Evacuees at pre_registered', async () => {
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);

			const unifiedPayload = {
				shelter_code: 'SH001',
				captchaToken: 'tok',
				members: [
					{
						first_name: 'สมเกียรติ',
						last_name: 'รักสงบ',
						gender: 'male',
						phone: '0811112222',
						person_id: { cardType: 'national_id', number: '1100000000008' }
					},
					{
						first_name: 'สมศรี',
						last_name: 'รักสงบ',
						gender: 'female',
						phone: null
					}
				],
				household: {
					housing_type: 'owned_house',
					residence_landmark: null,
					address_no: '99/1',
					subdistrict: 'คอหงส์',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					postal_code: '90110',
					pets: [{ species: 'dog', count: 1 }],
					vehicles: [{ type: 'car', license_plate: '1กข 9999' }],
					assets: { description: 'ทองคำแท่ง', image_url: null }
				}
			};

			const res = await POST(event(unifiedPayload));
			expect(res.status).toBe(201);
			const jsonBody = await res.json();
			expect(jsonBody.success).toBe(true);
			expect(jsonBody.status).toBe('pre_registered');
			expect(jsonBody.member_count).toBe(2);
			expect(jsonBody.pet_count).toBe(1);

			const { household, evacuees } = writtenDocs();
			expect(household.type).toBe('household');
			expect(household.status).toBe('pre_registered');
			expect(household.label).toBe('ครอบครัวสมเกียรติ รักสงบ');
			expect(evacuees).toHaveLength(2);
			expect(evacuees[0].current_stay).toMatchObject({ status: 'pre_registered' });
			expect(evacuees[0].registered_via).toBe('web');
			expect(evacuees[1].current_stay).toMatchObject({ status: 'pre_registered' });
			expect(evacuees[1].registered_via).toBe('web');
		});

		it('strips a client-supplied member booking_ref (CR-169 FR-61)', async () => {
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);

			const res = await POST(
				event({
					shelter_code: 'SH001',
					captchaToken: 'tok',
					members: [
						{
							first_name: 'สมเกียรติ',
							last_name: 'รักสงบ',
							gender: 'male',
							phone: '0811112222',
							person_id: { cardType: 'national_id', number: '1100000000008' },
							booking_ref: 'BK-SPOOF01'
						}
					],
					household: {
						housing_type: 'owned_house',
						address_no: '99/1',
						subdistrict: 'คอหงส์',
						district: 'หาดใหญ่',
						province: 'สงขลา',
						postal_code: '90110',
						pets: [],
						vehicles: [],
						assets: null
					}
				})
			);
			expect(res.status).toBe(201);

			const { evacuees } = writtenDocs();
			expect(evacuees).toHaveLength(1);
			expect(evacuees[0]).not.toHaveProperty('booking_ref');
		});

		it('persists member face photo and pet image_url as Couch image refs', async () => {
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);

			const unifiedPayload = {
				shelter_code: 'SH001',
				captchaToken: 'tok',
				members: [
					{
						first_name: 'สมเกียรติ',
						last_name: 'รักสงบ',
						gender: 'male',
						phone: '0811112222',
						person_id: { cardType: 'national_id', number: '1100000000008' },
						photo: 'image:01ARZ3NDEKTSV4RRFFQ69G5FAV'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '99/1',
					subdistrict: 'คอหงส์',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					postal_code: '90110',
					pets: [
						{
							species: 'dog',
							count: 1,
							image_url: 'image:01BX5ZZKBKACTAV9WEVGEMMVRZ'
						}
					],
					vehicles: [],
					assets: null
				}
			};

			const res = await POST(event(unifiedPayload));
			expect(res.status).toBe(201);

			const { household, evacuees } = writtenDocs();
			expect(evacuees[0].photo).toBe('image:01ARZ3NDEKTSV4RRFFQ69G5FAV');
			expect(household.pets).toEqual([
				{
					species: 'dog',
					count: 1,
					image_url: 'image:01BX5ZZKBKACTAV9WEVGEMMVRZ'
				}
			]);
		});

		it('422 when primary contact phone is missing in unified payload (create)', async () => {
			const invalidPayload = {
				shelter_code: 'SH001',
				captchaToken: 'tok',
				members: [
					{
						first_name: 'สมเกียรติ',
						last_name: 'รักสงบ',
						gender: 'male',
						phone: ''
					}
				],
				household: {
					address_no: '99/1',
					subdistrict: 'คอหงส์',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					postal_code: '90110',
					pets: [],
					vehicles: []
				}
			};

			const res = await POST(event(invalidPayload));
			expect(res.status).toBe(422);
			expect((await res.json()).error).toBe('INVALID_INPUT');
		});

		it('does not 422 for empty phone when join_match_token is present (token gate runs)', async () => {
			vi.mocked(findMasterByCode).mockResolvedValue(OPEN_SHELTER as never);
			verifyResidenceMatchToken.mockReturnValue(null);

			const joinPayload = {
				shelter_code: 'SH001',
				captchaToken: 'tok',
				join_match_token: 'bad.token',
				members: [
					{
						first_name: 'สมเกียรติ',
						last_name: 'รักสงบ',
						gender: 'male',
						phone: ''
					}
				],
				household: {
					address_no: '99/1',
					subdistrict: 'คอหงส์',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					postal_code: '90110',
					pets: [],
					vehicles: []
				}
			};

			const res = await POST(event(joinPayload));
			expect(res.status).toBe(400);
			expect((await res.json()).error).toBe('INVALID_JOIN_TOKEN');
		});
	});
});
