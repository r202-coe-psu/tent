<script lang="ts">
	import * as Select from '$lib/components/ui/select/index.js';
	import { cn } from '$lib/utils/shadcn.js';
	import type { ReferralUrgency } from '../domain/referral.schema';
	import { DRAWER_SELECT } from './referral.drawer-styles';

	let {
		value = $bindable('normal'),
		triggerProps = {}
	}: { value?: ReferralUrgency; triggerProps?: Record<string, unknown> } = $props();

	const LABELS: Record<ReferralUrgency, string> = { normal: 'ปกติ', urgent: 'เร่งด่วน' };
</script>

<Select.Root type="single" {value} onValueChange={(v) => (value = v as ReferralUrgency)}>
	<Select.Trigger {...triggerProps} class={cn('w-full', DRAWER_SELECT)}>
		<span class="truncate">{LABELS[value]}</span>
	</Select.Trigger>
	<Select.Content>
		{#each Object.keys(LABELS) as option (option)}
			<Select.Item value={option} label={LABELS[option as ReferralUrgency]}>
				{LABELS[option as ReferralUrgency]}
			</Select.Item>
		{/each}
	</Select.Content>
</Select.Root>
