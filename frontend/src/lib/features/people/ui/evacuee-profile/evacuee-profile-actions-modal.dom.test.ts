// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee } from '../../domain/people';
import EvacueeProfileActionsModal from './evacuee-profile-actions-modal.svelte';

const evacuee = { _id: 'evacuee:1', first_name: 'Anna', last_name: 'Schmidt' } as Evacuee;
const statusInfo = { label: 'Checked in', shortLabel: 'Checked in', colorClass: '', dotClass: '' };

let instance: ReturnType<typeof mount> | null = null;

async function renderModal(info: typeof statusInfo = statusInfo) {
	langState.current = 'en';
	const handlers = {
		onOpenZoneModal: vi.fn(),
		onOpenStatusModal: vi.fn()
	};
	instance = mount(EvacueeProfileActionsModal, {
		target: document.body,
		props: { open: true, evacuee, statusInfo: info, ...handlers }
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
	it('lists change zone and change status under Operations, without a handover slip', async () => {
		await renderModal();

		expect(document.body.textContent).toContain('Operations');
		expect(byText('Change zone')).toBeDefined();
		expect(byText('Change status')).toBeDefined();
		expect(byText('Print handover slip')).toBeUndefined();
	});

	it('runs the chosen action', async () => {
		const { onOpenZoneModal, onOpenStatusModal } = await renderModal();

		byText('Change zone')!.click();
		byText('Change status')!.click();

		expect(onOpenZoneModal).toHaveBeenCalledOnce();
		expect(onOpenStatusModal).toHaveBeenCalledOnce();
	});

	it('colours the change-status button and its dot from the real stay status', async () => {
		await renderModal({
			label: 'Temporary leave',
			shortLabel: 'Temporary leave',
			colorClass: 'bg-amber-50 text-amber-900 border-amber-200',
			dotClass: 'bg-amber-500'
		});

		const button = byText('Change status')!;
		expect(button.className).toContain('bg-amber-50');
		expect(button.className).not.toContain('#ECFDF5');
		expect(button.querySelector('span')?.className).toContain('bg-amber-500');
	});

	it('keeps a neutral change-status button while the status is unknown', async () => {
		await renderModal(null as never);

		expect(byText('Change status')!.className).not.toContain('#ECFDF5');
	});
});
