<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { toast } from 'svelte-sonner';
	import Info from '@lucide/svelte/icons/info';
	import Pencil from '@lucide/svelte/icons/pencil';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { canAccessManagerPages, canCancelHold } from '$lib/auth/roles';
	import { getShelterCode, resolveContextShelterCode } from '$lib/db/shelter';
	import { isInShelterStayStatus } from '$lib/features/shared';
	import { useShelter } from '$lib/features/shelters';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { formatThaiDateTime } from '$lib/utils/date';
	import {
		useCancelPreRegistration,
		useChangeHouseholdZone,
		useEvacuees,
		useHousehold,
		useHouseholds,
		useScreenings,
		useMergeHouseholds,
		usePatchEvacuee,
		usePatchHousehold
	} from '../../application/queries';
	import type { HouseholdPatch } from '../../data/people.repository';
	import {
		deriveHouseholdStatus,
		householdClosesWithout,
		isBookedHouseholdStatus,
		isBookedStayStatus,
		formatPersonName,
		isHouseholdReadOnly,
		movementConflictMessage,
		planHouseholdZoneMove,
		totalPetCount,
		type Evacuee,
		type Household
	} from '../../domain/people';
	import { suggestHouseholdsByResidence } from '../../domain/registration-shell';
	import EvacueeAddressModal from '../evacuee-profile/evacuee-address-modal.svelte';
	import { canAccessInShelter, profileShelterCode } from '../evacuee-profile/evacuee-profile-scope';
	import ProfileTabNav from '../profile-tabs/profile-tab-nav.svelte';
	import ProfileTabPanel from '../profile-tabs/profile-tab-panel.svelte';
	import {
		TAB_QUERY_PARAM,
		serializeTabParam,
		type TabMenuMeta
	} from '../profile-tabs/profile-tabs';
	import HouseholdActionsDialog from './household-actions-dialog.svelte';
	import HouseholdAddressTab from './household-address-tab.svelte';
	import HouseholdAssetsDialog from './household-assets-dialog.svelte';
	import HouseholdAssetsTab from './household-assets-tab.svelte';
	import HouseholdConfirmDialog from './household-confirm-dialog.svelte';
	import HouseholdContactDialog from './household-contact-dialog.svelte';
	import HouseholdHistoryTab from './household-history-tab.svelte';
	import HouseholdMembersDialog from './household-members-dialog.svelte';
	import HouseholdMembersTab from './household-members-tab.svelte';
	import HouseholdMergeDialog from './household-merge-dialog.svelte';
	import {
		SECONDARY_BUTTON,
		auditValueNamer,
		hasBelongings,
		householdZonesText,
		skipReasonText,
		zoneText
	} from './household-profile-display';
	import HouseholdPetsDialog from './household-pets-dialog.svelte';
	import HouseholdPetsTab from './household-pets-tab.svelte';
	import HouseholdProfileHeader from './household-profile-header.svelte';
	import {
		HOUSEHOLD_NAME_ID,
		HOUSEHOLD_TABS,
		isHouseholdTab,
		parseHouseholdTab,
		type HouseholdTabId
	} from './household-profile-tabs';
	import HouseholdVehiclesDialog from './household-vehicles-dialog.svelte';
	import HouseholdVehiclesTab from './household-vehicles-tab.svelte';
	import HouseholdZoneDialog from './household-zone-dialog.svelte';

	type BelongingsTab = 'assets' | 'vehicles' | 'pets';

	let { householdId, backLink }: { householdId: string; backLink?: Snippet } = $props();

	/** The one window that is open. */
	type Popup =
		| {
				kind:
					| 'actions'
					| 'contact'
					| 'members'
					| 'zone'
					| 'merge'
					| 'cancel'
					| 'address'
					| BelongingsTab;
		  }
		| { kind: 'remove'; member: Evacuee; fromMembers: boolean }
		| { kind: 'merge-confirm'; source: Household };

	const peopleQuery = useEvacuees();
	const householdQuery = useHousehold(() => householdId);
	const householdsQuery = useHouseholds();
	const patchHousehold = usePatchHousehold();
	const patchEvacuee = usePatchEvacuee();
	const changeZone = useChangeHouseholdZone();
	const mergeHouseholds = useMergeHouseholds();
	const cancelRegistration = useCancelPreRegistration();

	const people = $derived(peopleQuery.data ?? []);
	const households = $derived(householdsQuery.data ?? []);
	const household = $derived(householdQuery.data ?? null);
	const isLoading = $derived(peopleQuery.isLoading || householdQuery.isLoading);
	const loadFailed = $derived(
		(peopleQuery.isError && !peopleQuery.data) || (householdQuery.isError && !householdQuery.data)
	);

	const shelterQuery = useShelter(
		() => household?.shelter_code ?? shelterStore.selectedShelterCode ?? getShelterCode()
	);
	const zones = $derived(shelterQuery.data?.zones ?? []);

	const members = $derived(
		people
			.filter((p) => p.household_id === householdId)
			.sort(
				(a, b) =>
					Number(b._id === household?.head_evacuee_id) -
					Number(a._id === household?.head_evacuee_id)
			)
	);
	const head = $derived(members.find((m) => m._id === household?.head_evacuee_id) ?? null);
	const readonly = $derived(!household || isHouseholdReadOnly(household.status));
	/** Why an open family still cannot be saved; empty when it can. */
	const editBlockedReason = $derived.by(() => {
		if (readonly) return '';
		// A family's status follows its members, so saving one with nobody left would close it.
		if (members.length === 0) return 'เพิ่มสมาชิกอย่างน้อย 1 คนก่อน จึงแก้ไขข้อมูลส่วนนี้ได้';
		if (members.every((m) => m.current_stay.status === 'cancelled'))
			return 'สมาชิกทุกคนถูกยกเลิกแล้ว จึงแก้ไขข้อมูลส่วนนี้ไม่ได้';
		// Saving a family that has left requires the destination (R-29-8), which is not set here.
		if (household?.status === 'checked_out' && !household.checkout_destination)
			return 'ครอบครัวนี้ออกจากศูนย์แล้วโดยยังไม่ได้ระบุปลายทาง จึงแก้ไขข้อมูลไม่ได้';
		return '';
	});
	const canEditDetails = $derived(!readonly && !editBlockedReason);
	const zonesText = $derived(householdZonesText(members, zones));
	const canMoveZone = $derived(planHouseholdZoneMove(members).movers.length > 0);
	const mergedInto = $derived(
		households.find((h) => h._id === household?.merged_to_household_id) ?? null
	);

	const roles = $derived(authStore.user?.roles ?? []);
	const shelterCode = $derived(
		profileShelterCode(household?.shelter_code, resolveContextShelterCode())
	);
	const canSeeChanges = $derived(canAccessInShelter(roles, shelterCode, canAccessManagerPages));
	/** Cancelling a pre-registration leaves everyone past that stage as they are. */
	const cancelCount = $derived(
		members.filter((m) => isBookedStayStatus(m.current_stay.status)).length
	);
	/** Also true when an earlier cancellation stopped halfway: members done, family still open. */
	const cancelClosesFamily = $derived(
		deriveHouseholdStatus(
			members.map(({ current_stay: { status } }) =>
				isBookedStayStatus(status) ? 'cancelled' : status
			)
		) === 'cancelled'
	);
	const canCancel = $derived(
		!!household &&
			isBookedHouseholdStatus(household.status) &&
			(cancelCount > 0 || cancelClosesFamily) &&
			canAccessInShelter(roles, shelterCode, canCancelHold)
	);

	const duplicates = $derived(
		household && !readonly
			? suggestHouseholdsByResidence(
					household,
					households.filter(
						(h) =>
							h._id !== householdId && !isHouseholdReadOnly(h.status) && h.status !== 'checked_out'
					)
				).slice(0, 3)
			: []
	);

	const memberCounts = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const { household_id } of people) {
			if (household_id) counts[household_id] = (counts[household_id] ?? 0) + 1;
		}
		return counts;
	});
	const zoneOccupants = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const { current_stay } of people) {
			if (current_stay.zone && isInShelterStayStatus(current_stay.status)) {
				counts[current_stay.zone] = (counts[current_stay.zone] ?? 0) + 1;
			}
		}
		return counts;
	});

	// ---- tabs (same rules as the evacuee profile)

	// Follows the URL (Back / Forward); clicks override it locally and mirror it back.
	let tabParam = $derived(page.url.searchParams.get(TAB_QUERY_PARAM));
	const activeId = $derived(parseHouseholdTab(tabParam));
	const active = $derived(HOUSEHOLD_TABS.find((t) => t.id === activeId)!);
	// At <=640px the tabs are a menu: a `?tab=` link opens its section, otherwise show the menu.
	let mobileMenuOpen = $derived.by(() => {
		void householdId;
		return !isHouseholdTab(page.url.searchParams.get(TAB_QUERY_PARAM));
	});

	const lastEdited = $derived(
		household?.updated_at ? `แก้ไขล่าสุด ${formatThaiDateTime(household.updated_at)}` : ''
	);
	const vehicleCount = $derived(household?.vehicles?.length ?? 0);
	const petCount = $derived(totalPetCount(household?.pets ?? []));
	/** The open tab, when it holds something the panel's button can edit. */
	const editableTab = $derived.by((): BelongingsTab | null => {
		if (!canEditDetails) return null;
		if (activeId === 'vehicles') return vehicleCount ? 'vehicles' : null;
		if (activeId === 'pets') return petCount ? 'pets' : null;
		return activeId === 'assets' && hasBelongings(household?.assets) ? 'assets' : null;
	});
	const panelMeta = $derived.by(() => {
		if (activeId === 'address') return lastEdited;
		if (activeId === 'vehicles' && vehicleCount) return `${vehicleCount} คัน`;
		if (activeId === 'pets' && petCount) return `${petCount} ตัว`;
		return '';
	});
	const menuMeta = $derived.by((): TabMenuMeta<HouseholdTabId> => {
		return {
			members: { sub: `ผู้ติดต่อหลัก · สมาชิก ${members.length} คน` },
			vehicles: { sub: vehicleCount ? `${vehicleCount} คัน` : 'ยังไม่มียานพาหนะ' },
			pets: { sub: petCount ? `${petCount} ตัว` : 'ยังไม่มีสัตว์เลี้ยง' },
			...(lastEdited && { history: { sub: lastEdited } })
		};
	});

	function showTab(tab: HouseholdTabId | null) {
		tabParam = tab;
		mobileMenuOpen = tab === null;
		const search = serializeTabParam(page.url.searchParams, tab);
		void goto(resolve(`${page.url.pathname}${search}` as '/'), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}

	const memberHref = (id: string) =>
		resolve(
			`/back-office/evacuee-management/edit/evacuee/${id}?from=/back-office/households/edit/${householdId}`
		);

	// ---- popups

	let popup = $state.raw<Popup | null>(null);
	const screeningsQuery = useScreenings(() => popup?.kind === 'zone');
	let busy = $state(false);
	let error = $state('');
	/** Outcome shown inside the member window, which stays open between changes. */
	let notice = $state('');
	let opener: HTMLElement | null = null;

	function open(next: Popup) {
		if (!popup) opener = document.activeElement as HTMLElement | null;
		popup = next;
		error = '';
		notice = '';
	}

	async function close() {
		popup = null;
		// Windows replace one another, so the last one no longer knows the button that began it.
		await tick();
		if (opener?.isConnected) opener.focus();
		else focusPage();
	}

	/** Closes after a change that also takes away the button the window was opened from. */
	async function closeAfterChange() {
		opener = null;
		await close();
	}

	/** The open tab, or the family's name while the phone menu hides the tab. */
	function focusPage() {
		const panel = document.getElementById(active.panelId);
		panel?.focus({ preventScroll: true });
		if (document.activeElement !== panel) {
			document.getElementById(HOUSEHOLD_NAME_ID)?.focus({ preventScroll: true });
		}
	}

	/** Runs a save for the open window; a failure stays inside it. */
	async function run<T>(task: () => Promise<T>): Promise<{ value: T } | null> {
		if (busy) return null;
		busy = true;
		error = '';
		try {
			return { value: await task() };
		} catch (e) {
			error = `บันทึกไม่สำเร็จ: ${movementConflictMessage(e)}`;
			return null;
		} finally {
			busy = false;
		}
	}

	const author = () => ({
		shelterCode: household?.shelter_code ?? getShelterCode(),
		createdBy: authStore.user?.name ?? 'staff'
	});

	async function saveContact(member: Evacuee) {
		const patch = { head_evacuee_id: member._id };
		if (!(await run(() => patchHousehold.mutateAsync({ id: householdId, patch })))) return;
		void close();
		toast.success('เปลี่ยนผู้ติดต่อหลักแล้ว', { description: formatPersonName(member) });
	}

	async function addMember(person: Evacuee) {
		notice = '';
		const patch = { household_id: householdId };
		if (!(await run(() => patchEvacuee.mutateAsync({ id: person._id, patch })))) return;
		notice = `เพิ่ม ${formatPersonName(person)} แล้ว`;
	}

	async function removeMember({ member, fromMembers }: { member: Evacuee; fromMembers: boolean }) {
		const patch = { household_id: null };
		const closesFamily = householdClosesWithout(members, member._id);
		if (!(await run(() => patchEvacuee.mutateAsync({ id: member._id, patch })))) return;
		if (fromMembers && !closesFamily) {
			open({ kind: 'members' });
			notice = `นำ ${formatPersonName(member)} ออกจากครอบครัวแล้ว`;
			return;
		}
		void closeAfterChange();
		toast.success('นำออกจากครอบครัวแล้ว', { description: formatPersonName(member) });
	}

	async function merge(source: Household) {
		const done = await run(() =>
			mergeHouseholds.mutateAsync({
				sourceHouseholdId: source._id,
				targetHouseholdId: householdId,
				ctx: author()
			})
		);
		if (!done) return;
		void closeAfterChange();
		toast.success('รวมครอบครัวแล้ว', {
			// A retry after a merge that stopped halfway has nobody left to move.
			description: done.value.mergedMembers.length
				? `สมาชิก ${done.value.mergedMembers.length} คนย้ายมาจาก ${source.label}`
				: `รวมกับ ${source.label} แล้ว`
		});
	}

	async function cancelFamily() {
		if (!(await run(() => cancelRegistration.mutateAsync({ householdId, ctx: author() })))) return;
		void closeAfterChange();
		toast.success('ยกเลิกการลงทะเบียนล่วงหน้าแล้ว');
	}

	async function moveZone(zone: string) {
		const done = await run(() => changeZone.mutateAsync({ householdId, zone, ctx: author() }));
		if (!done) return;
		const { moved, skipped, failed } = done.value;
		if (failed.length > 0) {
			const reasons = new Set(failed.map((f) => movementConflictMessage(f.error)));
			error = `ย้ายแล้ว ${moved.length} คน ย้ายไม่สำเร็จ ${failed.length} คน: ${failed
				.map((f) => formatPersonName(f.evacuee))
				.join(', ')} (${[...reasons].join(', ')}) กดย้ายอีกครั้งเพื่อลองเฉพาะคนที่เหลือ`;
			return;
		}
		void close();
		if (moved.length === 0) {
			toast.info('ไม่มีใครต้องย้ายแล้ว ข้อมูลอาจถูกแก้ไขจากที่อื่น');
			return;
		}
		const names = skipped.map(
			({ evacuee, reason }) => `${formatPersonName(evacuee)} (${skipReasonText(reason)})`
		);
		toast.success(
			`ย้าย ${moved.length} คนไป${zoneText(zone, zones)} แล้ว`,
			names.length > 0 ? { description: `ข้าม ${names.length} คน: ${names.join(', ')}` } : undefined
		);
	}

	/** For the shared edit windows, which show a thrown error themselves. */
	async function saveDetails(patch: HouseholdPatch, message: string) {
		try {
			await patchHousehold.mutateAsync({ id: householdId, patch });
		} catch (e) {
			throw new Error(movementConflictMessage(e), { cause: e });
		}
		void close();
		toast.success(message);
	}

	const saveAddress = (data: {
		addressNo: string;
		villageNo: string;
		subdistrict: string;
		district: string;
		province: string;
		postalCode: string;
		municipalityZone: string;
		community: string;
	}) =>
		saveDetails(
			{
				address_no: data.addressNo || null,
				village_no: data.villageNo || null,
				subdistrict: data.subdistrict || null,
				district: data.district || null,
				province: data.province || null,
				postal_code: data.postalCode || null,
				municipality_zone: data.municipalityZone || null,
				community: data.community || null
			},
			'บันทึกที่อยู่แล้ว'
		);

	/** Sends only the edited section, so the other two keep whatever is stored by now. */
	async function saveBelongings(patch: Pick<HouseholdPatch, BelongingsTab>, message: string) {
		if (!(await run(() => patchHousehold.mutateAsync({ id: householdId, patch })))) return;
		void close();
		toast.success(message);
	}
</script>

{#snippet message(text: string, isError = false)}
	<div class="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6 lg:px-8">
		{@render backLink?.()}
		<p
			role={isError ? 'alert' : 'status'}
			class={[
				'm-0 mt-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-16 text-center text-base',
				isError ? 'font-semibold text-[#B91C1C]' : 'text-[#64748B]'
			]}
		>
			{text}
		</p>
	</div>
{/snippet}

{#if isLoading}
	{@render message('กำลังโหลดข้อมูลครอบครัว...')}
{:else if !household || loadFailed}
	{@render message(
		loadFailed ? 'โหลดข้อมูลครอบครัวไม่สำเร็จ ลองเปิดหน้านี้ใหม่' : 'ไม่พบข้อมูลครอบครัวนี้ในระบบ',
		true
	)}
{:else}
	<div class="min-h-screen min-w-0 bg-[#F8FAFC]">
		<HouseholdProfileHeader
			{household}
			{head}
			memberCount={members.length}
			{zonesText}
			{readonly}
			{backLink}
			onOpenActions={() => open({ kind: 'actions' })}
		/>

		<div
			class="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-5 px-4 pt-5 pb-16 max-[640px]:pt-3 max-[640px]:pb-12 sm:px-6 lg:px-8"
		>
			{#if readonly}
				<div
					role="status"
					class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3"
				>
					<Info class="size-[22px] shrink-0 text-[#475569]" aria-hidden="true" />
					<div class="min-w-0 flex-[1_1_240px] text-[15px]">
						{#if household.status === 'merged'}
							<p class="m-0 font-semibold text-[#0F172A]">
								ครอบครัวนี้ถูกรวมแล้ว จึงเปิดดูได้อย่างเดียว
							</p>
							<p class="m-0 break-words text-[#475569] tabular-nums">
								สมาชิกย้ายไปอยู่กับ {mergedInto?.label ?? 'ครอบครัวปลายทาง'}
								{#if household.updated_at}เมื่อ {formatThaiDateTime(household.updated_at)}{/if}
							</p>
						{:else}
							<p class="m-0 font-semibold text-[#0F172A]">
								การลงทะเบียนนี้ถูกยกเลิกแล้ว จึงเปิดดูได้อย่างเดียว
							</p>
							<p class="m-0 text-[#475569] tabular-nums">
								{#if household.updated_at}แก้ไขล่าสุด {formatThaiDateTime(
										household.updated_at
									)}{/if}
								{members.length > 0
									? 'หากครอบครัวกลับมา ให้ผู้จัดการศูนย์เปลี่ยนสถานะที่หน้าข้อมูลของสมาชิก'
									: 'หากครอบครัวกลับมา ให้ลงทะเบียนใหม่'}
							</p>
						{/if}
					</div>
					{#if household.status === 'merged' && household.merged_to_household_id}
						<a
							href={resolve(`/back-office/households/edit/${household.merged_to_household_id}`)}
							class="{SECONDARY_BUTTON} no-underline max-[640px]:w-full"
						>
							เปิดครอบครัวปลายทาง
						</a>
					{/if}
				</div>
			{:else if duplicates.length > 0}
				<div
					role="status"
					class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"
				>
					<TriangleAlert class="size-[22px] shrink-0 text-amber-700" aria-hidden="true" />
					<div class="min-w-0 flex-[1_1_240px] text-[15px] text-amber-900">
						<p class="m-0 font-semibold">พบครอบครัวที่ที่อยู่อาจซ้ำในศูนย์นี้</p>
						<p class="m-0 break-words">
							{duplicates.map((h) => h.label).join(', ')} · ตรวจสอบก่อนว่าเป็นครอบครัวเดียวกัน แล้วจึงรวม
						</p>
					</div>
					<button
						type="button"
						aria-haspopup="dialog"
						class="{SECONDARY_BUTTON} max-[640px]:w-full"
						onclick={() => open({ kind: 'merge' })}
					>
						ตรวจและรวมครอบครัว
					</button>
				</div>
			{/if}

			<div class="@container min-w-0">
				<div class="min-w-0">
					<ProfileTabNav
						tabs={HOUSEHOLD_TABS}
						active={activeId}
						{mobileMenuOpen}
						{menuMeta}
						navAria="หมวดข้อมูลครอบครัว"
						menuAria="เมนูข้อมูลครอบครัว"
						onSelect={showTab}
					/>
					<ProfileTabPanel
						panelId={active.panelId}
						tabId={active.domId}
						tone={active.tone}
						title={active.title}
						desc={active.desc}
						backLabel="กลับไปเมนู"
						{mobileMenuOpen}
						meta={panelMeta}
						action={editableTab ? editTab : undefined}
						onBackToMenu={() => showTab(null)}
					>
						{#if activeId === 'members'}
							<HouseholdMembersTab
								status={household.status}
								{head}
								{members}
								{zones}
								{readonly}
								canChangeHead={canEditDetails}
								{memberHref}
								onChangeHead={() => open({ kind: 'contact' })}
								onManageMembers={() => open({ kind: 'members' })}
								onRemove={(member) => open({ kind: 'remove', member, fromMembers: false })}
							/>
						{:else if activeId === 'address'}
							<HouseholdAddressTab
								{household}
								canEdit={canEditDetails}
								onEdit={() => open({ kind: 'address' })}
							/>
						{:else if activeId === 'assets'}
							<HouseholdAssetsTab
								{household}
								canEdit={canEditDetails}
								onEdit={() => open({ kind: 'assets' })}
							/>
						{:else if activeId === 'vehicles'}
							<HouseholdVehiclesTab
								{household}
								canEdit={canEditDetails}
								onEdit={() => open({ kind: 'vehicles' })}
							/>
						{:else if activeId === 'pets'}
							<HouseholdPetsTab
								{household}
								canEdit={canEditDetails}
								onEdit={() => open({ kind: 'pets' })}
							/>
						{:else}
							<HouseholdHistoryTab
								{household}
								{canSeeChanges}
								{shelterCode}
								valueText={auditValueNamer(people, households)}
							/>
						{/if}
						{#if editBlockedReason && activeId !== 'history' && (activeId !== 'members' || members.length > 0)}
							<p class="m-0 mt-4 text-[15px] text-[#475569]">{editBlockedReason}</p>
						{/if}
					</ProfileTabPanel>
				</div>
			</div>
		</div>
	</div>

	{#if popup?.kind === 'actions'}
		<HouseholdActionsDialog
			{household}
			memberCount={members.length}
			{zonesText}
			{canMoveZone}
			{canCancel}
			{cancelCount}
			onClose={close}
			onMerge={() => open({ kind: 'merge' })}
			onMoveZone={() => open({ kind: 'zone' })}
			onCancel={() => open({ kind: 'cancel' })}
		/>
	{:else if popup?.kind === 'contact'}
		<HouseholdContactDialog
			{members}
			headId={head?._id ?? null}
			{zones}
			{busy}
			{error}
			onClose={close}
			onSelect={saveContact}
		/>
	{:else if popup?.kind === 'members'}
		<HouseholdMembersDialog
			{household}
			{members}
			{people}
			{households}
			{busy}
			{error}
			{notice}
			onClose={close}
			onAdd={addMember}
			onRemove={(member) => open({ kind: 'remove', member, fromMembers: true })}
		/>
	{:else if popup?.kind === 'remove'}
		{@const removing = popup}
		<HouseholdConfirmDialog
			title="นำออกจากครอบครัว?"
			titleId="household-remove-title"
			confirmLabel="นำออก"
			danger
			{busy}
			{error}
			onBack={() => (removing.fromMembers ? open({ kind: 'members' }) : close())}
			onClose={close}
			onConfirm={() => removeMember(removing)}
		>
			<strong class="text-[#0F172A]">{formatPersonName(removing.member)}</strong>
			จะไม่อยู่ในครอบครัวนี้ แต่ข้อมูลส่วนตัวและสถานะเข้าพักยังอยู่เหมือนเดิม
			{#if householdClosesWithout(members, removing.member._id)}
				<strong class="text-[#B91C1C]">
					ไม่เหลือสมาชิกที่ยังไม่ถูกยกเลิก ครอบครัวนี้จะถูกปิดและเปิดดูได้อย่างเดียว
				</strong>
			{/if}
		</HouseholdConfirmDialog>
	{:else if popup?.kind === 'zone'}
		<HouseholdZoneDialog
			{members}
			{zones}
			occupants={zoneOccupants}
			screenings={screeningsQuery.data}
			{busy}
			{error}
			onClose={close}
			onMove={moveZone}
		/>
	{:else if popup?.kind === 'merge'}
		<HouseholdMergeDialog
			{household}
			{households}
			duplicateIds={duplicates.map((h) => h._id)}
			memberCount={(id) => memberCounts[id] ?? 0}
			loading={householdsQuery.isLoading}
			failed={householdsQuery.isError && !householdsQuery.data}
			onClose={close}
			onPick={(source) => open({ kind: 'merge-confirm', source })}
		/>
	{:else if popup?.kind === 'merge-confirm'}
		{@const { source } = popup}
		<HouseholdConfirmDialog
			title="รวมครอบครัว?"
			titleId="household-merge-confirm-title"
			confirmLabel="รวมครอบครัว"
			{busy}
			{error}
			onBack={() => open({ kind: 'merge' })}
			onClose={close}
			onConfirm={() => merge(source)}
		>
			สมาชิก {memberCounts[source._id] ?? 0} คนของ
			<strong class="text-[#0F172A]">{source.label}</strong>
			จะย้ายมาอยู่ใน <strong class="text-[#0F172A]">{household.label}</strong>
			จากนั้นครอบครัวเดิมจะเปิดดูได้อย่างเดียว
			{#if hasBelongings(source.assets)}
				รายการของมีค่าไม่ถูกย้ายมาด้วย ดูได้ที่ครอบครัวเดิม
			{/if}
		</HouseholdConfirmDialog>
	{:else if popup?.kind === 'cancel'}
		<HouseholdConfirmDialog
			title="ยกเลิกการลงทะเบียนล่วงหน้า?"
			titleId="household-cancel-title"
			confirmLabel="ยกเลิกการลงทะเบียน"
			danger
			{busy}
			{error}
			onBack={() => open({ kind: 'actions' })}
			onClose={close}
			onConfirm={cancelFamily}
		>
			{#if cancelClosesFamily}
				<strong class="text-[#0F172A]">{household.label}</strong>
				{#if cancelCount > 0}และสมาชิก {cancelCount} คน{/if}จะถูกยกเลิก
				หลังจากนั้นเปิดดูได้อย่างเดียว
				{members.length > 0
					? 'หากครอบครัวกลับมา ผู้จัดการศูนย์เปลี่ยนสถานะกลับได้ที่หน้าข้อมูลของสมาชิก'
					: 'หากครอบครัวกลับมา ต้องลงทะเบียนใหม่'}
			{:else}
				สมาชิกของ <strong class="text-[#0F172A]">{household.label}</strong>
				ที่ลงทะเบียนล่วงหน้าหรือจอง {cancelCount} คนจะถูกยกเลิก ส่วนคนอื่นยังเหมือนเดิม
			{/if}
		</HouseholdConfirmDialog>
	{:else if popup?.kind === 'address'}
		<EvacueeAddressModal
			show
			centered
			tone="sky"
			{household}
			onClose={close}
			onSave={saveAddress}
		/>
	{:else if popup?.kind === 'assets'}
		<HouseholdAssetsDialog
			assets={household.assets ?? null}
			{busy}
			{error}
			onClose={close}
			onSave={(assets) => saveBelongings({ assets }, 'บันทึกทรัพย์สินแล้ว')}
		/>
	{:else if popup?.kind === 'vehicles'}
		<HouseholdVehiclesDialog
			vehicles={household.vehicles ?? []}
			{busy}
			{error}
			onClose={close}
			onSave={(vehicles) => saveBelongings({ vehicles }, 'บันทึกยานพาหนะแล้ว')}
		/>
	{:else if popup?.kind === 'pets'}
		<HouseholdPetsDialog
			pets={household.pets ?? []}
			{author}
			{busy}
			{error}
			onClose={close}
			onSave={(pets) => saveBelongings({ pets }, 'บันทึกสัตว์เลี้ยงแล้ว')}
		/>
	{/if}
{/if}

{#snippet editTab()}
	<button
		type="button"
		aria-haspopup="dialog"
		class="{SECONDARY_BUTTON} max-[640px]:w-full"
		onclick={() => editableTab && open({ kind: editableTab })}
	>
		<Pencil class="size-4" />
		แก้ไข{active.title}
	</button>
{/snippet}
