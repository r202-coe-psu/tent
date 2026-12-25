<script module lang="ts">
	export type PeopleStatFilter = 'all' | 'pending' | 'ready';
</script>

<script lang="ts">
	/**
	 * "People" tab (Tab 3) top pill row — owner-approved mockup, 2026-08-28.
	 *
	 * `pending`/`ready` here are a volunteer-level split by identity and
	 * controlled-skill verification, NOT the Control Hub header's `pendingApproval` tile
	 * (`domain/hub-metrics.ts`), which counts `job_application`s awaiting
	 * review — the two use the same Thai label ("รออนุมัติ") for different
	 * things. Flagged for the owner: this naming collision should probably be
	 * resolved in a CR (e.g. rename one of the two).
	 */
	let {
		total,
		pending,
		ready,
		selected = $bindable<PeopleStatFilter>('all')
	}: {
		/** `null` = the count could not be read: shown as "—", never as 0. */
		total: number | null;
		pending: number | null;
		ready: number | null;
		selected?: PeopleStatFilter;
	} = $props();

	// Same segmented tabs as a job's applicants list (#1520).
	const tabs: { key: PeopleStatFilter; label: string; value: number | null }[] = $derived([
		{ key: 'all', label: 'ทั้งหมด', value: total },
		{ key: 'pending', label: 'รอตรวจอาสา', value: pending },
		{ key: 'ready', label: 'พร้อมปฏิบัติงาน', value: ready }
	]);
</script>

<div
	role="tablist"
	aria-label="กลุ่มรายชื่ออาสา"
	class="flex flex-wrap gap-1.5 rounded-xl bg-muted/50 p-1"
	data-testid="people-stat-tabs"
>
	{#each tabs as tab (tab.key)}
		<button
			type="button"
			role="tab"
			aria-selected={selected === tab.key}
			onclick={() => (selected = tab.key)}
			class="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors {selected ===
			tab.key
				? 'bg-white font-bold text-primary shadow-sm ring-1 ring-primary/40'
				: 'text-muted-foreground hover:bg-background/60 hover:text-foreground'}"
		>
			{tab.label}
			<span
				class="rounded-full px-1.5 text-xs tabular-nums {selected === tab.key
					? 'bg-primary/10 text-primary'
					: tab.key === 'pending' && (tab.value ?? 0) > 0
						? 'bg-amber-500 text-white'
						: 'bg-muted text-muted-foreground'}"
			>
				{tab.value ?? '—'} คน
			</span>
		</button>
	{/each}
</div>
