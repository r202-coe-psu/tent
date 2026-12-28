<script lang="ts">
	import type { PageData } from './$types';
	import { FooterLogosSection } from '$lib/features/public-portal';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import { resolve } from '$app/paths';
	import ExternalLink from '@lucide/svelte/icons/external-link';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>{data.title} - Smart Shelter</title>
</svelte:head>

<StaffPageShell
	title={data.title}
	description="จัดการโลโก้หน่วยงานที่สนับสนุนแสดงที่ส่วนท้ายของหน้าเว็บสาธารณะ"
>
	{#snippet actions()}
		<a
			href="{resolve('/')}#partners"
			target="_blank"
			rel="noopener noreferrer"
			class="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-4 text-sm font-semibold text-[#0A2647] transition-colors hover:bg-sky-100"
		>
			<ExternalLink class="size-4" />
			ดูการแสดงผล
		</a>
	{/snippet}
	<FooterLogosSection logos={data.footerLogos} rev={data.configRev} canEdit={data.canEditLogos} />
</StaffPageShell>
