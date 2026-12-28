// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte';
import { langState } from '$lib/states/i18n.svelte';
import EvacueeEditModalShell from './evacuee-edit-modal-shell.svelte';

let instance: ReturnType<typeof mount> | null = null;

async function renderShell(overrides: Record<string, unknown> = {}) {
	langState.current = 'en';
	const handlers = { onClose: vi.fn(), onSubmit: vi.fn() };
	instance = mount(EvacueeEditModalShell, {
		target: document.body,
		props: {
			show: true,
			title: 'Edit emergency contact',
			description: 'Name, phone number and relationship',
			cancelLabel: 'Cancel',
			submitLabel: 'Save',
			savingLabel: 'Saving…',
			titleId: 'shell-title',
			children: createRawSnippet(() => ({ render: () => '<p>field body</p>' })),
			...handlers,
			...overrides
		}
	});
	flushSync();
	await tick();
	return handlers;
}

const buttons = (text: string) =>
	[...document.body.querySelectorAll<HTMLButtonElement>('button')].filter(
		(b) => b.textContent?.trim() === text
	);

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
	langState.current = 'th';
});

describe('EvacueeEditModalShell', () => {
	it('shows title, description and the body once', async () => {
		await renderShell();

		expect(document.body.querySelector('h2')?.textContent).toBe('Edit emergency contact');
		expect(document.body.textContent).toContain('Name, phone number and relationship');
		expect(document.body.textContent?.match(/field body/g)).toHaveLength(1);
		expect(document.body.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBe(
			'shell-title'
		);
	});

	it('names the dialog from a heading that no breakpoint hides', async () => {
		await renderShell();

		const heading = document.getElementById('shell-title')!;
		expect(heading.tagName).toBe('H2');
		expect(heading.textContent).toBe('Edit emergency contact');
		// the responsive (hidden on one side) visible titles must not carry the label themselves
		expect(heading.closest('.hidden, .md\\:flex, .md\\:hidden')).toBeNull();
		expect(document.body.querySelectorAll('[id="shell-title"]')).toHaveLength(1);
	});

	it('submits from the desktop footer and the mobile top bar', async () => {
		const { onSubmit } = await renderShell();

		for (const save of buttons('Save')) save.click();

		expect(buttons('Save')).toHaveLength(2);
		expect(onSubmit).toHaveBeenCalledTimes(2);
	});

	it('closes from cancel and the labelled close button', async () => {
		const { onClose } = await renderShell();

		for (const cancel of buttons('Cancel')) cancel.click();
		document.body.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();

		expect(onClose).toHaveBeenCalledTimes(3);
	});

	it('disables submit and shows the saving label while saving', async () => {
		await renderShell({ saving: true });

		const saving = buttons('Saving…');
		expect(saving).toHaveLength(2);
		expect(saving.every((b) => b.disabled)).toBe(true);
	});

	it('stays one centred window with a single save button when asked to', async () => {
		const { onSubmit, onClose } = await renderShell({ centered: true });

		expect(buttons('Save')).toHaveLength(1);
		buttons('Save')[0].click();
		buttons('Cancel')[0].click();
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('renders nothing when hidden', async () => {
		await renderShell({ show: false });

		expect(document.body.querySelector('[role="dialog"]')).toBeNull();
	});
});
