<script lang="ts">
	import { resolve } from '$app/paths';
	import PowerOff from '@lucide/svelte/icons/power-off';
	import { Button } from '$lib/components/ui/button';
</script>

<svelte:head>
	<title>ไม่เปิดใช้ที่เครื่องนี้ — SmartShelter</title>
</svelte:head>

<div class="flex flex-1 items-center justify-center bg-[#F8FAFC] p-6 sm:p-12">
	<section
		class="flex max-w-md flex-col items-center rounded-2xl border border-slate-200/80 bg-white p-6 text-center shadow-2xs sm:p-8"
	>
		<div
			class="mb-4 flex size-14 items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-500"
		>
			<PowerOff class="size-7" aria-hidden="true" />
		</div>
		<h1 class="text-xl font-bold text-slate-900 sm:text-2xl">ไม่เปิดใช้ที่เครื่องนี้</h1>
		<p class="mt-2 text-base text-slate-700">
			ระบบที่คุณใช้อยู่ไม่ได้เปิดหน้านี้ หากจำเป็นต้องใช้ กรุณาติดต่อผู้ดูแลระบบ
		</p>
		<Button href={resolve('/portal')} class="mt-6 min-h-11 w-full px-6 font-semibold sm:w-auto">
			กลับหน้าเมนูหลัก
		</Button>
	</section>
</div>
