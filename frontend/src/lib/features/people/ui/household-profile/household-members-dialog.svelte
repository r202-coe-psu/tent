<script lang="ts">
	import UserMinus from '@lucide/svelte/icons/user-minus';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { isInShelterStayStatus } from '$lib/features/shared';
	import {
		checkEvacueeHouseholdConflict,
		formatPersonName,
		householdClosesWithout,
		isHouseholdReadOnly,
		type Evacuee,
		type Household
	} from '../../domain/people';
	import HouseholdChip from './household-chip.svelte';
	import HouseholdDialog from './household-dialog.svelte';
	import {
		EMPTY_HINT,
		PRIMARY_BUTTON,
		REMOVE_ICON_BUTTON,
		personText,
		stayChip
	} from './household-profile-display';

	/** Rows shown for one search; more than this and the words are too broad to pick from. */
	const MAX_RESULTS = 20;

	let {
		household,
		members,
		people,
		households,
		busy,
		error,
		notice,
		onClose,
		onAdd,
		onRemove
	}: {
		household: Household;
		members: Evacuee[];
		people: Evacuee[];
		households: Household[];
		busy: boolean;
		error: string;
		/** Outcome of the last add or remove. */
		notice: string;
		onClose: () => void;
		onAdd: (person: Evacuee) => void;
		onRemove: (member: Evacuee) => void;
	} = $props();

	let search = $state('');
	const query = $derived(search.trim().toLowerCase());

	const found = $derived.by(() => {
		if (!query) return [];
		return people.filter((person) => {
			if (person.household_id === household._id) return false;
			const words = [
				formatPersonName(person),
				person.nickname,
				person.phone,
				person.person_id?.number
			];
			return (
				words.some((word) => word?.toLowerCase().includes(query)) &&
				!checkEvacueeHouseholdConflict(person, household._id, households, people).conflicted
			);
		});
	});

	/** Where a person is now, and whether taking them away closes that family (CR-112 A1). */
	function currentFamilyText(person: Evacuee): string {
		const current = households.find((h) => h._id === person.household_id);
		if (!current || isHouseholdReadOnly(current.status)) return '';
		const currentMembers = people.filter((p) => p.household_id === current._id);
		return householdClosesWithout(currentMembers, person._id)
			? `อยู่ใน${current.label} ถ้าเพิ่ม ${current.label} จะถูกปิด`
			: `อยู่ใน${current.label}`;
	}

	const row =
		'flex min-h-12 items-center justify-between gap-2.5 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] py-2 pr-2.5 pl-3.5';
</script>

{#snippet who(person: Evacuee, note = '')}
	<span class="flex min-w-0 flex-col">
		<span class="font-semibold break-words text-[#0F172A]">{formatPersonName(person)}</span>
		<span class="text-sm text-[#64748B] tabular-nums">{personText(person)}</span>
		{#if note}<span class="text-sm break-words text-[#475569]">{note}</span>{/if}
	</span>
{/snippet}

<HouseholdDialog
	title="จัดการสมาชิก"
	titleId="household-members-title"
	widthClass="max-w-[780px]"
	{busy}
	{error}
	{onClose}
>
	{#if notice}
		<p
			role="status"
			class="m-0 rounded-[10px] border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[15px] text-emerald-900"
		>
			{notice}
		</p>
	{/if}
	<div class="grid grid-cols-1 items-start gap-5 min-[641px]:grid-cols-2">
		<div class="flex min-w-0 flex-col gap-2.5">
			<h3 class="m-0 text-base font-bold text-[#0F172A]">สมาชิกตอนนี้ {members.length} คน</h3>
			{#if members.length === 0}
				<p class={EMPTY_HINT}>ยังไม่มีสมาชิก</p>
			{/if}
			<ul class="m-0 flex list-none flex-col gap-2 p-0">
				{#each members as member (member._id)}
					<li class={row}>
						{@render who(member)}
						{#if member._id === household.head_evacuee_id}
							<HouseholdChip label="ผู้ติดต่อหลัก" tone="teal" />
						{:else}
							<button
								type="button"
								aria-label="นำ {formatPersonName(member)} ออกจากครอบครัว"
								title="นำสมาชิกออกจากครอบครัว"
								class={REMOVE_ICON_BUTTON}
								disabled={busy}
								onclick={() => onRemove(member)}
							>
								<UserMinus class="size-[18px]" />
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
		<div class="flex min-w-0 flex-col gap-2.5">
			{#if household.status === 'checked_out'}
				<p class={EMPTY_HINT}>ครอบครัวนี้ออกจากศูนย์แล้ว จึงเพิ่มสมาชิกไม่ได้</p>
			{:else}
				{@render addPeople()}
			{/if}
		</div>
	</div>
	{#snippet footer()}
		<button type="button" class={PRIMARY_BUTTON} disabled={busy} onclick={onClose}>เสร็จสิ้น</button
		>
	{/snippet}
</HouseholdDialog>

{#snippet addPeople()}
	<div class="flex flex-col gap-1.5">
		<Label for="household-member-search" class="text-[15px] font-semibold text-[#0F172A]">
			ค้นหาผู้พักพิงเพื่อเพิ่ม
		</Label>
		<Input
			id="household-member-search"
			bind:value={search}
			autocomplete="off"
			placeholder="ชื่อ เบอร์โทร หรือเลขบัตร"
			class="h-12 rounded-[10px] text-base"
		/>
	</div>
	{#if !query}
		<p class={EMPTY_HINT}>พิมพ์ชื่อ เบอร์โทร หรือเลขบัตร</p>
	{:else if found.length === 0}
		<p class={EMPTY_HINT}>ไม่พบผู้พักพิงที่ตรงกับคำค้น</p>
	{:else}
		<ul class="m-0 flex list-none flex-col gap-2 p-0">
			{#each found.slice(0, MAX_RESULTS) as person (person._id)}
				<li class={row}>
					{@render who(person, currentFamilyText(person))}
					{#if household.status === 'checked_in' && !isInShelterStayStatus(person.current_stay.status)}
						<!-- A family already staying only takes in people who have checked in. -->
						<HouseholdChip {...stayChip(person.current_stay.status)} />
					{:else}
						<button
							type="button"
							aria-label="เพิ่ม {formatPersonName(person)}"
							class={PRIMARY_BUTTON}
							disabled={busy}
							onclick={() => onAdd(person)}
						>
							เพิ่ม
						</button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if found.length > MAX_RESULTS}
			<p class="m-0 text-sm text-[#64748B]">
				แสดง {MAX_RESULTS} จาก {found.length} คน พิมพ์เพิ่มเพื่อค้นให้แคบลง
			</p>
		{/if}
	{/if}
{/snippet}
