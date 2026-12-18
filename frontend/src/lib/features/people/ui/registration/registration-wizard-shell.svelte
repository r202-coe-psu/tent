<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import type { Snippet } from 'svelte';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import type { RegistrationWizardStepId } from '../../domain/registration-wizard';
	import type { WizardRailStep, WizardSummaryItem } from './registration-wizard-view';

	let {
		steps,
		current,
		total,
		railHint,
		focusTitle,
		summaryItems,
		summaryNote,
		onjump,
		children,
		footer
	}: {
		steps: WizardRailStep[];
		current: number;
		total: number;
		railHint?: string;
		focusTitle?: string | null;
		summaryItems?: WizardSummaryItem[];
		summaryNote?: string;
		onjump: (id: RegistrationWizardStepId) => void;
		children: Snippet;
		footer: Snippet;
	} = $props();

	const t = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const progressPercent = $derived(Math.round((current / Math.max(total, 1)) * 100));
	const showSummary = $derived(Boolean(summaryItems?.length));
</script>

<div
	class="overflow-clip rounded-2xl border border-slate-200/80 bg-white shadow-2xs"
	data-testid="registration-wizard"
>
	<div class="border-b border-slate-200/80 px-4 py-3 lg:hidden">
		{#if focusTitle}
			<p class="text-base font-semibold text-slate-900">{focusTitle}</p>
		{:else}
			<div class="flex items-center justify-between gap-3">
				<p class="text-sm font-semibold text-slate-700 tabular-nums">
					{t.progress(current, total)}
				</p>
				<p class="truncate text-sm font-semibold text-slate-900">
					{steps.find((step) => step.status === 'current')?.label ?? ''}
				</p>
			</div>
			<div
				class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
				role="progressbar"
				aria-valuemin={1}
				aria-valuemax={total}
				aria-valuenow={current}
				aria-label={t.progress(current, total)}
			>
				<div
					class="h-full rounded-full bg-domain-registration-strong transition-all duration-300 motion-reduce:transition-none"
					style="width: {progressPercent}%"
				></div>
			</div>
		{/if}
	</div>

	<div
		class="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] {showSummary
			? 'xl:grid-cols-[15rem_minmax(0,1fr)_16rem]'
			: ''}"
	>
		<nav
			class="hidden border-r border-slate-200/80 bg-slate-50/60 p-3 lg:block"
			aria-label={t.stepsNavAria}
		>
			<p class="px-2 pb-2 text-xs font-semibold text-slate-500 tabular-nums">
				{t.progress(current, total)}{railHint ? ` · ${railHint}` : ''}
			</p>
			<ol class="space-y-1">
				{#each steps as step, index (step.id)}
					<li>
						<button
							type="button"
							class="flex min-h-12 w-full items-start gap-3 rounded-xl border px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed {step.status ===
							'current'
								? 'border-domain-registration-border bg-domain-registration-subtle'
								: 'border-transparent hover:bg-white disabled:hover:bg-transparent'}"
							aria-current={step.status === 'current' ? 'step' : undefined}
							disabled={!step.enabled || step.status === 'current'}
							onclick={() => onjump(step.id)}
						>
							<span
								class="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums {step.hasErrors
									? 'border-red-200 bg-red-50 text-red-900'
									: step.status === 'current'
										? 'border-domain-registration-strong bg-domain-registration-strong text-white'
										: step.status === 'done'
											? 'border-domain-registration-border bg-white text-domain-registration-text'
											: 'border-slate-300 bg-white text-slate-500'}"
							>
								{#if step.hasErrors}
									<CircleAlert class="size-4" aria-hidden="true" />
									<span class="sr-only">{t.stepHasErrors}</span>
								{:else if step.status === 'done'}
									<Check class="size-4" aria-hidden="true" />
								{:else}
									{index + 1}
								{/if}
							</span>
							<span class="min-w-0">
								<span
									class="block text-sm font-semibold {step.status === 'todo'
										? 'text-slate-600'
										: 'text-slate-900'}">{step.label}</span
								>
								{#if step.summary}
									<span class="block truncate text-xs text-slate-500">{step.summary}</span>
								{/if}
							</span>
						</button>
					</li>
				{/each}
			</ol>
		</nav>

		<div class="min-w-0 p-4 sm:p-6">
			{@render children()}
		</div>

		{#if showSummary && summaryItems}
			<aside class="hidden py-6 pr-6 xl:block">
				<div
					class="sticky top-[calc(var(--registration-sticky-top,0px)+1rem)] rounded-xl border border-slate-200/80 bg-white p-4 shadow-2xs"
				>
					<h2 class="text-sm font-semibold text-slate-700">{t.summaryTitle}</h2>
					<dl class="mt-3 space-y-3">
						{#each summaryItems as item (item.id)}
							<div class="flex items-start gap-2.5">
								{#if item.value}
									<span
										class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white"
									>
										<Check class="size-3.5" strokeWidth={3} aria-hidden="true" />
										<span class="sr-only">{t.statusComplete}</span>
									</span>
								{:else}
									<span class="mt-0.5 size-5 shrink-0 rounded-full bg-slate-200" aria-hidden="true"
									></span>
								{/if}
								<div class="min-w-0">
									<dt class="text-xs text-slate-500">{item.label}</dt>
									<dd
										class="text-sm break-words {item.value
											? 'font-semibold text-slate-900'
											: 'text-slate-400'}"
									>
										{item.value ?? t.notFilled}
									</dd>
								</div>
							</div>
						{/each}
					</dl>
					{#if summaryNote}
						<p
							class="mt-4 border-t border-slate-200/80 pt-3 text-xs leading-relaxed text-slate-500"
						>
							{summaryNote}
						</p>
					{/if}
				</div>
			</aside>
		{/if}
	</div>

	<div
		data-testid="wizard-footer"
		class="sticky bottom-[var(--testing-banner-height)] z-30 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
	>
		{@render footer()}
	</div>
</div>
