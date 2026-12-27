<script lang="ts">
	import {
		isSopMaster,
		useMasterVersionHistory,
		useOverrideVersionHistory,
		type SopMaster,
		type SopOverride,
		type SopRatioKey,
		RATIO_LABELS,
		isVisibleSopRatioKey,
		createProfileSlug,
		useSetMasterActive
	} from '$lib/features/sop-ratios';
	import X from '@lucide/svelte/icons/x';
	import Clock from '@lucide/svelte/icons/clock';
	import User from '@lucide/svelte/icons/user';
	import { fade, fly } from 'svelte/transition';

	import { formatThaiDateTime } from '$lib/utils/date';
	import { authStore } from '$lib/stores/auth.svelte';

	interface Props {
		profile: SopMaster | SopOverride;
		onClose: () => void;
		activeMaster?: SopMaster | null;
		isSA?: boolean;
		onViewVersion?: (profile: SopMaster | SopOverride) => void;
	}

	const { profile, onClose, activeMaster, isSA = false, onViewVersion }: Props = $props();

	const isMaster = $derived(isSopMaster(profile));

	const masterQuery = useMasterVersionHistory(() =>
		isMaster ? ((profile as SopMaster).slug ?? createProfileSlug(profile.name)) : ''
	);
	const overrideQuery = useOverrideVersionHistory(
		() => (!isMaster ? profile.name : ''),
		() => (!isMaster ? (profile as SopOverride).shelter_code : '')
	);

	const historyQuery = $derived(isMaster ? masterQuery : overrideQuery);
	const activateMasterMutation = useSetMasterActive();

	async function activate(version: SopMaster) {
		await activateMasterMutation.mutateAsync({
			id: version._id,
			createdBy: authStore.user?.name ?? 'unknown'
		});
	}
</script>

<!-- Backdrop -->
<div
	transition:fade={{ duration: 150 }}
	class="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm"
	role="presentation"
	onclick={onClose}
></div>

<!-- Drawer from right -->
<div
	transition:fly={{ x: 448, duration: 250 }}
	class="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-white shadow-2xl"
	role="dialog"
	aria-modal="true"
	aria-labelledby="sop-version-history-title"
>
	<!-- Header -->
	<div class="flex items-start justify-between border-b border-black/[0.06] px-6 py-5">
		<div>
			<p
				id="sop-version-history-title"
				class="text-2xs font-black tracking-wider text-brand uppercase"
			>
				ประวัติการแก้ไข{isMaster ? 'ชุดค่ามาตรฐาน' : 'ค่าปรับแต่งเฉพาะศูนย์'}
			</p>
			<h3 class="mt-0.5 text-lg font-bold text-slate-900">{profile.name}</h3>
		</div>
		<button
			type="button"
			aria-label="Close"
			onclick={onClose}
			class="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
		>
			<X size={18} />
		</button>
	</div>

	<!-- Timeline -->
	<div class="flex-1 overflow-y-auto px-6 py-5">
		{#if !isMaster && !activeMaster}
			<div
				class="mb-4 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
			>
				<span>⚠️</span>
				<div>
					<p class="font-bold">เปรียบเทียบค่ามาตรฐานไม่ได้</p>
					<p class="mt-0.5 text-amber-700/95">
						ไม่สามารถดึงข้อมูลตัวแปรมาตรฐาน Sphere มาเปรียบเทียบได้ในขณะนี้
					</p>
				</div>
			</div>
		{/if}

		{#if historyQuery.isLoading}
			<div class="flex items-center justify-center py-16 text-slate-400">
				<div class="flex flex-col items-center gap-3">
					<div
						class="h-7 w-7 animate-spin rounded-full border-2 border-slate-200 border-t-brand"
					></div>
					<p class="text-sm font-medium">กำลังโหลดประวัติ...</p>
				</div>
			</div>
		{:else if historyQuery.isError}
			<p class="py-8 text-center text-sm text-red-500">โหลดข้อมูลไม่สำเร็จ</p>
		{:else if (historyQuery.data ?? []).length === 0}
			<p class="py-12 text-center text-sm font-medium text-slate-400">ยังไม่มีประวัติการแก้ไข</p>
		{:else}
			<ol class="relative space-y-6 border-l-2 border-slate-100 pl-6">
				{#each historyQuery.data ?? [] as version (version._id)}
					<li class="relative">
						<!-- Timeline dot -->
						<span
							class="absolute -left-[29px] flex h-4 w-4 items-center justify-center rounded-full border-2 {version.active
								? 'border-brand bg-brand'
								: 'border-slate-300 bg-white'}"
						>
							{#if version.active}
								<span class="h-1.5 w-1.5 rounded-full bg-white"></span>
							{/if}
						</span>

						<div class="rounded-2xl border border-black/[0.06] bg-white p-4 shadow-sm">
							<div class="mb-2 flex items-center justify-between">
								<span
									class="rounded-full px-2.5 py-0.5 font-mono text-xs font-bold {version.active
										? 'bg-brand/10 text-brand'
										: 'bg-slate-100 text-slate-500'}"
								>
									v{version.version}
									{#if version.active}&nbsp;• ปัจจุบัน{/if}
								</span>
							</div>

							<!-- Ratios snapshot -->
							<div class="mt-2 grid grid-cols-3 gap-2">
								{#each Object.entries(version.ratios).filter( ([k]) => isVisibleSopRatioKey(k) ) as [k, v] (k)}
									{@const isDifferent = activeMaster && v !== activeMaster.ratios[k as SopRatioKey]}
									<div
										class="rounded-lg px-2 py-1.5 text-center transition-all {isDifferent
											? 'bg-amber-500 text-white shadow-sm'
											: 'bg-slate-50 text-slate-900'}"
										title={isDifferent
											? `ตัวแปรมาตรฐาน Sphere: ${activeMaster.ratios[k as SopRatioKey]}`
											: ''}
									>
										<p
											class="font-mono text-xs font-bold {isDifferent
												? 'text-white'
												: 'text-brand'}"
										>
											{v}
										</p>
										<p
											class="block w-full truncate text-2xs {isDifferent
												? 'text-white/90'
												: 'text-slate-500'}"
											title={RATIO_LABELS[k as SopRatioKey]?.label ?? k}
										>
											{RATIO_LABELS[k as SopRatioKey]?.label ?? k}
										</p>
									</div>
								{/each}
							</div>

							<div class="mt-3 space-y-1 border-t border-black/[0.04] pt-3">
								{#if version.audit_reason}
									<p
										class="mb-2 rounded-lg bg-slate-50 p-2 text-xs break-words whitespace-pre-wrap text-slate-600 italic"
									>
										💬 {version.audit_reason}
									</p>
								{:else}
									<p class="mb-2 text-xs text-slate-400 italic">ไม่มีเหตุผลที่บันทึกไว้</p>
								{/if}
								<p class="flex items-center gap-1.5 text-xs text-slate-500">
									<User size={12} />
									{version.created_by}
								</p>
								{#if isMaster}
									<div class="mt-3 flex justify-end gap-2">
										<button
											type="button"
											class="rounded-lg border px-2.5 py-1 text-xs font-semibold"
											onclick={() => onViewVersion?.(version)}
										>
											ดูเวอร์ชันนี้
										</button>
										{#if isSA && !version.active}
											<button
												type="button"
												class="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
												disabled={activateMasterMutation.isPending}
												onclick={() => activate(version as SopMaster)}
											>
												เปิดใช้งาน
											</button>
										{/if}
									</div>
								{/if}
								<p class="flex items-center gap-1.5 text-xs text-slate-500">
									<Clock size={12} />
									{formatThaiDateTime(version.updated_at)}
								</p>
							</div>
						</div>
					</li>
				{/each}
			</ol>
		{/if}
	</div>
</div>
