// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { toast } from 'svelte-sonner';
import { NotFoundError } from '$lib/utils/errors';

const mocks = vi.hoisted(() => ({
	readControlledSkills: vi.fn(),
	countMissingReviews: vi.fn(),
	topUpSkillReviews: vi.fn(),
	invalidateQueries: vi.fn()
}));
vi.mock('../data/controlled-skills.remote', () => mocks);
vi.mock('../data/skill-review-top-up.remote', () => mocks);
vi.mock('@tanstack/svelte-query', () => ({ useQueryClient: () => mocks }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/db/shelter', () => ({ resolveShelterCode: () => 'SH001' }));
vi.mock('$lib/features/shelters', () => ({
	useShelters: () => ({ data: [{ code: 'SH001' }, { code: 'SH002' }] })
}));
vi.mock('../application/queries', () => ({ volunteerKeys: { all: ['volunteers'] } }));

import SkillReviewTopUp from './skill-review-top-up.svelte';

type Instance = { afterSave: () => Promise<void> };
let instance: Instance | null = null;
const wait = async () => {
	await new Promise((resolve) => setTimeout(resolve, 10));
	flushSync();
};
async function render(scope: 'shelter' | 'global' = 'shelter') {
	instance = mount(SkillReviewTopUp, { target: document.body, props: { scope } }) as Instance;
	flushSync();
	await wait();
}
const text = () => document.body.textContent?.replace(/\s+/g, ' ').trim();
const click = async (label: string) => {
	[...document.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!.click();
	await wait();
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.readControlledSkills.mockResolvedValue([{ code: 'medical', aliases: ['medical'] }]);
	mocks.countMissingReviews.mockResolvedValue(0);
	mocks.topUpSkillReviews.mockResolvedValue(0);
});
afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('SkillReviewTopUp (CR-281 part E)', () => {
	it('stays out of the way when nobody misses an entry', async () => {
		await render();
		expect(text()).toBe('');
		await instance!.afterSave();
		expect(mocks.topUpSkillReviews).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it('fills after a save, with progress', async () => {
		await render();
		mocks.countMissingReviews.mockResolvedValue(120);
		let step!: (count: number) => void;
		let finish!: (left: number) => void;
		mocks.topUpSkillReviews.mockImplementation((_db, _skills, onFilled) => {
			step = onFilled;
			return new Promise((resolve) => (finish = resolve));
		});
		const saving = instance!.afterSave();
		await wait();
		step(50);
		flushSync();
		expect(text()).toContain('เติมแล้ว 50 จาก 120 คน');

		step(70);
		finish(0);
		await saving;
		flushSync();
		expect(text()).toBe('');
		expect(toast.success).toHaveBeenCalledWith('เติมรายการรอตรวจทักษะให้อาสา 120 คนแล้ว');
		expect(mocks.invalidateQueries).toHaveBeenCalled();
	});

	it('says so when it broke half-way, and "เติมต่อ" finishes it', async () => {
		await render();
		mocks.countMissingReviews.mockResolvedValue(3);
		mocks.topUpSkillReviews.mockImplementationOnce(async (_db, _skills, onFilled) => {
			onFilled(1);
			throw new Error('เน็ตหลุด');
		});
		await instance!.afterSave();
		flushSync();
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(text()).toContain('เติมแล้ว 1 จาก 3 คน');
		expect(text()).toContain('SH001: เน็ตหลุด');

		await click('เติมต่อ');
		expect(mocks.topUpSkillReviews).toHaveBeenCalledTimes(2);
		expect(text()).toBe('');
	});

	it('offers "เติมต่อ" on opening when an earlier run was cut off', async () => {
		mocks.countMissingReviews.mockResolvedValue(7);
		await render();
		expect(text()).toContain('มีอาสา 7 คน');
		expect(mocks.topUpSkillReviews).not.toHaveBeenCalled();
	});

	it('shows a failed check as a failure', async () => {
		mocks.countMissingReviews.mockRejectedValue(new Error('อ่านไม่ได้'));
		await render();
		expect(text()).toContain('SH001: อ่านไม่ได้');
	});

	it('covers every shelter for the central catalog, one failure not stopping the rest', async () => {
		await render('global');
		mocks.countMissingReviews.mockImplementation(async (db: string) => {
			if (db === 'shelter_sh001') throw new Error('ล่ม');
			return 2;
		});
		await instance!.afterSave();
		flushSync();
		expect(mocks.topUpSkillReviews.mock.calls.map(([db]) => db)).toEqual(['shelter_sh002']);
		expect(text()).toContain('SH001: ล่ม');
	});

	it('gives a save that lands during a run its own run', async () => {
		await render();
		mocks.countMissingReviews.mockResolvedValue(1);
		let finish!: (left: number) => void;
		mocks.topUpSkillReviews.mockImplementationOnce(
			() => new Promise((resolve) => (finish = resolve))
		);
		const first = instance!.afterSave();
		await wait();
		const second = instance!.afterSave();
		finish(0);
		await Promise.all([first, second]);
		expect(mocks.topUpSkillReviews).toHaveBeenCalledTimes(2);
	});

	it('still reports a failure when the save lands during the check on opening', async () => {
		let counted!: (missing: number) => void;
		mocks.countMissingReviews.mockImplementationOnce(
			() => new Promise((resolve) => (counted = resolve))
		);
		await render();
		const saving = instance!.afterSave();
		mocks.countMissingReviews.mockResolvedValue(2);
		mocks.topUpSkillReviews.mockRejectedValue(new Error('เน็ตหลุด'));
		counted(0);
		await saving;
		flushSync();
		expect(toast.error).toHaveBeenCalledTimes(1);
		expect(text()).toContain('เติมต่อ');
	});

	it('skips a shelter that has no database yet, but no other failure', async () => {
		mocks.countMissingReviews.mockImplementation(async (db: string) => {
			if (db === 'shelter_sh002') throw new NotFoundError();
			return 0;
		});
		await render('global');
		expect(text()).toBe('');
		await instance!.afterSave();
		expect(toast.error).not.toHaveBeenCalled();
	});
});
