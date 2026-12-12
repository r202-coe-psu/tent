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
