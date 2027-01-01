// @vitest-environment happy-dom
import '$lib/testing/happy-dom-form-method';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import QueryHost from '$lib/testing/query-host.svelte';
import IncidentCreateForm from './incident-create-form.svelte';

const mocks = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('$app/forms', async (importActual) => ({
	...(await importActual<typeof import('$app/forms')>()),
	applyAction: vi.fn()
}));
vi.mock('$lib/stores/auth.svelte', () => ({
	authStore: { user: { name: 'staff_a', roles: ['shelter:SH001', 'SH001:security_officer'] } }
}));
vi.mock('$lib/features/deploy-modules', () => ({ routeOfGroup: async () => 'legacy' }));
vi.mock('../data/incident.adapter', () => ({
	incidentRepository: () => ({ list: async () => [], create: mocks.create })
}));
vi.mock('$lib/features/people', () => ({
	useEvacuee: () => ({ isLoading: false, data: undefined }),
	useSearchEvacuees: () => ({ data: [], isFetching: false })
}));

let instance: ReturnType<typeof mount> | null = null;

afterEach(async () => {
	if (instance) await unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

async function settle(times = 4) {
	for (let i = 0; i < times; i++) {
		await tick();
		await new Promise((r) => setTimeout(r, 0));
		flushSync();
	}
}

describe('IncidentCreateForm locked complainant', () => {
	it('follows initialComplainantEvacueeId when the parent switches evacuee while mounted', async () => {
		mocks.create.mockResolvedValue({ incident_no: 'INC-1' });
		const state = new SvelteMap<string, string>([['id', 'evacuee:01A']]);
		instance = mount(QueryHost, {
			target: document.body,
			props: {
				component: IncidentCreateForm,
				props: {
					variant: 'drawer',
					formId: 'f1',
					get initialComplainantEvacueeId() {
						return state.get('id');
					},
					initialComplainantEvacueeName: 'ผู้พักพิง'
				}
			}
		});
		await settle();

		state.set('id', 'evacuee:02B');
		await settle();

		const fill = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
			el.value = value;
			el.dispatchEvent(new Event('input', { bubbles: true }));
		};
		fill(document.body.querySelector('input[name="title"]')!, 'หัวข้อ');
		fill(document.body.querySelector('input[name="location_detail"]')!, 'จุดเกิดเหตุ');
		fill(document.body.querySelector('textarea[name="description"]')!, 'รายละเอียด');
		await settle(2);
		// the drawer shell submits from outside the form, by `form` id
		const submit = document.createElement('button');
		submit.type = 'submit';
		submit.setAttribute('form', 'f1');
		document.body.append(submit);
		submit.click();
		await settle(8);

		expect(mocks.create).toHaveBeenCalledTimes(1);
		expect(mocks.create.mock.calls[0]![0]).toMatchObject({
			complainant: { type: 'evacuee', evacuee_id: 'evacuee:02B' }
		});
	});
});
