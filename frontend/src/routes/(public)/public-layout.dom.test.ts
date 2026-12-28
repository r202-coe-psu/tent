// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import PublicLayout from './+layout.svelte';

// A volunteer portal path renders the layout without the navbar and footer.
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/volunteers/portal') } }));

const STORAGE_KEY = 'smartshelter_public_booking_tickets';
const DAY = 24 * 60 * 60 * 1000;

const booked = (code: string, daysAgo: number) => ({
	code,
	shelter_code: 'SH001',
	status: 'pre_registered',
	booked_at: new Date(Date.now() - daysAgo * DAY).toISOString()
});

describe('public layout (#1516 A-FR-1a)', () => {
	let component: ReturnType<typeof mount> | undefined;

	afterEach(() => {
		if (component) unmount(component);
		component = undefined;
		localStorage.clear();
	});

	it('removes expired booking tickets when any public page opens', () => {
		localStorage.setItem(STORAGE_KEY, JSON.stringify([booked('OLD', 31), booked('NEW', 29)]));

		component = mount(PublicLayout, {
			target: document.body,
			props: { data: {} } as unknown as ComponentProps<typeof PublicLayout>
		});
		flushSync();

		const codes = (JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { code: string }[]).map(
			(t) => t.code
		);
		expect(codes).toEqual(['NEW']);
	});
});
