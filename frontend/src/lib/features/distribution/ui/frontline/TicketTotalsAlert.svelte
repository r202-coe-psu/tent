<script lang="ts">
	import { toast } from 'svelte-sonner';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Loader from '@lucide/svelte/icons/loader';
	import { Button } from '$lib/components/ui/button/index.js';

	interface Props {
		retrying: boolean;
		onretry: () => void;
	}

	/** Shown while the handed-out totals of a ticket could not be read; confirming stays blocked. */
	let { retrying, onretry }: Props = $props();

	$effect(() => {
		toast.error('โหลดยอดแจกของตั๋วไม่สำเร็จ', { id: 'ticket-item-totals' });
	});
</script>

<div
	class="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
	role="alert"
>
	<AlertCircle class="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden="true" />
	<div class="flex-1">
		<p class="font-bold">โหลดยอดแจกของตั๋วไม่สำเร็จ</p>
		<p class="mt-0.5 text-xs">ยังบันทึกการแจกไม่ได้จนกว่าจะทราบยอดคงเหลือ ลองใหม่อีกครั้ง</p>
	</div>
	<Button type="button" variant="outline" size="sm" onclick={onretry} disabled={retrying}>
		{#if retrying}
			<Loader class="size-4 animate-spin" aria-hidden="true" />
		{/if}
		ลองใหม่
	</Button>
</div>
