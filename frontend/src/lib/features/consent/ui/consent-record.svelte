<script lang="ts">
	import type { Snippet } from 'svelte';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Info from '@lucide/svelte/icons/info';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { formatConsentTime, type EvacueeConsent } from '../domain/consent';
	import { CONSENT_BLOCK_I18N, CONSENT_NOTICE_VERSION } from '../domain/consent-notice.i18n';
	import { CONSENT_RECORD_I18N } from './consent-record.i18n';

	let {
		consent,
		searchExcluded,
		giverName,
		searchControl
	}: {
		/** Missing on people registered through a channel without the consent block. */
		consent: EvacueeConsent | null;
		/** The person's current `privacy.search_excluded`; the original choice is not stored. */
		searchExcluded: boolean;
		/** Name of the person who consented on this person's behalf, when known. */
		giverName?: string;
		/** Control that changes the search setting, shown beside it. */
		searchControl?: Snippet;
	} = $props();

	const uid = $props.id();
	const copy = $derived(getTranslation(CONSENT_BLOCK_I18N, langState.current));
	const t = $derived(getTranslation(CONSENT_RECORD_I18N, langState.current));

	const backfilled = $derived(consent?.given_by === 'backfill');
	/** Only quote the wording the person really saw; otherwise name the topic. */
	const sameNotice = $derived(!consent || consent.notice_version === CONSENT_NOTICE_VERSION);
	const summary = $derived(copy.summary);

	type Choice = { key: string; label: string; full?: string; given: boolean };
	const choices = $derived<Choice[]>([
		{
			key: 'main',
			label: sameNotice ? copy.main.short : summary.general,
			full: sameNotice ? copy.main.full : undefined,
			given: consent?.mode === 'full'
		},
		{
			key: 'health',
			label: sameNotice ? copy.health.short : summary.health,
			full: sameNotice ? copy.health.full : undefined,
			given: consent?.health ?? false
		}
	]);

	/** Who ticked the block: "consented" alone would read as the person's own answer. */
	const giver = $derived.by(() => {
		if (!consent || consent.given_by === 'backfill') return null;
		const role = t.givers[consent.given_by];
		return consent.given_by !== 'self' && giverName ? `${giverName} (${role})` : role;
	});

	const details = $derived(
		consent
			? [
					{
						key: 'time',
						label: summary.time,
						value: formatConsentTime(consent.given_at, langState.current)
					},
					...(giver ? [{ key: 'giver', label: t.giver, value: giver }] : []),
					{ key: 'channel', label: t.channel, value: t.channels[consent.channel] },
					...(consent.recorded_verbally_by
						? [{ key: 'verbal', label: summary.verbal, value: consent.recorded_verbally_by }]
						: [])
				]
			: []
	);

	let expanded = $state<string[]>([]);
	function toggleFull(key: string) {
		expanded = expanded.includes(key) ? expanded.filter((k) => k !== key) : [...expanded, key];
	}
</script>

{#snippet notice(title: string, hint?: string)}
	<div class="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
		<Info class="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
		<div class="text-sm text-amber-900">
			<p class="font-semibold">{title}</p>
			{#if hint}<p class="mt-0.5">{hint}</p>{/if}
		</div>
	</div>
{/snippet}

<!-- Same boxes as the registration form, with the answer where its checkbox was: this is a record,
     so nothing here may look tickable. Without a record the notice above says they were never asked. -->
{#snippet row(choice: Choice, hint?: string, control?: Snippet)}
	{@const isOpen = expanded.includes(choice.key)}
	<li
		data-choice={choice.key}
		class={[
			'flex items-start gap-4 rounded-xl border p-3.5',
			choice.given
				? 'border-domain-registration-border bg-domain-registration-subtle/40'
				: 'border-slate-200/80 bg-white'
		]}
	>
		<div class="grid min-w-0 flex-1 gap-x-3 sm:grid-cols-[9rem_1fr]">
			<div class="text-base leading-relaxed font-semibold">
				{#if choice.given}
					<span class="inline-flex items-center gap-1.5 text-emerald-800">
						<CircleCheck class="size-4.5" aria-hidden="true" />{summary.yes}
					</span>
				{:else}
					<span class="inline-flex items-center gap-1.5 text-red-800">
						<CircleX class="size-4.5" aria-hidden="true" />{summary.no}
					</span>
				{/if}
			</div>
			<div class="min-w-0">
				<p class="text-base leading-relaxed text-slate-800">{choice.label}</p>
				{#if hint}
					<p class="text-sm text-slate-500">{hint}</p>
				{/if}
				{#if choice.full}
					<button
						type="button"
						class="-mb-2 min-h-11 cursor-pointer text-sm font-semibold text-slate-500 underline underline-offset-2 hover:text-slate-800 focus-visible:rounded focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none"
						aria-expanded={isOpen}
						aria-controls="{uid}-{choice.key}-full"
						onclick={() => toggleFull(choice.key)}
					>
						{isOpen ? copy.hideFull : copy.showFull}
					</button>
					<p
						id="{uid}-{choice.key}-full"
						hidden={!isOpen}
						class="mt-1 text-sm leading-relaxed text-slate-600"
					>
						{choice.full}
					</p>
				{/if}
			</div>
		</div>
		{@render control?.()}
	</li>
{/snippet}

<div class="flex flex-col gap-4">
	{#if !consent}
		{@render notice(t.missing, t.missingHint)}
	{:else if backfilled}
		{@render notice(t.backfill)}
	{:else if !sameNotice}
		{@render notice(t.otherNotice)}
	{/if}

	<ul class="flex flex-col gap-2">
		{#each choices as choice (choice.key)}
			{@render row(choice)}
		{/each}
		<!-- The one live setting, changed with its switch. -->
		{@render row(
			{ key: 'search', label: summary.search, given: !!consent && !searchExcluded },
			searchExcluded ? t.hidden : t.shown,
			searchControl
		)}
	</ul>

	{#if details.length > 0}
		<dl class="grid grid-cols-1 gap-x-6 gap-y-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
			{#each details as detail (detail.key)}
				<div class="min-w-0">
					<dt class="text-slate-500">{detail.label}</dt>
					<dd class="font-semibold break-words text-slate-900 tabular-nums">{detail.value}</dd>
				</div>
			{/each}
		</dl>
	{/if}
</div>
