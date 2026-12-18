<script lang="ts">
	/**
	 * One decided row of a job's applicants tab on a single line (#1520): who, which shift, what
	 * was decided, and the check-in action. The full card (account, skills, review notes) opens
	 * under it on demand, so a page of ten stays about one screen tall.
	 */
	import type { Snippet } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { ApplicantAttendance } from '../domain/applicant-attendance';
	import type { Volunteer } from '../domain/volunteer.schema';
	import ShiftAttendanceAction from './shift-attendance-action.svelte';

	let {
		name,
		code = null,
		shiftLine,
		chip,
		attendance,
		volunteer,
		details
	}: {
		/** `null` when the profile is no longer in the roster. */
		name: string | null;
		code?: string | null;
		/** e.g. `1/12/2569 · 08:00 - 16:00 น. · กะย่อย #4`. */
		shiftLine: string;
		chip: { label: string; class: string };
		attendance: ApplicantAttendance;
		volunteer: Volunteer | null;
		/** The full card, shown when the row is opened. */
		details: Snippet;
	} = $props();

	let open = $state(false);
</script>

<li class="rounded-xl border border-border bg-background" data-testid="applicant-compact-row">
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
		<div class="min-w-0 flex-1 basis-56">
			<p class="truncate text-body font-bold text-foreground">
				{name ?? 'ไม่พบข้อมูลอาสาสมัครในทะเบียน'}
				{#if code}<span class="ml-1 font-mono text-caption font-medium text-muted-foreground"
						>{code}</span
					>{/if}
			</p>
			<p class="truncate text-caption text-muted-foreground tabular-nums">{shiftLine}</p>
		</div>
		<span class="shrink-0 rounded-full px-2 py-0.5 text-overline font-bold ring-1 {chip.class}">
			{chip.label}
		</span>
		<ShiftAttendanceAction
			{attendance}
			{volunteer}
			personName={name ?? ''}
			shiftLabel={shiftLine}
		/>
		<button
			type="button"
			class="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-caption font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
			aria-expanded={open}
			onclick={() => (open = !open)}
		>
			{open ? 'ซ่อน' : 'รายละเอียด'}
			<ChevronDown class="h-3.5 w-3.5 transition-transform {open ? 'rotate-180' : ''}" />
		</button>
	</div>
	{#if open}
		<ul class="border-t border-border p-2">
			{@render details()}
		</ul>
	{/if}
</li>
