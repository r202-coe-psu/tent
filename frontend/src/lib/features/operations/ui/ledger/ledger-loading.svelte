<script lang="ts">
	import Loader2 from '@lucide/svelte/icons/loader-2';

	/** The spinner line beside or above a part of the page that is still being read. */
	let { message = 'กำลังโหลดข้อมูล…' }: { message?: string } = $props();
</script>

<span role="status" class="inline-flex items-center gap-2 text-sm text-slate-600">
	<Loader2 class="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
	{message}
</span>
