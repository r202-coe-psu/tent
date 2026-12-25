<script lang="ts">
	/**
	 * White band at the top of the volunteer profile (#1743), the same layout as the evacuee
	 * profile's header: back link, initial, name with status chips, contact line and the two main
	 * buttons. It stays on screen while a topic is open, on a phone too. The band and its back link
	 * render before the profile has loaded, so the link sees the navigation that opened the page.
	 */
	import BadgeCheck from '@lucide/svelte/icons/badge-check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import HandHeart from '@lucide/svelte/icons/hand-heart';
	import IdCard from '@lucide/svelte/icons/id-card';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Phone from '@lucide/svelte/icons/phone';
	import SearchCheck from '@lucide/svelte/icons/search-check';
	import type { Component } from 'svelte';
	import { resolve } from '$app/paths';
	import BackLink from '$lib/components/back-link.svelte';
	import { PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE } from '$lib/features/people';
	import { identityVerificationStatus } from '../domain/verification';
	import type { Volunteer } from '../domain/volunteer.schema';

	let {
		volunteer,
		shelterName,
		needsReview,
		onReview,
		onEdit,
		onActions
	}: {
		/** `null` until the profile is in (or when there is none): only the back link shows. */
		volunteer: Volunteer | null;
		shelterName: string;
		/** The identity or a controlled skill still waits for a reviewer. */
		needsReview: boolean;
		onReview: () => void;
		onEdit: () => void;
		onActions: () => void;
	} = $props();

	const fullName = $derived(
		volunteer ? `${volunteer.first_name} ${volunteer.last_name}`.trim() : ''
	);
	const identityStatus = $derived(volunteer ? identityVerificationStatus(volunteer) : 'pending');

	const BUTTON =
		'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] border px-4 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none max-[640px]:flex-1 max-[640px]:px-3';
</script>

<!-- Running text on phones, so a long shelter name wraps centred like the rest of the header. -->
{#snippet fact(Icon: Component<{ class?: string }>, label: string, value: string)}
	<span
		class="inline-flex min-w-0 items-baseline gap-1 max-[640px]:block max-[640px]:text-center max-[640px]:text-balance"
	>
		<Icon
			class="size-3.5 shrink-0 translate-y-0.5 text-[#64748B] max-[640px]:inline max-[640px]:-translate-y-px"
		/>
		<span class="shrink-0 text-[#64748B]">{label}</span>
		<span class="min-w-0 font-semibold break-words text-[#0F172A] tabular-nums">{value}</span>
	</span>
{/snippet}

<header class="min-w-0 border-b border-[#E2E8F0] bg-white">
	<div
		class="mx-auto flex w-full max-w-[1280px] flex-col gap-2 px-6 pt-3 pb-5 max-[640px]:px-4 max-[640px]:pt-1 max-[640px]:pb-4"
	>
		<BackLink
			href={`${resolve('/back-office/volunteers')}?tab=people`}
			label="กลับไปรายชื่ออาสาสมัคร"
			class="-ml-3 gap-1 text-sm font-medium text-[#475569] [&_svg]:size-4"
		/>
		{#if volunteer}
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div
					class="flex min-w-0 flex-[1_1_420px] items-center gap-4 max-[640px]:flex-col max-[640px]:gap-3"
				>
					<div
						class="grid size-16 shrink-0 place-items-center rounded-xl border border-[#BFD4F2] bg-[#E4F0FF] text-2xl font-bold text-[#124481]"
						aria-hidden="true"
					>
						{volunteer.first_name.trim().charAt(0) || '?'}
					</div>
					<div class="flex min-w-0 flex-col gap-1 max-[640px]:w-full max-[640px]:gap-2.5">
						<div
							class="flex flex-wrap items-center gap-2.5 max-[640px]:justify-center max-[640px]:gap-2"
						>
							<h1
								class="min-w-0 text-[26px] leading-[1.25] font-extrabold break-words text-[#0A2647] max-[640px]:w-full max-[640px]:text-center max-[640px]:text-[22px]"
							>
								{fullName}
							</h1>
							{#if volunteer.status === 'inactive'}
								<span class={[PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE.red]}>ปิดใช้งาน</span>
							{:else if volunteer.checked_in}
								<span class={[PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE.green]}>
									<span class="size-2 shrink-0 rounded-full bg-[#10B981]" aria-hidden="true"></span>
									กำลังปฏิบัติงาน
								</span>
							{/if}
							{#if identityStatus === 'verified'}
								<span class={[PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE.sky]}>
									<BadgeCheck class="size-3.5 shrink-0" />
									ยืนยันตัวตนแล้ว
								</span>
							{:else if identityStatus === 'rejected'}
								<span class={[PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE.red]}>
									ไม่ผ่านยืนยันตัวตน
								</span>
							{:else}
								<span class={[PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE.amber]}> รอยืนยันตัวตน </span>
							{/if}
							<span class={[PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE.slate]}>
								<HandHeart class="size-3.5 shrink-0" />
								{volunteer.personnel_type === 'staff' ? 'เจ้าหน้าที่ประจำ' : 'อาสาสมัคร'}
							</span>
						</div>
						<p class="flex flex-wrap gap-x-4 gap-y-1 text-sm max-[640px]:justify-center">
							{@render fact(IdCard, 'รหัสอาสา', volunteer.volunteer_code)}
							{@render fact(Phone, 'โทร', volunteer.phone || '—')}
							{@render fact(MapPin, 'ศูนย์', shelterName)}
						</p>
					</div>
				</div>

				<div class="flex flex-wrap gap-2 max-[640px]:w-full">
					{#if needsReview}
						<button
							type="button"
							aria-haspopup="dialog"
							onclick={onReview}
							class="{BUTTON} border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
						>
							<SearchCheck class="size-4" />
							ตรวจสอบและอนุมัติ
						</button>
					{:else}
						<button
							type="button"
							aria-haspopup="dialog"
							onclick={onEdit}
							class="{BUTTON} border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-slate-50"
						>
							<Pencil class="size-4" />
							แก้ไขข้อมูล
						</button>
					{/if}
					<button
						type="button"
						aria-haspopup="dialog"
						onclick={onActions}
						class="{BUTTON} border-[#0A2647] bg-[#0A2647] text-white hover:bg-[#0A2647]/90"
					>
						การดำเนินการ
						<ChevronDown class="size-4" />
					</button>
				</div>
			</div>
		{/if}
	</div>
</header>
