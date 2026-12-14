<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		M5ReferralCreate,
		ReferralBatchCards,
		ReferralChannelStep,
		ReferralCreateForm,
		ReferralTaskStep,
		referralBatchPath,
		referralCreatePath,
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

	const heading = $derived.by(() => {
		if (step.kind === 'task') return 'สร้างรายการส่งต่อ';
		if (step.kind === 'form' && step.task === 'transfer') return 'ย้ายไปศูนย์อื่น';
		return 'ส่งผู้ป่วยไปโรงพยาบาล';
	});

	// Back steps one level: form → channel → task → list. A role with one task (medical_staff)
	// skips the task step, so its channel step goes straight back to the list.
	const back = $derived.by(() => {
		if (step.kind === 'form' && step.task === 'hospital') {
			return { href: referralCreatePath({ task: 'hospital' }), label: 'กลับไปเลือกช่องทาง' };
		}
		if (step.kind === 'form' || (step.kind === 'channel' && data.multiTask)) {
			return { href: referralCreatePath(), label: 'กลับไปเลือกงาน' };
		}
		return { href: REFERRALS_PATH, label: 'กลับไปรายการส่งต่อ' };
	});
</script>

<div class="flex flex-col gap-2 border-b border-border/60 pb-5">
	<BackLink href={back.href} label={back.label} class="-ml-3" />
	<h1 class="text-2xl leading-snug font-bold tracking-tight text-slate-900 md:text-3xl">
		{heading}
	</h1>
</div>

<div class="mx-auto w-full max-w-4xl space-y-6 pb-6">
	{#if failedOnly.length > 0}
		<ReferralBatchCards referrals={[]} failed={failedOnly} />
	{/if}
	{#if step.kind === 'task'}
		<ReferralTaskStep tasks={step.tasks} />
	{:else if step.kind === 'channel'}
		<ReferralChannelStep />
	{:else if step.kind === 'form' && step.task === 'hospital' && step.channel === 'm5'}
		<M5ReferralCreate onDone={handleBatchDone} />
	{:else if step.kind === 'form' && step.task === 'hospital'}
		<ReferralCreateForm referralType="medical-emergency" onBatchDone={handleBatchDone} />
	{:else if step.kind === 'form'}
		<ReferralCreateForm referralType="capacity" onBatchDone={handleBatchDone} />
	{/if}
</div>
