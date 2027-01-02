<script lang="ts">
	import Ban from '@lucide/svelte/icons/ban';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Clock from '@lucide/svelte/icons/clock';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { DONOR_SLIP_GROUP_LABELS, donorSlipGroup } from '../domain/donor-profile';
	import { donationStatusLabel } from '../domain/tracking';

	let { status }: { status: string } = $props();

	const LOOK = {
		received: { icon: CircleCheck, tone: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
		waiting: { icon: Clock, tone: 'border-amber-200 bg-amber-50 text-amber-900' },
		refused: { icon: CircleX, tone: 'border-red-200 bg-red-50 text-red-900' },
		closed: { icon: Ban, tone: 'border-slate-300 bg-slate-100 text-slate-700' }
	} as const;

	const group = $derived(donorSlipGroup(status));
	const look = $derived(LOOK[group]);
	// "ยกเลิก / หมดอายุ / ส่งต่อ" is a filter name, not an answer: say which one it was.
	const label = $derived(
		group === 'closed' ? donationStatusLabel(status) : DONOR_SLIP_GROUP_LABELS[group]
	);
</script>

<Badge variant="outline" class="h-auto gap-1.5 px-2.5 py-0.5 text-xs font-semibold {look.tone}">
	<look.icon class="size-3.5" aria-hidden="true" />
	{label}
</Badge>
