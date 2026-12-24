<script lang="ts">
	import House from '@lucide/svelte/icons/house';
	import HouseHeart from '@lucide/svelte/icons/house-heart';
	import Pencil from '@lucide/svelte/icons/pencil';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import {
		evacueeAgeYears,
		formatPersonName,
		genderLabel,
		zoneLabel,
		type Evacuee,
		type Household
	} from '../../domain/people';
	import { RELATIONS_I18N } from './relations/relations.i18n';
	import { PROFILE_CHIP_CLASS, PROFILE_CHIP_TONE } from './tabs/evacuee-profile-tab-style';

	let {
		evacuee,
		household,
		members,
		zones,
		readonly,
		memberHref,
		onOpenEdit
	}: {
		evacuee: Evacuee;
		household: Household | null;
		/** Every member of the household (head included), already sorted; undefined = the read failed. */
		members: Evacuee[] | undefined;
		zones: { code: string; name?: string }[] | undefined;
		readonly: boolean;
		/** Profile URL of one member (route-specific). */
		memberHref: (evacueeId: string) => string;
		onOpenEdit: () => void;
	} = $props();

	const t = $derived(getTranslation(RELATIONS_I18N, langState.current).householdHead);

	const headId = $derived(household?.head_evacuee_id ?? null);
	const isHead = $derived(!!household && headId === evacuee._id);
	const role = $derived(isHead ? t.roleHead : t.roleMember);
	const head = $derived(headId ? (members?.find((m) => m._id === headId) ?? null) : null);
	// The head has their own row above the list, so the list holds everyone else.
	const others = $derived(members?.filter((m) => m._id !== headId) ?? []);

	function meta(person: Evacuee): string {
		const age = evacueeAgeYears(person);
		const zone = person.current_stay.zone ? t.zone(zoneLabel(person.current_stay.zone, zones)) : '';
		// Design: "หญิง 34 ปี · โซน B-12" (gender and age share a segment).
		const who = [genderLabel(person.gender, langState.current), age != null ? t.age(age) : '']
			.filter(Boolean)
			.join(' ');
		return [who, zone].filter(Boolean).join(' · ');
	}

	const linkClass =
		'font-semibold text-[#124481] no-underline hover:text-[#0B2647] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]';
</script>

{#if household}
	<!-- Design household block: .card, head row on teal tint, members as .lrow rows with role chips -->
	<section
		class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)] max-[640px]:gap-3 max-[640px]:p-4"
	>
		<div class="flex items-center justify-between gap-3">
			<div class="flex min-w-0 items-center gap-2.5">
				<span
					class="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#CCFBF1] text-[#0F766E]"
				>
					<House class="size-[18px]" aria-hidden="true" />
				</span>
				<div class="min-w-0">
					<h3 class="m-0 text-[17px] font-bold break-words text-[#0F172A]">
						{t.title(household.label)}
					</h3>
					<span class="text-[13px] text-[#64748B]">
						{members ? t.subtitle(members.length, role) : t.subtitleFailed(role)}
					</span>
				</div>
			</div>
			{#if !readonly}
				<button
					type="button"
					aria-label={t.manageAria}
					title={t.manageAria}
					aria-haspopup="dialog"
					onclick={onOpenEdit}
					class="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-[#475569] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]"
				>
					<Pencil class="size-[18px]" />
				</button>
			{/if}
		</div>

		<div
			class="flex items-center gap-3 rounded-[10px] border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-3"
		>
			<span
				aria-hidden="true"
				class="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-[#CCFBF1] text-[#0F766E]"
			>
				<HouseHeart class="size-5" />
			</span>
			<div class="min-w-0">
				<span class="block text-[13px] font-medium text-[#134E4A]">{t.headLabel}</span>
				{#if isHead}
					<span class="block text-[17px] font-bold break-words text-[#0F172A]">
						{formatPersonName(evacuee)}
					</span>
					<span class="block text-[13px] text-[#64748B]">{t.thisPerson}</span>
				{:else if head}
					<a href={memberHref(head._id)} class="{linkClass} text-[17px] break-words">
						{formatPersonName(head)}
					</a>
					<span class="block text-[13px] text-[#64748B] tabular-nums">{meta(head)}</span>
				{:else if headId && !members}
					<span class="block text-[13px] text-[#64748B]">—</span>
				{:else}
					<span class="block text-[13px] text-[#64748B] italic">{t.noHead}</span>
				{/if}
			</div>
		</div>

		{#if !members}
			<p role="alert" class="m-0 text-sm text-[#B91C1C]">{t.membersFailed}</p>
		{/if}

		<ul class="m-0 flex list-none flex-col gap-2 p-0">
			{#each others as member (member._id)}
				{@const isSelf = member._id === evacuee._id}
				<li
					class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-[10px] border px-3 py-2.5 {isSelf
						? 'border-[#99F6E4] bg-white'
						: 'border-[#E2E8F0] bg-[#F8FAFC]'}"
				>
					<span class="flex min-w-0 flex-col">
						{#if isSelf}
							<span class="text-[15px] font-bold break-words text-[#0F172A]">
								{formatPersonName(member)}
							</span>
						{:else}
							<a href={memberHref(member._id)} class="{linkClass} text-[15px] break-words">
								{formatPersonName(member)}
							</a>
						{/if}
						<span class="text-[13px] text-[#64748B] tabular-nums">{meta(member)}</span>
					</span>
					<span
						class={[PROFILE_CHIP_CLASS, isSelf ? PROFILE_CHIP_TONE.sky : PROFILE_CHIP_TONE.slate]}
					>
						{isSelf ? t.thisPersonChip : t.memberChip}
					</span>
				</li>
			{/each}
		</ul>
	</section>
{/if}
