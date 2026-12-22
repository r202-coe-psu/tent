<script lang="ts">
	let { label, value }: { label: string; value: string | null | undefined } = $props();
</script>

<div class="min-w-0">
	<dt class="text-sm font-medium text-[#64748B]">{label}</dt>
	<dd class="m-0 mt-0.5 text-base font-semibold break-words text-[#0F172A] tabular-nums">
		{value || 'ไม่ระบุ'}
	</dd>
</div>
