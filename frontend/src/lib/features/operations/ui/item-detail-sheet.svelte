<script lang="ts">
	import * as Sheet from '$lib/components/ui/sheet';
	import * as Tabs from '$lib/components/ui/tabs';
	import * as Tooltip from '$lib/components/ui/tooltip';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { ItemPolicyPanel } from '$lib/features/sop-ratios/item-policy';
	import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
	import ArrowUpFromLine from '@lucide/svelte/icons/arrow-up-from-line';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import Boxes from '@lucide/svelte/icons/boxes';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Info from '@lucide/svelte/icons/info';
	import type { LotPriorityItem } from '../domain/lot-priority';
	import { qtyGt } from '$lib/utils/qty';
	import { formatUnit, useUnitsOfMeasure } from '$lib/features/catalog';
	import { langState } from '$lib/states/i18n.svelte';
	import type { StockLotBalance } from '../domain/operations';
	import { useStoragePoints } from '../application/use-storage-points.svelte';
	import LedgerTable from './ledger-table.svelte';
	import LotFractionWriteOff from './stock/lot-fraction-write-off.svelte';
	import DisabledReason from './stock/disabled-reason.svelte';
	import { DISTRIBUTE_FORBIDDEN_HINT, OFFLINE_HINT } from './stock/hints';
	import { buildLotRows } from './stock/lot-view';
	import type { StockDisplayRow } from './stock/stock-view';

	export type ItemDetailAction = 'receive' | 'distribute' | 'adjust';

	let {
		open = $bindable(false),
		row,
		lots,
		itemsById,
		selfPurchasedRefs,
		selfPurchasedFilter = false,
		shelterCode,
		offline = false,
		canDistribute = true,
		canChange = true,
		onaction
	}: {
		open?: boolean;
		row: StockDisplayRow | undefined;
		/** Every lot of this item (zero-qty lots are dropped here; negative lots are shown with a warning, #855). */
		lots: readonly StockLotBalance[];
		/** Shelf life / storage type per item — feeds the lot order and its reason. */
		itemsById?: ReadonlyMap<string, LotPriorityItem>;
		shelterCode: string;
		/** Session expired: reading stays available, the movement buttons are off. */
		offline?: boolean;
		/** False when user lacks warehouse_staff capability in the active shelter. */
		canDistribute?: boolean;
		/** False for a read-only viewer (donation_staff, CR-227): no receive / issue / adjust buttons. */
		canChange?: boolean;
		/** `lot_ref`s the shelter bought itself — those lots get a "ซื้อเอง" badge. */
		selfPurchasedRefs?: ReadonlySet<string>;
		/** The table's "ซื้อเอง" filter is on: the lots tab starts with its own switch on. */
		selfPurchasedFilter?: boolean;
		onaction: (kind: ItemDetailAction) => void;
	} = $props();

	const storagePoints = useStoragePoints(() => shelterCode);
	const unitsQuery = useUnitsOfMeasure();
	const unitLabel = (code: string) =>
		formatUnit(code, unitsQuery.data ?? [], langState.current) || code;
	const LOT_EXPIRY_CLASS = {
		expired: 'font-semibold text-red-700',
		expiring: 'font-semibold text-amber-800',
		ok: 'text-slate-500'
	};
	const BADGE_BASE = 'rounded-full border px-2 py-0.5 text-xs font-semibold';
	const BADGE = {
		critical: `${BADGE_BASE} border-red-200 bg-red-50 text-red-900`,
		warning: `${BADGE_BASE} border-amber-200 bg-amber-50 text-amber-900`,
		next: `${BADGE_BASE} border-primary/30 bg-primary-muted text-primary`,
		info: `${BADGE_BASE} border-sky-200 bg-sky-50 text-sky-900`
	};

	const lotRows = $derived(
		buildLotRows(lots, storagePoints.points, Date.now(), itemsById, selfPurchasedRefs)
	);
	const balanceByLotRef = $derived(new Map(lots.map((l) => [l.lot_ref, l])));

	// "ซื้อเอง" switch of the lots tab. A choice is remembered for that item only; otherwise the
	// switch follows the table's filter.
	let selfOnlyChoice = $state<{ itemId: string; value: boolean } | null>(null);
	const selfOnly = $derived(
		row !== undefined && selfOnlyChoice?.itemId === row._id
			? selfOnlyChoice.value
			: selfPurchasedFilter
	);
	// Keep each lot's place in the consumption order when the list is narrowed.
	const shownLots = $derived(
		lotRows
			.map((lot, index) => ({ lot, order: index + 1 }))
			.filter(({ lot }) => !selfOnly || lot.isSelfPurchased)
	);

	const TAB_TRIGGER_CLASS =
		'min-h-8 text-sm font-semibold text-primary hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-xs';

	const ACTIONS = [
		{ kind: 'receive', label: 'รับเข้า', icon: ArrowDownToLine },
		{ kind: 'distribute', label: 'เบิกจ่าย', icon: ArrowUpFromLine },
		{ kind: 'adjust', label: 'ปรับยอด', icon: SlidersHorizontal }
	] as const;
</script>

<Sheet.Root bind:open>
	<Sheet.Content
		side="right"
		class="flex h-[100dvh] w-full flex-col gap-0 overflow-hidden border-0 p-0 pb-[env(safe-area-inset-bottom)] sm:max-w-none md:w-[36rem] md:border-l"
	>
		{#if row}
			<Sheet.Header class="shrink-0 space-y-3 border-b border-slate-200/80 p-4 pr-12 text-left">
				<Sheet.Title class="flex items-center gap-2 text-xl font-bold text-slate-900">
					<Boxes class="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
					{row.name}
				</Sheet.Title>
				<Sheet.Description class="sr-only">
					ล็อต ประวัติการเคลื่อนไหว และตั้งค่าเกณฑ์ของ {row.name}
				</Sheet.Description>

				<dl class="grid grid-cols-3 gap-2">
					<div class="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5">
						<dt class="text-xs text-slate-500">คงเหลือ</dt>
						<dd class="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
							{row.qtyOnHand}
							<span class="text-xs font-normal text-slate-500">{row.unitLabel}</span>
						</dd>
						{#if row.usableNote}
							<dd class="mt-0.5 text-xs font-semibold text-red-800 tabular-nums">
								{row.usableNote}
							</dd>
						{/if}
						{#if row.selfPurchasedQty && qtyGt(row.selfPurchasedQty, 0)}
							<dd class="mt-0.5 text-xs font-medium text-sky-900 tabular-nums">
								ซื้อเอง {row.selfPurchasedQty}
								{row.unitLabel}
							</dd>
						{/if}
					</div>
					<div class="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5">
						<dt class="text-xs text-slate-500">เกณฑ์</dt>
						<dd class="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
							{#if row.reorderThreshold !== null}
								{row.reorderThreshold}
								<span class="text-xs font-normal text-slate-500">{row.unitLabel}</span>
							{:else}
								<span class="text-slate-400">—</span>
							{/if}
						</dd>
					</div>
					<div class="rounded-xl border border-slate-200/80 bg-slate-50 p-2.5">
						<dt class="text-xs text-slate-500">พอใช้</dt>
						<dd class="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
							{#if row.coverDays !== null}
								~{row.coverDays} <span class="text-xs font-normal text-slate-500">วัน</span>
							{:else}
								<span class="text-slate-400">—</span>
							{/if}
						</dd>
					</div>
				</dl>

				{#if canChange}
					<div class="grid grid-cols-3 gap-2">
						{#each ACTIONS as action (action.kind)}
							{@const isDis = offline || (action.kind === 'distribute' && !canDistribute)}
							{@const btnTitle = offline
								? OFFLINE_HINT
								: action.kind === 'distribute' && !canDistribute
									? DISTRIBUTE_FORBIDDEN_HINT
									: undefined}
							<DisabledReason reason={isDis ? btnTitle : undefined}>
								<Button
									type="button"
									variant={action.kind === 'receive' ? 'default' : 'outline'}
									aria-label="{action.label} {row.name}"
									class="min-h-11 gap-1.5 rounded-lg px-2 text-sm font-semibold {action.kind ===
									'receive'
										? 'bg-[#0A2647] text-white hover:bg-[#051930]'
										: 'border-slate-300 bg-white text-slate-800 shadow-2xs'}"
									disabled={isDis}
									onclick={() => onaction(action.kind)}
								>
									<action.icon class="h-4 w-4" aria-hidden="true" />
									{action.label}
								</Button>
							</DisabledReason>
						{/each}
					</div>
				{/if}
			</Sheet.Header>

			{#key row._id}
				<Tabs.Root value="lots" class="flex min-h-0 flex-1 flex-col gap-0">
					<Tabs.List class="mx-4 mt-3 h-10 w-auto shrink-0 self-stretch bg-primary-muted p-1">
						<Tabs.Trigger value="lots" class={TAB_TRIGGER_CLASS}>ล็อต</Tabs.Trigger>
						<Tabs.Trigger value="history" class={TAB_TRIGGER_CLASS}>ประวัติ</Tabs.Trigger>
						<Tabs.Trigger value="settings" class={TAB_TRIGGER_CLASS}>ตั้งค่าเกณฑ์</Tabs.Trigger>
					</Tabs.List>

					<div class="min-h-0 flex-1 overflow-y-auto p-4">
						<Tabs.Content value="lots">
							<div class="mb-3 flex min-h-11 items-center gap-2.5 px-1">
								<Switch
									id="lots-self-purchased"
									checked={selfOnly}
									onCheckedChange={(v) => (selfOnlyChoice = { itemId: row._id, value: v })}
								/>
								<Label for="lots-self-purchased" class="cursor-pointer text-sm text-slate-700">
									เฉพาะล็อตที่ซื้อเอง
								</Label>
							</div>
							{#if shownLots.length === 0}
								<p class="py-10 text-center text-sm font-medium text-slate-500">
									{selfOnly ? 'ไม่มีล็อตที่ซื้อเอง' : 'ไม่มีล็อตคงเหลือ'}
								</p>
							{:else}
								<ul class="space-y-2">
									{#each shownLots as { lot, order } (lot.lotRef)}
										{@const blocked = lot.isExpired || lot.isNegative}
										<li
											class="rounded-xl border bg-white p-3 shadow-2xs {blocked
												? 'border-red-200'
												: lot.isNext
													? 'border-primary/40'
													: 'border-slate-200/80'}"
										>
											<div class="flex items-start gap-2.5">
												{#if blocked}
													<span
														class="flex size-7 shrink-0 items-center justify-center rounded-full border border-red-200 bg-red-50 text-red-700"
													>
														<TriangleAlert class="size-4" aria-hidden="true" />
														<span class="sr-only">ห้ามเบิกจากล็อตนี้</span>
													</span>
												{:else}
													<span
														class="flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums {lot.isNext
															? 'bg-primary text-primary-foreground'
															: 'bg-primary-muted text-primary'}"
													>
														<span class="sr-only">ลำดับเบิกที่</span>{order}
													</span>
												{/if}

												<div class="min-w-0 flex-1">
													<div class="flex flex-wrap items-start justify-between gap-2">
														<div>
															<p class="flex items-baseline gap-1.5">
																<span class="text-base font-bold text-slate-900 tabular-nums"
																	>{lot.qty}</span
																>
																<span class="text-xs text-slate-500">{unitLabel(lot.unit)}</span>
															</p>
															<p class="text-xs font-semibold text-slate-600 tabular-nums">
																{lot.lotNo ?? 'ไม่มีเลขล็อต'}
															</p>
														</div>
														<div class="flex flex-wrap items-center justify-end gap-1.5">
															{#if lot.isNegative}
																<span class={BADGE.critical}>ยอดติดลบ ต้องแก้ยอด</span>
															{:else if lot.isExpired}
																<span class={BADGE.critical}>หมดอายุ ต้องปรับยอดออก</span>
															{:else if lot.isNext}
																<Tooltip.Provider delayDuration={200}>
																	<Tooltip.Root>
																		<Tooltip.Trigger>
																			{#snippet child({ props })}
																				<button
																					{...props}
																					type="button"
																					class="{BADGE.next} inline-flex cursor-help items-center gap-1 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:outline-none"
																				>
																					เบิกถัดไป
																					<Info class="size-3.5" aria-hidden="true" />
																				</button>
																			{/snippet}
																		</Tooltip.Trigger>
																		<Tooltip.Content
																			side="bottom"
																			class="max-w-64 text-sm leading-relaxed"
																		>
																			ถ้ากดเบิกตอนนี้ ระบบจะตัดของจากล็อตนี้ก่อน
																			ถ้าจำนวนเกินที่ล็อตนี้มี จะตัดต่อจากล็อตลำดับถัดไป
																			<span class="mt-1 block opacity-80"
																				>ล็อตที่ใกล้หมดอายุหรืออยู่ในคลังนานกว่าจะได้ออกก่อน
																				ส่วนล็อตที่หมดอายุแล้วระบบจะไม่เบิกให้</span
																			>
																		</Tooltip.Content>
																	</Tooltip.Root>
																</Tooltip.Provider>
															{/if}
															{#if lot.expiryState === 'expiring' && !blocked}
																<span class={BADGE.warning}>ใกล้หมดอายุ</span>
															{/if}
															{#if lot.isSelfPurchased}
																<span class={BADGE.info}>ซื้อเอง</span>
															{/if}
														</div>
													</div>

													<dl
														class="mt-2 grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 text-sm text-slate-700"
													>
														<dt class="text-xs text-slate-500">วันหมดอายุ</dt>
														<dd class="tabular-nums">
															{#if lot.expiry}
																<span class="font-semibold text-slate-900">{lot.expiry}</span>
																{#if lot.expiryRelative}
																	<span class="ml-1 {LOT_EXPIRY_CLASS[lot.expiryState ?? 'ok']}"
																		>({lot.expiryRelative})</span
																	>
																{/if}
															{:else}
																<span class="text-slate-500">ไม่ระบุ</span>
															{/if}
														</dd>

														{#if lot.inStock}
															<dt class="text-xs text-slate-500">อยู่ในคลัง</dt>
															<dd class="tabular-nums">{lot.inStock}</dd>
														{/if}

														{#if lot.producedDate}
															<dt class="text-xs text-slate-500">วันผลิต</dt>
															<dd class="tabular-nums">{lot.producedDate}</dd>
														{/if}

														{#if lot.storageName}
															<dt class="text-xs text-slate-500">จุดเก็บ</dt>
															<dd>
																{lot.storageName}
																{#if lot.storageTypes}
																	<span class="block text-xs text-slate-500"
																		>เก็บได้: {lot.storageTypes}</span
																	>
																{/if}
															</dd>
														{/if}

														{#if !blocked && !lot.expiry}
															<dt class="text-xs text-slate-500">ลำดับเพราะ</dt>
															<dd class="text-primary">{lot.reason}</dd>
														{/if}
													</dl>

													{#if lot.isNegative}
														<p class="mt-1.5 text-xs font-medium text-red-800">{lot.reason}</p>
													{/if}

													{#if canChange && !lot.isNegative}
														{@const balance = balanceByLotRef.get(lot.lotRef)}
														{#if balance}
															<LotFractionWriteOff lot={balance} {offline} />
														{/if}
													{/if}
												</div>
											</div>
										</li>
									{/each}
								</ul>
							{/if}
						</Tabs.Content>

						<Tabs.Content value="history">
							<LedgerTable filterItemId={row._id} />
						</Tabs.Content>

						<Tabs.Content value="settings">
							<ItemPolicyPanel itemId={row._id} itemName={row.name} {shelterCode} />
						</Tabs.Content>
					</div>
				</Tabs.Root>
			{/key}
		{:else}
			<Sheet.Title class="sr-only">รายละเอียดสินค้า</Sheet.Title>
			<Sheet.Description class="sr-only">ไม่พบสินค้าที่เลือก</Sheet.Description>
		{/if}
	</Sheet.Content>
</Sheet.Root>
