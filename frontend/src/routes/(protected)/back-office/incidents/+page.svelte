<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '$lib/components/ui/button/index.js';
	import {
		IncidentList,
		parseIncidentStatusFilter,
		type IncidentStatusFilter
	} from '$lib/features/incidents';
	import { getShelterCode } from '$lib/db/shelter';

	const shelterCode = $derived(getShelterCode());
	// In the URL so other pages can link to one status, and so it survives opening a case and back.
	const status = $derived(parseIncidentStatusFilter(page.url.searchParams.get('status')));

	function setStatus(next: IncidentStatusFilter) {
		const params = new SvelteURLSearchParams(page.url.searchParams);
		params.set('status', next);
		void goto(resolve(`/back-office/incidents?${params}`), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}
</script>

<svelte:head>
	<title>บันทึกเหตุการณ์ประจำวัน | SmartShelter Thailand</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 sm:p-6">
	<header
		class="flex flex-col justify-between gap-4 border-b border-border/60 pb-5 sm:flex-row sm:items-center"
	>
		<div class="space-y-1">
			<h2 class="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
				บันทึกเหตุการณ์ประจำวัน
			</h2>
			<p class="text-sm text-muted-foreground">
				เจ้าหน้าที่รักษาความปลอดภัยและผู้จัดการศูนย์เปิดบันทึกได้ และเป็นผู้รับผิดชอบเคสทันที —
				ค่าเริ่มต้นแสดงเคสที่ยังไม่ปิดสำหรับส่งเวร
			</p>
		</div>
		<Button
			href={resolve('/back-office/incidents/new')}
			class="min-h-11 w-full gap-2 rounded-xl font-semibold shadow-sm sm:w-auto"
		>
			<Plus class="h-4.5 w-4.5" />
			บันทึกเหตุการณ์ใหม่
		</Button>
	</header>

	<IncidentList {shelterCode} {status} onstatuschange={setStatus} />
</div>
