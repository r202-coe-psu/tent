<script lang="ts">
	import type { Snippet } from 'svelte';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleMinus from '@lucide/svelte/icons/circle-minus';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import Info from '@lucide/svelte/icons/info';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { formatConsentTime, type EvacueeConsent } from '../domain/consent';
	import { CONSENT_BLOCK_I18N, CONSENT_NOTICE_VERSION } from '../domain/consent-notice.i18n';
	import { CONSENT_RECORD_I18N } from './consent-record.i18n';

	interface ConsentPerson {
		id: string;
		name: string;
		href: string;
	}

	let {
		consent,
		searchExcluded,
		giver,
		consentedFor = [],
		searchControl
	}: {
		/** Missing on people registered through a channel without the consent block. */
		consent: EvacueeConsent | null;
		/** The person's current `privacy.search_excluded`; the original choice is not stored. */
		searchExcluded: boolean;
		/** The person who consented on this person's behalf, when known. */
		giver?: ConsentPerson;
		/** People this person consented for. */
		consentedFor?: readonly ConsentPerson[];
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

	type Choice = { key: string; label: string; full?: string; answer: Answer };
	/**
	 * `none` = never asked; `system` = filled in later, so nobody chose it;
	 * `shown` / `hidden` = the current search setting, which is not a consent answer.
	 */
	type Answer = { kind: 'yes' | 'no' | 'none' | 'system' | 'shown' | 'hidden'; label: string };

	const yesNo = (given: boolean): Answer =>
		given ? { kind: 'yes', label: summary.yes } : { kind: 'no', label: summary.no };

	function recorded(given: boolean): Answer {
		if (!consent) return { kind: 'none', label: t.notRecorded };
		const answer = yesNo(given);
		return backfilled ? { kind: 'system', label: t.bySystem(answer.label) } : answer;
	}

	const choices = $derived<Choice[]>([
		{
			key: 'main',
			label: sameNotice ? copy.main.short : summary.general,
			full: sameNotice ? copy.main.full : undefined,
			answer: recorded(consent?.mode === 'full')
		},
		{
			key: 'health',
			label: sameNotice ? copy.health.short : summary.health,
			full: sameNotice ? copy.health.full : undefined,
			answer: recorded(consent?.health ?? false)
		}
	]);

	/** Who ticked the block: "consented" alone would read as the person's own answer. */
	const giverDetail = $derived.by((): Detail | null => {
		if (!consent || consent.given_by === 'backfill') return null;
		const role = t.givers[consent.given_by];
		return consent.given_by !== 'self' && giver
			? { key: 'giver', label: t.giver, value: `(${role})`, people: [giver] }
			: { key: 'giver', label: t.giver, value: role };
	});

	type Detail = { key: string; label: string; value?: string; people?: readonly ConsentPerson[] };
	const recordDetails = $derived<Detail[]>(
		consent
			? [
					{
						key: 'time',
						label: summary.time,
						value: formatConsentTime(consent.given_at, langState.current)
					},
					...(giverDetail ? [giverDetail] : []),
					{ key: 'channel', label: t.channel, value: t.channels[consent.channel] },
					...(consent.recorded_verbally_by
						? [{ key: 'verbal', label: summary.verbal, value: consent.recorded_verbally_by }]
						: [])
				]
			: []
	);
	const details = $derived<Detail[]>(
		consentedFor.length > 0
			? [...recordDetails, { key: 'consented-for', label: t.consentedFor, people: consentedFor }]
			: recordDetails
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
     so nothing here may look tickable. Only a real answer gets the yes / no colours. -->
{#snippet row(choice: Choice, hint?: string, control?: Snippet)}
	{@const isOpen = expanded.includes(choice.key)}
	<li
		data-choice={choice.key}
		class={[
			'flex items-start gap-4 rounded-xl border p-3.5',
			choice.answer.kind === 'yes'
				? 'border-domain-registration-border bg-domain-registration-subtle/40'
				: 'border-slate-200/80 bg-white'
		]}
	>
		<div class="grid min-w-0 flex-1 gap-x-3 sm:grid-cols-[11rem_1fr]">
			<div class="text-base leading-relaxed font-semibold">
				{#if choice.answer.kind === 'yes'}
					<span class="inline-flex items-center gap-1.5 text-emerald-800">
						<CircleCheck class="size-4.5 shrink-0" aria-hidden="true" />{choice.answer.label}
					</span>
				{:else if choice.answer.kind === 'no'}
					<span class="inline-flex items-center gap-1.5 text-red-800">
						<CircleX class="size-4.5 shrink-0" aria-hidden="true" />{choice.answer.label}
					</span>
				{:else}
					{@const Icon =
						choice.answer.kind === 'shown'
							? Eye
							: choice.answer.kind === 'hidden'
								? EyeOff
								: CircleMinus}
					<span class="inline-flex items-center gap-1.5 text-slate-600">
						<Icon class="size-4.5 shrink-0" aria-hidden="true" />{choice.answer.label}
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
			{
				key: 'search',
				label: summary.search,
				answer: searchExcluded
					? { kind: 'hidden', label: t.searchOff }
					: { kind: 'shown', label: t.searchOn }
			},
			searchExcluded ? t.hidden : t.shown,
			searchControl
		)}
	</ul>

	{#if details.length > 0}
		<dl class="grid grid-cols-1 gap-x-6 gap-y-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
			{#each details as detail (detail.key)}
				<div class="min-w-0">
					<dt class="text-slate-500">{detail.label}</dt>
					<dd class="font-semibold break-words text-slate-900 tabular-nums">
						{#each detail.people ?? [] as person, index (person.id)}
							{index > 0 ? ', ' : ''}<a
								href={person.href}
								class="inline-block rounded-sm text-sky-700 underline underline-offset-2 hover:text-sky-900 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
								>{person.name}</a
							>
						{/each}
						{detail.value}
					</dd>
				</div>
			{/each}
		</dl>
	{/if}
</div>
