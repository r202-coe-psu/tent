<script lang="ts">
	import Cat from '@lucide/svelte/icons/cat';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import Dog from '@lucide/svelte/icons/dog';
	import Info from '@lucide/svelte/icons/info';
	import PawPrint from '@lucide/svelte/icons/paw-print';
	import type { Household } from '../../domain/people';
	import ProfileCard from '../profile-tabs/profile-card.svelte';
	import HouseholdAddButton from './household-add-button.svelte';
	import HouseholdEmpty from './household-empty.svelte';
	import { householdPetEntry } from './household-pets';
	import HouseholdPhoto from './household-photo.svelte';

	let {
		household,
		canEdit,
		onEdit
	}: { household: Household; canEdit: boolean; onEdit: () => void } = $props();

	/** Same colours as the registration form. */
	const KIND = {
		dog: { icon: Dog, badge: 'border-amber-200 bg-amber-50 text-amber-900' },
		cat: { icon: Cat, badge: 'border-sky-200 bg-sky-50 text-sky-900' },
		other: { icon: PawPrint, badge: 'border-emerald-200 bg-emerald-50 text-emerald-900' }
	} as const;

	const pets = $derived((household.pets ?? []).map(householdPetEntry));
	const TITLE = 'm-0 text-lg leading-snug font-bold break-words text-[#0F172A]';
</script>

{#if pets.length > 0}
	<div class="grid min-w-0 grid-cols-1 items-start gap-4 @min-[800px]:grid-cols-2">
		<!-- Pets have no id and may repeat; the list is never reordered in place. -->
		{#each pets as pet, i (i)}
			{@const { icon: Icon, badge } = KIND[pet.kind]}
			<section
				class="flex min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_1px_rgba(15,23,42,0.04)] max-[640px]:p-4"
			>
				<div class="flex min-w-0 items-start gap-4">
					<HouseholdPhoto imageUrl={pet.imageUrl} alt="รูปสัตว์เลี้ยง {pet.name || pet.species}" />
					<div class="flex min-w-0 flex-1 flex-col items-start gap-2">
						{#if pet.count > 1}
							<h3 class="{TITLE} tabular-nums">{pet.species} {pet.count} ตัว</h3>
							{#if pet.name}
								<p class="m-0 text-[15px] break-words text-[#334155]">
									ชื่อที่บันทึกไว้: <strong>{pet.name}</strong>
								</p>
							{/if}
						{:else}
							{#if pet.name}
								<h3 class={TITLE}>{pet.name}</h3>
							{:else}
								<h3 class="m-0 text-lg font-medium text-[#64748B]">ไม่ได้บันทึกชื่อ</h3>
							{/if}
							<span
								class={[
									'inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm font-semibold',
									badge
								]}
							>
								<Icon class="size-4 shrink-0" aria-hidden="true" />
								<span class="min-w-0 break-words">{pet.species}</span>
							</span>
						{/if}
						<p
							class={[
								'm-0 flex items-center gap-1.5 text-base font-medium',
								pet.hasCage
									? 'text-emerald-700'
									: pet.hasCage === false
										? 'text-[#475569]'
										: 'text-[#64748B]'
							]}
						>
							{#if pet.hasCage}
								<CircleCheck class="size-[18px] shrink-0" aria-hidden="true" />
								มีกรง / สายจูง
							{:else if pet.hasCage === false}
								<CircleX class="size-[18px] shrink-0" aria-hidden="true" />
								ไม่มีกรง / สายจูง
							{:else}
								<Info class="size-[18px] shrink-0" aria-hidden="true" />
								กรง / สายจูง: ไม่ระบุ
							{/if}
						</p>
					</div>
				</div>
				<div class="border-t border-[#E2E8F0] pt-3">
					<p class="m-0 text-sm font-medium text-[#64748B]">รายละเอียด</p>
					<p class="m-0 mt-0.5 text-base break-words whitespace-pre-line text-[#0F172A]">
						{pet.details || 'ไม่ระบุ'}
					</p>
				</div>
				{#if pet.count > 1}
					<p
						class="m-0 flex items-start gap-2 rounded-[10px] border border-slate-300 bg-slate-100 px-3 py-2.5 text-[15px] text-[#334155]"
					>
						<Info class="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
						<span>
							บันทึกรวมเป็นรายการเดียว {pet.count} ตัว รูป ชื่อ และรายละเอียดจึงไม่ได้แยกเป็นรายตัว
						</span>
					</p>
				{/if}
			</section>
		{/each}
	</div>
{:else}
	<ProfileCard title="สัตว์เลี้ยง" icon={PawPrint} tone="rose">
		<HouseholdEmpty
			icon={PawPrint}
			title={canEdit ? 'ยังไม่มีสัตว์เลี้ยง' : 'ไม่มีสัตว์เลี้ยง'}
			hint={canEdit
				? 'บันทึกสัตว์เลี้ยงที่ครอบครัวนำมาด้วย พร้อมรูปและรายละเอียด'
				: 'ไม่มีข้อมูลสัตว์เลี้ยงของครอบครัวนี้'}
			action={canEdit ? add : undefined}
		/>
	</ProfileCard>
{/if}

{#snippet add()}
	<HouseholdAddButton label="เพิ่มสัตว์เลี้ยง" onclick={onEdit} />
{/snippet}
