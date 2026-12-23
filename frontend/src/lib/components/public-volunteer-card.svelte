<script lang="ts">
	import MapPin from '@lucide/svelte/icons/map-pin';
	import { resolve } from '$app/paths';
	import { langState } from '$lib/states/i18n.svelte';

	export type PublicVolunteerCardData = {
		/** When set, the apply button opens the job board filtered to this shelter (#709). */
		shelterCode?: string;
		name: string;
		status: string;
		location: string;
		missions: string[];
		volunteerPercent: number;
		deficitText: string;
	};

	let {
		item,
		class: customClass = ''
	}: {
		item: PublicVolunteerCardData;
		class?: string;
	} = $props();

	const isEn = $derived(langState.current === 'en');
	/** `?shelter=` filters the job board to this card's shelter (#709). */
	const shelterQuery = $derived(
		item.shelterCode ? `?shelter=${encodeURIComponent(item.shelterCode)}` : ''
	);
	const displayStatus = $derived(
		isEn
			? item.status === 'วิกฤต' || item.status === 'วิกฤติ'
				? 'Critical'
				: item.status
			: item.status
	);
</script>

<div
	class="flex flex-col justify-between rounded-[22px] border-2 border-domain-volunteer-border bg-white p-4 shadow-2xs transition-all hover:border-domain-volunteer sm:rounded-[28px] sm:p-7 {customClass ||
		'w-[86%] max-w-[340px] min-w-[270px] shrink-0 snap-start sm:w-[420px] sm:max-w-none sm:min-w-0 md:w-[460px] lg:w-[480px]'}"
>
	<div class="space-y-2.5 sm:space-y-5">
		<!-- Header: Name & Urgency Status -->
		<div class="flex items-start justify-between gap-2.5 sm:gap-3.5">
			<h3 class="line-clamp-2 text-base leading-snug font-bold text-slate-900 sm:text-xl">
				{item.name}
			</h3>
			<span
				class="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-[#FFF1F2] px-2.5 py-0.5 text-xs font-semibold text-[#E11D48] sm:gap-1.5 sm:px-3.5 sm:py-1"
			>
				<span class="h-1.5 w-1.5 rounded-full bg-[#E11D48]"></span>
				{displayStatus}
			</span>
		</div>

		<!-- Location -->
		<div class="flex items-center gap-1.5 text-xs text-slate-500 sm:gap-2 sm:text-sm">
			<MapPin class="h-3.5 w-3.5 shrink-0 text-slate-400 sm:h-4 sm:w-4" />
			<span class="truncate">{item.location}</span>
		</div>

		<!-- Missions Needed Tags -->
		<div class="space-y-1.5 pt-0.5 sm:space-y-3 sm:pt-1">
			<div class="text-xs font-semibold text-slate-700 sm:text-sm">
				{isEn ? 'Urgent volunteer roles needed:' : 'งานอาสาสมัครที่เปิดรับ:'}
			</div>
			<div class="flex flex-wrap gap-1.5 sm:gap-2">
				{#each item.missions as mission, idx (idx)}
					<span
						class="{idx >= 3
							? 'hidden sm:inline-flex'
							: 'inline-flex'} rounded-lg border border-domain-volunteer-border bg-domain-volunteer-subtle px-2.5 py-1 text-xs font-medium text-domain-volunteer-text sm:rounded-xl sm:px-3.5 sm:py-1.5 sm:text-sm"
					>
						{mission}
					</span>
				{/each}
				{#if item.missions.length > 3}
					<span
						class="inline-flex items-center rounded-lg border border-dashed border-domain-volunteer-border bg-domain-volunteer-subtle px-2 py-0.5 text-xs font-semibold text-domain-volunteer-text sm:hidden"
					>
						+{item.missions.length - 3}
						{isEn ? 'more' : 'งานอาสาสมัคร'}
					</span>
				{/if}
			</div>
		</div>
	</div>

	<!-- Progress and Volunteer CTA -->
	<div class="mt-3.5 space-y-3 pt-1 sm:mt-6 sm:space-y-5 sm:pt-2">
		<div class="space-y-1.5 sm:space-y-2.5">
			<div class="flex items-center justify-between text-xs sm:text-sm">
				<span class="text-xs font-bold text-slate-900 sm:text-base">
					{isEn ? `Enrolled ${item.volunteerPercent}%` : `มีอาสาแล้ว ${item.volunteerPercent}%`}
				</span>
				<span class="text-xs font-normal text-slate-500 sm:text-sm">
					({item.deficitText})
				</span>
			</div>
			<div class="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9] sm:h-4">
				<div
					class="h-full rounded-full bg-domain-volunteer transition-all duration-500"
					style="width: {item.volunteerPercent}%"
				></div>
			</div>
		</div>

		<a
			href={`${resolve('/volunteers/jobs')}${shelterQuery}`}
			class="flex w-full cursor-pointer items-center justify-center rounded-xl bg-domain-volunteer-strong py-2.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-domain-volunteer-text sm:rounded-2xl sm:py-4 sm:text-base"
		>
			{isEn ? 'Volunteer' : 'สมัครเป็นอาสาสมัคร'}
		</a>
	</div>
</div>
