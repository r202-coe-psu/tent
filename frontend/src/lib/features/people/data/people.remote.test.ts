// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createInMemoryRepository } from '$lib/db/in-memory-repository';
import { isAuditEntry } from '$lib/features/shared';

let mockShelterDb = 'shelter_sh001';
let memoryRepo = createInMemoryRepository();

vi.mock('$lib/db/shelter', () => ({
	getShelterCode: () => 'SH001',
	getShelterDb: () => mockShelterDb
}));

vi.mock('$lib/db/repository', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/db/repository')>();
	return {
		...actual,
		createRemoteRepository: () => memoryRepo
	};
});

import {
	PeopleRemoteRepository,
	peopleRepository,
	isRegistrationCompensationIncomplete
} from './people.remote';
import { UlidReservation } from '$lib/db/ulid-reservation';
import { mintConsentStamp } from '$lib/features/consent/server';
import type { Evacuee, EvacueeInput, Household, Medical } from '../domain/people';
import type { EvacueeSearchCursor, EvacueeSearchPage } from '../domain/evacuee-search';
import type { EvacueeSort } from '../domain/evacuee-sort';
import type { EvacueeFilters } from './people.repository';
import {
	createMovement,
	createKioskEvacueeFromCard,
	createKioskWalkInHousehold,
	type CardSnapshot,
	type EvacueeConsentWrite
} from '../domain/people';

const kioskConsent: EvacueeConsentWrite = {
	consent: {
		mode: 'full',
		health: false,
		...mintConsentStamp(new Date('2026-10-25T03:00:00.000Z')),
		channel: 'kiosk',
		given_by: 'self',
		giver_evacuee_id: null,
		recorded_verbally_by: null
	},
	searchExcluded: false
};

const ctx = { shelterCode: 'SH001', createdBy: 'tester' };

const isStoredDoc = (doc: unknown): doc is { _id: string; type: string } =>
	Boolean(doc && typeof doc === 'object');

function evInput(over: Partial<EvacueeInput> = {}): EvacueeInput {
	return {
		first_name: 'Somchai',
		last_name: 'Jaidee',
		gender: 'male',
		phone: '0812345678',
		...over
	};
}

describe('PeopleRemoteRepository', () => {
	let repo: PeopleRemoteRepository;

	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
		repo = new PeopleRemoteRepository('shelter_sh001');
	});

	describe('createEvacuee', () => {
		it('persists the evacuee and returns it with an _id, _rev and correct type', async () => {
			const saved = await repo.createEvacuee(evInput(), ctx);

			expect(saved.type).toBe('evacuee');
			expect(saved._id).toMatch(/^evacuee:/);
			expect(saved._rev).toBeDefined();
			expect(saved.shelter_code).toBe('SH001');
			expect(saved.created_by).toBe('tester');

			const fetched = await repo.getEvacuee(saved._id);
			expect(fetched?.first_name).toBe('Somchai');
			expect(fetched?.current_stay.status).toBe('pre_registered');
			expect(fetched?.privacy.search_excluded).toBe(false);
		});

		it('persists vulnerable_groups and special_needs independently', async () => {
			const saved = await repo.createEvacuee(
				evInput({
					vulnerable_groups: ['elderly', 'wheelchair'],
					special_needs: ['ใช้ออกซิเจน']
				}),
				ctx
			);

			expect(saved.vulnerable_groups).toEqual(['elderly_dependent', 'wheelchair']);
			expect(saved.special_needs).toEqual(['ใช้ออกซิเจน']);

			const fetched = await repo.getEvacuee(saved._id);
			expect(fetched?.vulnerable_groups).toEqual(['elderly_dependent', 'wheelchair']);
			expect(fetched?.special_needs).toEqual(['ใช้ออกซิเจน']);
		});

		it('hard-migrates legacy VG codes on updateEvacuee', async () => {
			const saved = await repo.createEvacuee(evInput({ vulnerable_groups: ['wheelchair'] }), ctx);
			const updated = await repo.updateEvacuee({
				...saved,
				vulnerable_groups: ['elderly', 'disabled']
			});
			expect(updated.vulnerable_groups).toEqual(['elderly_dependent', 'disability_other']);
		});

		it('writes a linked medical doc when medical fields are present', async () => {
			const saved = await repo.createEvacuee(
				evInput({ medical_conditions: ['diabetes'], medical_allergies: ['penicillin'] }),
				ctx
			);

			const medicals = await repo.listMedicals();
			expect(medicals).toHaveLength(1);
			expect(medicals[0].evacuee_id).toBe(saved._id);
		});

		it('does NOT write a medical doc when no medical fields are supplied', async () => {
			await repo.createEvacuee(evInput(), ctx);
			expect(await repo.listMedicals()).toHaveLength(0);
		});

		it('rejects assigning a new evacuee to a cancelled/checked-out household', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวปิดแล้ว', head_evacuee_id: null, status: 'cancelled' },
				ctx
			);

			await expect(
				repo.createEvacuee(evInput({ household_id: household._id }), ctx)
			).rejects.toThrow(/ยกเลิกหรือเช็คเอาต์แล้ว/);
			expect(await repo.listEvacuees()).toHaveLength(0);
		});

		it('rejects assigning a new evacuee to a non-existent household', async () => {
			await expect(
				repo.createEvacuee(evInput({ household_id: 'household:missing' }), ctx)
			).rejects.toThrow(/ไม่พบครอบครัวปลายทาง/);
		});

		it('allows assigning a new evacuee to an active household', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวเปิดอยู่', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);

			const saved = await repo.createEvacuee(evInput({ household_id: household._id }), ctx);
			expect(saved.household_id).toBe(household._id);
		});

		it('updates pre_registered evacuee details when registered with draft_id', async () => {
			const preRegEvacuee = await repo.createEvacuee(
				evInput({ first_name: 'บัตร', last_name: 'สแกน', registered_via: 'kiosk' }),
				ctx
			);

			const registered = await repo.createEvacuee(
				{
					...evInput({ first_name: 'สมชาย', last_name: 'สแกน', registered_via: 'kiosk' }),
					draft_id: preRegEvacuee._id
				},
				ctx
			);

			expect(registered._id).toBe(preRegEvacuee._id);
			expect(registered.first_name).toBe('สมชาย');
			expect(registered.current_stay.status).toBe('pre_registered');

			const fetched = await repo.getEvacuee(preRegEvacuee._id);
			expect(fetched?.current_stay.status).toBe('pre_registered');
		});
	});

	describe('updateMedical', () => {
		it('updates an existing medical record with a fresh revision', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const medical = await repo.createMedical(
				{
					evacuee_id: evacuee._id,
					conditions: ['asthma'],
					medications: [],
					allergies: [],
					track: 'normal'
				},
				ctx
			);

			const updated = await repo.updateMedical({
				...medical,
				conditions: ['asthma', 'diabetes'],
				blood_group: 'O'
			});

			expect(updated.conditions).toEqual(['asthma', 'diabetes']);
			expect(updated.blood_group).toBe('O');
			expect(updated._rev).not.toBe(medical._rev);
		});

		it('merges onto the existing document rather than overwriting fields a partial caller omits', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const medical = await repo.createMedical(
				{
					evacuee_id: evacuee._id,
					conditions: ['asthma'],
					medications: ['ventolin'],
					allergies: ['penicillin'],
					track: 'normal'
				},
				ctx
			);

			// Simulate a future caller that forgets to carry every field forward —
			// updateMedical must not let this wipe `allergies`/`medications`.
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			const { allergies: _dropped, ...partial } = medical;

			const updated = await repo.updateMedical({
				...partial,
				conditions: ['asthma', 'diabetes']
			} as Medical);

			expect(updated.conditions).toEqual(['asthma', 'diabetes']);
			expect(updated.medications).toEqual(['ventolin']);
			expect(updated.allergies).toEqual(['penicillin']);
		});
	});

	describe('scoped-by-evacuee/household lookups', () => {
		it('getMedicalByEvacuee returns only that evacuee’s medical record', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const other = await repo.createEvacuee(evInput({ first_name: 'Other' }), ctx);
			await repo.createMedical(
				{ evacuee_id: evacuee._id, conditions: ['asthma'], medications: [], allergies: [] },
				ctx
			);
			await repo.createMedical(
				{ evacuee_id: other._id, conditions: ['diabetes'], medications: [], allergies: [] },
				ctx
			);

			const found = await repo.getMedicalByEvacuee(evacuee._id);
			expect(found?.conditions).toEqual(['asthma']);
			expect(await repo.getMedicalByEvacuee('evacuee:missing')).toBeNull();
		});

		it('listScreeningsByEvacuee returns only that evacuee’s screenings', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const other = await repo.createEvacuee(evInput({ first_name: 'Other' }), ctx);
			await repo.createScreening({ evacuee_id: evacuee._id, symptoms: [], track: 'normal' }, ctx);
			await repo.createScreening({ evacuee_id: other._id, symptoms: [], track: 'normal' }, ctx);

			const screenings = await repo.listScreeningsByEvacuee(evacuee._id);
			expect(screenings).toHaveLength(1);
			expect(screenings[0].evacuee_id).toBe(evacuee._id);
		});

		it('listMovementsByEvacuee returns only that evacuee’s movement history', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัว', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			const evacuee = await repo.createEvacuee(
				evInput({ household_id: household._id, status: 'arriving' }),
				ctx
			);
			const other = await repo.createEvacuee(
				evInput({ first_name: 'Other', household_id: household._id, status: 'arriving' }),
				ctx
			);
			await repo.checkInEvacuee(evacuee, ctx, 'Zone A');
			await repo.checkInEvacuee(other, ctx, 'Zone A');

			const movements = await repo.listMovementsByEvacuee(evacuee._id);
			expect(movements).toHaveLength(1);
			expect(movements[0].evacuee_id).toBe(evacuee._id);
		});

		it('listHouseholdMembers returns only evacuees linked to that household', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัว', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			const otherHousehold = await repo.createHousehold(
				{ label: 'ครอบครัวอื่น', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			const member = await repo.createEvacuee(evInput({ household_id: household._id }), ctx);
			await repo.createEvacuee(evInput({ household_id: otherHousehold._id }), ctx);
			await repo.createEvacuee(evInput(), ctx);

			const members = await repo.listHouseholdMembers(household._id);
			expect(members).toHaveLength(1);
			expect(members[0]._id).toBe(member._id);
		});
	});

	describe('section patches', () => {
		it('merges evacuee section fields into the latest persisted revision', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);

			await repo.patchEvacuee(evacuee._id, { first_name: 'ชื่อใหม่' });
			await repo.patchEvacuee(evacuee._id, {
				emergency_contact: { name: 'ญาติ', phone: '0812345678', relation: 'มารดา' }
			});

			const saved = await repo.getEvacuee(evacuee._id);
			expect(saved?.first_name).toBe('ชื่อใหม่');
			expect(saved?.emergency_contact?.name).toBe('ญาติ');
		});

		it('merges household section fields without replacing unrelated values', async () => {
			const household = await repo.createHousehold({ label: 'ครอบครัวหนึ่ง' }, ctx);
			await repo.createEvacuee(evInput({ household_id: household._id }), ctx);

			await repo.patchHousehold(household._id, { province: 'เชียงใหม่' });
			await repo.patchHousehold(household._id, { head_evacuee_id: 'evacuee:test' });

			const saved = await repo.getHousehold(household._id);
			expect(saved?.province).toBe('เชียงใหม่');
			expect(saved?.head_evacuee_id).toBe('evacuee:test');
		});
	});

	describe('closed households are read-only (CR-112 A1)', () => {
		const input = (label: string) => ({
			label,
			head_evacuee_id: null,
			status: 'pre_registered' as const,
			municipality_zone: null,
			community: null,
			pets: [],
			vehicles: []
		});

		/** A family of one, merged into another family. */
		async function mergedPair() {
			const source = await repo.createHousehold(input('ต้นทาง'), ctx);
			const target = await repo.createHousehold(input('ปลายทาง'), ctx);
			await repo.createEvacuee(evInput({ household_id: source._id }), ctx);
			await repo.createEvacuee(evInput({ household_id: target._id }), ctx);
			await repo.mergeHouseholds(source._id, target._id, ctx);
			return { source: (await repo.getHousehold(source._id))!, target };
		}

		async function cancelledHousehold() {
			const household = await repo.createHousehold(input('ยกเลิก'), ctx);
			const member = await repo.createEvacuee(evInput({ household_id: household._id }), ctx);
			await repo.cancelPreRegistration(household._id, ctx);
			return { household: (await repo.getHousehold(household._id))!, member };
		}

		it('refuses to patch a merged household and keeps it merged', async () => {
			const { source } = await mergedPair();

			await expect(repo.patchHousehold(source._id, { province: 'สงขลา' })).rejects.toThrow(
				/เปิดดูได้อย่างเดียว/
			);
			expect((await repo.getHousehold(source._id))?.status).toBe('merged');
		});

		it('refuses to update a cancelled household', async () => {
			const { household } = await cancelledHousehold();

			await expect(repo.updateHousehold({ ...household, province: 'สงขลา' })).rejects.toThrow(
				/เปิดดูได้อย่างเดียว/
			);
			expect((await repo.getHousehold(household._id))?.province).toBeNull();
		});

		it('refuses to merge into or out of a closed household and moves nobody', async () => {
			const { source: merged } = await mergedPair();
			const { household: cancelled, member } = await cancelledHousehold();
			const open = await repo.createHousehold(input('เปิดอยู่'), ctx);
			const guest = await repo.createEvacuee(evInput({ household_id: open._id }), ctx);

			await expect(repo.mergeHouseholds(open._id, merged._id, ctx)).rejects.toThrow();
			await expect(repo.mergeHouseholds(open._id, cancelled._id, ctx)).rejects.toThrow();
			await expect(repo.mergeHouseholds(cancelled._id, open._id, ctx)).rejects.toThrow();

			expect((await repo.getEvacuee(guest._id))?.household_id).toBe(open._id);
			expect((await repo.getEvacuee(member._id))?.household_id).toBe(cancelled._id);
		});

		it('keeps a merged household merged when a person still linked to it is saved', async () => {
			const { source } = await mergedPair();
			const stray = await repo.createEvacuee(evInput(), ctx);
			await memoryRepo.put({ ...stray, household_id: source._id });

			await repo.patchEvacuee(stray._id, { first_name: 'ชื่อใหม่' });

			expect((await repo.getHousehold(source._id))?.status).toBe('merged');
		});

		it('reopens a cancelled household when a member stay is reverted, and lets members move out', async () => {
			const { household, member } = await cancelledHousehold();
			const other = await repo.createHousehold(input('บ้านใหม่'), ctx);
			await repo.revertEvacueeStatus(member, ctx, 'pre_registered', 'ยกเลิกผิดคน');
			expect((await repo.getHousehold(household._id))?.status).toBe('pre_registered');
			await repo.patchHousehold(household._id, { province: 'สงขลา' });

			const second = await cancelledHousehold();
			await repo.patchEvacuee(second.member._id, { household_id: other._id });
			expect((await repo.getEvacuee(second.member._id))?.household_id).toBe(other._id);
		});
	});

	describe('mergeHouseholds', () => {
		it('does not add the pets twice when a failed merge is tried again', async () => {
			const base = { head_evacuee_id: null, status: 'pre_registered' as const };
			const source = await repo.createHousehold(
				{
					...base,
					label: 'ต้นทาง',
					pets: [{ species: 'cat', count: 1 }],
					vehicles: [{ type: 'car', license_plate: 'กก 1' }]
				},
				ctx
			);
			const target = await repo.createHousehold({ ...base, label: 'ปลายทาง' }, ctx);
			await repo.createEvacuee(evInput({ household_id: source._id }), ctx);
			await repo.createEvacuee(evInput({ household_id: target._id }), ctx);

			const real = { put: memoryRepo.put, bulkDocs: memoryRepo.bulkDocs };
			const refuseMerged = (docs: unknown[]) => {
				if ((docs as { status?: string }[]).some((d) => d.status === 'merged')) {
					throw new Error('เครือข่ายขัดข้อง');
				}
			};
			memoryRepo.put = async (doc) => (refuseMerged([doc]), real.put(doc));
			memoryRepo.bulkDocs = async (docs) => (refuseMerged(docs), real.bulkDocs(docs));
			await expect(repo.mergeHouseholds(source._id, target._id, ctx)).rejects.toThrow();

			Object.assign(memoryRepo, real);
			await repo.mergeHouseholds(source._id, target._id, ctx);

			const merged = await repo.getHousehold(target._id);
			expect(merged?.pets).toHaveLength(1);
			expect(merged?.vehicles).toHaveLength(1);
			expect((await repo.getHousehold(source._id))?.status).toBe('merged');
		});

		describe('when someone else saves a family at the same moment', () => {
			async function pair() {
				const base = { head_evacuee_id: null, status: 'pre_registered' as const };
				const source = await repo.createHousehold(
					{ ...base, label: 'ต้นทาง', pets: [{ species: 'cat', count: 1 }] },
					ctx
				);
				const target = await repo.createHousehold({ ...base, label: 'ปลายทาง' }, ctx);
				await repo.createEvacuee(evInput({ household_id: source._id }), ctx);
				await repo.createEvacuee(evInput({ household_id: target._id }), ctx);
				return { source: source._id, target: target._id };
			}

			/**
			 * Someone else saves a family right before each of the next `times` merge writes. Like the
			 * real `bulkDocs`, a conflicting document comes back unsaved instead of throwing.
			 */
			function raceOn(ids: string[], times = 1, change: Partial<Household> = {}) {
				const bulk = memoryRepo.bulkDocs.bind(memoryRepo);
				memoryRepo.bulkDocs = async (docs) => {
					if (times-- <= 0) return bulk(docs);
					for (const id of ids) {
						const doc = (await memoryRepo.get<Household>(id))!;
						await memoryRepo.put({ ...doc, ...change });
					}
					return Promise.all(
						docs.map(async (doc) => (ids.includes(doc._id) ? doc : await memoryRepo.put(doc)))
					);
				};
			}
			const pets = async (id: string) =>
				(await repo.getHousehold(id))!.pets!.map((pet) => pet.species);

			it.each([
				['source', ['source']],
				['target', ['target']],
				['source and target', ['source', 'target']]
			] as const)(
				'starts over and moves everything once when the %s lost',
				async (_name, sides) => {
					const ids = await pair();
					raceOn(sides.map((side) => ids[side]));

					await repo.mergeHouseholds(ids.source, ids.target, ctx);

					expect(await repo.getHousehold(ids.source)).toMatchObject({
						status: 'merged',
						merged_to_household_id: ids.target
					});
					expect(await pets(ids.target)).toEqual(['cat']);
				}
			);

			it('takes along a pet that reaches the source during the merge', async () => {
				const ids = await pair();
				raceOn([ids.source], 1, {
					pets: [
						{ species: 'cat', count: 1 },
						{ species: 'dog', count: 1 }
					]
				});

				await repo.mergeHouseholds(ids.source, ids.target, ctx);

				expect(await pets(ids.target)).toEqual(['cat', 'dog']);
			});

			it('still moves the pets when an edit closes the emptied source during the merge', async () => {
				const ids = await pair();
				const bulk = memoryRepo.bulkDocs.bind(memoryRepo);
				let edited = false;
				memoryRepo.bulkDocs = async (docs) => {
					if (edited) return bulk(docs);
					edited = true;
					const closed = await repo.patchHousehold(ids.source, { address_no: '7' });
					expect(closed.status).toBe('cancelled');
					return Promise.all(
						docs.map(async (doc) => (doc._id === ids.source ? doc : await memoryRepo.put(doc)))
					);
				};

				await repo.mergeHouseholds(ids.source, ids.target, ctx);

				expect((await repo.getHousehold(ids.source))?.status).toBe('merged');
				expect(await pets(ids.target)).toEqual(['cat']);
			});

			it('takes along a person who reaches the source during the merge', async () => {
				const ids = await pair();
				const late = await repo.createEvacuee(evInput(), ctx);
				const bulk = memoryRepo.bulkDocs.bind(memoryRepo);
				memoryRepo.bulkDocs = async (docs) => {
					await memoryRepo.put({ ...late, household_id: ids.source });
					return bulk(docs);
				};

				const { mergedMembers } = await repo.mergeHouseholds(ids.source, ids.target, ctx);

				expect((await repo.getEvacuee(late._id))?.household_id).toBe(ids.target);
				expect(mergedMembers).toHaveLength(2);
			});

			it.each(['source', 'target'] as const)(
				'leaves both families open and unchanged when the %s keeps losing',
				async (side) => {
					const ids = await pair();
					raceOn([ids[side]], 99);

					await expect(repo.mergeHouseholds(ids.source, ids.target, ctx)).rejects.toThrow(
						/ลองใหม่/
					);

					const source = (await repo.getHousehold(ids.source))!;
					expect(source.status).not.toBe('merged');
					expect(source.merged_to_household_id ?? null).toBeNull();
					expect(await pets(ids.source)).toEqual(['cat']);
					expect(await pets(ids.target)).toEqual([]);
				}
			);

			it.each(['source', 'target'] as const)(
				'says to check the belongings when the %s half cannot be undone',
				async (landed) => {
					const ids = await pair();
					raceOn([ids[landed === 'source' ? 'target' : 'source']]);
					const put = memoryRepo.put.bind(memoryRepo);
					memoryRepo.put = async (doc) => {
						const undoing = doc._id === ids[landed] && (doc as { _rev?: string })._rev === halfRev;
						if (undoing) throw new Error('offline');
						return put(doc);
					};
					let halfRev: string | undefined;
					const bulk = memoryRepo.bulkDocs;
					memoryRepo.bulkDocs = async (docs) => {
						const saved = await bulk(docs);
						halfRev = saved.find((doc) => doc._id === ids[landed])!._rev;
						return saved;
					};

					await expect(repo.mergeHouseholds(ids.source, ids.target, ctx)).rejects.toThrow(
						/ตรวจสัตว์เลี้ยงและยานพาหนะ/
					);
				}
			);

			it('brings the target up to date even when the belongings could not be moved', async () => {
				const ids = await pair();
				const [member] = await repo.listHouseholdMembers(ids.source);
				await memoryRepo.put({
					...member,
					current_stay: { ...member.current_stay, status: 'active' as const, zone: 'A1' }
				});
				raceOn([ids.source], 99);

				await expect(repo.mergeHouseholds(ids.source, ids.target, ctx)).rejects.toThrow(
					/สมาชิกย้ายแล้ว/
				);

				const target = await repo.getHousehold(ids.target);
				expect(target?.status).toBe('checked_in');
				expect(target?.head_evacuee_id).not.toBeNull();
			});

			it('brings the target up to date when moving the members stops halfway', async () => {
				const ids = await pair();
				const [first] = await repo.listHouseholdMembers(ids.source);
				await memoryRepo.put({
					...first,
					current_stay: { ...first.current_stay, status: 'active' as const, zone: 'A1' }
				});
				await repo.createEvacuee(evInput({ household_id: ids.source }), ctx);
				const last = (await repo.listHouseholdMembers(ids.source)).at(-1)!;
				const put = memoryRepo.put.bind(memoryRepo);
				memoryRepo.put = async (doc) => {
					if (doc._id === last._id) throw new Error('offline');
					return put(doc);
				};

				await expect(repo.mergeHouseholds(ids.source, ids.target, ctx)).rejects.toThrow('offline');

				expect((await repo.getEvacuee(first._id))?.household_id).toBe(ids.target);
				expect((await repo.getHousehold(ids.target))?.status).toBe('checked_in');
			});

			it('brings the target up to date when a late member cannot be moved', async () => {
				const ids = await pair();
				const [member] = await repo.listHouseholdMembers(ids.source);
				await memoryRepo.put({
					...member,
					current_stay: { ...member.current_stay, status: 'active' as const, zone: 'A1' }
				});
				const list = repo.listHouseholdMembers.bind(repo);
				let reads = 0;
				vi.spyOn(repo, 'listHouseholdMembers').mockImplementation(async (id) => {
					if (id === ids.source && ++reads === 2) throw new Error('offline');
					return list(id);
				});

				await expect(repo.mergeHouseholds(ids.source, ids.target, ctx)).rejects.toThrow('offline');

				expect((await repo.getHousehold(ids.target))?.status).toBe('checked_in');
			});

			it('finishes when the write landed but its answer was lost and the resend conflicted', async () => {
				const ids = await pair();
				const bulk = memoryRepo.bulkDocs.bind(memoryRepo);
				memoryRepo.bulkDocs = async (docs) => {
					await bulk(docs);
					return docs;
				};

				await repo.mergeHouseholds(ids.source, ids.target, ctx);

				expect((await repo.getHousehold(ids.source))?.status).toBe('merged');
				expect(await pets(ids.target)).toEqual(['cat']);
			});
		});

		it('getOpenHousehold follows merges, and stays put when the target is gone', async () => {
			const base = { head_evacuee_id: null, status: 'pre_registered' as const };
			const source = await repo.createHousehold({ ...base, label: 'ต้นทาง' }, ctx);
			const target = await repo.createHousehold({ ...base, label: 'ปลายทาง' }, ctx);
			expect((await repo.getOpenHousehold(source._id))?._id).toBe(source._id);

			await memoryRepo.put({
				...source,
				status: 'merged',
				merged_to_household_id: target._id
			});
			expect((await repo.getOpenHousehold(source._id))?._id).toBe(target._id);

			const get = memoryRepo.get.bind(memoryRepo);
			memoryRepo.get = async (id) => {
				if (id === target._id) throw new Error('offline');
				return get(id);
			};
			await expect(repo.getOpenHousehold(source._id)).rejects.toThrow('offline');
			memoryRepo.get = get;

			await memoryRepo.remove(target);
			expect((await repo.getOpenHousehold(source._id))?._id).toBe(source._id);
			expect(await repo.getOpenHousehold('household:none')).toBeNull();
		});
	});

	describe('household membership invariant', () => {
		it('rejects moving the head away from an active household with other members', async () => {
			const first = await repo.createEvacuee(evInput({ first_name: 'First' }), ctx);
			const second = await repo.createEvacuee(evInput({ first_name: 'Second' }), ctx);
			const oldHousehold = await repo.createHousehold(
				{ label: 'ครอบครัวเดิม', head_evacuee_id: first._id, status: 'checked_in' },
				ctx
			);
			const targetHousehold = await repo.createHousehold(
				{ label: 'ครอบครัวใหม่', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			const linkedFirst = await repo.updateEvacuee({ ...first, household_id: oldHousehold._id });
			await repo.updateEvacuee({ ...second, household_id: oldHousehold._id });

			await expect(
				repo.updateEvacuee({ ...linkedFirst, household_id: targetHousehold._id })
			).rejects.toThrow(/ยังมีสมาชิกอื่นอยู่/);
			expect((await repo.getEvacuee(first._id))?.household_id).toBe(oldHousehold._id);
		});

		it('allows a non-head to leave after head transfer (CR-106)', async () => {
			const first = await repo.createEvacuee(evInput({ first_name: 'First' }), ctx);
			const second = await repo.createEvacuee(evInput({ first_name: 'Second' }), ctx);
			const oldHousehold = await repo.createHousehold(
				{ label: 'ครอบครัวเดิม', head_evacuee_id: first._id, status: 'checked_in' },
				ctx
			);
			const targetHousehold = await repo.createHousehold(
				{ label: 'ครอบครัวใหม่', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			await repo.updateEvacuee({ ...first, household_id: oldHousehold._id });
			const linkedSecond = await repo.updateEvacuee({
				...second,
				household_id: oldHousehold._id
			});

			const moved = await repo.updateEvacuee({
				...linkedSecond,
				household_id: targetHousehold._id
			});
			expect(moved.household_id).toBe(targetHousehold._id);
			expect((await repo.getEvacuee(first._id))?.household_id).toBe(oldHousehold._id);
		});

		it('rejects removing the head from an active household with other members', async () => {
			const first = await repo.createEvacuee(evInput({ first_name: 'First' }), ctx);
			const second = await repo.createEvacuee(evInput({ first_name: 'Second' }), ctx);
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวเดิม', head_evacuee_id: first._id, status: 'checked_in' },
				ctx
			);
			await repo.patchEvacuee(first._id, { household_id: household._id });
			await repo.patchEvacuee(second._id, { household_id: household._id });

			await expect(repo.patchEvacuee(first._id, { household_id: null })).rejects.toThrow(
				/ยังมีสมาชิกอื่นอยู่/
			);
			expect((await repo.getEvacuee(first._id))?.household_id).toBe(household._id);
		});

		it('moves a solo member and cancels the old household using fresh persisted data', async () => {
			const member = await repo.createEvacuee(evInput(), ctx);
			const oldHousehold = await repo.createHousehold(
				{ label: 'ครอบครัวเดิม', head_evacuee_id: member._id, status: 'checked_in' },
				ctx
			);
			const targetHousehold = await repo.createHousehold(
				{ label: 'ครอบครัวใหม่', head_evacuee_id: member._id, status: 'checked_in' },
				ctx
			);
			const linked = await repo.updateEvacuee({ ...member, household_id: oldHousehold._id });

			const moved = await repo.updateEvacuee({ ...linked, household_id: targetHousehold._id });

			expect(moved.household_id).toBe(targetHousehold._id);
			const cancelledHousehold = await repo.getHousehold(oldHousehold._id);
			expect(cancelledHousehold?.status).toBe('cancelled');
			expect(cancelledHousehold?.head_evacuee_id).toBeNull();
		});
	});

	describe('household history and derived status (CR-112 A2)', () => {
		it('keeps checked-out households available for direct profile/edit lookups', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวเก่า', head_evacuee_id: null, status: 'checked_out' },
				ctx
			);

			expect((await repo.listHouseholds()).map((item) => item._id)).toContain(household._id);
			expect((await repo.listHouseholdsPaginated(1, 10)).items.map((item) => item._id)).toContain(
				household._id
			);
		});

		it('ignores free-form status overrides on updateHousehold', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวเก่า', head_evacuee_id: null, status: 'checked_out' },
				ctx
			);

			const updated = await repo.updateHousehold({ ...household, status: 'checked_in' });
			// No members → derived cancelled; client status is not authoritative.
			expect(updated.status).toBe('cancelled');
		});

		it('requires checkout_destination when derived status is checked_out', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวทดสอบ', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			const member = await repo.createEvacuee(
				evInput({ first_name: 'Out', household_id: household._id, status: 'checked_out' }),
				ctx
			);
			await repo.updateEvacuee({ ...member, household_id: household._id });

			await expect(
				repo.updateHousehold({ ...household, checkout_destination: null })
			).rejects.toThrow(/ต้องระบุปลายทาง/);
		});

		it('rejects checked_out derive when destination type lacks required sub-field', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวทดสอบ', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			const member = await repo.createEvacuee(
				evInput({ first_name: 'Out', household_id: household._id, status: 'checked_out' }),
				ctx
			);
			await repo.updateEvacuee({ ...member, household_id: household._id });

			await expect(
				repo.updateHousehold({
					...household,
					checkout_destination: { type: 'transferred_shelter' }
				})
			).rejects.toThrow(/ชื่อ\/รหัสสถานที่ปลายทาง/);
		});

		it('accepts derived checked_out with a valid checkout_destination', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวทดสอบ', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			const member = await repo.createEvacuee(
				evInput({ first_name: 'Out', household_id: household._id, status: 'checked_out' }),
				ctx
			);
			await repo.updateEvacuee({ ...member, household_id: household._id });

			const updated = await repo.updateHousehold({
				...household,
				checkout_destination: { type: 'returned_home' }
			});

			expect(updated.status).toBe('checked_out');
			expect(updated.checkout_destination?.type).toBe('returned_home');
		});

		it('derives checked_in after Zone Arrival Confirmation on a member', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวทดสอบ', head_evacuee_id: null, status: 'arriving' },
				ctx
			);
			const member = await repo.createEvacuee(
				evInput({ first_name: 'In', household_id: household._id, status: 'arriving' }),
				ctx
			);
			await repo.checkInEvacuee(member, ctx, 'Z1');
			const afterCheckIn = await repo.getHousehold(household._id);
			expect(afterCheckIn?.status).toBe('checked_in');

			const active = await repo.getEvacuee(member._id);
			await repo.confirmRoom(active!, ctx);
			const afterConfirm = await repo.getHousehold(household._id);
			expect(afterConfirm?.status).toBe('checked_in');
		});
	});

	describe('searchEvacuees', () => {
		beforeEach(async () => {
			await repo.createEvacuee(
				evInput({
					first_name: 'Somchai',
					last_name: 'Jaidee',
					phone: '0812345678',
					person_id: { cardType: 'national_id', number: '1103700123456' }
				}),
				ctx
			);
			await repo.createEvacuee(
				evInput({ first_name: 'Malee', last_name: 'Suksan', phone: '0899999999' }),
				ctx
			);
			await repo.createEvacuee(
				evInput({
					first_name: 'Emergency',
					last_name: 'Contact',
					phone: null,
					emergency_contact: {
						name: 'ญาติ',
						phone: '0823456789',
						relation: 'ญาติ'
					}
				}),
				ctx
			);
		});

		it('returns [] for an empty query', async () => {
			expect(await repo.searchEvacuees('   ')).toEqual([]);
		});

		it('matches on full name (case-insensitive)', async () => {
			const hits = await repo.searchEvacuees('SOMCHAI jaidee');
			expect(hits).toHaveLength(1);
		});

		it('matches a phone number with or without formatting', async () => {
			const hits = await repo.searchEvacuees('081-234-5678');
			expect(hits).toHaveLength(1);
			expect(hits[0].first_name).toBe('Somchai');
		});

		it('matches +66 input against an emergency-contact phone', async () => {
			const hits = await repo.searchEvacuees('+66 82 345 6789');
			expect(hits).toHaveLength(1);
			expect(hits[0].first_name).toBe('Emergency');
		});

		it('searchEvacueesMany answers every query from one evacuee scan', async () => {
			const scan = vi.spyOn(memoryRepo, 'allByType');
			const hits = await repo.searchEvacueesMany([
				'0812345678',
				' Malee Suksan ',
				'nobody',
				'0812345678'
			]);

			expect(scan).toHaveBeenCalledTimes(1);
			expect([...hits.keys()]).toEqual(['0812345678', 'Malee Suksan', 'nobody']);
			expect(hits.get('0812345678')?.map((e) => e.first_name)).toEqual(['Somchai']);
			expect(hits.get('Malee Suksan')?.map((e) => e.first_name)).toEqual(['Malee']);
			expect(hits.get('nobody')).toEqual([]);
		});

		it('searchEvacueesMany skips the scan when every query is blank', async () => {
			const scan = vi.spyOn(memoryRepo, 'allByType');
			expect((await repo.searchEvacueesMany(['', '  '])).size).toBe(0);
			expect(scan).not.toHaveBeenCalled();
		});
	});

	describe('searchEvacueesPage', () => {
		let somchai: Evacuee;
		let emergency: Evacuee;
		let passport: Evacuee;

		const names = (items: readonly Evacuee[]) => items.map((e) => e.first_name).sort();

		const drain = async (query: string, pageSize: number): Promise<Evacuee[]> => {
			const all: Evacuee[] = [];
			let cursor: EvacueeSearchCursor | null = null;
			do {
				const page: EvacueeSearchPage = await repo.searchEvacueesPage(query, { cursor, pageSize });
				all.push(...page.items);
				cursor = page.nextCursor;
			} while (cursor);
			return all;
		};

		beforeEach(async () => {
			somchai = await repo.createEvacuee(
				evInput({
					first_name: 'Somchai',
					last_name: 'Jaidee',
					nickname: 'Chai',
					phone: '0812345678',
					person_id: { cardType: 'national_id', number: '1103700123456' }
				}),
				ctx
			);
			await repo.createEvacuee(
				evInput({ first_name: 'Malee', last_name: 'Suksan', phone: '0899999999' }),
				ctx
			);
			emergency = await repo.createEvacuee(
				evInput({
					first_name: 'Emergency',
					last_name: 'Somboon',
					phone: null,
					emergency_contact: { name: 'ญาติ', phone: '0823456789', relation: 'ญาติ' }
				}),
				ctx
			);
			passport = await repo.createEvacuee(
				evInput({
					first_name: 'Traveller',
					last_name: 'Smith',
					phone: '0855555555',
					person_id: { cardType: 'passport', number: 'AA1234567' }
				}),
				ctx
			);
		});

		it('never loads the whole shelter, for any kind of query', async () => {
			const scan = vi.spyOn(memoryRepo, 'allByType');
			for (const q of [
				'Som',
				'Somchai Jai',
				'0812',
				'+66 81-234',
				'1103700123456',
				'AA1234567',
				somchai._id,
				'   '
			]) {
				await repo.searchEvacueesPage(q);
			}
			expect(scan).not.toHaveBeenCalled();
		});

		it('does no I/O for an empty query', async () => {
			const find = vi.spyOn(memoryRepo, 'findPage');
			const get = vi.spyOn(memoryRepo, 'get');
			expect(await repo.searchEvacueesPage('  ')).toEqual({ items: [], nextCursor: null });
			expect(find).not.toHaveBeenCalled();
			expect(get).not.toHaveBeenCalled();
		});

		it('matches one word as a prefix of first name, last name or nickname', async () => {
			expect(names((await repo.searchEvacueesPage('Som')).items)).toEqual(['Emergency', 'Somchai']);
			expect(names((await repo.searchEvacueesPage('Chai')).items)).toEqual(['Somchai']);
			expect(names((await repo.searchEvacueesPage('Sux')).items)).toEqual([]);
			expect(names((await repo.searchEvacueesPage('Suk')).items)).toEqual(['Malee']);
		});

		it('matches several words as first-name prefix and last-name prefix', async () => {
			expect(names((await repo.searchEvacueesPage('Somchai Jai')).items)).toEqual(['Somchai']);
			expect(names((await repo.searchEvacueesPage('Som Jai')).items)).toEqual(['Somchai']);
			expect(names((await repo.searchEvacueesPage('Jaidee Somchai')).items)).toEqual([]);
		});

		it('matches a phone prefix on the own phone, formatted or international', async () => {
			expect(names((await repo.searchEvacueesPage('081-234')).items)).toEqual(['Somchai']);
			expect(names((await repo.searchEvacueesPage('+66 81-234')).items)).toEqual(['Somchai']);
		});

		it('matches a phone prefix on the emergency-contact phone', async () => {
			const { items } = await repo.searchEvacueesPage('0823');
			expect(items.map((e) => e._id)).toEqual([emergency._id]);
		});

		it('matches a card only by its exact number', async () => {
			expect(names((await repo.searchEvacueesPage('1103700123456')).items)).toEqual(['Somchai']);
			expect(names((await repo.searchEvacueesPage('1-1037-00123-45-6')).items)).toEqual([
				'Somchai'
			]);
			expect((await repo.searchEvacueesPage('110370012345')).items).toEqual([]);
			expect(names((await repo.searchEvacueesPage('AA1234567')).items)).toEqual(['Traveller']);
			expect(names((await repo.searchEvacueesPage('aa1234567')).items)).toEqual(['Traveller']);
			expect((await repo.searchEvacueesPage('AA12345')).items).toEqual([]);
		});

		it('resolves a scan with one get and no index query', async () => {
			const find = vi.spyOn(memoryRepo, 'findPage');
			const get = vi.spyOn(memoryRepo, 'get');
			const bare = passport._id.slice('evacuee:'.length);

			for (const raw of [`/onsite/zoning/${passport._id}`, bare.toLowerCase(), passport._id]) {
				const page = await repo.searchEvacueesPage(raw);
				expect(page.items.map((e) => e._id)).toEqual([passport._id]);
				expect(page.nextCursor).toBeNull();
			}
			expect(get).toHaveBeenCalledTimes(3);
			expect(find).not.toHaveBeenCalled();
		});

		it('answers an unknown scan with no items', async () => {
			const page = await repo.searchEvacueesPage('01J8Z3K4M5N6P7Q8R9S0T1V2W3');
			expect(page).toEqual({ items: [], nextCursor: null });
		});

		it('pages through every match without skip, covering the full result set', async () => {
			for (let i = 0; i < 7; i++) {
				await repo.createEvacuee(evInput({ first_name: `Sompong${i}`, phone: null }), ctx);
			}
			const find = vi.spyOn(memoryRepo, 'findPage');
			const first = await repo.searchEvacueesPage('Som', { pageSize: 3 });
			expect(first.items.length).toBeGreaterThan(0);
			expect(first.nextCursor).not.toBeNull();

			const all = await drain('Som', 3);
			const ids = all.map((e) => e._id);
			const expected = [
				somchai._id,
				emergency._id,
				...(await memoryRepo.find<Evacuee>({ selector: { type: 'evacuee' } }))
					.filter((e) => e.first_name.startsWith('Sompong'))
					.map((e) => e._id)
			];
			expect(new Set(ids)).toEqual(new Set(expected));
			for (const call of find.mock.calls) expect(call[0]).not.toHaveProperty('skip');
		});

		it('keeps a clause open on a full raw page even when the post-filter drops its rows', async () => {
			await repo.createEvacuee(evInput({ first_name: 'Zed', phone: null }), ctx);
			const page = await repo.searchEvacueesPage('Z', { pageSize: 1 });
			expect(names(page.items)).toEqual(['Zed']);
			const next = await repo.searchEvacueesPage('Z', { pageSize: 1, cursor: page.nextCursor });
			expect(next.items).toEqual([]);
			expect(next.nextCursor).toBeNull();
		});

		it('queries only the clauses still open in the cursor', async () => {
			const find = vi.spyOn(memoryRepo, 'findPage');
			await repo.searchEvacueesPage('Som', { pageSize: 1, cursor: { first_name: '1' } });
			expect(find).toHaveBeenCalledTimes(1);
		});

		it('caps the page size at 50', async () => {
			const find = vi.spyOn(memoryRepo, 'findPage');
			await repo.searchEvacueesPage('Som', { pageSize: 500 });
			expect(find.mock.calls.every(([q]) => q.limit === 50)).toBe(true);
		});
	});

	describe('listEvacueesPaginated filters', () => {
		it('filters by supported vulnerable type and assigned zone before pagination', async () => {
			const elderly = await repo.createEvacuee(
				evInput({ first_name: 'Elder', vulnerable_groups: ['elderly'] }),
				ctx
			);
			await repo.checkInEvacuee(elderly, ctx, 'Z1');
			const pregnant = await repo.createEvacuee(
				evInput({ first_name: 'Mother', vulnerable_groups: ['pregnant'] }),
				ctx
			);
			await repo.checkInEvacuee(pregnant, ctx, 'Z2');

			const result = await repo.listEvacueesPaginated(1, 10, '', {
				specialNeed: 'elderly',
				zone: 'Z1'
			});

			expect(result.total).toBe(1);
			expect(result.items[0].first_name).toBe('Elder');
			expect(result.items[0].vulnerable_groups).toContain('elderly_dependent');
		});

		it('filters by stay status and returns matching ids', async () => {
			const waiting = await repo.createEvacuee(evInput({ first_name: 'Waiting' }), ctx);
			const active = await repo.createEvacuee(evInput({ first_name: 'Active' }), ctx);
			await repo.checkInEvacuee(active, ctx, 'zone-a');

			const result = await repo.listEvacueesPaginated(1, 10, '', { status: 'pre_registered' });
			expect(result.items.map((e) => e._id)).toEqual([waiting._id]);

			const ids = await repo.listMatchingEvacueeIds('', { status: 'active' });
			expect(ids).toEqual([active._id]);
		});
	});

	describe('listEvacueesPaginated sort (#1061)', () => {
		async function seed(names: [string, string][]) {
			const saved = [];
			for (const [first_name, last_name] of names) {
				saved.push(await repo.createEvacuee(evInput({ first_name, last_name }), ctx));
			}
			return saved;
		}

		async function allPages(
			pageSize: number,
			search?: string,
			filters?: EvacueeFilters,
			sort?: EvacueeSort
		) {
			const first = await repo.listEvacueesPaginated(1, pageSize, search, filters, sort);
			const rest = [];
			for (let page = 2; page <= first.totalPages; page++) {
				rest.push(await repo.listEvacueesPaginated(page, pageSize, search, filters, sort));
			}
			return [first, ...rest].flatMap((p) => p.items.map((e) => e.first_name));
		}

		it('defaults to newest-registered first on the unfiltered server-paged path', async () => {
			await seed([
				['A', 'One'],
				['B', 'Two'],
				['C', 'Three']
			]);
			const page = vi.spyOn(memoryRepo, 'pageByType');

			expect(await allPages(2)).toEqual(['C', 'B', 'A']);
			expect(page).toHaveBeenCalledWith('evacuee', expect.any(Function), 1, 2, {
				descending: true
			});
		});

		it('pages oldest-first server-side (ascending _all_docs)', async () => {
			await seed([
				['A', 'One'],
				['B', 'Two'],
				['C', 'Three']
			]);
			const page = vi.spyOn(memoryRepo, 'pageByType');

			expect(await allPages(2, '', {}, 'oldest')).toEqual(['A', 'B', 'C']);
			expect(page).toHaveBeenCalledWith('evacuee', expect.any(Function), 2, 2, {
				descending: false
			});
		});

		it('sorts by Thai name ก–ฮ across pages with no filter', async () => {
			await seed([
				['สมชาย', 'ใจดี'],
				['เอกชัย', 'มั่นคง'],
				['กมล', 'ศรีสุข']
			]);
			expect(await allPages(2, '', {}, 'name')).toEqual(['กมล', 'สมชาย', 'เอกชัย']);
		});

		it('keeps the chosen order on the client-paged path (search / filter)', async () => {
			await seed([
				['ข้อ', 'Match'],
				['Other', 'Skip'],
				['กมล', 'Match'],
				['ฉัตร', 'Match']
			]);

			expect(await allPages(2, 'Match')).toEqual(['ฉัตร', 'กมล', 'ข้อ']);
			expect(await allPages(2, 'Match', {}, 'oldest')).toEqual(['ข้อ', 'กมล', 'ฉัตร']);
			expect(await allPages(2, 'Match', {}, 'name')).toEqual(['กมล', 'ข้อ', 'ฉัตร']);

			const preRegistered = { status: 'pre_registered' as const };
			expect(await allPages(10, '', preRegistered)).toEqual(['ฉัตร', 'กมล', 'Other', 'ข้อ']);
		});
	});

	describe('listHouseholdsPaginated status filter', () => {
		it('filters households by status and returns matching ids', async () => {
			const a = await repo.createEvacuee(evInput({ first_name: 'A' }), ctx);
			const b = await repo.createEvacuee(evInput({ first_name: 'B' }), ctx);
			const pre = await repo.createHousehold(
				{
					label: 'Pre',
					head_evacuee_id: a._id,
					status: 'pre_registered',
					municipality_zone: null,
					community: null,
					pets: [],
					vehicles: []
				},
				ctx
			);
			const arriving = await repo.createHousehold(
				{
					label: 'Arriving',
					head_evacuee_id: b._id,
					status: 'arriving',
					municipality_zone: null,
					community: null,
					pets: [],
					vehicles: []
				},
				ctx
			);

			const result = await repo.listHouseholdsPaginated(1, 10, '', undefined, {
				status: 'pre_registered'
			});
			expect(result.items.map((h) => h._id)).toEqual([pre._id]);

			const ids = await repo.listMatchingHouseholdIds('', undefined, { status: 'arriving' });
			expect(ids).toEqual([arriving._id]);
		});
	});

	describe('listCancellableEvacueeIds', () => {
		it('keeps only hold-cancellable stays and ignores ids that were not selected', async () => {
			const pre = await repo.createEvacuee(evInput({ first_name: 'Pre' }), ctx);
			const checkedIn = await repo.createEvacuee(evInput({ first_name: 'In' }), ctx);
			await repo.checkInEvacuee(checkedIn, ctx, 'zone-a');
			const unselected = await repo.createEvacuee(evInput({ first_name: 'Other' }), ctx);

			const ids = await repo.listCancellableEvacueeIds([pre._id, checkedIn._id]);

			expect(ids).toEqual([pre._id]);
			expect(ids).not.toContain(unselected._id);
		});

		it('returns an empty list for an empty selection', async () => {
			await expect(repo.listCancellableEvacueeIds([])).resolves.toEqual([]);
		});

		it('ignores ids that no longer exist', async () => {
			const pre = await repo.createEvacuee(evInput({ first_name: 'Pre' }), ctx);

			const ids = await repo.listCancellableEvacueeIds([pre._id, 'evacuee:missing']);

			expect(ids).toEqual([pre._id]);
		});
	});

	describe('listCancellableHouseholdIds', () => {
		async function makeHousehold(label: string, status: 'pre_registered' | 'arriving') {
			const head = await repo.createEvacuee(evInput({ first_name: label }), ctx);
			return repo.createHousehold(
				{
					label,
					head_evacuee_id: head._id,
					status,
					municipality_zone: null,
					community: null,
					pets: [],
					vehicles: []
				},
				ctx
			);
		}

		it('keeps only pre_registered households', async () => {
			const pre = await makeHousehold('Pre', 'pre_registered');
			const arriving = await makeHousehold('Arriving', 'arriving');

			const ids = await repo.listCancellableHouseholdIds([pre._id, arriving._id]);

			expect(ids).toEqual([pre._id]);
		});

		it('returns an empty list for an empty selection', async () => {
			await expect(repo.listCancellableHouseholdIds([])).resolves.toEqual([]);
		});
	});
});

describe('check-in / check-out', () => {
	let repo: PeopleRemoteRepository;

	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
		repo = new PeopleRemoteRepository('shelter_sh001');
	});

	describe('checkInEvacuee', () => {
		it('records a check_in movement and updates current_stay to active', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);

			const updated = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');

			expect(updated.current_stay.status).toBe('active');
			expect(updated.current_stay.zone).toBe('zone-a');

			const movements = await repo.listMovements();
			expect(movements).toHaveLength(1);
			expect(movements[0]).toMatchObject({
				evacuee_id: evacuee._id,
				action: 'check_in',
				zone: 'zone-a'
			});
		});

		it('allows checking in multiple evacuees to the same zone — no capacity limit (FR-12, non-blocking by design)', async () => {
			const zone = 'zone-crowded';
			for (let i = 0; i < 5; i++) {
				const evacuee = await repo.createEvacuee(evInput({ first_name: `คน${i}` }), ctx);
				const updated = await repo.checkInEvacuee(evacuee, ctx, zone);
				expect(updated.current_stay.status).toBe('active');
				expect(updated.current_stay.zone).toBe(zone);
			}
			const inZone = (await repo.listEvacuees()).filter((e) => e.current_stay.zone === zone);
			expect(inZone).toHaveLength(5);
		});

		it('persists the updated status so a fresh fetch reflects it', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			await repo.checkInEvacuee(evacuee, ctx, 'zone-a');

			const fetched = await repo.getEvacuee(evacuee._id);
			expect(fetched?.current_stay.status).toBe('active');
		});

		it('touches updated_at when promoting a pre-registered household', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const createdHousehold = await repo.createHousehold(
				{
					label: 'บ้านทดสอบ',
					head_evacuee_id: evacuee._id,
					status: 'pre_registered'
				},
				ctx
			);
			const household = await memoryRepo.put({
				...createdHousehold,
				updated_at: '2000-01-01T00:00:00.000Z'
			});
			const linked = await repo.updateEvacuee({ ...evacuee, household_id: household._id });

			await repo.checkInEvacuee(linked, ctx, 'zone-a');

			const promoted = await repo.getHousehold(household._id);
			expect(promoted?.status).toBe('checked_in');
			expect(promoted?.updated_at).not.toBe('2000-01-01T00:00:00.000Z');
		});

		it('successfully checks in a pre-registered evacuee from kiosk and sets zone', async () => {
			const kioskEvacuee = await repo.createEvacuee(
				evInput({ first_name: 'บัตร', last_name: 'สแกน', registered_via: 'kiosk' }),
				ctx
			);

			const checkedIn = await repo.checkInEvacuee(kioskEvacuee, ctx, 'zone-b');
			expect(checkedIn.current_stay.status).toBe('active');
			expect(checkedIn.current_stay.zone).toBe('zone-b');

			const movements = await repo.listMovements();
			expect(movements.some((m) => m.evacuee_id === kioskEvacuee._id && m.zone === 'zone-b')).toBe(
				true
			);
		});

		it('successfully promotes an evacuee from arriving to active and updates zone', async () => {
			const arrivingEvacuee = await repo.createEvacuee(
				evInput({ first_name: 'ผู้พักพิง', last_name: 'รอตรวจ', status: 'arriving' }),
				ctx
			);
			expect(arrivingEvacuee.current_stay.status).toBe('arriving');

			const checkedIn = await repo.checkInEvacuee(arrivingEvacuee, ctx, 'zone-c');
			expect(checkedIn.current_stay.status).toBe('active');
			expect(checkedIn.current_stay.zone).toBe('zone-c');

			const fetched = await repo.getEvacuee(arrivingEvacuee._id);
			expect(fetched?.current_stay.status).toBe('active');
			expect(fetched?.current_stay.zone).toBe('zone-c');

			const movements = await repo.listMovements();
			expect(
				movements.some(
					(m) =>
						m.evacuee_id === arrivingEvacuee._id && m.action === 'check_in' && m.zone === 'zone-c'
				)
			).toBe(true);
		});
	});

	describe('applyBackfilledStays (Backfill Import, #1399)', () => {
		function stayOf(
			evacuee: Awaited<ReturnType<typeof repo.createEvacuee>>,
			status: 'active' | 'checked_out'
		) {
			const arrived = '2026-11-10T07:00:00.000Z';
			const departed = '2026-11-12T02:30:00.000Z';
			const checkIn = createMovement(
				{ evacuee_id: evacuee._id, action: 'check_in', zone: 'A', occurred_at: arrived },
				ctx
			);
			const movements =
				status === 'active'
					? [checkIn]
					: [
							checkIn,
							createMovement(
								{
									evacuee_id: evacuee._id,
									action: 'check_out',
									zone: null,
									reason: 'backfill_import',
									occurred_at: departed
								},
								ctx
							)
						];
			const last = movements[movements.length - 1];
			return {
				evacuee: {
					...evacuee,
					current_stay: {
						status,
						zone: status === 'active' ? 'A' : null,
						since: last.occurred_at
					}
				},
				movements
			};
		}

		it('keeps the back-dated occurred_at, persists the stay and derives the household status', async () => {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวทดสอบ', head_evacuee_id: null, status: 'pre_registered' } as never,
				ctx
			);
			const head = await repo.createEvacuee(evInput({ household_id: household._id }), ctx);
			const member = await repo.createEvacuee(
				evInput({ first_name: 'Somying', household_id: household._id }),
				ctx
			);

			await repo.applyBackfilledStays(household._id, [
				stayOf(head, 'active'),
				stayOf(member, 'checked_out')
			]);

			const movements = await repo.listMovementsByEvacuee(member._id);
			expect(movements.map((m) => [m.action, m.occurred_at, m.reason ?? null])).toEqual(
				expect.arrayContaining([
					['check_in', '2026-11-10T07:00:00.000Z', null],
					['check_out', '2026-11-12T02:30:00.000Z', 'backfill_import']
				])
			);
			expect((await repo.getEvacuee(member._id))?.current_stay).toEqual({
				status: 'checked_out',
				zone: null,
				since: '2026-11-12T02:30:00.000Z'
			});
			expect((await repo.getEvacuee(head._id))?.current_stay.status).toBe('active');
			// One member still housed → the household reads as checked in.
			expect((await repo.getHousehold(household._id))?.status).toBe('checked_in');
		});
	});

	describe('checkOutEvacuee', () => {
		it('records a check_out movement and updates current_stay to checked_out', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');

			const updated = await repo.checkOutEvacuee(checkedIn, ctx, { reason: 'กลับบ้าน' });

			expect(updated.current_stay.status).toBe('checked_out');

			const movements = await repo.listMovements();
			expect(movements).toHaveLength(2);
			expect(movements[1]).toMatchObject({
				evacuee_id: evacuee._id,
				action: 'check_out',
				zone: null,
				reason: 'กลับบ้าน'
			});
		});

		it('persists the updated status so a fresh fetch reflects it', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			await repo.checkOutEvacuee(checkedIn, ctx, { reason: 'กลับบ้าน' });

			const fetched = await repo.getEvacuee(evacuee._id);
			expect(fetched?.current_stay.status).toBe('checked_out');
		});

		it('rejects check-out when the evacuee is not active', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			await expect(repo.checkOutEvacuee(evacuee, ctx, { reason: 'กลับบ้าน' })).rejects.toThrow(
				/เช็คเอาต์/
			);
			expect(await repo.listMovements()).toHaveLength(0);
		});

		it('rejects check-out without a reason', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			await expect(repo.checkOutEvacuee(checkedIn, ctx)).rejects.toThrow(/เหตุผล/);
		});

		it('allows check-out from room_confirmed with a nonempty reason', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const confirmed = await repo.confirmRoom(checkedIn, ctx);
			const updated = await repo.checkOutEvacuee(confirmed, ctx, { reason: ' กลับบ้าน ' });
			expect(updated.current_stay.status).toBe('checked_out');
			const movements = await repo.listMovements();
			expect(movements.at(-1)).toMatchObject({
				action: 'check_out',
				reason: 'กลับบ้าน'
			});
		});
	});

	describe('confirmRoom', () => {
		it('confirms zone arrival from active to room_confirmed', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const confirmed = await repo.confirmRoom(checkedIn, ctx);
			expect(confirmed.current_stay.status).toBe('room_confirmed');
			expect(confirmed.current_stay.zone).toBe('zone-a');

			const movements = await repo.listMovements();
			expect(
				movements.some((m) => m.action === 'confirm_room' && m.evacuee_id === evacuee._id)
			).toBe(true);
		});

		it('rejects confirm_room unless stay is active', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			await expect(repo.confirmRoom(evacuee, ctx)).rejects.toThrow(/ยืนยันถึงโซน/);
			expect(await repo.listMovements()).toHaveLength(0);
		});
	});

	describe('revertEvacueeStatus', () => {
		it('reverts room_confirmed → active with an audited movement', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const confirmed = await repo.confirmRoom(checkedIn, ctx);
			const updated = await repo.revertEvacueeStatus(confirmed, ctx, 'active', ' ผิดคน ');
			expect(updated.current_stay.status).toBe('active');
			expect(updated.current_stay.zone).toBe('zone-a');
			expect((await repo.listMovements()).at(-1)).toMatchObject({
				action: 'revert_status',
				reason: 'ผิดคน',
				from_status: 'room_confirmed',
				to_status: 'active',
				created_by: ctx.createdBy
			});
		});

		it('reverts active → arriving and clears the zone', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const updated = await repo.revertEvacueeStatus(checkedIn, ctx, 'arriving', 'ผิดคน');
			expect(updated.current_stay.status).toBe('arriving');
			expect(updated.current_stay.zone).toBeNull();
		});

		it('rejects a blank reason and writes no movement', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const before = (await repo.listMovements()).length;
			await expect(repo.revertEvacueeStatus(checkedIn, ctx, 'arriving', '  ')).rejects.toThrow(
				/เหตุผล/
			);
			expect(await repo.listMovements()).toHaveLength(before);
		});

		it('overrides arriving → pre_registered', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const arriving = await repo.revertEvacueeStatus(evacuee, ctx, 'arriving', 'ตั้งต้น');
			const updated = await repo.revertEvacueeStatus(arriving, ctx, 'pre_registered', 'ผิดคน');
			expect(updated.current_stay.status).toBe('pre_registered');
			expect((await repo.listMovements()).at(-1)).toMatchObject({
				action: 'revert_status',
				from_status: 'arriving',
				to_status: 'pre_registered',
				zone: null
			});
		});

		it('overrides checked_out → room_confirmed, keeping the zone', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const out = await repo.checkOutEvacuee(checkedIn, ctx, { reason: 'กลับบ้าน' });
			const updated = await repo.revertEvacueeStatus(out, ctx, 'room_confirmed', 'เช็คเอาต์ผิด');
			expect(updated.current_stay).toMatchObject({ status: 'room_confirmed', zone: 'zone-a' });
			expect((await repo.listMovements()).at(-1)).toMatchObject({
				to_status: 'room_confirmed',
				zone: 'zone-a'
			});
		});

		it('overrides out of deceased', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const dead = await repo.recordMovement(checkedIn, 'mark_deceased', ctx);
			const updated = await repo.revertEvacueeStatus(dead, ctx, 'active', 'บันทึกผิดคน');
			expect(updated.current_stay.status).toBe('active');
		});

		it('refuses an in-shelter target with no zone unless one is picked', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const before = (await repo.listMovements()).length;
			await expect(repo.revertEvacueeStatus(evacuee, ctx, 'room_confirmed', 'x')).rejects.toThrow(
				/โซน/
			);
			expect(await repo.listMovements()).toHaveLength(before);
			const updated = await repo.revertEvacueeStatus(evacuee, ctx, 'room_confirmed', 'x', {
				zone: 'zone-b'
			});
			expect(updated.current_stay).toMatchObject({ status: 'room_confirmed', zone: 'zone-b' });
		});

		it('refreshes the derived household status', async () => {
			const household = await repo.createHousehold({ label: 'ครอบครัวปรับสถานะ' }, ctx);
			const evacuee = await repo.createEvacuee(evInput({ household_id: household._id }), ctx);
			await repo.revertEvacueeStatus(evacuee, ctx, 'cancelled', 'ผิดคน');
			expect((await repo.getHousehold(household._id))?.status).toBe('cancelled');
			const cancelled = (await repo.getEvacuee(evacuee._id))!;
			await repo.revertEvacueeStatus(cancelled, ctx, 'arriving', 'กู้คืน');
			expect((await repo.getHousehold(household._id))?.status).toBe('arriving');
		});
	});

	describe('confirmRoomForHousehold', () => {
		it('bulk-confirms only pending household members (active with zone)', async () => {
			const household = await repo.createHousehold({ label: 'ครอบครัวยืนยันโซน' }, ctx);
			const a = await repo.createEvacuee(
				evInput({ first_name: 'A', household_id: household._id }),
				ctx
			);
			const b = await repo.createEvacuee(
				evInput({ first_name: 'B', household_id: household._id }),
				ctx
			);
			const c = await repo.createEvacuee(
				evInput({ first_name: 'C', household_id: household._id }),
				ctx
			);
			const otherHh = await repo.createHousehold({ label: 'ครอบครัวอื่น' }, ctx);
			const outsider = await repo.createEvacuee(
				evInput({ first_name: 'Out', household_id: otherHh._id }),
				ctx
			);

			const activeA = await repo.checkInEvacuee(a, ctx, 'zone-a');
			const activeB = await repo.checkInEvacuee(b, ctx, 'zone-b');
			await repo.checkInEvacuee(outsider, ctx, 'zone-x');
			// C stays pre_registered — not pending confirmation
			const alreadyConfirmed = await repo.confirmRoom(activeA, ctx);

			const all = await repo.listEvacuees();
			const confirmed = await repo.confirmRoomForHousehold(household._id, all, ctx);

			expect(confirmed).toHaveLength(1);
			expect(confirmed[0]._id).toBe(activeB._id);
			expect(confirmed[0].current_stay.status).toBe('room_confirmed');
			expect((await repo.getEvacuee(alreadyConfirmed._id))?.current_stay.status).toBe(
				'room_confirmed'
			);
			expect((await repo.getEvacuee(c._id))?.current_stay.status).toBe('pre_registered');
			expect((await repo.getEvacuee(outsider._id))?.current_stay.status).toBe('active');
		});

		it('returns empty when no household members await Zone Arrival Confirmation', async () => {
			const household = await repo.createHousehold({ label: 'ว่าง' }, ctx);
			const member = await repo.createEvacuee(evInput({ household_id: household._id }), ctx);
			const all = await repo.listEvacuees();
			const confirmed = await repo.confirmRoomForHousehold(household._id, all, ctx);
			expect(confirmed).toEqual([]);
			expect((await repo.getEvacuee(member._id))?.current_stay.status).toBe('pre_registered');
		});
	});

	describe('recordMovement', () => {
		it('records a transfer_out movement and updates current_stay to transferred', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const active = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');

			const updated = await repo.recordMovement(active, 'transfer_out', ctx);

			expect(updated.current_stay.status).toBe('transferred');
			expect(updated.current_stay.zone).toBe('zone-a');

			const movements = await repo.listMovements();
			expect(movements).toHaveLength(2);
			expect(movements[1]).toMatchObject({
				evacuee_id: evacuee._id,
				action: 'transfer_out',
				zone: 'zone-a'
			});
		});

		it('records a leave_temporary movement and updates current_stay to temporary_leave', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const active = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');

			const updated = await repo.recordMovement(active, 'leave_temporary', ctx);

			expect(updated.current_stay.status).toBe('temporary_leave');

			const movements = await repo.listMovements();
			expect(movements[1]).toMatchObject({ action: 'leave_temporary' });
		});

		it('rejects return_from_leave — leave return must use check_in (CR-112 A1)', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const active = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const onLeave = await repo.recordMovement(active, 'leave_temporary', ctx);

			await expect(repo.recordMovement(onLeave, 'return_from_leave', ctx)).rejects.toThrow(
				/เช็คอิน/
			);

			const returned = await repo.checkInEvacuee(onLeave, ctx, 'zone-a');
			expect(returned.current_stay.status).toBe('active');
			expect(returned.current_stay.zone).toBe('zone-a');
		});

		it('records a mark_deceased movement and updates current_stay to deceased (terminal)', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const active = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');

			const updated = await repo.recordMovement(active, 'mark_deceased', ctx);

			expect(updated.current_stay.status).toBe('deceased');
			await expect(repo.recordMovement(updated, 'transfer_out', ctx)).rejects.toThrow(/เสียชีวิต/);
		});

		it('persists the updated status so a fresh fetch reflects it', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const active = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			await repo.recordMovement(active, 'transfer_out', ctx);

			const fetched = await repo.getEvacuee(evacuee._id);
			expect(fetched?.current_stay.status).toBe('transferred');
		});

		it('rejects transfer_out when the evacuee is not active', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			await expect(repo.recordMovement(evacuee, 'transfer_out', ctx)).rejects.toThrow(/ย้ายออก/);
			expect(await repo.listMovements()).toHaveLength(0);
		});

		it('rejects leave_temporary when the evacuee is not active', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			await expect(repo.recordMovement(evacuee, 'leave_temporary', ctx)).rejects.toThrow(
				/ลาชั่วคราว/
			);
			expect(await repo.listMovements()).toHaveLength(0);
		});
	});

	it('rejects check-in when the evacuee is deceased', async () => {
		const evacuee = await repo.createEvacuee(evInput(), ctx);
		// Persist the deceased status so the eligibility check (which now reads
		// the fresh document, not the caller's possibly-stale copy — see
		// checkInEvacuee's fetchLatestOrThrow) actually sees it.
		const deceased = await memoryRepo.put({
			...evacuee,
			current_stay: {
				status: 'deceased' as const,
				zone: null,
				since: evacuee.current_stay.since
			}
		});
		await expect(repo.checkInEvacuee(deceased, ctx, 'zone-a')).rejects.toThrow(/เสียชีวิต/);
		expect(await repo.listMovements()).toHaveLength(0);
		const fetched = await repo.getEvacuee(evacuee._id);
		expect(fetched?.current_stay.status).toBe('deceased');
	});

	it('rejects check-in built off a stale caller-provided copy when the persisted evacuee is deceased', async () => {
		// Simulates the real race this fix closes: the UI loaded the evacuee
		// earlier (staleEvacuee, still showing pre_registered) but the document
		// was changed to deceased by someone else before this check-in submits.
		const evacuee = await repo.createEvacuee(evInput(), ctx);
		const staleEvacuee = { ...evacuee };
		await memoryRepo.put({
			...evacuee,
			current_stay: { status: 'deceased' as const, zone: null, since: evacuee.current_stay.since }
		});
		await expect(repo.checkInEvacuee(staleEvacuee, ctx, 'zone-a')).rejects.toThrow(/เสียชีวิต/);
		expect(await repo.listMovements()).toHaveLength(0);
	});

	describe('changeEvacueeZone', () => {
		it('records zone_change and keeps status active', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			const checkedIn = await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			const updated = await repo.changeEvacueeZone(checkedIn, ctx, 'zone-b');
			expect(updated.current_stay.status).toBe('active');
			expect(updated.current_stay.zone).toBe('zone-b');
			const movements = await repo.listMovements();
			expect(movements.at(-1)).toMatchObject({
				evacuee_id: evacuee._id,
				action: 'zone_change',
				zone: 'zone-b'
			});
		});

		it('allows rezoning into a zone that already has occupants — no capacity limit (FR-12)', async () => {
			const first = await repo.checkInEvacuee(
				await repo.createEvacuee(evInput({ first_name: 'หนึ่ง' }), ctx),
				ctx,
				'zone-a'
			);
			const second = await repo.checkInEvacuee(
				await repo.createEvacuee(evInput({ first_name: 'สอง' }), ctx),
				ctx,
				'zone-b'
			);
			const rezoned = await repo.changeEvacueeZone(second, ctx, 'zone-a');
			expect(rezoned.current_stay.zone).toBe('zone-a');

			const inZoneA = (await repo.listEvacuees()).filter((e) => e.current_stay.zone === 'zone-a');
			expect(inZoneA.map((e) => e._id).sort()).toEqual([first._id, second._id].sort());
		});
	});

	describe('changeHouseholdZone', () => {
		/** Two people staying in zone-a, one on temporary leave from it. */
		async function family() {
			const household = await repo.createHousehold(
				{ label: 'ครอบครัวทดสอบ', head_evacuee_id: null, status: 'checked_in' },
				ctx
			);
			const add = async (first_name: string) =>
				repo.checkInEvacuee(
					await repo.createEvacuee(evInput({ first_name, household_id: household._id }), ctx),
					ctx,
					'zone-a'
				);
			const one = await add('หนึ่ง');
			const two = await add('สอง');
			const away = await repo.recordMovement(await add('สาม'), 'leave_temporary', ctx, {
				reason: 'ไปโรงพยาบาล'
			});
			return { household, one, two, away };
		}
		const zoneOf = async (id: string) => (await repo.getEvacuee(id))?.current_stay.zone;
		const zoneChanges = async () =>
			(await repo.listMovements()).filter((m) => m.action === 'zone_change');

		it('records one zone_change per person staying and skips the rest', async () => {
			const { household, one, two, away } = await family();

			const result = await repo.changeHouseholdZone(household._id, ctx, 'zone-b');

			expect(result.moved.map((e) => e._id).sort()).toEqual([one._id, two._id].sort());
			expect(result.skipped.map((s) => [s.evacuee._id, s.reason])).toEqual([
				[away._id, 'temporary_leave']
			]);
			expect(result.failed).toEqual([]);
			expect((await zoneChanges()).map((m) => [m.evacuee_id, m.zone]).sort()).toEqual(
				[
					[one._id, 'zone-b'],
					[two._id, 'zone-b']
				].sort()
			);
			expect(await zoneOf(away._id)).toBe(away.current_stay.zone);
		});

		it('reports who failed, keeps the moves that landed, and a retry moves only the rest', async () => {
			const { household, one, two } = await family();
			const realPut = memoryRepo.put.bind(memoryRepo);
			const put = vi.spyOn(memoryRepo, 'put').mockImplementation((async (doc: never) => {
				const d = doc as { type: string; evacuee_id?: string };
				if (d.type === 'movement' && d.evacuee_id === two._id) throw new Error('เครือข่ายขัดข้อง');
				return realPut(doc);
			}) as never);

			const partial = await repo.changeHouseholdZone(household._id, ctx, 'zone-b');

			expect(partial.moved.map((e) => e._id)).toEqual([one._id]);
			expect(partial.failed.map((f) => f.evacuee._id)).toEqual([two._id]);
			expect([await zoneOf(one._id), await zoneOf(two._id)]).toEqual(['zone-b', 'zone-a']);

			put.mockRestore();
			const retry = await repo.changeHouseholdZone(household._id, ctx, 'zone-b');
			expect(retry.moved.map((e) => e._id)).toEqual([two._id]);
			expect(await zoneChanges()).toHaveLength(2);
		});
	});

	describe('cancelPreRegistration', () => {
		it('cancels the household, cascades member stays to cancelled, and records the actor', async () => {
			const member = await repo.createEvacuee(evInput(), ctx);
			await repo.createEvacuee(evInput({ first_name: 'บุคคลนอกครอบครัว' }), ctx);
			const hh = await repo.createHousehold(
				{
					label: 'บ้านทดสอบ',
					head_evacuee_id: member._id,
					status: 'pre_registered',
					municipality_zone: null,
					community: null,
					pets: [],
					vehicles: []
				},
				ctx
			);

			// Link member to household
			await repo.updateEvacuee({
				...member,
				household_id: hh._id
			});

			const findSpy = vi.spyOn(memoryRepo, 'find');
			await repo.cancelPreRegistration(hh._id, ctx);

			const fetchedHh = await repo.getHousehold(hh._id);
			expect(fetchedHh?.status).toBe('cancelled');

			const fetchedMember = await repo.getEvacuee(member._id);
			expect(fetchedMember?.current_stay.status).toBe('cancelled');
			expect((await repo.listEvacuees()).map((evacuee) => evacuee._id)).toContain(member._id);
			expect(findSpy).toHaveBeenCalledWith({
				selector: { type: 'evacuee', household_id: hh._id },
				limit: 10_000
			});

			// Creating the family and saving evacuees write their own entries (people.remote.audit.test.ts).
			const audits = (await memoryRepo.allByType('audit', isAuditEntry)).filter(
				(audit) => audit.target_type === 'household' && audit.action !== 'created'
			);
			expect(audits).toHaveLength(1);
			expect(audits[0]).toMatchObject({
				action: 'other',
				target_type: 'household',
				target_id: hh._id,
				created_by: 'tester',
				reason: 'ยกเลิกการลงทะเบียนครอบครัวล่วงหน้า',
				context: {
					previous_status: 'pre_registered',
					next_status: 'cancelled',
					member_count: 1,
					cancelled_member_count: 1
				}
			});
		});

		it.each(['whole family', 'one person'] as const)(
			'does not close the family over members who already left (%s)',
			async (scope) => {
				const hh = await repo.createHousehold(
					{ label: 'บ้านทดสอบ', head_evacuee_id: null, status: 'pre_registered' },
					ctx
				);
				const waiting = await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
				const left = await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
				await memoryRepo.put({
					...left,
					current_stay: { ...left.current_stay, status: 'checked_out' }
				});

				if (scope === 'whole family') await repo.cancelPreRegistration(hh._id, ctx);
				else await repo.cancelEvacueePreRegistration(waiting._id, ctx);

				expect((await repo.getEvacuee(waiting._id))?.current_stay.status).toBe('cancelled');
				expect((await repo.getEvacuee(left._id))?.current_stay.status).toBe('checked_out');
				expect((await repo.getHousehold(hh._id))?.status).toBe('checked_out');
			}
		);

		it.each([
			['finishes a cancellation that stopped before the family was saved', 'cancelled'],
			['refuses when it would cancel nobody', 'kiosk_registered']
		] as const)('%s', async (_title, stay) => {
			const hh = await repo.createHousehold(
				{ label: 'บ้านทดสอบ', head_evacuee_id: null, status: 'pre_registered' },
				ctx
			);
			const member = await repo.createEvacuee(evInput({ household_id: hh._id }), ctx);
			await memoryRepo.put({
				...member,
				current_stay: { ...member.current_stay, status: stay }
			});

			const cancelling = repo.cancelPreRegistration(hh._id, ctx);

			if (stay === 'cancelled') await cancelling;
			else await expect(cancelling).rejects.toThrow('ไม่มีสมาชิกที่ยกเลิกได้');
			expect((await repo.getHousehold(hh._id))?.status).toBe(
				stay === 'cancelled' ? 'cancelled' : 'pre_registered'
			);
		});

		it('throws an error if the household is not in pre_registered status', async () => {
			const member = await repo.createEvacuee(evInput(), ctx);
			const hh = await repo.createHousehold(
				{
					label: 'บ้านทดสอบ',
					head_evacuee_id: member._id,
					status: 'arriving',
					municipality_zone: null,
					community: null,
					pets: [],
					vehicles: []
				},
				ctx
			);

			await expect(repo.cancelPreRegistration(hh._id, ctx)).rejects.toThrow(/สามารถยกเลิกได้เฉพาะ/);
		});
	});

	describe('cancelEvacueePreRegistration', () => {
		it('cancels a pre_registered stay and cancels the household when no members remain', async () => {
			const member = await repo.createEvacuee(evInput(), ctx);
			const hh = await repo.createHousehold(
				{
					label: 'บ้านทดสอบ',
					head_evacuee_id: member._id,
					status: 'pre_registered',
					municipality_zone: null,
					community: null,
					pets: [],
					vehicles: []
				},
				ctx
			);
			await repo.updateEvacuee({ ...member, household_id: hh._id });

			await repo.cancelEvacueePreRegistration(member._id, ctx);

			expect((await repo.getEvacuee(member._id))?.current_stay.status).toBe('cancelled');
			expect((await repo.getHousehold(hh._id))?.status).toBe('cancelled');
		});

		it('keeps household pre_registered when another member is still pre_registered', async () => {
			const a = await repo.createEvacuee(evInput({ first_name: 'A' }), ctx);
			const b = await repo.createEvacuee(evInput({ first_name: 'B' }), ctx);
			const hh = await repo.createHousehold(
				{
					label: 'บ้านทดสอบ',
					head_evacuee_id: a._id,
					status: 'pre_registered',
					municipality_zone: null,
					community: null,
					pets: [],
					vehicles: []
				},
				ctx
			);
			await repo.updateEvacuee({ ...a, household_id: hh._id });
			await repo.updateEvacuee({ ...b, household_id: hh._id });

			await repo.cancelEvacueePreRegistration(a._id, ctx);

			expect((await repo.getEvacuee(a._id))?.current_stay.status).toBe('cancelled');
			expect((await repo.getEvacuee(b._id))?.current_stay.status).toBe('pre_registered');
			expect((await repo.getHousehold(hh._id))?.status).toBe('pre_registered');
		});

		it('throws when stay is not pre_registered', async () => {
			const evacuee = await repo.createEvacuee(evInput(), ctx);
			await repo.checkInEvacuee(evacuee, ctx, 'zone-a');
			await expect(repo.cancelEvacueePreRegistration(evacuee._id, ctx)).rejects.toThrow(
				/สามารถยกเลิกได้เฉพาะ/
			);
		});
	});

	describe('createEvacueeWithScreening', () => {
		it('persists both evacuee and screening', async () => {
			const { evacuee, screening } = await repo.createEvacueeWithScreening(
				evInput(),
				{ symptoms: [], track: 'normal' },
				ctx
			);
			expect(evacuee._id).toMatch(/^evacuee:/);
			expect(screening.evacuee_id).toBe(evacuee._id);
			expect(await repo.getEvacuee(evacuee._id)).not.toBeNull();
		});

		it('rolls back the evacuee when screening write fails', async () => {
			const originalPut = memoryRepo.put.bind(memoryRepo);
			memoryRepo.put = async (doc) => {
				if ((doc as { type?: string }).type === 'screening') {
					throw new Error('doc type not allowed yet: screening');
				}
				return originalPut(doc);
			};

			await expect(
				repo.createEvacueeWithScreening(
					evInput({ first_name: 'Rollback' }),
					{ symptoms: ['fever'], track: 'fast_track' },
					ctx
				)
			).rejects.toThrow(/doc type not allowed yet: screening/);

			const leftover = (await repo.listEvacuees()).filter((e) => e.first_name === 'Rollback');
			expect(leftover).toHaveLength(0);
		});

		it('rolls back medical when screening fails after medical was written', async () => {
			const originalPut = memoryRepo.put.bind(memoryRepo);
			memoryRepo.put = async (doc) => {
				if ((doc as { type?: string }).type === 'screening') {
					throw new Error('doc type not allowed yet: screening');
				}
				return originalPut(doc);
			};

			await expect(
				repo.createEvacueeWithScreening(
					evInput({
						first_name: 'MedRollback',
						medical_conditions: ['diabetes']
					}),
					{ symptoms: [], track: 'normal' },
					ctx
				)
			).rejects.toThrow(/doc type not allowed yet: screening/);

			expect(
				(await repo.listEvacuees()).filter((e) => e.first_name === 'MedRollback')
			).toHaveLength(0);
			expect(await repo.listMedicals()).toHaveLength(0);
		});
	});

	describe('getPendingScreeningEvacuees', () => {
		it('returns arriving and pre_registered evacuees without screening, excluding screened and other statuses', async () => {
			// 1. Evacuee arriving without screening -> SHOULD be included
			const eArriving = await repo.createEvacuee(
				evInput({ first_name: 'ArrivingNoScreen', status: 'arriving' }),
				ctx
			);

			// 2. Evacuee pre_registered without screening -> SHOULD be included
			const ePreReg = await repo.createEvacuee(
				evInput({ first_name: 'PreRegNoScreen', status: 'pre_registered' }),
				ctx
			);

			// 3. Evacuee arriving WITH screening -> SHOULD be excluded
			const eArrivingScreened = await repo.createEvacuee(
				evInput({ first_name: 'ArrivingScreened', status: 'arriving' }),
				ctx
			);
			await repo.createScreening(
				{
					evacuee_id: eArrivingScreened._id,
					symptoms: [],
					track: 'normal'
				},
				ctx
			);

			// 4. Evacuee active (checked in) without screening -> SHOULD be excluded
			const eActive = await repo.createEvacuee(
				evInput({ first_name: 'ActiveNoScreen', status: 'active' }),
				ctx
			);

			// 5. Evacuee cancelled without screening -> SHOULD be excluded
			await repo.createEvacuee(
				evInput({ first_name: 'CancelledNoScreen', status: 'cancelled' }),
				ctx
			);

			// 6. Evacuee in different shelter -> SHOULD be excluded when filtering by SH001
			await repo.createEvacuee(evInput({ first_name: 'OtherShelter' }), {
				shelterCode: 'SH002',
				createdBy: 'tester'
			});

			const pending = await repo.getPendingScreeningEvacuees('SH001');
			const pendingIds = pending.map((e) => e._id);

			expect(pendingIds).toContain(eArriving._id);
			expect(pendingIds).toContain(ePreReg._id);
			expect(pendingIds).not.toContain(eArrivingScreened._id);
			expect(pendingIds).not.toContain(eActive._id);
			expect(pending.some((e) => e.first_name === 'CancelledNoScreen')).toBe(false);
			expect(pending.some((e) => e.first_name === 'OtherShelter')).toBe(false);
		});
	});

	describe('recordMedicalScreening', () => {
		it('creates screening doc without check-in when checkIn is false or omitted', async () => {
			const evacuee = await repo.createEvacuee(
				evInput({ first_name: 'Somchai', status: 'arriving' }),
				ctx
			);

			const result = await repo.recordMedicalScreening(
				{
					screening: {
						evacuee_id: evacuee._id,
						track: 'normal',
						symptoms: ['headache']
					},
					checkIn: false
				},
				ctx
			);

			expect(result.screening).toBeDefined();
			expect(result.screening.schema_v).toBe(2);
			expect(result.screening).not.toHaveProperty('triage_level');
			expect(result.screening).not.toHaveProperty('vital_signs');
			expect(result.evacuee).toBeUndefined();

			// Evacuee remains arriving
			const fetched = await repo.getEvacuee(evacuee._id);
			expect(fetched?.current_stay.status).toBe('arriving');
			expect(fetched?.current_stay.zone).toBeNull();
		});

		it('persists triage_level from the Station 2 form', async () => {
			const evacuee = await repo.createEvacuee(
				evInput({ first_name: 'Triage', status: 'arriving' }),
				ctx
			);

			const result = await repo.recordMedicalScreening(
				{
					screening: {
						evacuee_id: evacuee._id,
						track: 'normal',
						triage_level: 'yellow',
						symptoms: []
					},
					checkIn: false
				},
				ctx
			);

			expect(result.screening.triage_level).toBe('yellow');
		});

		it('creates screening doc and checks in evacuee to active when checkIn is true with zone', async () => {
			const evacuee = await repo.createEvacuee(
				evInput({ first_name: 'Wichai', status: 'arriving' }),
				ctx
			);

			const result = await repo.recordMedicalScreening(
				{
					screening: {
						evacuee_id: evacuee._id,
						track: 'fast_track',
						symptoms: ['cough', 'fever']
					},
					checkIn: true,
					zone: 'Zone-Yellow-1'
				},
				ctx
			);

			expect(result.screening).toBeDefined();
			expect(result.screening.schema_v).toBe(2);
			expect(result.screening).not.toHaveProperty('triage_level');

			expect(result.evacuee).toBeDefined();
			expect(result.evacuee?.current_stay.status).toBe('active');
			expect(result.evacuee?.current_stay.zone).toBe('Zone-Yellow-1');

			// Check persisted evacuee
			const fetched = await repo.getEvacuee(evacuee._id);
			expect(fetched?.current_stay.status).toBe('active');
			expect(fetched?.current_stay.zone).toBe('Zone-Yellow-1');

			// Movement record exists
			const movements = await repo.listMovements();
			const checkInMov = movements.find(
				(m) => m.evacuee_id === evacuee._id && m.action === 'check_in'
			);
			expect(checkInMov).toBeDefined();
			expect(checkInMov?.zone).toBe('Zone-Yellow-1');
		});

		it('syncs clinical medical profile when medical payload is provided', async () => {
			const evacuee = await repo.createEvacuee(
				evInput({ first_name: 'Mali', status: 'arriving' }),
				ctx
			);

			const result = await repo.recordMedicalScreening(
				{
					screening: {
						evacuee_id: evacuee._id,
						track: 'normal',
						symptoms: []
					},
					checkIn: false,
					medical: {
						evacuee_id: evacuee._id,
						conditions: ['diabetes'],
						medications: ['metformin'],
						allergies: ['penicillin'],
						track: 'normal',
						notes: 'baseline from screening desk'
					}
				},
				ctx
			);

			expect(result.medical).toBeDefined();
			expect(result.medical?.conditions).toEqual(['diabetes']);
			expect(result.medical?.medications).toEqual(['metformin']);
			expect(result.medical?.allergies).toEqual(['penicillin']);
			expect(result.medical?.notes).toBe('baseline from screening desk');

			const medicals = await repo.listMedicals();
			const linked = medicals.find((m) => m.evacuee_id === evacuee._id);
			expect(linked).toBeDefined();
			expect(linked?.conditions).toEqual(['diabetes']);
		});

		it('updates existing medical profile instead of creating a duplicate', async () => {
			const evacuee = await repo.createEvacuee(
				evInput({ first_name: 'Dao', status: 'arriving' }),
				ctx
			);
			await repo.createMedical(
				{
					evacuee_id: evacuee._id,
					conditions: ['hypertension'],
					medications: [],
					allergies: [],
					track: 'normal'
				},
				ctx
			);

			const result = await repo.recordMedicalScreening(
				{
					screening: {
						evacuee_id: evacuee._id,
						track: 'normal',
						symptoms: ['fever']
					},
					medical: {
						evacuee_id: evacuee._id,
						conditions: ['hypertension', 'asthma'],
						medications: ['inhaler'],
						allergies: ['seafood'],
						track: 'fast_track',
						notes: 'updated at medical screening'
					}
				},
				ctx
			);

			expect(result.medical?.conditions).toEqual(['hypertension', 'asthma']);
			expect(result.medical?.track).toBe('fast_track');

			const medicals = await repo.listMedicals();
			expect(medicals.filter((m) => m.evacuee_id === evacuee._id)).toHaveLength(1);
		});

		it('patches vulnerable_groups and special_needs on the evacuee when provided', async () => {
			const evacuee = await repo.createEvacuee(
				evInput({
					first_name: 'VGConfirm',
					status: 'arriving',
					vulnerable_groups: ['wheelchair'],
					special_needs: ['ใช้ออกซิเจน']
				}),
				ctx
			);

			const result = await repo.recordMedicalScreening(
				{
					screening: {
						evacuee_id: evacuee._id,
						track: 'fast_track',
						symptoms: []
					},
					medical: {
						evacuee_id: evacuee._id,
						conditions: [],
						medications: [],
						allergies: [],
						track: 'fast_track'
					},
					vulnerable_groups: ['wheelchair', 'pregnant'],
					special_needs: ['ใช้ออกซิเจน', 'อาหารอ่อน']
				},
				ctx
			);

			expect(result.evacuee).toBeDefined();
			expect(result.evacuee?.vulnerable_groups).toEqual(['wheelchair', 'pregnant']);
			expect(result.evacuee?.special_needs).toEqual(['ใช้ออกซิเจน', 'อาหารอ่อน']);

			const fetched = await repo.getEvacuee(evacuee._id);
			expect(fetched?.vulnerable_groups).toEqual(['wheelchair', 'pregnant']);
			expect(fetched?.special_needs).toEqual(['ใช้ออกซิเจน', 'อาหารอ่อน']);
			expect(fetched?.current_stay.status).toBe('arriving');
		});

		it('can clear vulnerable_groups and special_needs via empty arrays', async () => {
			const evacuee = await repo.createEvacuee(
				evInput({
					first_name: 'ClearNeeds',
					status: 'arriving',
					vulnerable_groups: ['bedridden'],
					special_needs: ['ผู้ป่วยติดเตียง']
				}),
				ctx
			);

			const result = await repo.recordMedicalScreening(
				{
					screening: {
						evacuee_id: evacuee._id,
						track: 'normal',
						symptoms: []
					},
					vulnerable_groups: [],
					special_needs: []
				},
				ctx
			);

			expect(result.evacuee?.vulnerable_groups).toEqual([]);
			expect(result.evacuee?.special_needs).toEqual([]);
			const fetched = await repo.getEvacuee(evacuee._id);
			expect(fetched?.vulnerable_groups).toEqual([]);
			expect(fetched?.special_needs).toEqual([]);
		});

		it('assigns isolation zone on direct check-in without severing household link', async () => {
			const household = await repo.createHousehold(
				{ label: 'บ้านร่วม', head_evacuee_id: null, status: 'arriving' },
				ctx
			);
			const infectious = await repo.createEvacuee(
				evInput({
					first_name: 'Infectious',
					status: 'arriving',
					household_id: household._id
				}),
				ctx
			);
			const roommate = await repo.createEvacuee(
				evInput({
					first_name: 'Roommate',
					status: 'arriving',
					household_id: household._id
				}),
				ctx
			);

			const result = await repo.recordMedicalScreening(
				{
					screening: {
						evacuee_id: infectious._id,
						track: 'fast_track',
						symptoms: ['acute_watery_diarrhea']
					},
					checkIn: true,
					zone: 'ISO-Medical-1'
				},
				ctx
			);

			expect(result.evacuee?.current_stay.status).toBe('active');
			expect(result.evacuee?.current_stay.zone).toBe('ISO-Medical-1');
			expect(result.evacuee?.household_id).toBe(household._id);

			const fetchedInfectious = await repo.getEvacuee(infectious._id);
			expect(fetchedInfectious?.household_id).toBe(household._id);
			expect(fetchedInfectious?.current_stay.zone).toBe('ISO-Medical-1');

			const fetchedRoommate = await repo.getEvacuee(roommate._id);
			expect(fetchedRoommate?.household_id).toBe(household._id);
			expect(fetchedRoommate?.current_stay.status).toBe('arriving');
			expect(fetchedRoommate?.current_stay.zone).toBeNull();
		});
	});

	describe('promoteReportIn', () => {
		it('does not migrate a legacy card photo when the evacuee write fails', async () => {
			const generated = createKioskEvacueeFromCard(
				{
					citizen_id: '1234567890123',
					photo_base64: 'data:image/jpeg;base64,AA=='
				} as CardSnapshot,
				ctx,
				kioskConsent
			);
			const evacuee = {
				...generated,
				current_stay: { ...generated.current_stay, status: 'kiosk_registered' as const },
				card_snapshot: {
					...generated.card_snapshot!,
					photo_base64: 'data:image/jpeg;base64,AA=='
				}
			};
			expect(evacuee.photo).toBeNull();
			await memoryRepo.put(evacuee);
			vi.spyOn(memoryRepo, 'put').mockRejectedValueOnce(new Error('write conflict'));

			await expect(repo.promoteReportIn(evacuee._id)).rejects.toThrow('write conflict');

			expect((await repo.getEvacuee(evacuee._id))?.photo).toBeNull();
		});

		it('promotes pre_registered to arriving with zone null and creates no screening', async () => {
			const evacuee = await repo.createEvacuee(evInput({ first_name: 'Report' }), ctx);
			expect(evacuee.current_stay.status).toBe('pre_registered');

			const promoted = await repo.promoteReportIn(evacuee._id);

			expect(promoted.current_stay.status).toBe('arriving');
			expect(promoted.current_stay.zone).toBeNull();

			const fetched = await repo.getEvacuee(evacuee._id);
			expect(fetched?.current_stay.status).toBe('arriving');
			expect(fetched?.current_stay.zone).toBeNull();
			expect(await repo.listScreenings()).toHaveLength(0);
		});

		it('rejects Report-in when stay status is not pre_registered', async () => {
			const arriving = await repo.createEvacuee(
				evInput({ first_name: 'Already', status: 'arriving' }),
				ctx
			);
			await expect(repo.promoteReportIn(arriving._id)).rejects.toThrow(/pre_registered/);
			expect((await repo.getEvacuee(arriving._id))?.current_stay.status).toBe('arriving');
		});

		it('promotes linked pre_registered household to arriving', async () => {
			const head = await repo.createEvacuee(evInput({ first_name: 'Head' }), ctx);
			const household = await repo.createHousehold(
				{
					label: 'HH Report-in',
					head_evacuee_id: head._id,
					status: 'pre_registered'
				},
				ctx
			);
			await repo.updateEvacuee({ ...head, household_id: household._id });

			await repo.promoteReportIn(head._id);

			const hh = await repo.getHousehold(household._id);
			expect(hh?.status).toBe('arriving');
		});
	});
});

describe('createFamilyRegistration network-failure resilience (go-live S4)', () => {
	let repo: PeopleRemoteRepository;
	let offline = false;

	const familyInput = {
		members: [
			{
				first_name: 'สมชาย',
				last_name: 'ใจดี',
				gender: 'male' as const,
				phone: '0812345678',
				country: 'THAILAND'
			},
			{
				first_name: 'สมหญิง',
				last_name: 'ใจดี',
				gender: 'female' as const,
				phone: null,
				country: 'THAILAND'
			}
		],
		household: {
			housing_type: 'owned_house' as const,
			address_no: '12/3',
			subdistrict: 'หาดใหญ่',
			district: 'หาดใหญ่',
			province: 'สงขลา',
			pets: [],
			vehicles: [],
			assets: null
		}
	};

	/**
	 * Couch-like `_bulk_docs`: a doc without `_rev` whose `_id` already exists is
	 * a 409 (treated as success, like `couch-db.ts` bulkDocs). `commitThenDrop`
	 * commits that many docs, then fails as if the connection dropped.
	 */
	function couchLikeRepo(opts: { commitThenDrop?: number } = {}) {
		const base = createInMemoryRepository();
		let dropsLeft = opts.commitThenDrop == null ? 0 : 1;
		const offlineGuard =
			<A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
			(...args: A) => {
				if (offline) return Promise.reject(new Error('Failed to fetch'));
				return fn(...args);
			};
		return {
			...base,
			get: offlineGuard(base.get.bind(base)),
			find: offlineGuard(base.find.bind(base)),
			remove: offlineGuard(base.remove.bind(base)),
			async bulkDocs<T extends { _id: string; _rev?: string }>(docs: T[]): Promise<T[]> {
				const saved: T[] = [];
				for (const [i, doc] of docs.entries()) {
					if (dropsLeft > 0 && i === opts.commitThenDrop) {
						dropsLeft--;
						offline = true;
						throw new Error('Failed to fetch');
					}
					const existing = await base.get<T>(doc._id);
					saved.push(existing && !doc._rev ? doc : await base.put(doc));
				}
				return saved;
			}
		};
	}

	async function countDocs(type: string) {
		const anyDoc = (doc: unknown): doc is { _id: string; type: string } => doc != null;
		return (await memoryRepo.allByType(type, anyDoc)).length;
	}

	beforeEach(() => {
		offline = false;
	});

	it('keeps the original save error and flags it when cleanup cannot reach CouchDB', async () => {
		memoryRepo = couchLikeRepo({ commitThenDrop: 2 });
		repo = new PeopleRemoteRepository('shelter_sh001');

		const err = await repo
			.createFamilyRegistration(familyInput, ctx, 'onsite')
			.catch((e: unknown) => e);

		expect((err as Error).message).toBe('Failed to fetch');
		expect(isRegistrationCompensationIncomplete(err)).toBe(true);
	});

	it('does not flag the error when cleanup removed everything it created', async () => {
		memoryRepo = createInMemoryRepository();
		vi.spyOn(memoryRepo, 'bulkDocs').mockRejectedValueOnce(new Error('bulkDocs: 1 doc(s) failed'));
		repo = new PeopleRemoteRepository('shelter_sh001');

		const err = await repo
			.createFamilyRegistration(familyInput, ctx, 'onsite')
			.catch((e: unknown) => e);

		expect(isRegistrationCompensationIncomplete(err)).toBe(false);
		expect(await countDocs('evacuee')).toBe(0);
		expect(await countDocs('household')).toBe(0);
	});

	it('a resubmit with the same reservation completes the family instead of duplicating it', async () => {
		memoryRepo = couchLikeRepo({ commitThenDrop: 2 });
		repo = new PeopleRemoteRepository('shelter_sh001');
		const ids = new UlidReservation();

		await expect(repo.createFamilyRegistration(familyInput, ctx, 'onsite', ids)).rejects.toThrow();
		expect(await countDocs('evacuee')).toBe(1); // household + member 0 committed, cleanup offline

		offline = false;
		const result = await repo.createFamilyRegistration(familyInput, ctx, 'onsite', ids);

		expect(await countDocs('household')).toBe(1);
		expect(await countDocs('evacuee')).toBe(2);
		expect(result.members.map((m) => m.household_id)).toEqual([
			result.household._id,
			result.household._id
		]);
	});
});

describe('createFamilyRegistration', () => {
	let repo: PeopleRemoteRepository;

	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
		repo = new PeopleRemoteRepository('shelter_sh001');
	});

	it('creates 1 Household + N Evacuees at arriving with head = member 0', async () => {
		const result = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'สมชาย',
						last_name: 'ใจดี',
						gender: 'male',
						phone: '0812345678',
						country: 'THAILAND',
						emergency_contact: { name: 'สมหญิง', phone: '0899999999', relation: 'คู่สมรส' }
					},
					{
						first_name: 'ลูก',
						last_name: '',
						gender: 'female',
						phone: null,
						country: 'THAILAND',
						person_id: { cardType: 'anonymous', number: '' }
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '12/3',
					subdistrict: 'หาดใหญ่',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					pets: [{ species: 'dog', count: 1 }],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'onsite'
		);

		expect(result.members).toHaveLength(2);
		expect(result.members.every((m) => m.current_stay.status === 'arriving')).toBe(true);
		expect(result.members.every((m) => m.household_id === result.household._id)).toBe(true);
		expect(result.household.head_evacuee_id).toBe(result.members[0]!._id);
		expect(result.household.status).toBe('arriving');
		expect(result.household.pets).toEqual([{ species: 'dog', count: 1 }]);
		expect(result.members[1]?.last_name).toBe('');
		expect(result.members[1]?.person_id?.cardType).toBe('anonymous');
		expect(result.members[1]?.person_id?.number).toMatch(/^ANON-/);
	});

	it('creates homeless Household with landmark and no address_no', async () => {
		const result = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'ไร้บ้าน',
						last_name: 'ทดสอบ',
						gender: 'other',
						phone: '0811111111',
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'homeless',
					address_no: null,
					residence_landmark: 'ใต้สะพาน',
					subdistrict: null,
					district: null,
					province: null,
					pets: [{ species: 'other', count: 1, notes: 'ลิง' }],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'onsite'
		);

		expect(result.household.housing_type).toBe('homeless');
		expect(result.household.address_no).toBeNull();
		expect(result.household.residence_landmark).toBe('ใต้สะพาน');
		expect(result.household.pets[0]).toMatchObject({ species: 'other', notes: 'ลิง' });
	});

	it('joins an existing Household without changing head or Residence', async () => {
		const existing = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'เดิม',
						last_name: 'หัวหน้า',
						gender: 'male',
						phone: '0810000000',
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '99/1',
					subdistrict: 'หาดใหญ่',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					pets: [{ species: 'cat', count: 1 }],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'onsite'
		);

		const joined = await repo.createFamilyRegistration(
			{
				join_household_id: existing.household._id,
				members: [
					{
						first_name: 'ใหม่',
						last_name: 'เข้าร่วม',
						gender: 'female',
						phone: '0820000000',
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '99/1',
					subdistrict: 'หาดใหญ่',
					district: 'หาดใหญ่',
					province: 'สงขลา',
					pets: [{ species: 'dog', count: 1 }],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'onsite'
		);

		expect(joined.household._id).toBe(existing.household._id);
		expect(joined.household.head_evacuee_id).toBe(existing.household.head_evacuee_id);
		expect(joined.household.address_no).toBe('99/1');
		expect(joined.members).toHaveLength(1);
		expect(joined.members[0]?.household_id).toBe(existing.household._id);
		expect(joined.household.pets).toEqual([
			{ species: 'cat', count: 1 },
			{ species: 'dog', count: 1 }
		]);
	});

	it('writes all documents in a single atomic bulkDocs call', async () => {
		const bulkSpy = vi.spyOn(memoryRepo, 'bulkDocs');

		const result = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'กานต์',
						last_name: 'ใจสู้',
						gender: 'male',
						phone: '0812345678',
						country: 'THAILAND'
					},
					{
						first_name: 'แก้ว',
						last_name: 'ใจสู้',
						gender: 'female',
						phone: null,
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '1/2',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'onsite'
		);

		expect(bulkSpy).toHaveBeenCalledTimes(1);
		const writtenDocs = bulkSpy.mock.calls[0][0];
		// 1 household + 2 members = 3 docs
		expect(writtenDocs).toHaveLength(3);
		expect(writtenDocs.some((d) => d._id === result.household._id)).toBe(true);
		expect(writtenDocs.some((d) => d._id === result.members[0]._id)).toBe(true);
		expect(writtenDocs.some((d) => d._id === result.members[1]._id)).toBe(true);
	});
});

describe('submitFamilyReportIn', () => {
	let repo: PeopleRemoteRepository;

	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
		repo = new PeopleRemoteRepository('shelter_sh001');
	});

	it('links the migrated card image during family report-in', async () => {
		const registration = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'สมชาย',
						last_name: 'ใจดี',
						gender: 'male',
						phone: '0812345678',
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '1',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'public'
		);
		const original = registration.members[0]!;
		await repo.updateEvacuee({
			...original,
			current_stay: { status: 'kiosk_registered', zone: null, since: new Date().toISOString() },
			card_snapshot: {
				citizen_id: '1234567890123',
				scanned_at: new Date().toISOString(),
				device_id: 'KIOSK-01',
				photo_base64: 'data:image/jpeg;base64,AA=='
			}
		});

		const result = await repo.submitFamilyReportIn({
			householdId: registration.household._id,
			household: {
				housing_type: 'owned_house',
				address_no: '1',
				subdistrict: 'ในเมือง',
				district: 'เมือง',
				province: 'เชียงใหม่',
				pets: [],
				vehicles: [],
				assets: null
			},
			members: [
				{
					_id: original._id,
					first_name: 'สมชาย',
					last_name: 'ใจดี',
					gender: 'male',
					phone: '0812345678',
					photo: 'data:image/jpeg;base64,AA==',
					country: 'THAILAND',
					reporting_in: true
				}
			],
			ctx
		});

		expect(result.members[0]?.photo).toBe('data:image/jpeg;base64,AA==');
		expect(result.members[0]?.card_snapshot?.photo_base64).toBe('data:image/jpeg;base64,AA==');
	});

	describe('when the family was merged into another one meanwhile', () => {
		const details = {
			housing_type: 'owned_house' as const,
			address_no: '99',
			subdistrict: 'ในเมือง',
			district: 'เมือง',
			province: 'เชียงใหม่',
			pets: [{ species: 'dog' as const, count: 3 }],
			vehicles: [],
			assets: null
		};

		async function mergedPair() {
			const base = { head_evacuee_id: null, status: 'pre_registered' as const };
			const source = await repo.createHousehold({ ...base, label: 'ต้นทาง' }, ctx);
			const target = await repo.createHousehold(
				{ ...base, label: 'ปลายทาง', village_no: '7', pets: [{ species: 'cat', count: 1 }] },
				ctx
			);
			await repo.createEvacuee(evInput({ household_id: source._id }), ctx);
			await repo.createEvacuee(evInput({ household_id: target._id }), ctx);
			await repo.mergeHouseholds(source._id, target._id, ctx);
			// FastAPI's claim can still write a late arrival into the merged family.
			const late = await repo.createEvacuee(evInput({ first_name: 'มาทีหลัง' }), ctx);
			await memoryRepo.put({ ...late, household_id: source._id });
			return { source: source._id, target: target._id, late: late._id };
		}

		const reportIn = (householdId: string, memberId: string) =>
			repo.submitFamilyReportIn({
				householdId,
				household: details,
				members: [{ ...evInput({ first_name: 'มาทีหลัง' }), _id: memberId, reporting_in: true }],
				ctx
			});

		it('reports people into the family it joined and leaves both families details alone', async () => {
			const { source, target, late } = await mergedPair();
			const sourceBefore = await repo.getHousehold(source);

			const result = await reportIn(source, late);

			expect(result.household._id).toBe(target);
			expect(await repo.getEvacuee(late)).toMatchObject({
				household_id: target,
				current_stay: { status: 'arriving' }
			});
			expect(await repo.getHousehold(source)).toEqual(sourceBefore);
			expect(await repo.getHousehold(target)).toMatchObject({
				village_no: '7',
				pets: [{ species: 'cat', count: 1 }]
			});
		});

		it.each([
			['takes back its own member', true, 'pre_registered'],
			['refuses its member whose stay is cancelled', true, 'cancelled'],
			['refuses people from outside', false, 'pre_registered']
		] as const)('a cancelled family %s', async (_title, belongs, stay) => {
			const allowed = belongs && stay === 'pre_registered';
			const hh = await repo.createHousehold(
				{ label: 'ยกเลิก', head_evacuee_id: null, status: 'pre_registered' },
				ctx
			);
			const person = await repo.createEvacuee(evInput(), ctx);
			await memoryRepo.put({
				...person,
				household_id: belongs ? hh._id : null,
				current_stay: { ...person.current_stay, status: stay }
			});
			await memoryRepo.put({ ...hh, status: 'cancelled' });

			const reporting = reportIn(hh._id, person._id);

			if (allowed) await reporting;
			else await expect(reporting).rejects.toThrow(/ถูกยกเลิก/);
			expect((await repo.getHousehold(hh._id))?.status).toBe(allowed ? 'arriving' : 'cancelled');
		});

		it('refuses when the family it joined cannot be found', async () => {
			const { source, late } = await mergedPair();
			const doc = (await repo.getHousehold(source))!;
			await memoryRepo.put({ ...doc, merged_to_household_id: 'household:missing' });
			await expect(reportIn(source, late)).rejects.toThrow(/ถูกรวม/);
			expect((await repo.getEvacuee(late))?.household_id).toBe(source);
		});
	});

	it('rejects an empty household target unless the caller explicitly opts into creation', async () => {
		await expect(
			repo.submitFamilyReportIn({
				householdId: '',
				household: {
					housing_type: 'owned_house',
					address_no: '1',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				},
				members: [{ ...evInput(), reporting_in: true }],
				ctx
			})
		).rejects.toThrow('กรุณาเลือกครอบครัวเดิมหรือยืนยันสร้างครอบครัวใหม่');
	});

	it('reuses the reserved household and member ids when an explicit create report-in is retried', async () => {
		const ids = new UlidReservation();
		const payload = {
			householdId: '',
			createHousehold: true,
			household: {
				housing_type: 'owned_house' as const,
				address_no: '2',
				subdistrict: 'ในเมือง',
				district: 'เมือง',
				province: 'เชียงใหม่',
				pets: [],
				vehicles: [],
				assets: null
			},
			members: [
				{
					...evInput(),
					first_name: 'ครอบครัวซ้ำ',
					reporting_in: true,
					medical_note: 'เบาหวาน'
				}
			],
			ctx,
			ids
		};

		const first = await repo.submitFamilyReportIn(payload);
		const retried = await repo.submitFamilyReportIn(payload);

		expect(retried.household._id).toBe(first.household._id);
		expect(retried.members[0]?._id).toBe(first.members[0]?._id);
		expect(await memoryRepo.allByType('household', isStoredDoc)).toHaveLength(1);
		expect(await memoryRepo.allByType('evacuee', isStoredDoc)).toHaveLength(1);
		expect(await memoryRepo.allByType('medical', isStoredDoc)).toHaveLength(1);
	});

	it('updates household, updates member details, and promotes checked members to arriving', async () => {
		// Create family via pre-registration
		const reg = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'สมชาย',
						last_name: 'ใจดี',
						gender: 'male',
						phone: '0812345678',
						country: 'THAILAND'
					},
					{
						first_name: 'สมหญิง',
						last_name: 'ใจดี',
						gender: 'female',
						phone: '0898765432',
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '10/1',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'public'
		);

		expect(reg.household.status).toBe('pre_registered');
		expect(reg.members[0]!.current_stay.status).toBe('pre_registered');
		expect(reg.members[1]!.current_stay.status).toBe('pre_registered');

		// Now report in only member 0 (สมชาย arrived, สมหญิง did not arrive yet)
		// and also add member 2 (สมปอง newly arrived relative)
		const reportInResult = await repo.submitFamilyReportIn({
			householdId: reg.household._id,
			household: {
				housing_type: 'owned_house',
				address_no: '10/1 แก้ไขใหม่',
				subdistrict: 'ในเมือง',
				district: 'เมือง',
				province: 'เชียงใหม่',
				pets: [{ species: 'cat', count: 1 }],
				vehicles: [{ type: 'motorcycle', license_plate: '1กข 999' }],
				assets: { description: 'กระเป๋าทองคำ', image_url: null }
			},
			members: [
				{
					_id: reg.members[0]!._id,
					first_name: 'สมชาย (อัปเดต)',
					last_name: 'ใจดี',
					gender: 'male',
					phone: '0812345678',
					country: 'THAILAND',
					reporting_in: true
				},
				{
					_id: reg.members[1]!._id,
					first_name: 'สมหญิง',
					last_name: 'ใจดี',
					gender: 'female',
					phone: '0898765432',
					country: 'THAILAND',
					reporting_in: false
				},
				{
					first_name: 'สมปอง',
					last_name: 'ใจดี',
					gender: 'male',
					phone: '0855555555',
					country: 'THAILAND',
					reporting_in: true
				}
			],
			ctx
		});

		// Household updated
		expect(reportInResult.household.address_no).toBe('10/1 แก้ไขใหม่');
		expect(reportInResult.household.pets).toEqual([{ species: 'cat', count: 1 }]);
		expect(reportInResult.household.vehicles).toEqual([
			{ type: 'motorcycle', license_plate: '1กข 999' }
		]);

		// Members in result: 2 members reported in (สมชาย and สมปอง)
		expect(reportInResult.members).toHaveLength(2);
		expect(reportInResult.members.map((m) => m.first_name)).toEqual(['สมชาย (อัปเดต)', 'สมปอง']);
		expect(reportInResult.members.every((m) => m.current_stay.status === 'arriving')).toBe(true);

		// Unchecked member stays pre_registered
		const somying = await repo.getEvacuee(reg.members[1]!._id);
		expect(somying?.current_stay.status).toBe('pre_registered');

		// Household status derived from member statuses: since at least one is arriving and some pre_registered
		const updatedHh = await repo.getHousehold(reg.household._id);
		expect(updatedHh?.status).toBe('arriving');
	});

	it('reassigns evacuee from pre-registered web household to target household and cancels the empty old household', async () => {
		// Evacuee 1 pre-registered on web individually
		const webReg1 = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'วิชัย',
						last_name: 'กล้าหาญ',
						gender: 'male',
						phone: '0811111111',
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '55/1',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'public'
		);

		// Evacuee 2 pre-registered on web individually
		const webReg2 = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'วิภา',
						last_name: 'กล้าหาญ',
						gender: 'female',
						phone: '0822222222',
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '55/1',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'public'
		);

		const oldHh1Id = webReg1.household._id;
		const oldHh2Id = webReg2.household._id;
		const member2Id = webReg2.members[0]!._id;

		// Now, at Station 1 / Kiosk, they report in together under household 1
		await repo.submitFamilyReportIn({
			householdId: oldHh1Id,
			household: {
				housing_type: 'owned_house',
				address_no: '55/1',
				subdistrict: 'ในเมือง',
				district: 'เมือง',
				province: 'เชียงใหม่',
				pets: [],
				vehicles: [],
				assets: null
			},
			members: [
				{
					_id: webReg1.members[0]!._id,
					first_name: 'วิชัย',
					last_name: 'กล้าหาญ',
					gender: 'male',
					phone: null,
					reporting_in: true
				},
				{
					_id: member2Id,
					first_name: 'วิภา',
					last_name: 'กล้าหาญ',
					gender: 'female',
					phone: null,
					reporting_in: true
				}
			],
			ctx
		});

		// Check member 2's household_id is updated to oldHh1Id
		const updatedMember2 = await repo.getEvacuee(member2Id);
		expect(updatedMember2?.household_id).toBe(oldHh1Id);

		// Check old household 2 is now cancelled because it has no members
		const oldHh2 = await repo.getHousehold(oldHh2Id);
		expect(oldHh2?.status).toBe('cancelled');
	});

	it('auto-reassigns head of old household when the head is moved away and other members remain', async () => {
		// Household 1 has Mr A (head, age 40) and Mr B (member, age 25)
		const reg1 = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'นายเอ',
						last_name: 'หัวหน้า',
						gender: 'male',
						phone: '0811111111',
						country: 'THAILAND',
						age: 40
					},
					{
						first_name: 'นายบี',
						last_name: 'ลูกบ้าน',
						gender: 'male',
						phone: '0822222222',
						country: 'THAILAND',
						age: 25
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '100/1',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'public'
		);

		// Household 2 has Mr C (solo, age 30)
		const reg2 = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'นายซี',
						last_name: 'เดี่ยว',
						gender: 'male',
						phone: '0833333333',
						country: 'THAILAND',
						age: 30
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '200/1',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'public'
		);

		const hh1Id = reg1.household._id;
		const hh2Id = reg2.household._id;
		const mrAId = reg1.members[0]!._id;
		const mrBId = reg1.members[1]!._id;
		const mrCId = reg2.members[0]!._id;

		expect(reg1.household.head_evacuee_id).toBe(mrAId);

		// At Station 1, Mr A is pulled into Household 2 (Mr C's household) leaving Mr B behind in Household 1
		await repo.submitFamilyReportIn({
			householdId: hh2Id,
			household: {
				housing_type: 'owned_house',
				address_no: '200/1',
				subdistrict: 'ในเมือง',
				district: 'เมือง',
				province: 'เชียงใหม่',
				pets: [],
				vehicles: [],
				assets: null
			},
			members: [
				{
					_id: mrCId,
					first_name: 'นายซี',
					last_name: 'เดี่ยว',
					gender: 'male',
					phone: null,
					reporting_in: true
				},
				{
					_id: mrAId,
					first_name: 'นายเอ',
					last_name: 'หัวหน้า',
					gender: 'male',
					phone: null,
					reporting_in: true
				}
			],
			ctx
		});

		// 1. Mr A is now in Household 2
		const updatedMrA = await repo.getEvacuee(mrAId);
		expect(updatedMrA?.household_id).toBe(hh2Id);

		// 2. Household 1 is NOT cancelled because Mr B is still there
		const updatedHh1 = await repo.getHousehold(hh1Id);
		expect(updatedHh1?.status).not.toBe('cancelled');

		// 3. Household 1's head has been auto-reassigned to Mr B
		expect(updatedHh1?.head_evacuee_id).toBe(mrBId);
		expect(updatedHh1?.label).toBe('ครอบครัวนายบี ลูกบ้าน');
	});

	it('writes updated household and member records atomically via bulkDocs', async () => {
		const reg = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'ประเสริฐ',
						last_name: 'ทองคำ',
						gender: 'male',
						phone: '0812345678',
						country: 'THAILAND'
					}
				],
				household: {
					housing_type: 'owned_house',
					address_no: '100',
					subdistrict: 'ในเมือง',
					district: 'เมือง',
					province: 'เชียงใหม่',
					pets: [],
					vehicles: [],
					assets: null
				}
			},
			ctx,
			'public'
		);

		const bulkSpy = vi.spyOn(memoryRepo, 'bulkDocs');

		await repo.submitFamilyReportIn({
			householdId: reg.household._id,
			household: {
				housing_type: 'owned_house',
				address_no: '100/1',
				subdistrict: 'ในเมือง',
				district: 'เมือง',
				province: 'เชียงใหม่',
				pets: [],
				vehicles: [],
				assets: null
			},
			members: [
				{
					_id: reg.members[0]!._id,
					first_name: 'ประเสริฐ (รายงานตัว)',
					last_name: 'ทองคำ',
					gender: 'male',
					phone: '0812345678',
					country: 'THAILAND',
					reporting_in: true
				},
				{
					first_name: 'สมจิต',
					last_name: 'ทองคำ',
					gender: 'female',
					phone: null,
					country: 'THAILAND',
					reporting_in: true
				}
			],
			ctx
		});

		expect(bulkSpy).toHaveBeenCalledTimes(1);
		const writtenDocs = bulkSpy.mock.calls[0][0];
		// 1 household + 1 existing updated evacuee + 1 new evacuee = 3 docs
		expect(writtenDocs).toHaveLength(3);
	});
});

describe('peopleRepository singleton', () => {
	it('returns a fresh instance when getShelterDb() changes', () => {
		mockShelterDb = 'shelter_sh001';
		const repo1 = peopleRepository();
		mockShelterDb = 'shelter_sh002';
		const repo2 = peopleRepository();
		expect(repo2).not.toBe(repo1);
	});
});

describe('kiosk walk-in household at Station 1', () => {
	let repo: PeopleRemoteRepository;
	const kioskCtx = { shelterCode: 'SH001', createdBy: 'scanner:KIOSK-01' };
	const household = {
		housing_type: 'owned_house' as const,
		address_no: '1',
		subdistrict: 'ในเมือง',
		district: 'เมือง',
		province: 'เชียงใหม่',
		pets: [],
		vehicles: [],
		assets: null
	};

	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
		repo = new PeopleRemoteRepository('shelter_sh001');
	});

	/**
	 * A legacy walk-in (written before kiosk walk-ins were created `arriving`): the record sits
	 * `kiosk_registered` in its own `pre_registered` household at the card address.
	 */
	async function kioskWalkIn() {
		const snapshot: CardSnapshot = {
			citizen_id: '1234567890123',
			first_name_th: 'สมชาย',
			last_name_th: 'ใจดี',
			address_no: '99/1',
			subdistrict: 'บางนา',
			district: 'บางนา',
			province: 'กรุงเทพมหานคร',
			scanned_at: new Date().toISOString(),
			device_id: 'KIOSK-01'
		};
		const created = createKioskEvacueeFromCard(snapshot, kioskCtx, kioskConsent);
		const unlinked = {
			...created,
			current_stay: { ...created.current_stay, status: 'kiosk_registered' as const }
		};
		const walkInHousehold = {
			...createKioskWalkInHousehold(unlinked, snapshot, kioskCtx),
			status: 'pre_registered' as const
		};
		await memoryRepo.put(walkInHousehold);
		const evacuee = await memoryRepo.put({ ...unlinked, household_id: walkInHousehold._id });
		return { evacuee, householdId: walkInHousehold._id };
	}

	it('moves the walk-in household to arriving when the walk-in reports in', async () => {
		const { evacuee, householdId } = await kioskWalkIn();

		await repo.promoteReportIn(evacuee._id);

		expect((await repo.getHousehold(householdId))?.status).toBe('arriving');
	});

	it('cancels the walk-in household when the walk-in is pulled into another family', async () => {
		const { evacuee, householdId } = await kioskWalkIn();
		const family = await repo.createFamilyRegistration(
			{
				members: [
					{
						first_name: 'สมหญิง',
						last_name: 'ใจดี',
						gender: 'female',
						phone: '0812345678',
						country: 'THAILAND'
					}
				],
				household
			},
			ctx,
			'public'
		);

		await repo.submitFamilyReportIn({
			householdId: family.household._id,
			household,
			members: [
				{
					_id: family.members[0]!._id,
					first_name: 'สมหญิง',
					last_name: 'ใจดี',
					gender: 'female',
					phone: '0812345678',
					country: 'THAILAND',
					reporting_in: true
				},
				{
					_id: evacuee._id,
					first_name: 'สมชาย',
					last_name: 'ใจดี',
					gender: 'male',
					phone: '0898765432',
					country: 'THAILAND',
					reporting_in: true
				}
			],
			ctx
		});

		expect((await repo.getEvacuee(evacuee._id))?.household_id).toBe(family.household._id);
		expect((await repo.getHousehold(householdId))?.status).toBe('cancelled');
	});

	it('cancels the walk-in household when the walk-in registration is cancelled', async () => {
		const { evacuee, householdId } = await kioskWalkIn();

		await repo.cancelEvacueePreRegistration(evacuee._id, ctx);

		expect((await repo.getHousehold(householdId))?.status).toBe('cancelled');
	});
});

describe('evacuee booking_ref survives household writes (CR-169 FR-62)', () => {
	let repo: PeopleRemoteRepository;

	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
		repo = new PeopleRemoteRepository('shelter_sh001');
	});

	const householdInput = (label: string) => ({
		label,
		head_evacuee_id: null,
		status: 'pre_registered' as const,
		municipality_zone: null,
		community: null,
		pets: [],
		vehicles: []
	});

	it('keeps booking_ref through updateEvacuee with a spread of the caller doc', async () => {
		const ev = await repo.createEvacuee(evInput({ booking_ref: 'BK-01TEST' }), ctx);
		const hh = await repo.createHousehold(householdInput('บ้านหนึ่ง'), ctx);

		const saved = await repo.updateEvacuee({ ...ev, household_id: hh._id });

		expect(saved.household_id).toBe(hh._id);
		expect(saved.booking_ref).toBe('BK-01TEST');
		expect((await repo.getEvacuee(ev._id))?.booking_ref).toBe('BK-01TEST');
	});

	it('keeps booking_ref through patchEvacuee', async () => {
		const ev = await repo.createEvacuee(evInput({ booking_ref: 'BK-01TEST' }), ctx);
		const hh = await repo.createHousehold(householdInput('บ้านสอง'), ctx);

		await repo.patchEvacuee(ev._id, { household_id: hh._id });
		await repo.patchEvacuee(ev._id, { first_name: 'ชื่อใหม่' });

		const saved = await repo.getEvacuee(ev._id);
		expect(saved?.household_id).toBe(hh._id);
		expect(saved?.booking_ref).toBe('BK-01TEST');
	});

	it('keeps booking_ref through mergeHouseholds', async () => {
		const ev = await repo.createEvacuee(evInput({ booking_ref: 'BK-01TEST' }), ctx);
		const source = await repo.createHousehold(householdInput('ต้นทาง'), ctx);
		const target = await repo.createHousehold(householdInput('ปลายทาง'), ctx);
		await repo.updateEvacuee({ ...ev, household_id: source._id });

		const { mergedMembers } = await repo.mergeHouseholds(source._id, target._id, ctx);

		expect(mergedMembers.map((m) => m._id)).toContain(ev._id);
		expect((await repo.getEvacuee(ev._id))?.booking_ref).toBe('BK-01TEST');
		expect(mergedMembers.find((m) => m._id === ev._id)?.booking_ref).toBe('BK-01TEST');
	});

	describe('submitFamilyReportIn', () => {
		const reportInHousehold = {
			housing_type: 'owned_house' as const,
			address_no: '1',
			subdistrict: 'ในเมือง',
			district: 'เมือง',
			province: 'เชียงใหม่',
			pets: [],
			vehicles: [],
			assets: null
		};

		it('keeps booking_ref when an api-registered pre_registered member reports in', async () => {
			const hh = await repo.createHousehold(householdInput('จองผ่านพาร์ทเนอร์'), ctx);
			const ev = await repo.createEvacuee(
				evInput({
					booking_ref: 'BK-01TEST',
					registered_via: 'api',
					status: 'pre_registered',
					household_id: hh._id
				}),
				ctx
			);

			const { members } = await repo.submitFamilyReportIn({
				householdId: hh._id,
				household: reportInHousehold,
				members: [
					{
						_id: ev._id,
						first_name: 'Somchai',
						last_name: 'Jaidee',
						gender: 'male',
						phone: '0812345678',
						country: 'THAILAND',
						reporting_in: true
					}
				],
				ctx
			});

			const saved = await repo.getEvacuee(ev._id);
			expect(saved?.current_stay.status).toBe('arriving');
			expect(saved?.registered_via).toBe('api');
			expect(saved?.booking_ref).toBe('BK-01TEST');
			expect(members.find((m) => m._id === ev._id)?.booking_ref).toBe('BK-01TEST');
		});

		it('never stamps a booking_ref smuggled onto a new report-in member', async () => {
			const hh = await repo.createHousehold(householdInput('สมาชิกใหม่'), ctx);

			const { members } = await repo.submitFamilyReportIn({
				householdId: hh._id,
				household: reportInHousehold,
				members: [
					{
						first_name: 'Somying',
						last_name: 'Jaidee',
						gender: 'female',
						phone: '0812345678',
						country: 'THAILAND',
						reporting_in: true,
						booking_ref: 'BK-FORGED'
					} as never
				],
				ctx
			});

			expect(members).toHaveLength(1);
			expect(members[0]).not.toHaveProperty('booking_ref');
			expect(await repo.getEvacuee(members[0]!._id)).not.toHaveProperty('booking_ref');
		});
	});
});
