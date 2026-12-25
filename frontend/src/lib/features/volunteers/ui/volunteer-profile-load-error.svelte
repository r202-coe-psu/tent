<script lang="ts">
	/** A list of the volunteer profile that did not load: what failed, why, and a retry. */
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import * as Alert from '$lib/components/ui/alert/index.js';
	import { Button } from '$lib/components/ui/button/index.js';

	let {
		title = 'โหลดข้อมูลไม่สำเร็จ',
		message,
		onRetry
	}: { title?: string; message: string; onRetry: () => void } = $props();
</script>

<Alert.Root variant="destructive" class="border-destructive/40 bg-destructive/5">
	<CircleAlert />
	<Alert.Title>{title}</Alert.Title>
	<Alert.Description>
		<p class="break-words">{message}</p>
		<Button variant="outline" class="mt-2 h-11" onclick={onRetry}>ลองอีกครั้ง</Button>
	</Alert.Description>
</Alert.Root>
