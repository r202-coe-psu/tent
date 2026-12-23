<script lang="ts">
	import Pencil from '@lucide/svelte/icons/pencil';
	import Phone from '@lucide/svelte/icons/phone';
	import UserMinus from '@lucide/svelte/icons/user-minus';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Users from '@lucide/svelte/icons/users';
	import {
		evacueeAgeYears,
		formatPersonName,
		maskNationalId,
		type Evacuee,
		type HouseholdStatus,
		type ZoneLabelSource
	} from '../../domain/people';
	import ProfileCard from '../profile-tabs/profile-card.svelte';
	import HouseholdChip from './household-chip.svelte';
	import HouseholdEmpty from './household-empty.svelte';
	import HouseholdField from './household-field.svelte';
	import {
		NAME_LINK,
		PRIMARY_BUTTON,
		REMOVE_ICON_BUTTON,
		SECONDARY_BUTTON,
		memberZoneText,
		personText,
		stayChip
	} from './household-profile-display';

	let {
		status,
		head,
		members,
		zones,
		readonly,
		canChangeHead,
		memberHref,
		onChangeHead,
		onManageMembers,
		onRemove
	}: {
		status: HouseholdStatus;
		head: Evacuee | null;
		/** Everyone in the family, main contact first. */
		members: Evacuee[];
		zones: ZoneLabelSource[];
		readonly: boolean;
		canChangeHead: boolean;
		memberHref: (evacueeId: string) => string;
		onChangeHead: () => void;
		onManageMembers: () => void;
		onRemove: (member: Evacuee) => void;
	} = $props();

	const headAge = $derived(head ? evacueeAgeYears(head) : null);
	const noContact = $derived(
		status === 'merged'
			? { title: 'ไม่มีผู้ติดต่อหลัก', hint: 'ดูผู้ติดต่อหลักได้ที่ครอบครัวปลายทาง' }
			: status === 'cancelled'
				? { title: 'ไม่มีผู้ติดต่อหลัก', hint: 'ครอบครัวนี้ถูกยกเลิกแล้ว' }
				: members.length === 0
					? {
							title: 'ยังไม่มีผู้ติดต่อหลัก',
							hint: 'เพิ่มสมาชิกก่อน แล้วจึงกำหนดผู้ติดต่อหลักจากรายชื่อ'
						}
					: {
							title: 'ยังไม่มีผู้ติดต่อหลัก',
							hint: 'กำหนดสมาชิกหนึ่งคนให้ศูนย์ติดต่อได้เมื่อมีเรื่องของครอบครัวนี้'
						}
	);
	const noMembers = $derived(
		status === 'merged'
			? { title: 'ไม่มีสมาชิกเหลืออยู่', hint: 'สมาชิกถูกย้ายไปครอบครัวปลายทางแล้ว' }
			: status === 'cancelled'
				? { title: 'ไม่มีสมาชิกเหลืออยู่', hint: 'ครอบครัวนี้ถูกยกเลิกแล้ว' }
				: {
						title: 'ยังไม่มีสมาชิก',
						hint: 'ค้นหาผู้พักพิงที่ลงทะเบียนแล้ว เพื่อเพิ่มเข้าครอบครัวนี้'
					}
	);
</script>

<div
	class="grid min-w-0 grid-cols-1 items-start gap-4 @min-[880px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
>
	<ProfileCard title="ผู้ติดต่อหลัก" icon={Phone} tone="teal" action={changeHead}>
		{#if head}
			<div class="flex items-start gap-3.5 rounded-[10px] border border-[#99F6E4] bg-[#F0FDFA] p-4">
				<span
					aria-hidden="true"
					class="flex size-[52px] shrink-0 items-center justify-center rounded-xl border border-[#BFD4F2] bg-[#E4F0FF] text-[22px] font-bold text-[#124481]"
				>
					{formatPersonName(head)[0]}
				</span>
				<div class="flex min-w-0 flex-col items-start gap-1.5">
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by memberHref -->
					<a href={memberHref(head._id)} class="{NAME_LINK} text-lg">{formatPersonName(head)}</a>
					<HouseholdChip {...stayChip(head.current_stay.status)} dot />
				</div>
			</div>
			<dl class="m-0 grid grid-cols-2 gap-x-6 gap-y-4">
				<HouseholdField label="อายุ" value={headAge === null ? null : `${headAge} ปี`} />
				<HouseholdField label="เบอร์โทร" value={head.phone} />
				<HouseholdField label="เลขบัตรประชาชน" value={maskNationalId(head.person_id?.number)} />
				<HouseholdField label="โซนที่พัก" value={memberZoneText(head, zones)} />
			</dl>
		{:else}
			<HouseholdEmpty {...noContact} />
		{/if}
	</ProfileCard>

	<ProfileCard
		title="รายชื่อสมาชิก"
		subtitle="{members.length} คน"
		icon={Users}
		tone="teal"
		action={manageMembers}
	>
		{#if members.length === 0}
			<HouseholdEmpty {...noMembers} action={readonly ? undefined : addMember} />
		{:else}
			<ul class="m-0 flex list-none flex-col gap-2 p-0">
				{#each members as member (member._id)}
					{@const isHead = member._id === head?._id}
					<li
						class={[
							'grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-[10px] border py-2.5 pr-2 pl-3.5 min-[641px]:grid-cols-[minmax(0,1fr)_auto_auto]',
							isHead ? 'border-[#99F6E4] bg-[#F0FDFA]' : 'border-[#E2E8F0] bg-[#F8FAFC]'
						]}
					>
						<div class="flex min-w-0 flex-col items-start">
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by memberHref -->
							<a href={memberHref(member._id)} class="{NAME_LINK} text-base">
								{formatPersonName(member)}
							</a>
							<span class="text-sm text-[#64748B] tabular-nums">
								{personText(member)} · {memberZoneText(member, zones)}
							</span>
						</div>
						<div
							class="flex flex-wrap gap-1.5 max-[641px]:order-last max-[641px]:col-span-2 min-[641px]:justify-end"
						>
							<HouseholdChip
								label={isHead ? 'ผู้ติดต่อหลัก' : 'สมาชิก'}
								tone={isHead ? 'teal' : 'slate'}
							/>
							<HouseholdChip {...stayChip(member.current_stay.status)} dot />
						</div>
						{#if !readonly && !isHead}
							{@const label = `นำสมาชิกออกจากครอบครัว ${formatPersonName(member)}`}
							<button
								type="button"
								aria-label={label}
								title="นำสมาชิกออกจากครอบครัว"
								aria-haspopup="dialog"
								class={REMOVE_ICON_BUTTON}
								onclick={() => onRemove(member)}
							>
								<UserMinus class="size-[18px]" />
							</button>
						{:else if !readonly}
							<span class="size-[46px] max-[641px]:hidden"></span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</ProfileCard>
</div>

{#snippet changeHead()}
	{#if canChangeHead}
		<button type="button" aria-haspopup="dialog" class={SECONDARY_BUTTON} onclick={onChangeHead}>
			<Pencil class="size-4" />
			{head ? 'เปลี่ยน' : 'เลือกผู้ติดต่อหลัก'}
		</button>
	{/if}
{/snippet}

{#snippet manageMembers()}
	{#if !readonly && members.length > 0}
		<button type="button" aria-haspopup="dialog" class={SECONDARY_BUTTON} onclick={onManageMembers}>
			<Pencil class="size-4" />
			จัดการสมาชิก
		</button>
	{/if}
{/snippet}

{#snippet addMember()}
	<button type="button" aria-haspopup="dialog" class={PRIMARY_BUTTON} onclick={onManageMembers}>
		<UserPlus class="size-4" />
		เพิ่มสมาชิก
	</button>
{/snippet}
