<script lang="ts">
	/**
	 * One sub-shift row of the job detail "กะและตารางกะ" tab (approved mockup
	 * 2026-08-27).
	 *
	 * The target comes from the job-level quota split, while the filled segment
	 * and count come from exact `shift_assignment` rows. This keeps public,
	 * walk-in and direct-assignment volunteers together on the same shift card.
	 */
	import X from '@lucide/svelte/icons/x';
	import Pencil from '@lucide/svelte/icons/pencil';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import Clock from '@lucide/svelte/icons/clock';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import UserRound from '@lucide/svelte/icons/user-round';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import type { ShiftQuotaSplit } from '../domain/capacity';
	import type { JobShift } from '../domain/job.schema';
	import type { ShiftRosterEntry } from '../domain/shift-roster';

	let {
		shift,
		split,
		roster,
		canRemove,
		pending = false,
		onedit,
		onremove,
		onassign,
		onviewroster
	}: {
		shift: JobShift;
		split: ShiftQuotaSplit;
		/** Volunteers currently on this exact sub-shift — `domain/shift-roster.ts#shiftRoster`. */
		roster: ShiftRosterEntry[];
		/** A job must keep at least one sub-shift (`jobSchema.shifts.min(1)`). */
		canRemove: boolean;
		pending?: boolean;
		/** Opens the edit dialog for THIS shift. */
		onedit: (shiftId: string) => void;
		onremove: (shiftId: string) => void;
		/** Opens the assign screen on THIS shift. */
		onassign: (shiftId: string) => void;
		/** Opens the roster modal (`job-shift-roster-dialog.svelte`) for THIS shift. */
		onviewroster: (shiftId: string) => void;
	} = $props();

	const total = $derived(split.target > 0 ? split.target : 1);
	/** Exact roster count includes public applications and walk-in/direct assignments. */
	const assigned = $derived(roster.length);
	const filled = $derived(Math.min(assigned, split.target));
	const missing = $derived(Math.max(split.target - assigned, 0));
	const crossesMidnight = $derived(shift.end_date !== shift.date);
</script>

<div class="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-xs">
	<div class="flex items-start justify-between gap-2">
		<div class="min-w-0">
			<p class="flex items-center gap-1.5 text-body font-bold text-foreground">
				<CalendarDays class="h-3.5 w-3.5 text-primary" />
				{shift.date}
			</p>
			<div class="mt-0.5 flex flex-col items-start gap-0.5 text-caption font-medium text-primary">
				<p class="flex items-center gap-1.5">
					<Clock class="h-3.5 w-3.5" />
					<span>{shift.start_time} - {shift.end_time} น.</span>
				</p>
				{#if crossesMidnight}
					<span class="pl-5 text-muted-foreground">(ถึง {shift.end_date})</span>
				{/if}
			</div>
		</div>

		<div class="flex shrink-0 items-center gap-0.5">
			<Tooltip.Provider>
				<Tooltip.Root>
					<Tooltip.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								size="icon"
								variant="ghost"
								class="h-7 w-7 shrink-0"
								disabled={pending}
								onclick={() => onedit(shift.id)}
							>
								<Pencil class="h-3.5 w-3.5" />
							</Button>
						{/snippet}
					</Tooltip.Trigger>
					<Tooltip.Content>แก้ไขวัน เวลา และจำนวนคนของกะนี้</Tooltip.Content>
				</Tooltip.Root>
			</Tooltip.Provider>

			{#if canRemove}
				<Tooltip.Provider>
					<Tooltip.Root>
						<Tooltip.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									size="icon"
									variant="ghost"
									class="h-7 w-7 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
									disabled={pending}
									onclick={() => onremove(shift.id)}
								>
									<X class="h-4 w-4" />
								</Button>
							{/snippet}
						</Tooltip.Trigger>
						<Tooltip.Content>ลบกะนี้ออกจากงาน</Tooltip.Content>
					</Tooltip.Root>
				</Tooltip.Provider>
			{/if}
		</div>
	</div>

	<div>
		<div class="flex h-2 w-full overflow-hidden rounded-full bg-muted">
			<div class="h-full bg-emerald-500" style:width="{(filled / total) * 100}%"></div>
		</div>
		<div class="mt-2 flex flex-wrap items-center gap-1.5 text-overline font-normal">
			<span
				class="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-muted-foreground"
			>
				<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
				อยู่ในกะแล้ว: <span class="font-bold text-foreground tabular-nums">{assigned}</span>
			</span>
			<span
				class="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-muted-foreground"
			>
				<span class="h-1.5 w-1.5 rounded-full bg-muted-foreground/40"></span>
				ยังขาดอีก: <span class="font-bold text-foreground tabular-nums">{missing}</span>
			</span>
			<span class="ml-auto text-muted-foreground">(ต้องการ {split.target} คน)</span>
		</div>
	</div>

	<div class="border-t border-border pt-2.5">
		<Button
			variant="outline"
			size="sm"
			class="w-full gap-1.5"
			onclick={() => onviewroster(shift.id)}
		>
			<UserRound class="h-3.5 w-3.5" />
			ดูอาสาในกะนี้ ({roster.length} คน)
		</Button>
	</div>

	<Button
		variant="default"
		size="sm"
		class="w-full gap-1.5"
		disabled={pending}
		onclick={() => onassign(shift.id)}
	>
		<UserPlus class="h-3.5 w-3.5" />
		มอบหมายอาสาในกะนี้
	</Button>
</div>
