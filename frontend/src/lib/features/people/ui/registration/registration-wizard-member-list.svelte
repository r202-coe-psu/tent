<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import { formatPersonName } from '../../domain/people';
	import type { UnifiedMemberWithMeta } from '../../domain/unified-registration';

	let {
		members,
		numberOffset = 0,
		flagged,
		incomplete = new Set<number>(),
		editingIndex = null,
		disabled = false,
		onedit
	}: {
		members: UnifiedMemberWithMeta[];
		numberOffset?: number;
		flagged: ReadonlySet<number>;
		incomplete?: ReadonlySet<number>;
		editingIndex?: number | null;
		disabled?: boolean;
		onedit: (index: number) => void;
	} = $props();

	const t = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));

	function rowName(member: UnifiedMemberWithMeta, index: number): string {
		return (
			formatPersonName({ first_name: member.first_name ?? '', last_name: member.last_name }) ||
			t.memberNumber(numberOffset + index + 1)
		);
	}

	function revealChip(chip: HTMLElement) {
		chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function rowStatus(index: number): 'fix' | 'incomplete' | 'complete' {
		if (flagged.has(index)) return 'fix';
		if (incomplete.has(index)) return 'incomplete';
		return 'complete';
	}
</script>

<ul class="-m-1 flex gap-2 overflow-x-auto p-1 sm:contents">
	{#each members as member, index (member.form_key ?? member._id ?? index)}
		{@const editing = editingIndex === index}
		{@const status = rowStatus(index)}
		<li class="max-w-[13rem] min-w-0 shrink-0 sm:max-w-full">
			<button
				type="button"
				class="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-left text-sm shadow-2xs transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 {editing
					? 'border-domain-registration-strong bg-domain-registration-subtle'
					: status === 'fix'
						? 'border-red-300 bg-red-50 hover:border-red-400'
						: status === 'incomplete'
							? 'border-amber-300 bg-white hover:border-amber-400'
							: 'border-slate-200 bg-white hover:border-domain-registration-border'}"
				aria-current={editing ? 'true' : undefined}
				data-testid="wizard-member-row"
				{@attach editing ? revealChip : undefined}
				{disabled}
				onclick={() => onedit(index)}
			>
				<span
					class="flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums {editing
						? 'bg-domain-registration-strong text-white'
						: 'bg-domain-registration-subtle text-domain-registration-text'}"
				>
					{numberOffset + index + 1}
				</span>
				<span class="min-w-0 truncate font-semibold text-slate-900">{rowName(member, index)}</span>
				{#if status === 'fix'}
					<CircleAlert class="size-4 shrink-0 text-red-600" aria-hidden="true" />
					<span class="sr-only">{t.statusNeedsFix}</span>
				{:else if status === 'incomplete'}
					<CircleAlert class="size-4 shrink-0 text-amber-600" aria-hidden="true" />
					<span class="sr-only">{t.statusIncomplete}</span>
				{:else}
					<Check class="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
					<span class="sr-only">{t.statusComplete}</span>
				{/if}
			</button>
		</li>
	{/each}
</ul>
