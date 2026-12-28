<script lang="ts">
	import type { PendingDonationRow } from '$lib/features/donations';
	import { useShelterOverview } from '../application/overview.svelte';
	import type { StockCardKey, StockGroupKey } from '../domain/stock-status';
	import type { TodoAreaKey } from '../domain/todo';
	import DonationSlipDialog from './donation-slip-dialog.svelte';
	import IncidentSection from './incident-section.svelte';
	import IncomingDonationsCard from './incoming-donations-card.svelte';
	import NumberCards from './number-cards.svelte';
	import ShiftGapsDialog from './shift-gaps-dialog.svelte';
	import StockDialog from './stock-dialog.svelte';
	import StockSection from './stock-section.svelte';
	import TodoDialog from './todo-dialog.svelte';
	import TodoSection from './todo-section.svelte';

	let { shelterCode }: { shelterCode: string } = $props();

	type Popup =
		| { kind: 'gaps' }
		| { kind: 'stock'; group: StockGroupKey; card: StockCardKey }
		| { kind: 'todo'; area: TodoAreaKey };

	let popup = $state.raw<Popup | null>(null);
	const close = () => (popup = null);
	/** Its own state: the slip also opens on top of the to-do popup, which must stay as it was. */
	let slipRow = $state.raw<PendingDonationRow | null>(null);

	const overview = useShelterOverview({
		shelterCode: () => shelterCode,
		withIncomingStock: () => popup?.kind === 'stock'
	});

	const openArea = $derived.by(() => {
		if (popup?.kind !== 'todo') return null;
		const { area } = popup;
		const state = overview.todo.find(({ key }) => key === area)?.state;
		return state?.status === 'ready' ? state.data : null;
	});
</script>

<div class="space-y-6 px-4 py-5 sm:px-6">
	{#if overview.refreshFailed}
		<p role="status" class="text-sm text-amber-800">อัปเดตล่าสุดไม่สำเร็จ กำลังแสดงข้อมูลเดิม</p>
	{/if}

	<div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
		<div class="space-y-6">
			<NumberCards {overview} onshowgaps={() => (popup = { kind: 'gaps' })} />
			<StockSection
				group="goods"
				state={overview.stock}
				thresholdsIncomplete={overview.peopleCountFailed}
				onshow={(card) => (popup = { kind: 'stock', group: 'goods', card })}
			/>
		</div>
		<IncomingDonationsCard state={overview.donations} onshow={(row) => (slipRow = row)} />
	</div>

	<StockSection
		group="food"
		state={overview.stock}
		thresholdsIncomplete={overview.peopleCountFailed}
		onshow={(card) => (popup = { kind: 'stock', group: 'food', card })}
	/>
	<IncidentSection state={overview.incidents} now={overview.now} />
	<TodoSection
		areas={overview.todo}
		now={overview.now}
		onshow={(area) => (popup = { kind: 'todo', area })}
	/>
</div>

{#if popup?.kind === 'gaps' && overview.volunteers.status === 'ready'}
	<ShiftGapsDialog gaps={overview.volunteers.data.gaps} onclose={close} />
{:else if popup?.kind === 'stock' && overview.stock.status === 'ready'}
	<StockDialog
		group={popup.group}
		card={popup.card}
		rows={overview.stock.data[popup.group].cards[popup.card]}
		incoming={overview.incomingStock}
		unitLabel={overview.unitLabel}
		onclose={close}
	/>
{:else if openArea}
	<TodoDialog
		area={openArea}
		now={overview.now}
		onclose={close}
		onshowdonation={(taskId) => (slipRow = overview.donationOfTask(taskId) ?? null)}
	/>
{/if}
{#if slipRow}
	<DonationSlipDialog slip={overview.slip(slipRow)} onclose={() => (slipRow = null)} />
{/if}
