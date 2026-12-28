<script lang="ts">
	import Eye from '@lucide/svelte/icons/eye';
	import { resolve } from '$app/paths';
	import { ageLabel, durationLabel, type TodoArea, type TodoTask } from '../domain/todo';
	import GroupBar from './group-bar.svelte';
	import OverviewDialog from './overview-dialog.svelte';
	import { BAR_BUTTON, CARD_TITLE, DETAIL_BUTTON, TONE_BADGE } from './styles';

	let {
		area,
		now,
		onclose,
		onshowdonation
	}: {
		area: TodoArea;
		now: number;
		onclose: () => void;
		onshowdonation: (taskId: string) => void;
	} = $props();

	let pressed = $state<string | null>(null);
	// A refresh can empty the chosen group; its bar can no longer be pressed, so show all again.
	const selected = $derived(
		area.groups.some((group) => group.key === pressed && group.count > 0) ? pressed : null
	);
	const max = $derived(Math.max(...area.groups.map((group) => group.count)));
	const tasks = $derived(area.tasks.filter((task) => !selected || task.group === selected));
	const countOnly = $derived(
		area.groups.filter(
			(group) => group.countOnly && group.count > 0 && (!selected || group.key === selected)
		)
	);
	/** The heading already says these tasks are waiting; only the other two kinds need a word. */
	function ageText(task: TodoTask & { since: number }): string {
		if (task.group === 'missed') return `เลยมา ${durationLabel(now - task.since)}`;
		return area.key === 'shifts' ? ageLabel(task.since, now) : durationLabel(now - task.since);
	}
	const groupLabel = (key: string) => area.groups.find((group) => group.key === key)?.label ?? key;
</script>

<OverviewDialog
	title="{area.name} · ค้าง {area.total.toLocaleString('th-TH')} {area.unit}"
	description="ค้างเกินเกณฑ์ (แดง): {area.rule}"
	href={area.href}
	linkLabel="ไปหน้า{area.name}"
	{onclose}
>
	<div class="p-1">
		<h3 id="todo-groups" class={CARD_TITLE}>
			งานค้างแต่ละสถานะ
			<span class="font-normal text-slate-600">(กดแท่งเพื่อกรอง)</span>
		</h3>
		<div class="mt-2 flex" role="group" aria-labelledby="todo-groups">
			{#each area.groups as group (group.key)}
				{@const on = selected === group.key}
				<button
					type="button"
					aria-pressed={on}
					disabled={group.count === 0}
					onclick={() => (pressed = on ? null : group.key)}
					class="{BAR_BUTTON} {on
						? 'bg-blue-50 ring-2 ring-[#124481] ring-inset'
						: 'enabled:hover:bg-slate-50'}"
				>
					<GroupBar {group} {max} class="h-32 max-w-16" />
					<span
						class="px-1 text-sm break-words {group.overdue > 0
							? 'font-semibold text-red-700'
							: 'text-slate-700'}"
					>
						{group.label}
					</span>
				</button>
			{/each}
		</div>
	</div>
	{#if area.ages.length > 0 && area.tasks.length > 0}
		<div class="mt-3 flex flex-wrap items-center gap-2 px-1">
			<h3 class={CARD_TITLE}>ตามเวลาที่ค้าง:</h3>
			{#each area.ages as age (age.label)}
				<span
					class="inline-flex items-baseline gap-2 rounded-full border px-3 py-1 text-sm {age.overdue >
					0
						? TONE_BADGE.critical
						: 'border-slate-200 bg-slate-50 text-slate-700'}"
				>
					{age.label}
					<span class="font-semibold tabular-nums">{age.count.toLocaleString('th-TH')}</span>
				</span>
			{/each}
		</div>
	{/if}
	<h3 class="{CARD_TITLE} mt-3 px-1" aria-live="polite">
		งานที่ค้าง (นานสุดขึ้นก่อน){selected ? ` · เฉพาะ ${groupLabel(selected)}` : ''}
	</h3>
	<ul class="mt-1 divide-y divide-slate-200">
		{#each tasks as task (task.id)}
			<li class="flex flex-wrap items-center gap-x-3 gap-y-2 px-1 py-2.5">
				<span
					class="size-2 shrink-0 rounded-full {task.overdue
						? 'bg-red-600'
						: task.waitingLong
							? 'bg-amber-500'
							: 'bg-slate-400'}"
					aria-hidden="true"
				></span>
				<div class="min-w-0 flex-1 basis-56">
					<p class="text-sm font-medium break-words text-slate-900">{task.title}</p>
					{#if task.detail}
						<p class="text-sm break-words text-slate-600">{task.detail}</p>
					{/if}
				</div>
				<span class="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700">
					{groupLabel(task.group)}
				</span>
				{#if task.since !== null}
					<span
						class="text-sm tabular-nums sm:w-32 sm:text-right {task.overdue
							? 'font-semibold text-red-700'
							: task.waitingLong
								? 'font-semibold text-amber-800'
								: 'text-slate-700'}"
					>
						{ageText({ ...task, since: task.since })}
					</span>
				{/if}
				{#if task.overdue}<span class="sr-only">เกินเกณฑ์</span>{/if}
				{#if area.key === 'donations'}
					<button
						type="button"
						class={DETAIL_BUTTON}
						aria-label="ดูรายละเอียด {task.title}"
						onclick={() => onshowdonation(task.id)}
					>
						<Eye class="size-4" aria-hidden="true" />
						ดูรายละเอียด
					</button>
				{:else}
					<a
						href={resolve(task.href as '/back-office/supply')}
						class={DETAIL_BUTTON}
						aria-label="ดูรายละเอียด {task.title}"
					>
						<Eye class="size-4" aria-hidden="true" />
						ดูรายละเอียด
					</a>
				{/if}
			</li>
		{/each}
		{#each countOnly as group (group.key)}
			<li class="px-1 py-3 text-sm text-slate-700">
				{group.label}
				<span class="font-semibold tabular-nums">{group.count.toLocaleString('th-TH')} คน</span>
			</li>
		{/each}
	</ul>
</OverviewDialog>
