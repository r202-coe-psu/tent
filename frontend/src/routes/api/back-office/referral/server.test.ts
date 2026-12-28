/* eslint-disable no-restricted-imports */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET, POST } from './+server';
import { requireShelterScopeOrSA, adminRaw } from '$lib/server/couch-admin';
import { assertDestinationAcceptsReferrals } from '$lib/features/referrals/server/referral.server-repository';
import type { RequestEvent } from './$types';
import type { Referral } from '$lib/features/referrals/domain/referral.schema';

vi.mock('$lib/server/couch-admin', () => ({
	requireShelterScopeOrSA: vi.fn(),
	adminRaw: vi.fn(),
	ServiceError: class extends Error {
		constructor(
			public code: string,
			message: string
		) {
			super(message);
		}
	}
}));

const mockList = vi.fn();
const mockListPage = vi.fn();
const mockCreate = vi.fn();
const mockHasActiveReferral = vi.fn();

vi.mock('$lib/features/referrals/server/referral.server-repository', () => {
	class MockReferralServerRepository {
		list = mockList;
		listPage = mockListPage;
		create = mockCreate;
		hasActiveReferral = mockHasActiveReferral;
	}
	return {
		CouchDbReferralServerRepository: MockReferralServerRepository,
		assertDestinationAcceptsReferrals: vi.fn()
	};
});

function createMockEvent(
	searchParams: Record<string, string> = {},
	body: unknown = null,
	cookie: string | null = 'test_cookie'
): RequestEvent {
	const url = new URL('http://localhost/api/back-office/referral');
	for (const [k, v] of Object.entries(searchParams)) {
		url.searchParams.set(k, v);
	}
	return {
		request: {
			headers: {
				get: (key: string) => (key.toLowerCase() === 'cookie' ? cookie : null)
			},
			json: async () => body
		},
		url
	} as unknown as RequestEvent;
}

const sampleEvacuee = {
	_id: 'evacuee:1',
	type: 'evacuee',
	schema_v: 2,
	shelter_code: 'SH001',
	created_at: '2026-07-11T05:00:00.000Z',
	updated_at: '2026-07-11T05:00:00.000Z',
	created_by: 'seed',
	first_name: 'A',
	last_name: 'B',
	gender: 'male',
	phone: '0811111111',
	country: 'THAILAND',
	special_needs: [],
	household_id: null,
	current_stay: { status: 'active', zone: 'A', since: '2026-07-11T05:00:00.000Z' },
	privacy: { search_excluded: false },
	registered_via: 'app'
};

describe('BFF Referral List and Create Endpoints', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockHasActiveReferral.mockResolvedValue(false);
	});

	describe('GET /api/back-office/referral', () => {
		it('returns 403 when caller is not SA and not shelter_manager', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'staff_user',
				roles: ['registration_staff'],
				isSA: false,
				shelterCode: 'SH001'
			});

			const event = createMockEvent();
			const res = await GET(event);
			expect(res.status).toBe(403);
			const data = await res.json();
			expect(data.error).toContain('Requires shelter_manager, medical_staff or system_admin');
		});

		it('403 when shelter_manager is held in another shelter but not the active one (#477)', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'two_shelter_user',
				roles: [
					'shelter:SH001',
					'shelter:SH002',
					'SH001:registration_staff',
					'SH002:shelter_manager'
				],
				isSA: false,
				shelterCode: 'SH001'
			});

			const res = await GET(createMockEvent({ shelter_code: 'SH001' }));

			expect(res.status).toBe(403);
			expect(mockListPage).not.toHaveBeenCalled();
		});

		it('lists the shelter a multi-shelter manager picked, not the first one (#477)', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'two_shelter_user',
				roles: [
					'shelter:SH001',
					'shelter:SH002',
					'SH001:registration_staff',
					'SH002:shelter_manager'
				],
				isSA: false,
				shelterCode: 'SH001'
			});
			mockListPage.mockResolvedValue({ items: [], bookmark: null, hasMore: false });

			const res = await GET(createMockEvent({ shelter_code: 'SH002' }));

			expect(res.status).toBe(200);
			expect(mockListPage).toHaveBeenCalled();
		});

		it('400 when a multi-shelter manager names no shelter (#477)', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'two_shelter_user',
				roles: ['shelter:SH001', 'shelter:SH002', 'SH001:shelter_manager', 'SH002:shelter_manager'],
				isSA: false,
				shelterCode: 'SH001'
			});

			const res = await GET(createMockEvent());

			expect(res.status).toBe(400);
			expect(mockListPage).not.toHaveBeenCalled();
		});

		it('limits medical_staff to medical-emergency referrals (M5 D8, D16)', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'nurse',
				roles: ['shelter:SH001', 'SH001:medical_staff'],
				isSA: false,
				shelterCode: 'SH001'
			});
			mockListPage.mockResolvedValue({ items: [], bookmark: null, hasMore: false });

			const res = await GET(createMockEvent({ shelter_code: 'SH001' }));
			expect(res.status).toBe(200);
			expect(mockListPage.mock.calls[0][0]).toMatchObject({
				referral_types: ['medical-emergency']
			});
		});

		it.each(['capacity', 'resource'])(
			'gives medical_staff an empty list for referral_type=%s (CR-274 FR-4a)',
			async (type) => {
				vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
					name: 'nurse',
					roles: ['shelter:SH001', 'SH001:medical_staff'],
					isSA: false,
					shelterCode: 'SH001'
				});
				const res = await GET(createMockEvent({ shelter_code: 'SH001', referral_type: type }));
				expect(res.status).toBe(200);
				expect(await res.json()).toEqual({ items: [], bookmark: null, has_more: false });
				expect(mockListPage).not.toHaveBeenCalled();
			}
		);

		it('refuses a medical_staff create of a non-medical referral', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'nurse',
				roles: ['shelter:SH001', 'SH001:medical_staff'],
				isSA: false,
				shelterCode: 'SH001'
			});
			const res = await POST(
				createMockEvent(
					{ shelter_code: 'SH001' },
					{
						referral_type: 'resource',
						evacuee_id: 'evacuee:1',
						reason: 'x',
						urgency: 'normal',
						to_org: { name: 'อบต.' }
					}
				)
			);
			expect(res.status).toBe(403);
			expect(mockCreate).not.toHaveBeenCalled();
		});

		it('allows shelter_manager and lists referrals scoped to their shelter code', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'sm_user',
				roles: ['shelter_manager', 'shelter:SH002'],
				isSA: false,
				shelterCode: 'SH002'
			});

			const mockReferrals = [
				{
					_id: 'referral:1',
					type: 'referral',
					schema_v: 1,
					shelter_code: 'SH002',
					created_at: '2026-07-11T05:00:00.000Z',
					updated_at: '2026-07-11T05:00:00.000Z',
					created_by: 'sm_user',
					evacuee_id: 'evacuee:1',
					referral_type: 'medical-emergency',
					reason: 'x',
					urgency: 'normal',
					status: 'draft',
					timeline: {}
				}
			];
			mockListPage.mockResolvedValue({
				items: mockReferrals as unknown as Referral[],
				bookmark: 'bm-1',
				hasMore: true
			});

			const event = createMockEvent({ status: 'draft' });
			const res = await GET(event);
			expect(res.status).toBe(200);

			const data = await res.json();
			expect(data).toEqual({ items: mockReferrals, bookmark: 'bm-1', has_more: true });
			expect(mockListPage).toHaveBeenCalledWith({
				limit: 50,
				status: 'draft',
				referral_types: ['medical-emergency', 'capacity']
			});
		});

		describe('query params', () => {
			beforeEach(() => {
				vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
					name: 'sm_user',
					roles: ['shelter_manager', 'shelter:SH001'],
					isSA: false,
					shelterCode: 'SH001'
				});
				mockListPage.mockResolvedValue({ items: [], bookmark: null, hasMore: false });
			});

			it('defaults limit to 50 and passes bookmark/direction/sort through', async () => {
				const res = await GET(
					createMockEvent({ bookmark: 'abc', direction: 'incoming', sort: 'created_at_asc' })
				);
				expect(res.status).toBe(200);
				expect(mockListPage).toHaveBeenCalledWith({
					limit: 50,
					bookmark: 'abc',
					direction: 'incoming',
					sort: 'created_at_asc',
					referral_types: ['medical-emergency', 'capacity']
				});
				expect(await res.json()).toEqual({ items: [], bookmark: null, has_more: false });
			});

			it('accepts the limit bounds 1 and 200', async () => {
				expect((await GET(createMockEvent({ limit: '1' }))).status).toBe(200);
				expect((await GET(createMockEvent({ limit: '200' }))).status).toBe(200);
				expect(mockListPage).toHaveBeenLastCalledWith({
					limit: 200,
					referral_types: ['medical-emergency', 'capacity']
				});
			});

			it.each(['0', '201', '-1', '1.5', 'abc'])('rejects limit=%s with 400', async (limit) => {
				const res = await GET(createMockEvent({ limit }));
				expect(res.status).toBe(400);
				expect((await res.json()).error).toEqual(expect.any(String));
				expect(mockListPage).not.toHaveBeenCalled();
			});

			it('rejects an invalid status with 400', async () => {
				expect((await GET(createMockEvent({ status: 'bogus' }))).status).toBe(400);
			});

			it('rejects an invalid direction with 400', async () => {
				expect((await GET(createMockEvent({ direction: 'sideways' }))).status).toBe(400);
			});

			it('rejects an oversized bookmark with 400', async () => {
				expect((await GET(createMockEvent({ bookmark: 'x'.repeat(2001) }))).status).toBe(400);
			});

			it('passes dispatch_mode=m5 with medical-emergency only (CR-274 FR-4a)', async () => {
				const res = await GET(createMockEvent({ dispatch_mode: 'm5', direction: 'outgoing' }));
				expect(res.status).toBe(200);
				expect(mockListPage).toHaveBeenLastCalledWith({
					limit: 50,
					dispatch_mode: 'm5',
					direction: 'outgoing',
					referral_types: ['medical-emergency']
				});
			});

			it('passes dispatch_mode=tracking with medical-emergency only (CR-274 FR-4a)', async () => {
				const res = await GET(createMockEvent({ dispatch_mode: 'tracking' }));
				expect(res.status).toBe(200);
				expect(mockListPage).toHaveBeenLastCalledWith({
					limit: 50,
					dispatch_mode: 'tracking',
					referral_types: ['medical-emergency']
				});
			});

			it.each(['capacity', 'resource', 'medical-emergency'] as const)(
				'passes referral_type=%s as the only type for SM (CR-274 FR-4a, D-1e)',
				async (type) => {
					const res = await GET(createMockEvent({ referral_type: type }));
					expect(res.status).toBe(200);
					expect(mockListPage).toHaveBeenLastCalledWith({ limit: 50, referral_types: [type] });
				}
			);

			it('answers an empty page without a query when type and channel clash (CR-274 FR-4a)', async () => {
				const res = await GET(
					createMockEvent({ referral_type: 'capacity', dispatch_mode: 'tracking' })
				);
				expect(res.status).toBe(200);
				expect(await res.json()).toEqual({ items: [], bookmark: null, has_more: false });
				expect(mockListPage).not.toHaveBeenCalled();
			});

			it('leaves resource out of an evacuee lookup that names no type (CR-274 FR-4a)', async () => {
				await GET(createMockEvent({ evacuee_id: 'evacuee:1' }));
				expect(mockListPage).toHaveBeenLastCalledWith({
					limit: 50,
					evacuee_id: 'evacuee:1',
					referral_types: ['medical-emergency', 'capacity']
				});
			});

			it.each<Record<string, string>>([{ dispatch_mode: 'phone' }, { referral_type: 'bogus' }])(
				'rejects %o with 400',
				async (params) => {
					expect((await GET(createMockEvent(params))).status).toBe(400);
					expect(mockListPage).not.toHaveBeenCalled();
				}
			);
		});
	});

	describe('POST /api/back-office/referral', () => {
		it('creates a new draft referral successfully', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'sm_user',
				roles: ['shelter_manager', 'shelter:SH001'],
				isSA: false,
				shelterCode: 'SH001'
			});
			vi.mocked(adminRaw).mockResolvedValue({ status: 200, data: sampleEvacuee });

			const bodyInput = {
				evacuee_id: 'evacuee:1',
				to_org: {
					kind: 'hospital',
					name: 'General Hospital',
					contact: '02-123-4567'
				},
				reason: 'Medical treatment needed',
				urgency: 'urgent',
				notes: 'Patient requires constant monitoring'
			};

			const mockCreatedReferral = {
				_id: 'referral:01F8MECHJCZGWFCP',
				type: 'referral',
				schema_v: 1,
				shelter_code: 'SH001',
				created_at: '2026-07-11T05:00:00.000Z',
				updated_at: '2026-07-11T05:00:00.000Z',
				created_by: 'sm_user',
				status: 'draft',
				referral_type: 'medical-emergency',
				timeline: {},
				...bodyInput
			};

			mockCreate.mockResolvedValue(mockCreatedReferral as unknown as Referral);

			const event = createMockEvent({}, bodyInput);
			const res = await POST(event);
			expect(res.status).toBe(201);

			const data = await res.json();
			expect(data).toEqual(mockCreatedReferral);
			expect(mockCreate).toHaveBeenCalledWith(
				expect.objectContaining({ evacuee_id: 'evacuee:1' }),
				{ shelterCode: 'SH001', createdBy: 'sm_user' },
				{ first_name: 'A', last_name: 'B', gender: 'male' }
			);
		});

		it('returns 422 when evacuee_id is missing from the shelter DB', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'sm_user',
				roles: ['shelter_manager', 'shelter:SH001'],
				isSA: false,
				shelterCode: 'SH001'
			});
			vi.mocked(adminRaw).mockResolvedValue({ status: 404, data: { error: 'not_found' } });

			const event = createMockEvent(
				{},
				{
					evacuee_id: 'evacuee:missing',
					to_org: { kind: 'hospital', name: 'H' },
					reason: 'need care',
					urgency: 'normal'
				}
			);
			const res = await POST(event);
			expect(res.status).toBe(422);
			expect(mockCreate).not.toHaveBeenCalled();
		});

		it('returns 400 on validation failure', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'sm_user',
				roles: ['shelter_manager', 'shelter:SH001'],
				isSA: false,
				shelterCode: 'SH001'
			});

			// invalid schema input (missing evacuee_id and to_org)
			const event = createMockEvent({}, { urgency: 'high' });
			const res = await POST(event);
			expect(res.status).toBe(400);

			const data = await res.json();
			expect(data.error).toBe('Validation failed');
		});

		it('returns 422 on self-referral capacity request (FR-001)', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'sm_user',
				roles: ['shelter_manager', 'shelter:SH001'],
				isSA: false,
				shelterCode: 'SH001'
			});

			const event = createMockEvent(
				{},
				{
					referral_type: 'capacity',
					evacuee_id: 'evacuee:1',
					to_shelter_code: 'SH001',
					reason: 'Capacity transfer',
					urgency: 'normal'
				}
			);
			const res = await POST(event);
			expect(res.status).toBe(422);

			const data = await res.json();
			expect(data.error).toBe('ไม่สามารถส่งต่อผู้พักพิงไปยังศูนย์พักพิงเดียวกันได้');
		});

		it('returns 422 when the capacity destination no longer accepts referrals (CR-251 FR-17)', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'sm_user',
				roles: ['shelter_manager', 'shelter:SH001'],
				isSA: false,
				shelterCode: 'SH001'
			});
			vi.mocked(assertDestinationAcceptsReferrals).mockRejectedValueOnce(
				Object.assign(new Error('ศูนย์ปลายทางปิดรับการส่งต่อ'), { status: 422 })
			);

			const res = await POST(
				createMockEvent(
					{},
					{
						referral_type: 'capacity',
						evacuee_id: 'evacuee:1',
						to_shelter_code: 'SH002',
						reason: 'Capacity transfer',
						urgency: 'normal'
					}
				)
			);

			expect(res.status).toBe(422);
			expect(await res.json()).toEqual({ error: 'ศูนย์ปลายทางปิดรับการส่งต่อ' });
			expect(assertDestinationAcceptsReferrals).toHaveBeenCalledWith('SH002');
			expect(mockCreate).not.toHaveBeenCalled();
			expect(adminRaw).not.toHaveBeenCalled();
		});

		it('checks destination intake only for capacity referrals (CR-251 FR-20)', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'sm_user',
				roles: ['shelter_manager', 'shelter:SH001'],
				isSA: false,
				shelterCode: 'SH001'
			});
			vi.mocked(adminRaw).mockResolvedValue({ status: 200, data: sampleEvacuee });
			mockCreate.mockResolvedValue({ _id: 'referral:new' } as unknown as Referral);

			const res = await POST(
				createMockEvent(
					{},
					{
						evacuee_id: 'evacuee:1',
						to_org: { kind: 'hospital', name: 'General Hospital', contact: '02-123-4567' },
						reason: 'Medical treatment needed',
						urgency: 'urgent'
					}
				)
			);

			expect(res.status).toBe(201);
			expect(assertDestinationAcceptsReferrals).not.toHaveBeenCalled();
		});

		it('returns 409 when duplicate active referral exists (FR-002)', async () => {
			vi.mocked(requireShelterScopeOrSA).mockResolvedValue({
				name: 'sm_user',
				roles: ['shelter_manager', 'shelter:SH001'],
				isSA: false,
				shelterCode: 'SH001'
			});
			vi.mocked(adminRaw).mockResolvedValue({ status: 200, data: sampleEvacuee });
			mockHasActiveReferral.mockResolvedValue(true);

			const event = createMockEvent(
				{},
				{
					referral_type: 'capacity',
					evacuee_id: 'evacuee:1',
					to_shelter_code: 'SH002',
					reason: 'Capacity transfer',
					urgency: 'normal'
				}
			);
			const res = await POST(event);
			expect(res.status).toBe(409);

			const data = await res.json();
			expect(data.error).toBe(
				'ผู้พักพิงรายนี้มีคำร้องส่งต่อที่ยังดำเนินการอยู่ กรุณาปิดคำร้องเดิมก่อน'
			);
		});
	});
});
