<script lang="ts">
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import { authStore } from '$lib/stores/auth.svelte';
	import { toast } from 'svelte-sonner';
	import { createProfileSlug, type SopMaster, type SopOverride } from '../domain/sop-ratio';
	import { useActiveSopOverride, useAllMasterProfiles } from '../application/queries';
	import {
		useCreateInitialOverride,
		useSetMasterActive,
		useSetOverrideInactive
	} from '../application/use-create-version';
	import DeactivateConfirmDialog from './deactivate-confirm-dialog.svelte';
	import SopEditForm from './sop-edit-form.svelte';
	import SopRatioTab from './sop-ratio-tab.svelte';
	import VersionHistoryDrawer from './version-history-drawer.svelte';

	let {
		open = $bindable(false),
		shelterCode,
		isSA = false,
		canEditOverride = false
	}: {
		open?: boolean;
		shelterCode: string;
		isSA?: boolean;
		canEditOverride?: boolean;
	} = $props();

	let activeContext = $state<'master' | 'override'>('master');
	let bulkEditOpen = $state(false);
	let createMasterOpen = $state(false);
	let deactivateConfirmOpen = $state(false);
	let historyProfile = $state<SopMaster | SopOverride | null>(null);
	let selectedMasterSlug = $state('');
	let viewedMasterVersion = $state<SopMaster | null>(null);
	const masterQuery = useAllMasterProfiles();
	const activeMaster = $derived(masterQuery.data?.find((profile) => profile.active) ?? null);
	const activeMasterSlug = $derived(
		activeMaster ? (activeMaster.slug ?? createProfileSlug(activeMaster.name)) : ''
	);
	const effectiveSelectedMasterSlug = $derived(selectedMasterSlug || activeMasterSlug);
	const selectedMaster = $derived(
		masterQuery.data?.find(
			(profile) => (profile.slug ?? createProfileSlug(profile.name)) === effectiveSelectedMasterSlug
		) ??
			activeMaster ??
			null
	);

	const overrideQuery = useActiveSopOverride(() => shelterCode);
	const activeOverride = $derived(overrideQuery.data ?? null);

	const effectiveActiveContext = $derived(shelterCode ? activeContext : 'master');
	const viewedProfile = $derived(
		viewedMasterVersion &&
			(viewedMasterVersion.slug ?? createProfileSlug(viewedMasterVersion.name)) ===
				effectiveSelectedMasterSlug
			? viewedMasterVersion
			: null
	);
	const activeProfile = $derived(
		effectiveActiveContext === 'master' ? (viewedProfile ?? selectedMaster) : activeOverride
	);
	const setInactiveMutation = useSetOverrideInactive(() => shelterCode);
	const initialOverrideMutation = useCreateInitialOverride(() => shelterCode);
	const setMasterActiveMutation = useSetMasterActive();

	const disabled = $derived(
		setInactiveMutation.isPending ||
			initialOverrideMutation.isPending ||
			setMasterActiveMutation.isPending
	);

	async function createInitialOverride() {
		if (!activeMaster || !shelterCode) {
			toast.error('ไม่สามารถสร้างค่าปรับแต่งได้ เนื่องจากยังโหลดตัวแปรมาตรฐาน Sphere ไม่สำเร็จ');
			return;
		}
		await initialOverrideMutation.mutateAsync({
			name: activeMaster.name,
			ratios: activeMaster.ratios,
			ctx: {
				shelterCode,
				createdBy: authStore.user?.name ?? 'unknown',
				base_profile_id: activeMaster._id
			}
		});
		activeContext = 'override';
	}

	function deactivateOverride() {
		if (!activeOverride) return;
		deactivateConfirmOpen = true;
	}

	async function handleConfirmDeactivate() {
		if (!activeOverride) return;
		await setInactiveMutation.mutateAsync({
			id: activeOverride._id,
			ctx: { shelterCode, createdBy: authStore.user?.name ?? 'unknown' }
		});
		activeContext = 'master';
	}

	function handleEditAll() {
		if (!activeProfile) {
			toast.error('ไม่สามารถแก้ไขพารามิเตอร์ได้ เนื่องจากยังโหลดข้อมูล SOP ไม่สำเร็จ');
			return;
		}
		bulkEditOpen = true;
	}

	function handleViewHistory() {
		historyProfile = activeProfile;
	}

	async function setMasterActive() {
		if (!selectedMaster) {
			toast.error('ไม่พบชุดค่ามาตรฐานที่เลือก');
			return;
		}
		if (selectedMaster.active) return;
		const createdBy = authStore.user?.name ?? 'unknown';
		await setMasterActiveMutation.mutateAsync({ id: selectedMaster._id, createdBy });
	}

	function selectMaster(event: Event) {
		selectedMasterSlug = (event.currentTarget as HTMLSelectElement).value;
		viewedMasterVersion = null;
	}

	function closeHistoryBeforeSheet(event: KeyboardEvent) {
		if (!historyProfile) return;
		event.preventDefault();
		historyProfile = null;
	}

	function forgetHistoryOnClose(isOpen: boolean) {
		if (!isOpen) historyProfile = null;
	}
</script>

<Sheet.Root bind:open onOpenChange={forgetHistoryOnClose}>
	<Sheet.Content
		side="right"
		class="w-full gap-0 overflow-hidden p-0 sm:max-w-5xl"
		onEscapeKeydown={closeHistoryBeforeSheet}
	>
		<Sheet.Header class="shrink-0 border-b px-4 py-3 pr-12 text-left">
			<Sheet.Title class="text-base font-semibold">ตัวคูณมาตรฐานดำรงชีพ</Sheet.Title>
			<Sheet.Description class="text-xs">
				กำหนดว่าผู้พักพิงกี่คนต่อก๊อกน้ำ ห้องน้ำ หรืออาสาสมัคร 1 หน่วย
				{#if canEditOverride}
					แก้แล้วต้องกด "คำนวณใหม่" ตารางจึงจะเปลี่ยน
				{/if}
			</Sheet.Description>
		</Sheet.Header>
		<div class="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto p-4">
			{#if isSA && !masterQuery.isLoading && (masterQuery.data ?? []).length === 0}
				<div class="rounded-xl border border-dashed p-6 text-center">
					<p class="font-semibold">ยังไม่มีชุดค่ามาตรฐาน</p>
					<button
						type="button"
						class="mt-3 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white"
						onclick={() => (createMasterOpen = true)}>สร้างชุดค่ามาตรฐานชุดแรก</button
					>
				</div>
			{/if}
			{#if masterQuery.isLoading || (shelterCode && overrideQuery.isLoading)}
				<div class="flex min-h-160 items-center justify-center py-12">
					<div
						class="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-primary"
					></div>
				</div>
			{:else}
				<div class="flex min-w-0 flex-col gap-3">
					{#if isSA}
						<div class="flex flex-wrap items-center gap-2">
							<label for="master-profile" class="text-sm font-semibold">ชุดค่ามาตรฐาน</label>
							<select
								id="master-profile"
								value={effectiveSelectedMasterSlug}
								onchange={selectMaster}
								class="rounded-md border bg-background px-3 py-2 text-sm"
							>
								{#each masterQuery.data ?? [] as profile (profile._id)}
									<option value={profile.slug ?? createProfileSlug(profile.name)}
										>{profile.active ? '[ใช้งาน] ' : ''}{profile.name} (v{profile.version})</option
									>
								{/each}
							</select>
							<button
								class="rounded-md border px-3 py-2 text-sm font-semibold"
								onclick={() => (createMasterOpen = true)}>สร้างชุดค่ามาตรฐาน</button
							>
							{#if selectedMaster}
								<button
									type="button"
									class="rounded-md border px-3 py-2 text-sm font-semibold disabled:opacity-50"
									disabled={disabled || selectedMaster.active}
									onclick={setMasterActive}
								>
									{selectedMaster.active ? 'กำลังใช้งาน' : 'ตั้งเป็นชุดที่ใช้งาน'}
								</button>
							{/if}
						</div>
					{/if}
					<SopRatioTab
						profile={activeProfile}
						bind:activeContext
						hasOverride={!!activeOverride}
						{isSA}
						{canEditOverride}
						{shelterCode}
						{disabled}
						onEditAll={handleEditAll}
						onCreateOverride={createInitialOverride}
						onDeactivateOverride={deactivateOverride}
						onViewHistory={handleViewHistory}
					/>
				</div>
			{/if}
		</div>

		{#if bulkEditOpen && activeProfile}
			<SopEditForm profile={activeProfile} onClose={() => (bulkEditOpen = false)} />
		{/if}

		{#if createMasterOpen}
			<SopEditForm mode="create" onClose={() => (createMasterOpen = false)} />
		{/if}

		{#if historyProfile}
			<VersionHistoryDrawer
				profile={historyProfile}
				{activeMaster}
				{isSA}
				onViewVersion={(profile) => {
					if (profile.type === 'sop_profile') {
						viewedMasterVersion = profile;
						activeContext = 'master';
					}
				}}
				onClose={() => {
					historyProfile = null;
				}}
			/>
		{/if}

		<DeactivateConfirmDialog
			bind:open={deactivateConfirmOpen}
			{shelterCode}
			onConfirm={handleConfirmDeactivate}
			isPending={setInactiveMutation.isPending}
		/>
	</Sheet.Content>
</Sheet.Root>
