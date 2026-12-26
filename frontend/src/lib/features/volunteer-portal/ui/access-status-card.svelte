<script lang="ts">
	import KeyRound from '@lucide/svelte/icons/key-round';
	import { resolve } from '$app/paths';
	import { Button } from '$lib/components/ui/button/index.js';
	import { formatThaiShortDate } from '$lib/utils/date';
	import { languageStore } from '$lib/stores/language.svelte';
	import { accessStatusI18n } from '../i18n/access-status.i18n';
	import type { PortalAccessStatus } from '../domain/volunteer';

	/**
	 * "สิทธิ์ใช้งานระบบ" — per shelter where the volunteer has a profile, whether they may sign
	 * in to the staff system (CR-221 FR-26). Presentational: the portal owns the query.
	 */
	let {
		rows,
		loading = false,
		error = false
	}: { rows: readonly PortalAccessStatus[]; loading?: boolean; error?: boolean } = $props();

	const t = $derived(accessStatusI18n[languageStore.current]);

	/** One line per role held here, or the one line that says why there is none. */
	function statusLines(row: PortalAccessStatus): string[] {
		const date = row.expires_at ? formatThaiShortDate(row.expires_at) : null;
		switch (row.status) {
			case 'active':
				if (row.roles.length === 0) return [t.activeUnlabelled(date)];
				return row.roles.map(({ role_label, expires_at }) =>
					expires_at
						? t.activeUntil(role_label, formatThaiShortDate(expires_at))
						: t.activePermanent(role_label)
				);
			case 'lapsed':
				return [t.lapsed(date)];
			default:
				return [t.none];
		}
	}
</script>

{#if loading || error || rows.length > 0}
	<div
		class="rounded-2xl border border-border bg-card p-6 shadow-sm"
		data-testid="access-status-card"
	>
		<h4 class="flex items-center gap-2 text-sm font-bold text-foreground">
			<KeyRound class="size-4 text-primary" />
			{t.title}
		</h4>

		{#if loading}
			<p class="mt-3.5 text-sm text-muted-foreground">{t.loading}</p>
		{:else if error}
			<p class="mt-3.5 text-sm text-destructive" role="alert">{t.loadError}</p>
		{:else}
			<ul class="mt-3.5 space-y-3">
				{#each rows as row (row.shelter_code)}
					<li class="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5">
						<p class="text-sm font-bold text-foreground">{row.shelter_name}</p>
						<div class="text-sm leading-relaxed text-muted-foreground" data-status={row.status}>
							{#each statusLines(row) as line (line)}
								<p>{line}</p>
							{/each}
						</div>
						{#if row.status === 'active'}
							<Button href={resolve('/login')} size="sm" class="min-h-11 w-full">
								{t.loginButton}
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}
