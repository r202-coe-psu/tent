// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee } from '../../domain/people';
import EvacueeProfileActionsModal from './evacuee-profile-actions-modal.svelte';

const evacuee = { _id: 'evacuee:1', first_name: 'Anna', last_name: 'Schmidt' } as Evacuee;
const statusInfo = { label: 'Checked in', shortLabel: 'Checked in', colorClass: '', dotClass: '' };

let instance: ReturnType<typeof mount> | null = null;

async function renderModal() {
	langState.current = 'en';
	const handlers = {
		onOpenZoneModal: vi.fn(),
		onOpenStatusModal: vi.fn(),
		onOpenHandoverSlip: vi.fn()
	};
	instance = mount(EvacueeProfileActionsModal, {
		target: document.body,
		props: { open: true, evacuee, statusInfo, ...handlers }
	});
	flushSync();
	await tick();
	return handlers;
}

const byText = (text: string) =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
		b.textContent?.includes(text)
	);

afterEach(async () => {
	if (instance) unmount(instance);
	instance = null;
	await new Promise((resolve) => setTimeout(resolve, 50));
	document.body.innerHTML = '';
	langState.current = 'th';
});

describe('EvacueeProfileActionsModal', () => {
	it('lists change zone, change status and print slip under Operations', async () => {
		await renderModal();

		expect(document.body.textContent).toContain('Operations');
		expect(byText('Change zone')).toBeDefined();
		expect(byText('Change status')).toBeDefined();
		expect(byText('Print handover slip')).toBeDefined();
	});

	it('runs the chosen action', async () => {
		const { onOpenZoneModal, onOpenStatusModal, onOpenHandoverSlip } = await renderModal();

		byText('Change zone')!.click();
		byText('Change status')!.click();
		byText('Print handover slip')!.click();

		expect(onOpenZoneModal).toHaveBeenCalledOnce();
		expect(onOpenStatusModal).toHaveBeenCalledOnce();
		expect(onOpenHandoverSlip).toHaveBeenCalledOnce();
	});
});
