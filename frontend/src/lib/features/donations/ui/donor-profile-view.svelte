<script lang="ts">
	import ClipboardList from '@lucide/svelte/icons/clipboard-list';
	import Package from '@lucide/svelte/icons/package';
	import Phone from '@lucide/svelte/icons/phone';
	import UserRound from '@lucide/svelte/icons/user-round';
	import FolderTabs from '$lib/components/folder-tabs.svelte';
	import { TAB_TONE_CLASS, type FolderTab } from '$lib/components/folder-tabs';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { formatUnit, useUnitsOfMeasure } from '$lib/features/catalog';
	import { langState } from '$lib/states/i18n.svelte';
	import { formatThaiMediumDate } from '$lib/utils/date';
	import { useDonorProfile } from '../application/queries';
	import {
		countDonorSlips,
		donorNames,
		donorShelters,
		formatDonorPhone,
		type DonorSlip,
		type DonorSlipGroup
	} from '../domain/donor-profile';
	import DonorHistoryPanel from './donor-history-panel.svelte';
	import DonorItemsPanel from './donor-items-panel.svelte';
	import DonorOverviewPanel from './donor-overview-panel.svelte';
	import DonorSlipDialog from './donor-slip-dialog.svelte';

	/**
	 * Donor profile (#1749): everything one phone number has donated, in the shelters this user
	 * may see. Loaded once — each load is audited — and every tab, filter and page works on it.
	 */
	let { ref }: { ref: string } = $props();

	const uid = $props.id();
	const query = useDonorProfile(() => ref);
	const unitsQuery = useUnitsOfMeasure();
	const unitLabel = (unit: string) => formatUnit(unit, unitsQuery.data ?? [], langState.current);

	type TabId = 'overview' | 'history' | 'items';
	let active = $state<TabId>('overview');
	let historyGroup = $state<'' | DonorSlipGroup>('');
	let openSlip = $state.raw<DonorSlip | null>(null);

	const tab = (
		id: TabId,
		label: string,
		icon: FolderTab['icon'],
		tone: FolderTab['tone']
	): FolderTab<TabId> => ({
		id,
		domId: `${uid}-tab-${id}`,
		panelId: active === id ? `${uid}-panel` : undefined,
		label,
		short: label,
		icon,
		tone
	});
	const tabs = $derived([
		tab('overview', 'ภาพรวม', UserRound, 'amber'),
		tab('history', 'ประวัติการบริจาค', ClipboardList, 'sky'),
		tab('items', 'สรุปสิ่งของ', Package, 'violet')
	]);
	const activeTab = $derived(tabs.find((t) => t.id === active) ?? tabs[0]);

	function select(id: TabId) {
		historyGroup = '';
		active = id;
	}
	function showWaiting() {
		historyGroup = 'waiting';
		active = 'history';
	}
</script>

{#if query.isPending}
	<p
		class="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-600"
		role="status"
	>
		กำลังโหลดโปรไฟล์ผู้บริจาค...
	</p>
{:else if query.isError}
	<div
		class="flex flex-col items-center gap-4 rounded-2xl border border-red-200 bg-white p-8 text-center"
		role="alert"
	>
		<p class="font-semibold text-red-900">{query.error.message}</p>
		<Button variant="outline" class="min-h-11" onclick={() => query.refetch()}>ลองใหม่</Button>
	</div>
{:else}
	{@const profile = query.data}
	{@const counts = countDonorSlips(profile.slips)}
	{@const name = donorNames(profile.slips).at(0)?.value}
	{@const latest = profile.slips.at(0)?.declared_at}
	<div class="space-y-6">
		<header class="flex items-center gap-4 sm:gap-5">
			<span
				class="flex size-14 shrink-0 items-center justify-center rounded-xl border border-domain-donation-border bg-domain-donation-subtle text-domain-donation-text sm:size-16"
				aria-hidden="true"
			>
				<Phone class="size-6" />
			</span>
			<div class="min-w-0">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
					<h1 class="text-2xl font-bold tracking-tight text-[#0A2647] tabular-nums sm:text-3xl">
						{profile.phone ? formatDonorPhone(profile.phone) : 'ไม่ระบุเบอร์โทร'}
					</h1>
					<Badge
						variant="outline"
						class="border-domain-donation-border bg-domain-donation-subtle text-xs font-semibold text-domain-donation-text"
					>
						ผู้บริจาค
					</Badge>
					{#if counts.waiting > 0}
						<Badge
							variant="outline"
							class="border-amber-200 bg-amber-50 text-xs font-semibold text-amber-900"
						>
							มีใบรอนำส่ง {counts.waiting} ใบ
						</Badge>
					{/if}
				</div>
				<p class="mt-1 flex flex-wrap gap-x-4 text-base text-slate-500">
					<span>ชื่อล่าสุด <b class="font-semibold text-slate-900">{name ?? 'ไม่ระบุชื่อ'}</b></span
					>
					<span>
						บริจาค <b class="font-semibold text-slate-900 tabular-nums">{counts.total} ใบ</b>
					</span>
					<span>
						ศูนย์
						<b class="font-semibold text-slate-900 tabular-nums">
							{donorShelters(profile.slips).length} แห่ง
						</b>
					</span>
					{#if latest}
						<span>
							ล่าสุด <b class="font-semibold text-slate-900">{formatThaiMediumDate(latest)}</b>
						</span>
					{/if}
				</p>
			</div>
		</header>

		<div>
			<FolderTabs {tabs} {active} ariaLabel="ข้อมูลผู้บริจาค" onSelect={select} />
			<div
				role="tabpanel"
				id="{uid}-panel"
				aria-labelledby={activeTab.domId}
				class={['rounded-b-2xl p-3 sm:p-5', TAB_TONE_CLASS[activeTab.tone].panel]}
			>
				<div class="@container">
					{#if active === 'overview'}
						<DonorOverviewPanel
							{profile}
							{unitLabel}
							onOpenSlip={(slip) => (openSlip = slip)}
							onShowWaiting={showWaiting}
						/>
					{:else if active === 'history'}
						<DonorHistoryPanel
							slips={profile.slips}
							initialGroup={historyGroup}
							{unitLabel}
							onOpenSlip={(slip) => (openSlip = slip)}
						/>
					{:else}
						<DonorItemsPanel slips={profile.slips} {unitLabel} />
					{/if}
				</div>
			</div>
		</div>
	</div>

	<DonorSlipDialog bind:slip={openSlip} {unitLabel} />
{/if}
