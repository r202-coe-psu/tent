<script lang="ts">
	/**
	 * "ประวัติการเช็คอินและการตรวจสอบ (Check-In Audit Trail)" — Roster tab
	 * (Tab 2), owner-approved mockup 2026-08-29.
	 *
	 * NOT backed by a persisted append-only log — `shift_assignment`
	 * (schema.md §2.9) only ever stores the LATEST `check_in_at`/`check_out_at`
	 * per assignment, not a history array, and this feature has no writes to
	 * `features/shared/domain/audit.ts`'s generic `audit` doc type either. This
	 * dialog reconstructs one "check-in" + one "check-out" event per assignment
	 * from those two snapshot fields, across every `shift_assignment` the
	 * shelter has (not just today's roster) — real data, but best-effort: if an
	 * assignment were ever re-checked-in, the earlier event would already be
	 * overwritten and this trail would never see it. A true append-only
	 * check-in log is a schema addition — flagged for the CR, same convention
	 * as the other schema gaps already flagged across this feature (e.g.
	 * `volunteer-card.svelte`'s "ลบ" stub, `D-VOL-TRANSFER-APPROVE`).
	 *
	 * `check_out` events now carry the same source distinction as `check_in`
	 * (`check_out_method`/`check_out_by`/`check_out_reason`, CR-108), so the
	 * self/staff toggle filters both kinds symmetrically.
	 */
	import History from '@lucide/svelte/icons/history';
	import LogIn from '@lucide/svelte/icons/log-in';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import UserCog from '@lucide/svelte/icons/user-cog';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import FilterField from '$lib/components/filter-field.svelte';
	import { describeCheckEvent } from '../domain/check-event-source';
	import type { ShiftAssignment } from '../domain/shift-assignment.schema';
	import type { Volunteer } from '../domain/volunteer.schema';

	type AuditEvent = {
		key: string;
		kind: 'check_in' | 'check_out';
		ts: string;
		volunteerId: string;
		volunteerName: string;
		actorLine: string;
		noteLine: string;
		sourceLabel: string;
		group: 'self' | 'staff' | 'unknown';
	};

	let {
		open = $bindable(false),
		assignments,
		volunteersById,
		initialVolunteerId = null,
		loading = false
	}: {
		open?: boolean;
		/** The assignments are still being read (the roster loads them only when this opens). */
		loading?: boolean;
		assignments: readonly ShiftAssignment[];
		volunteersById: ReadonlyMap<string, Volunteer>;
		initialVolunteerId?: string | null;
	} = $props();

	function volunteerName(id: string): string {
		const v = volunteersById.get(id);
		return v ? `${v.first_name} ${v.last_name}`.trim() : id;
	}

	const events = $derived.by<AuditEvent[]>(() => {
		const rows: AuditEvent[] = [];
		for (const a of assignments) {
			const name = volunteerName(a.volunteer_id);
			if (a.check_in_at) {
				const d = describeCheckEvent({
					kind: 'check_in',
					method: a.check_in_method,
					by: a.check_in_by,
					reason: a.check_in_reason,
					volunteerName: name
				});
				rows.push({
					key: `${a._id}-in`,
					kind: 'check_in',
					ts: a.check_in_at,
					volunteerId: a.volunteer_id,
					volunteerName: name,
					actorLine: d.actorLine,
					noteLine: d.noteLine,
					sourceLabel: d.sourceLabel,
					group: d.group
				});
			}
			if (a.check_out_at) {
				const d = describeCheckEvent({
					kind: 'check_out',
					method: a.check_out_method,
					by: a.check_out_by,
					reason: a.check_out_reason,
					volunteerName: name
				});
				rows.push({
					key: `${a._id}-out`,
					kind: 'check_out',
					ts: a.check_out_at,
					volunteerId: a.volunteer_id,
					volunteerName: name,
					actorLine: d.actorLine,
					noteLine: d.noteLine,
					sourceLabel: d.sourceLabel,
					group: d.group
				});
			}
		}
		return rows.sort((a, b) => b.ts.localeCompare(a.ts));
	});

	const volunteerOptions = $derived.by(() => {
		const ids = new Set(events.map((e) => e.volunteerId));
		// A closed profile is not offered as a choice; its events stay in the full list.
		return Array.from(ids)
			.filter((id) => volunteersById.get(id)?.status !== 'inactive')
			.map((id) => ({ value: id, label: volunteerName(id) }));
	});

	let volunteerFilter = $state('');
	let sourceFilter = $state<'all' | 'self' | 'staff'>('all');

	// Jump straight to one volunteer's history when opened from a roster row's
	// history icon (`roster-row.svelte`) — same "preset on open" pattern used
	// throughout this feature (rehydrate-on-open effects keyed off a prop).
	let lastPreset = $state<string | null>(null);
	$effect(() => {
		if (!open) {
			lastPreset = null;
			return;
		}
		if (!initialVolunteerId || lastPreset === initialVolunteerId) return;
		volunteerFilter = initialVolunteerId;
		lastPreset = initialVolunteerId;
	});

	const filteredEvents = $derived.by(() => {
		let list = events;
		if (volunteerFilter) list = list.filter((e) => e.volunteerId === volunteerFilter);
		if (sourceFilter !== 'all') list = list.filter((e) => e.group === sourceFilter);
		return list;
	});

	function formatTs(ts: string): string {
		return new Date(ts).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' });
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="flex max-h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
		<div class="border-b border-border px-6 py-4">
			<Dialog.Title class="flex items-center gap-2 text-base font-bold">
				<History class="h-4.5 w-4.5 text-primary" />
				ประวัติการเช็คอินและการตรวจสอบ
			</Dialog.Title>
			<p class="mt-1 text-xs text-muted-foreground">
				บันทึกย้อนหลังการลงเวลาเข้า-ออก
				แยกชัดเจนระหว่างอาสาสมัครทำรายการเองและเจ้าหน้าที่ดำเนินการให้ (เช็คอินให้ / เช็คอินแทน)
			</p>
		</div>

		<div class="flex flex-wrap items-end gap-2 border-b border-border px-6 py-3">
			<FilterField label="อาสาสมัคร" class="w-full sm:w-64">
				{#snippet children(field)}
					<Select.Root type="single" bind:value={volunteerFilter}>
						<Select.Trigger {...field} class="h-9 w-full min-w-0 rounded-xl px-3">
							<span class="truncate">
								{volunteerFilter
									? volunteerName(volunteerFilter)
									: `อาสาสมัครทุกคน (${volunteerOptions.length})`}
							</span>
						</Select.Trigger>
						<Select.Content>
							<Select.Item value="" label={`อาสาสมัครทุกคน (${volunteerOptions.length})`} />
							{#each volunteerOptions as opt (opt.value)}
								<Select.Item value={opt.value} label={opt.label} />
							{/each}
						</Select.Content>
					</Select.Root>
				{/snippet}
			</FilterField>

			<div class="flex flex-wrap items-center gap-1 rounded-xl bg-muted p-1 sm:ml-auto">
				<Button
					size="sm"
					variant={sourceFilter === 'all' ? 'default' : 'ghost'}
					onclick={() => (sourceFilter = 'all')}
				>
					ทั้งหมด
				</Button>
				<Button
					size="sm"
					variant={sourceFilter === 'self' ? 'default' : 'ghost'}
					class="gap-1.5"
					onclick={() => (sourceFilter = 'self')}
				>
					<Smartphone class="h-3.5 w-3.5" />
					อาสาสมัครทำเอง
				</Button>
				<Button
					size="sm"
					variant={sourceFilter === 'staff' ? 'default' : 'ghost'}
					class="gap-1.5"
					onclick={() => (sourceFilter = 'staff')}
				>
					<UserCog class="h-3.5 w-3.5" />
					จนท. ดำเนินการ
				</Button>
			</div>
		</div>

		<div class="flex-1 space-y-3 overflow-y-auto px-6 py-4">
			{#if loading}
				<p class="py-10 text-center text-sm text-muted-foreground">กำลังโหลดประวัติ…</p>
			{:else if filteredEvents.length === 0}
				<p class="py-10 text-center text-sm text-muted-foreground">
					ไม่มีประวัติการเช็คอิน/เช็คเอาต์
				</p>
			{:else}
				{#each filteredEvents as event (event.key)}
					<div class="rounded-xl border border-border p-3.5">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-sm font-bold text-foreground">{event.volunteerName}</span>
							{#if event.kind === 'check_out'}
								<span
									class="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700 ring-1 ring-amber-200"
								>
									<LogOut class="h-3 w-3" />
									เช็คเอาต์
								</span>
							{:else}
								<span
									class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200"
								>
									<LogIn class="h-3 w-3" />
									เช็คอิน
								</span>
							{/if}
							<span class="ml-auto text-xs font-normal text-muted-foreground"
								>{formatTs(event.ts)}</span
							>
						</div>
						<dl class="mt-3 grid grid-cols-[4rem_minmax(0,1fr)] items-baseline gap-x-3 gap-y-2">
							<dt class="text-xs text-muted-foreground">ทำโดย</dt>
							<dd class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-foreground">
								<span class="font-medium">{event.actorLine}</span>
								<span
									class="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground"
								>
									{#if event.group === 'self'}
										<Smartphone class="h-3 w-3" />
									{:else if event.group === 'staff'}
										<UserCog class="h-3 w-3" />
									{/if}
									{event.sourceLabel}
								</span>
							</dd>
							<dt class="text-xs text-muted-foreground">เหตุผล</dt>
							<dd class="text-sm break-words text-foreground">{event.noteLine}</dd>
						</dl>
					</div>
				{/each}
			{/if}
		</div>

		<div class="flex justify-end border-t border-border px-6 py-3">
			<Button variant="outline" onclick={() => (open = false)}>ปิด</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>
