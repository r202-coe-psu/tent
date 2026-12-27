<script lang="ts">
	import type { TodoGroup } from '../domain/todo';

	/** One bar with its count on top, standing on the chart's baseline. The parent sets the height. */
	let { group, max, class: className }: { group: TodoGroup; max: number; class: string } = $props();

	const late = $derived(group.overdue > 0);
</script>

<span class="flex w-full flex-col items-center border-b border-slate-300">
	<span class="flex w-full flex-col justify-end pt-6 {className}">
		<span
			class="relative block rounded-t {late ? 'bg-red-600' : 'bg-blue-400'}"
			data-bar={group.key}
			style:height="{max > 0 ? (group.count / max) * 100 : 0}%"
		>
			<span
				class="absolute bottom-full left-1/2 -translate-x-1/2 text-sm font-bold tabular-nums {late
					? 'text-red-700'
					: 'text-slate-900'}"
			>
				{group.count.toLocaleString('th-TH')}
			</span>
		</span>
	</span>
</span>
