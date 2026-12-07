import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { toast } from 'svelte-sonner';
import { langState } from '$lib/states/i18n.svelte';
import VolunteerAccessPortal from './volunteer-access-portal.svelte';

const resolveAccess = vi.hoisted(() => vi.fn());

vi.mock('../application/queries', () => {
	const idleMutation = { mutateAsync: vi.fn(), isPending: false };
	const idleQuery = { data: undefined, isPending: false, isError: false, error: null };
	return {
		volunteerPortalKeys: { all: ['volunteer-portal'] },
		useRespondToDispatchMutation: () => idleMutation,
		useScheduleActionMutation: () => idleMutation,
		useResolvePortalAccessMutation: () => ({ mutateAsync: resolveAccess, isPending: false }),
		useRoleCardTokenMutation: () => idleMutation,
		useUpdateProfileMutation: () => idleMutation,
		useVolunteerSkills: () => ({ ...idleQuery, data: [] }),
		useVolunteerAccessStatus: () => idleQuery,
		useVolunteerJobs: () => idleQuery,
		useVolunteerProfile: () => idleQuery,
		useVolunteerSchedule: () => idleQuery,
		useVolunteerTickets: () => idleQuery,
		useVolunteerApplications: () => idleQuery,
		useCancelTicketMutation: () => idleMutation
	};
});
vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}) }));
vi.mock('svelte-sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}));
vi.mock('@tanstack/svelte-query', async (original) => ({
	...(await original<typeof import('@tanstack/svelte-query')>()),
	useQueryClient: () => ({ removeQueries: vi.fn() })
}));

let instance: ReturnType<typeof mount> | null = null;

function openTokenTab() {
	langState.current = 'th';
	instance = mount(VolunteerAccessPortal, { target: document.body, props: { mode: 'entry' } });
	flushSync();
	const tab = [...document.body.querySelectorAll('button')].find((b) =>
		b.textContent?.includes('สแกน QR ตั๋ว / รหัสตั๋ว')
	);
	expect(tab).toBeTruthy();
	tab!.click();
	flushSync();
}

const tokenInput = () => document.getElementById('volunteer-token-input') as HTMLInputElement;
const fieldError = () => document.getElementById('volunteer-token-error');

function submitToken(value: string) {
	const input = tokenInput();
	input.value = value;
	input.dispatchEvent(new Event('input', { bubbles: true }));
	flushSync();
	input.form!.requestSubmit();
	flushSync();
}

beforeEach(() => {
	vi.mocked(toast.error).mockClear();
	resolveAccess.mockReset();
});

afterEach(() => {
	if (instance) unmount(instance);
	instance = null;
	document.body.innerHTML = '';
});

describe('VolunteerAccessPortal ticket-code field', () => {
	it('shows the empty-code message under the field and as a toast', () => {
		openTokenTab();
		submitToken('   ');

		expect(fieldError()?.textContent).toContain('กรุณากรอกรหัสตั๋วอาสาสมัคร');
		expect(tokenInput().getAttribute('aria-invalid')).toBe('true');
		expect(tokenInput().getAttribute('aria-describedby')).toBe('volunteer-token-error');
		expect(toast.error).toHaveBeenCalledWith('กรุณากรอกรหัสตั๋วอาสาสมัคร');
		expect(resolveAccess).not.toHaveBeenCalled();
	});

	it('clears the field message once the volunteer types again', () => {
		openTokenTab();
		submitToken('');
		expect(fieldError()).not.toBeNull();

		const input = tokenInput();
		input.value = 'T';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		flushSync();

		expect(fieldError()).toBeNull();
		expect(input.hasAttribute('aria-invalid')).toBe(false);
	});
});
