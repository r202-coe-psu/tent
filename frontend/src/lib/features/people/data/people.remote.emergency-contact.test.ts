// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createInMemoryRepository } from '$lib/db/in-memory-repository';

let memoryRepo = createInMemoryRepository();

vi.mock('$lib/db/shelter', () => ({
	getShelterCode: () => 'SH001',
	getShelterDb: () => 'shelter_sh001'
}));

vi.mock('$lib/db/repository', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/db/repository')>();
	return { ...actual, createRemoteRepository: () => memoryRepo };
});

import { PeopleRemoteRepository } from './people.remote';
import type { EvacueeInput } from '../domain/people';

const ctx = { shelterCode: 'SH001', createdBy: 'tester' };

function evInput(over: Partial<EvacueeInput> = {}): EvacueeInput {
	return { first_name: 'Somchai', last_name: 'Jaidee', gender: 'male', phone: null, ...over };
}

describe('PeopleRemoteRepository.listByEmergencyContactPhone', () => {
	let repo: PeopleRemoteRepository;

	beforeEach(() => {
		memoryRepo = createInMemoryRepository();
		repo = new PeopleRemoteRepository('shelter_sh001');
	});

	it('returns the evacuees whose emergency contact has that phone', async () => {
		const naming = await repo.createEvacuee(
			evInput({
				first_name: 'Naming',
				emergency_contact: { name: 'Aunt', phone: '0891112233', relation: 'ป้า' }
			}),
			ctx
		);
		await repo.createEvacuee(
			evInput({
				first_name: 'Other',
				emergency_contact: { name: 'Uncle', phone: '0800000000', relation: 'ลุง' }
			}),
			ctx
		);
		await repo.createEvacuee(evInput({ first_name: 'NoContact' }), ctx);

		const found = await repo.listByEmergencyContactPhone('0891112233');
		expect(found.map((e) => e._id)).toEqual([naming._id]);
	});

	it('matches a formatted phone against the stored 10-digit number', async () => {
		const naming = await repo.createEvacuee(
			evInput({ emergency_contact: { name: 'Aunt', phone: '0891112233', relation: 'ป้า' } }),
			ctx
		);
		const found = await repo.listByEmergencyContactPhone('+66 89-111-2233');
		expect(found.map((e) => e._id)).toEqual([naming._id]);
	});

	it('matches a dashed local input against the stored 10-digit number', async () => {
		const naming = await repo.createEvacuee(
			evInput({ emergency_contact: { name: 'Aunt', phone: '0891112233', relation: 'ป้า' } }),
			ctx
		);
		const found = await repo.listByEmergencyContactPhone('089-111-2233');
		expect(found.map((e) => e._id)).toEqual([naming._id]);
	});

	it('also finds contacts saved before phones were normalised (dashes, spaces, +66)', async () => {
		const legacyForms = ['089-111-2233', '089 111 2233', '+66891112233', '66891112233'];
		const saved: string[] = [];
		for (const [i, phone] of legacyForms.entries()) {
			const doc = await repo.createEvacuee(evInput({ first_name: `Legacy${i}` }), ctx);
			// Older / non-form writers stored the number exactly as typed.
			await memoryRepo.put({
				...doc,
				emergency_contact: { name: 'Aunt', phone, relation: 'ป้า' }
			});
			saved.push(doc._id);
		}
		await repo.createEvacuee(
			evInput({ emergency_contact: { name: 'Uncle', phone: '0800000000', relation: 'ลุง' } }),
			ctx
		);

		const found = await repo.listByEmergencyContactPhone('0891112233');
		expect(found.map((e) => e._id).sort()).toEqual([...saved].sort());
	});

	it('finds 9-digit landline contacts stored in any legacy spelling', async () => {
		// Bangkok `02-XXX-XXXX` and provincial `0XX-XXX-XXX`, as typed by older writers.
		const cases: Array<{ query: string; stored: string[] }> = [
			{
				query: '021234567',
				stored: [
					'021234567',
					'02-123-4567',
					'02 123 4567',
					'02-1234567',
					'+6621234567',
					'6621234567'
				]
			},
			{
				query: '074282000',
				stored: [
					'074282000',
					'074-282-000',
					'074 282 000',
					'074-282000',
					'+6674282000',
					'6674282000'
				]
			}
		];
		for (const { query, stored } of cases) {
			const saved: string[] = [];
			for (const [i, phone] of stored.entries()) {
				const doc = await repo.createEvacuee(evInput({ first_name: `Land${query}${i}` }), ctx);
				await memoryRepo.put({
					...doc,
					emergency_contact: { name: 'Aunt', phone, relation: 'ป้า' }
				});
				saved.push(doc._id);
			}
			const found = await repo.listByEmergencyContactPhone(query);
			expect(found.map((e) => e._id).sort()).toEqual([...saved].sort());
		}
	});

	it('finds a landline contact from a formatted input', async () => {
		const created = await repo.createEvacuee(evInput(), ctx);
		// The form schema only accepts mobiles now; landlines exist from older writers.
		const doc = {
			...created,
			emergency_contact: { name: 'Aunt', phone: '074282000', relation: 'ป้า' }
		};
		await memoryRepo.put(doc);
		const found = await repo.listByEmergencyContactPhone('074-282-000');
		expect(found.map((e) => e._id)).toEqual([doc._id]);
	});

	it('returns nothing for a blank phone instead of matching every evacuee', async () => {
		await repo.createEvacuee(evInput(), ctx);
		expect(await repo.listByEmergencyContactPhone('  ')).toEqual([]);
	});
});
