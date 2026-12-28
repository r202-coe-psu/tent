<script lang="ts">
	import { goto } from '$app/navigation';
	import { navigating } from '$app/state';
	import {
		M5ReferralCreate,
		ReferralBatchCards,
		ReferralCreateForm,
		ReferralTypePicker,
		defaultReferralCreateOption,
		referralBatchPath,
		referralCreateOptionPath,
		useIntegrationStatus,
		type Referral,
		type ReferralBatchFailure,
		REFERRALS_PATH
	} from '$lib/features/referrals';
	import BackLink from '$lib/components/back-link.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const step = $derived(data.step);

	// D-8: with no card in the URL, open M5 when OneData is ready, else the tracking form.
	// The pick goes into the URL (replaceState), so refresh and back keep it.
	const statusQuery = useIntegrationStatus();
	const defaultOption = $derived(
		step.selected === null
			? defaultReferralCreateOption(step.options, {
					state: statusQuery.data?.m5.state,
					failed: statusQuery.isError
				})
			: null
	);
	// Fire once per empty pick, and never over a navigation already under way (a card click, the
	// back link, a menu item): the default only fills an empty pick, it must not hijack where the
	// user went. The page instance is reused across query changes, so a pick re-arms it: coming
	// back to a bare /new in the same mount must open the default card again.
	let defaultApplied = false;
	$effect(() => {
		if (step.selected !== null) {
			defaultApplied = false;
			return;
		}
		if (!defaultOption || defaultApplied || navigating.to) return;
		defaultApplied = true;
		void goto(referralCreateOptionPath(defaultOption), { replaceState: true, noScroll: true });
	});

	// Nothing created: stay here and show every failure — for the card they came from only, so
	// switching cards does not leave another form's failures on screen.
	let failedOnly = $state.raw<{ option: typeof step.selected; items: ReferralBatchFailure[] }>({
		option: null,
		items: []
	});
	const visibleFailures = $derived(failedOnly.option === step.selected ? failedOnly.items : []);

	function handleBatchDone(result: { created: Referral[]; failed: ReferralBatchFailure[] }) {
		const first = result.created[0];
		if (!first) {
			failedOnly = { option: step.selected, items: result.failed };
			return;
		}
		// The one batch URL for M5 and tracking alike (CR-274 D-3).
		void goto(referralBatchPath(first._id), {
			replaceState: true,
			state: { failed: result.failed }
		});
	}
</script>

<div class="flex flex-col gap-2 border-b border-border/60 pb-5">
	<!-- Card picks are replaceState, so the list the user came from stays the way back. -->
	<BackLink href={REFERRALS_PATH} label="กลับไปรายการส่งต่อ" keepOriginAcrossQuery class="-ml-3" />
	<h1 class="text-2xl leading-snug font-bold tracking-tight text-slate-900 md:text-3xl">
		สร้างรายการส่งต่อ
	</h1>
</div>

<div class="mx-auto w-full max-w-4xl space-y-6 pb-6">
	{#if visibleFailures.length > 0}
		<ReferralBatchCards referrals={[]} failed={visibleFailures} />
	{/if}
	<!-- One page (CR-274 §1): the cards stay on top, picking one shows its form right below. -->
	<ReferralTypePicker options={step.options} selected={step.selected} />
	{#if step.selected === 'm5'}
		<M5ReferralCreate onDone={handleBatchDone} />
	{:else if step.selected === 'tracking'}
		<ReferralCreateForm referralType="medical-emergency" onBatchDone={handleBatchDone} />
	{:else if step.selected === 'transfer'}
		<ReferralCreateForm referralType="capacity" onBatchDone={handleBatchDone} />
	{/if}
</div>
