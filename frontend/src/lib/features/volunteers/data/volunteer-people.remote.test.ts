import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryRepository } from '$lib/db/in-memory-repository';
import { NotFoundError } from '$lib/utils/errors';

const couch = vi.hoisted(() => ({
	couchDbFetch: vi.fn(),
	findDocs: vi.fn(),
	findDocsPage: vi.fn()
}));
vi.mock('$lib/db/couch-db', () => couch);
vi.mock('$lib/db/shelter', () => ({
	getShelterDb: (code = 'SH001') => `shelter_${code.toLowerCase()}`
}));

import { makeVolunteer, type VolunteerInput } from '../domain/volunteer.schema';
import { matchesVolunteerSearch, volunteerSearchFields } from '../domain/volunteer-search';
import { peopleDocSelector } from '../domain/volunteer-people';
import {
	findPeopleIds,
	PEOPLE_READ_CAP,
	PEOPLE_VIEW_MISSING_MESSAGE,
	readPeopleCounts,
	readPeopleGroupIds,
	readPeoplePageIds,
	readPeopleRows,
	searchVolunteerIdsByName
} from './volunteer-people.remote';

let repo = createInMemoryRepository();
let code = 0;
/** `phone` skips the form's rule: stored profiles hold dashed and landline numbers too. */
async function seed({ phone = '0812345678', ...input }: Partial<VolunteerInput> = {}) {
	code += 1;
	const doc = makeVolunteer(
		{
			first_name: 'สมชาย',
			last_name: 'ใจดี',
			phone: null,
			skills: [],
			source: 'walk_in',
			national_id: '1234567890123',
			...input
		} as VolunteerInput,
		{ shelterCode: 'SH001', createdBy: 'tester' },
		{ volunteer_code: `V-${String(code).padStart(3, '0')}` }
	);
	return repo.put({
		...doc,
		phone,
		phone_hash: 'ph',
		tracking_token_hash: 'th',
		national_id_hash: 'nh'
	});
}

const viewUrl = (call: number) => {
	const [db, path] = couch.couchDbFetch.mock.calls[call];
	const url = new URL(path, 'http://x');
	return { db, path: url.pathname, params: Object.fromEntries(url.searchParams) };
};

beforeEach(() => {
	repo = createInMemoryRepository();
	code = 0;
	vi.clearAllMocks();
	couch.findDocsPage.mockImplementation((_db, query) => repo.findPage(query));
	// Projects like CouchDB, so a missing `fields` entry shows up as a missing value.
	couch.findDocs.mockImplementation(async (_db, query) => {
		const { docs } = await repo.findPage<Record<string, unknown>>(query);
		return docs.map((doc) =>
			Object.fromEntries(Object.entries(doc).filter(([key]) => query.fields.includes(key)))
		);
	});
});

describe('volunteer_people reads', () => {
	it('reads every count with one group_level=1 request', async () => {
		couch.couchDbFetch.mockResolvedValue({
			rows: [
				{ key: ['all'], value: 34 },
				{ key: ['pending'], value: 12 },
				{ key: ['pending:identity'], value: 9 }
			]
		});

		expect(await readPeopleCounts()).toEqual({
			all: 34,
			pending: 12,
			ready: 0,
			'pending:identity': 9,
			'pending:skill': 0
		});
		expect(couch.couchDbFetch).toHaveBeenCalledTimes(1);
		expect(viewUrl(0)).toEqual({
			db: 'shelter_sh001',
			path: '/_design/app/_view/volunteer_people',
			params: { group_level: '1' }
		});
	});

	it('fails with a clear message when the view is not deployed, instead of counting zero', async () => {
		couch.couchDbFetch.mockRejectedValue(new NotFoundError());
		await expect(readPeopleCounts()).rejects.toThrow(PEOPLE_VIEW_MISSING_MESSAGE);
		await expect(readPeoplePageIds('all', 1, 10)).rejects.toThrow(PEOPLE_VIEW_MISSING_MESSAGE);
	});

	it('reads one page of ids without documents', async () => {
		couch.couchDbFetch.mockResolvedValue({ rows: [{ id: 'volunteer:b', key: ['ready', 0, 'x'] }] });

		expect(await readPeoplePageIds('ready', 3, 10)).toEqual(['volunteer:b']);
		expect(viewUrl(0).params).toEqual({
			reduce: 'false',
			startkey: '["ready"]',
			endkey: '["ready",{}]',
			limit: '10',
			skip: '20'
		});
	});

	it('reads a whole group in pages of 1,000, resuming after the last key', async () => {
		const row = (n: number) => ({ id: `v${n}`, key: ['all', 0, `v${n}`] });
		couch.couchDbFetch
			.mockResolvedValueOnce({ rows: Array.from({ length: 1000 }, (_, n) => row(n)) })
			.mockResolvedValueOnce({ rows: [row(1000)] });
		const progress = vi.fn();

		const result = await readPeopleGroupIds('all', progress);

		expect(result.ids).toHaveLength(1001);
		expect(result.truncated).toBe(false);
		expect(viewUrl(1).params).toMatchObject({ startkey: '["all",0,"v999"]', skip: '1' });
		expect(progress.mock.calls).toEqual([[1000], [1001]]);
	});

	it('stops at the cap and says so', async () => {
		couch.couchDbFetch.mockResolvedValue({
			rows: Array.from({ length: 1000 }, (_, n) => ({ id: `v${n}`, key: ['all', 0, `v${n}`] }))
		});
		const result = await readPeopleGroupIds('all');
		expect(result.truncated).toBe(true);
		expect(result.ids).toHaveLength(PEOPLE_READ_CAP);
	});
});

describe('findPeopleIds', () => {
	it('loops the bookmark until a short page, reading _id only', async () => {
		const page = (n: number, from: number) =>
			Array.from({ length: n }, (_, i) => ({ _id: `volunteer:${from + i}` }));
		couch.findDocsPage
			.mockResolvedValueOnce({ docs: page(1000, 0), bookmark: 'b1' })
			.mockResolvedValueOnce({ docs: page(3, 1000), bookmark: 'b2' });

		const result = await findPeopleIds({ type: 'volunteer' });

		expect(result).toMatchObject({ truncated: false });
		expect(result.ids).toHaveLength(1003);
		expect(couch.findDocsPage.mock.calls.map(([, query]) => query)).toEqual([
			{ selector: { type: 'volunteer' }, fields: ['_id'], limit: 1000 },
			{ selector: { type: 'volunteer' }, fields: ['_id'], limit: 1000, bookmark: 'b1' }
		]);
	});

	it('finds the same people as the search box did in the browser', async () => {
		const people = [
			await seed({ nickname: 'ชาย', occupation: 'พยาบาล' }),
			await seed({ first_name: 'สมหญิง', last_name: 'ใจดีมาก', phone: '089-111-2222' }),
			await seed({ first_name: 'John', last_name: 'Smith (Jr.)', phone: null }),
			await seed({ first_name: 'แม่ สมใจ', last_name: 'ณ อยุธยา', phone: '02 345 6789' })
		];
		const queries = [
			'สมชาย ใจดี',
			'ย ใจ',
			'ใจดี',
			'สมใจ ณ อยุ',
			'JOHN SMITH',
			'(jr.)',
			'.*',
			'v002',
			'V 003',
			'-',
			'0891112222',
			'081-234-5678',
			'(02) 345',
			'พยาบาล',
			'ชาย',
			'1',
			'ไม่มีคนนี้'
		];
		for (const query of queries) {
			const { ids } = await findPeopleIds(peopleDocSelector({ search: query })!);
			const expected = people.filter((p) =>
				matchesVolunteerSearch(volunteerSearchFields(p), query)
			);
			expect([query, ids.sort()]).toEqual([query, expected.map((p) => p._id).sort()]);
		}
	});

	it('combines source, personnel type and a skill stored as code or label', async () => {
		const byCode = await seed({ skills: ['medical'] });
		const byLabel = await seed({ skills: ['การแพทย์ / ปฐมพยาบาล'] });
		await seed({ skills: ['medical'], source: 'staff_entry' });
		await seed({ skills: ['medical'], personnel_type: 'staff' });
		await seed({ skills: ['paramedical'] });

		const { ids } = await findPeopleIds(
			peopleDocSelector({
				source: 'walk_in',
				personnelType: 'volunteer',
				skillValues: ['medical', 'การแพทย์ / ปฐมพยาบาล']
			})!
		);
		expect(ids.sort()).toEqual([byCode._id, byLabel._id].sort());
	});
});

describe('readPeopleRows', () => {
	it('keeps the order of the page and leaves the private fields in the database', async () => {
		const a = await seed();
		const b = await seed({ first_name: 'สมหญิง' });

		const rows = await readPeopleRows([b._id, a._id]);

		expect(rows.map((row) => row._id)).toEqual([b._id, a._id]);
		for (const field of [
			'national_id',
			'national_id_hash',
			'phone_hash',
			'tracking_token',
			'tracking_token_hash'
		]) {
			expect(rows[0]).not.toHaveProperty(field);
		}
		expect(couch.findDocs).toHaveBeenCalledTimes(1);
		expect(couch.findDocs.mock.calls[0][1].limit).toBe(2);
	});

	it('sends nothing for an empty page', async () => {
		expect(await readPeopleRows([])).toEqual([]);
		expect(couch.findDocs).not.toHaveBeenCalled();
	});
});

describe('searchVolunteerIdsByName', () => {
	it('returns at most 50 ids by name or nickname, from the given shelter', async () => {
		const a = await seed({ nickname: 'หมี' });
		await seed({ first_name: 'อื่น', last_name: 'คน', occupation: 'สมชาย' });

		expect(await searchVolunteerIdsByName('สมชาย ใจ', 'SH004')).toEqual([a._id]);
		expect(await searchVolunteerIdsByName('หมี')).toEqual([a._id]);
		expect(couch.findDocs.mock.calls[0][0]).toBe('shelter_sh004');
		expect(couch.findDocs.mock.calls[0][1]).toMatchObject({ fields: ['_id'], limit: 50 });
	});

	it('finds nobody for a blank query without asking', async () => {
		expect(await searchVolunteerIdsByName('   ')).toEqual([]);
		expect(couch.findDocs).not.toHaveBeenCalled();
	});
});

describe('peopleDocSelector', () => {
	it('is null without a filter, trims and caps the text, and escapes every pattern', () => {
		expect(peopleDocSelector({ search: '   ', source: '', personnelType: '' })).toBeNull();
		const selector = peopleDocSelector({ search: `  ${'a'.repeat(150)}(` })!;
		const [first] = selector.$or as { first_name: { $regex: string } }[];
		expect(first.first_name.$regex).toBe(`(?i)${'a'.repeat(100)}`);
		const risky = peopleDocSelector({ search: '(a+)+$' })!;
		expect((risky.$or as (typeof first)[])[0].first_name.$regex).toBe('(?i)\\(a\\+\\)\\+\\$');
	});
});
