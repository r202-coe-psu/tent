<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		M5ReferralCreate,
		ReferralBatchCards,
		ReferralCreateForm,
		ReferralTypePicker,
		referralBatchPath,
		type Referral,
		type ReferralBatchFailure,
		REFERRALS_PATH
	} from '$lib/features/referrals';
	import BackLink from '$lib/components/back-link.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const step = $derived(data.step);

	// Nothing created: stay here and show every failure.
	let failedOnly = $state.raw<ReferralBatchFailure[]>([]);

	function handleBatchDone(result: { created: Referral[]; failed: ReferralBatchFailure[] }) {
		const first = result.created[0];
		if (!first) {
			failedOnly = result.failed;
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
	<BackLink href={REFERRALS_PATH} label="กลับไปรายการส่งต่อ" class="-ml-3" />
	<h1 class="text-2xl leading-snug font-bold tracking-tight text-slate-900 md:text-3xl">
		สร้างรายการส่งต่อ
	</h1>
</div>

<div class="mx-auto w-full max-w-4xl space-y-6 pb-6">
	{#if failedOnly.length > 0}
		<ReferralBatchCards referrals={[]} failed={failedOnly} />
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
