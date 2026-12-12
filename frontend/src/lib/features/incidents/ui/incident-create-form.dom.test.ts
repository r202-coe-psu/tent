// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import './__fixtures__/happy-dom-form-method';
import QueryHost from './__fixtures__/query-host.svelte';
import IncidentCreateForm from './incident-create-form.svelte';

vi.mock('$lib/features/people', () => ({
	useEvacuee: (id: () => string) => ({
		isLoading: false,
		data: id() === 'evacuee:01A' ? { first_name: 'มาลี', last_name: 'ศรีสุข' } : undefined
	}),
	useSearchEvacuees: () => ({ data: [], isFetching: false })
}));

let instance: ReturnType<typeof mount> | null = null;

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

async function render(props: object) {
	instance = mount(QueryHost, {
		target: document.body,
		props: { component: IncidentCreateForm, props }
	});
	await tick();
	flushSync();
}

describe('IncidentCreateForm initialComplainantEvacueeId', () => {
	it('preselects that evacuee as the complainant', async () => {
		await render({ initialComplainantEvacueeId: 'evacuee:01A' });

		expect(document.body.textContent).toContain('มาลี ศรีสุข');
	});

	it('leaves the complainant picker empty when no initial evacuee is given', async () => {
		await render({});

		expect(document.body.textContent).not.toContain('มาลี ศรีสุข');
		expect(document.body.querySelector('input[placeholder^="ค้นหาชื่อ"]')).not.toBeNull();
	});
});

describe('IncidentCreateForm drawer variant with a fixed complainant', () => {
	const drawerProps = {
		variant: 'drawer',
		formId: 'f1',
		initialComplainantEvacueeId: 'evacuee:01A',
		initialComplainantEvacueeName: 'มาลี ศรีสุข'
	};
	const clearButton = () =>
		[...document.body.querySelectorAll('button')].find((b) =>
			b.textContent?.includes('ล้างผู้เข้าพักที่เลือก')
		) ?? null;
	const readonlyValues = () =>
		[...document.body.querySelectorAll<HTMLInputElement>('input[readonly]')].map((i) => i.value);

	it('shows the complainant type and evacuee as read-only fields, with no way to change them', async () => {
		await render(drawerProps);

		expect(readonlyValues()).toEqual(['ผู้เข้าพัก', 'มาลี ศรีสุข']);
		expect(document.body.textContent).toContain('ผู้แจ้งเป็นผู้พักพิงคนนี้');
		expect(clearButton()).toBeNull();
		expect(document.body.querySelector('input[placeholder="ค้นหาผู้เข้าพัก"]')).toBeNull();
		// the complainant type is not a select any more; only category / severity / respondent remain
		expect(document.body.querySelectorAll('[data-slot="select-trigger"]')).toHaveLength(3);
	});

	it('keeps the evacuee editable in the page variant', async () => {
		await render({ initialComplainantEvacueeId: 'evacuee:01A' });

		expect(readonlyValues()).toEqual([]);
		expect(clearButton()).not.toBeNull();
	});
});
