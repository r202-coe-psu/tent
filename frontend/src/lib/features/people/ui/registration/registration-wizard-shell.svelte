<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import type { Snippet } from 'svelte';
	import * as Select from '$lib/components/ui/select/index.js';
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
	const progressPercent = $derived(Math.round((current / Math.max(total, 1)) * 100));
</script>

{#snippet stepBadge(step: WizardRailStep, index: number)}
	<span
		class="flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums {step.hasErrors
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
{/snippet}

<div
	class="overflow-clip rounded-2xl border border-slate-200/80 bg-white shadow-2xs"
	data-testid="registration-wizard"
>
	<div class="border-b border-slate-200/80 px-4 py-3 lg:hidden">
		<!-- Below lg the rail is hidden, so the position doubles as a step picker -->
		<Select.Root
			type="single"
			value={steps.find((step) => step.status === 'current')?.id ?? ''}
			onValueChange={(id) => {
				const step = steps.find((candidate) => candidate.id === id);
				if (step && step.enabled && step.status !== 'current') onjump(step.id);
			}}
		>
			<Select.Trigger
				class="-mx-2 h-11 min-h-11 w-[calc(100%+1rem)] border-none px-2 text-sm font-semibold text-slate-700 tabular-nums shadow-none hover:bg-slate-50"
				aria-label={t.stepsNavAria}
			>
				{t.progress(current, total)}
			</Select.Trigger>
			<Select.Content align="start" class="w-[min(100vw-2rem,22rem)]">
				{#each steps as step, index (step.id)}
					<Select.Item
						value={step.id}
						label={step.label}
						disabled={!step.enabled && step.status !== 'current'}
						class="min-h-12 py-2"
					>
						{@render stepBadge(step, index)}
						<span class="min-w-0">
							<span class="block font-semibold text-slate-900">{step.label}</span>
							{#if step.summary}
								<span class="block truncate text-xs text-slate-500">{step.summary}</span>
							{/if}
						</span>
					</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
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
