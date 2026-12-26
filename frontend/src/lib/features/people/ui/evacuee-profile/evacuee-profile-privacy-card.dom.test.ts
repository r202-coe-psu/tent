// @vitest-environment happy-dom
// CR-218 FR-A1-2 — the confirm dialog only exists after a click, so it needs a mounted card.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

vi.mock('../../application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../application/queries')>()),
	useSetSearchVisibility: () => ({ mutate: () => {}, isPending: false })
}));

import { createEvacuee } from '../../domain/people';
import EvacueeProfilePrivacyCard from './evacuee-profile-privacy-card.svelte';

const ctx = { shelterCode: 'SH001', createdBy: 'staff-1' };
const WARNING = 'ศูนย์ปิดแล้ว ถ้าซ่อนแล้วจะเปิดแสดงกลับไม่ได้จนกว่าจะเปิดศูนย์อีกครั้ง';

let instance: ReturnType<typeof mount> | null = null;

async function openDialog(shelterStatus: string, searchExcluded: boolean) {
	const evacuee = createEvacuee(
		{ first_name: 'สมชาย', last_name: 'ใจดี', gender: 'male', phone: null },
		ctx,
		null
	);
	instance = mount(EvacueeProfilePrivacyCard, {
		target: document.body,
		props: {
			evacuee: { ...evacuee, privacy: { search_excluded: searchExcluded } },
			profileHref: (id: string) => `/profile/${id}`,
			readonly: false,
			shelterStatus,
			getAuthorContext: () => ctx
		}
	});
	flushSync();
	document.body
		.querySelector<HTMLButtonElement>('button[aria-label="แสดงในระบบค้นหาญาติ"]')!
		.click();
	await tick();
	flushSync();
	const dialog = document.body.querySelector('[role="alertdialog"]');
	expect(dialog).not.toBeNull();
	return dialog!.textContent;
}

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('EvacueeProfilePrivacyCard confirm dialog (#1092)', () => {
	it('warns before hiding a person in a closed shelter', async () => {
		expect(await openDialog('closed', false)).toContain(WARNING);
	});

	it.each([
		['hiding', false],
		['showing', true]
	])('does not warn when %s in an open shelter', async (_, searchExcluded) => {
		expect(await openDialog('open', searchExcluded)).not.toContain(WARNING);
	});
});
