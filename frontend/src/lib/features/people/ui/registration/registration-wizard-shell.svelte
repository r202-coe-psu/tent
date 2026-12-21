<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import type { Snippet } from 'svelte';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import type { RegistrationWizardStepId } from '../../domain/registration-wizard';
	import type { WizardRailStep } from './registration-wizard-view';

	let {
		steps,
		current,
		total,
		onjump,
		children,
		footer
	}: {
		steps: WizardRailStep[];
		current: number;
		total: number;
		onjump: (id: RegistrationWizardStepId) => void;
		children: Snippet;
		footer: Snippet;
	} = $props();

	const t = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const trackPercent = $derived(
		Math.round((Math.max(current - 1, 0) / Math.max(total - 1, 1)) * 100)
	);
	const currentIndex = $derived(steps.findIndex((step) => step.status === 'current'));
	const currentStep = $derived(currentIndex >= 0 ? steps[currentIndex] : undefined);
	const upcomingStep = $derived(currentIndex >= 0 ? steps[currentIndex + 1] : undefined);
</script>

{#snippet stepBadge(step: WizardRailStep, index: number, large = false)}
	<span
		class="flex shrink-0 {large
			? 'size-8 text-sm'
			: 'size-7 text-xs'} items-center justify-center rounded-full border font-bold tabular-nums {step.hasErrors
			? 'border-red-200 bg-red-50 text-red-900'
			: step.status === 'current'
				? `border-domain-registration-strong bg-domain-registration-strong text-white ${large ? 'ring-4 ring-domain-registration-subtle' : ''}`
				: step.status === 'done'
					? 'border-domain-registration-strong bg-domain-registration-strong text-white'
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
{/snippet}

<div
	class="overflow-clip rounded-2xl border border-slate-200/80 bg-white shadow-2xs"
	data-testid="registration-wizard"
>
	<div class="border-b border-slate-200/80 px-4 pt-2 pb-3 lg:hidden">
		<div class="relative">
			<div
				class="absolute inset-x-[1.375rem] top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-slate-200"
				role="progressbar"
				aria-valuemin={1}
				aria-valuemax={total}
				aria-valuenow={current}
				aria-label={t.progress(current, total)}
			>
				<div
					class="h-full rounded-full bg-domain-registration-strong transition-all duration-300 motion-reduce:transition-none"
					style="width: {trackPercent}%"
				></div>
			</div>
			<ol class="relative flex items-center justify-between" aria-label={t.stepsNavAria}>
				{#each steps as step, index (step.id)}
					<li>
						<button
							type="button"
							class="flex size-11 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed"
							aria-label={step.hasErrors ? `${step.label} — ${t.stepHasErrors}` : step.label}
							aria-current={step.status === 'current' ? 'step' : undefined}
							disabled={!step.enabled || step.status === 'current'}
							onclick={() => onjump(step.id)}
						>
							{@render stepBadge(step, index, true)}
						</button>
					</li>
				{/each}
			</ol>
		</div>
		<div class="mt-1 flex items-baseline justify-between gap-3 text-sm">
			<p class="min-w-0 text-slate-500 tabular-nums">
				{t.progress(current, total)}
				{#if currentStep}
					<span aria-hidden="true">·</span>
					<span class="font-semibold text-slate-900">{currentStep.label}</span>
				{/if}
			</p>
			{#if upcomingStep}
				<p class="max-w-[45%] shrink-0 truncate text-right text-xs text-slate-500">
					{t.nextUp(upcomingStep.label)}
				</p>
			{/if}
		</div>
	</div>

	<div class="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
		<nav
			class="hidden border-r border-slate-200/80 bg-slate-50/60 p-3 lg:block"
			aria-label={t.stepsNavAria}
		>
			<div class="sticky top-[calc(var(--registration-sticky-top,0px)+1rem)]">
				<p class="px-2 pb-2 text-xs font-semibold text-slate-500 tabular-nums">
					{t.progress(current, total)}
				</p>
				<ol class="space-y-1">
					{#each steps as step, index (step.id)}
						<li>
							<button
								type="button"
								class="flex min-h-12 w-full items-center gap-3 rounded-xl border px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed {step.status ===
								'current'
									? 'border-domain-registration-border bg-domain-registration-subtle'
									: 'border-transparent hover:bg-white disabled:hover:bg-transparent'}"
								aria-current={step.status === 'current' ? 'step' : undefined}
								disabled={!step.enabled || step.status === 'current'}
								onclick={() => onjump(step.id)}
							>
								{@render stepBadge(step, index)}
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
			</div>
		</nav>

		<div class="min-w-0 p-4 sm:p-6">
			{@render children()}
		</div>
	</div>

	<div
		data-testid="wizard-footer"
		class="sticky bottom-[var(--testing-banner-height)] z-30 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
	>
		{@render footer()}
	</div>
</div>
