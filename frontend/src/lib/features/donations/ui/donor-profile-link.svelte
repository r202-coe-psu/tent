<script lang="ts">
	import UserRound from '@lucide/svelte/icons/user-round';
	import { resolve } from '$app/paths';
	import { Button } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils/shadcn.js';
	import { donationActionRef, type PendingDonationRow } from '../domain/back-office';

	/** Link from a donation to its donor's profile (#1749); nothing when there is none to open. */
	let { row, class: className }: { row: PendingDonationRow; class?: string } = $props();

	const ref = $derived(row.has_donor_profile ? donationActionRef(row) : null);
</script>

{#if ref}
	<Button
		variant="outline"
		href={resolve('/(protected)/back-office/stock-donations/donors/[ref]', { ref })}
		aria-label="ดูโปรไฟล์ผู้บริจาคของใบ {ref}"
		class={cn('min-h-11 gap-1.5 rounded-xl px-3.5 text-sm font-bold', className)}
	>
		<UserRound class="size-4" aria-hidden="true" />
		โปรไฟล์ผู้บริจาค
	</Button>
{/if}
