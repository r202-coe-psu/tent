<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Calendar from '@lucide/svelte/icons/calendar';
	import CheckCircle from '@lucide/svelte/icons/check-circle';
	import Plus from '@lucide/svelte/icons/plus';
	import QrCode from '@lucide/svelte/icons/qr-code';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Users from '@lucide/svelte/icons/users';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import BookingTicketView from './booking-ticket.svelte';
	import TicketRetentionNotice from './ticket-retention-notice.svelte';
	import {
		type StoredTicket,
		clearStoredTickets,
		getStoredTickets,
		removeStoredTicket
	} from '../data/ticket-storage';
	import { syncStoredTicketStatuses } from '../application/ticket-sync';
	import { langState } from '$lib/states/i18n.svelte';
	import { PUBLIC_TICKET_HISTORY_I18N } from '$lib/constants/i18n';
	import { getTranslation } from '$lib/utils/i18n';
	import { formatDisplayDateTime } from '$lib/utils/date';

	interface Props {
		onNewBooking?: () => void;
		onTicketsChange?: () => void;
	}

	const { onNewBooking, onTicketsChange }: Props = $props();

	const copy = $derived(getTranslation(PUBLIC_TICKET_HISTORY_I18N, langState.current));

	let tickets = $state<StoredTicket[]>([]);
	let selectedTicket = $state<StoredTicket | null>(null);
	let clearDialogOpen = $state(false);

	onMount(() => {
		tickets = getStoredTickets();
		void syncAllStatus();
	});

	async function syncAllStatus() {
		const { verified } = await syncStoredTicketStatuses();
		if (verified.length === 0) return;
		tickets = getStoredTickets();
		if (selectedTicket && !tickets.some((t) => t.code === selectedTicket?.code)) {
			selectedTicket = null;
		}
		onTicketsChange?.();
		toast.info(copy.ticketsClaimedToast);
	}

	function handleRemove(code: string, e?: MouseEvent) {
		e?.stopPropagation();
		if (confirm(copy.confirmRemove)) {
			removeStoredTicket(code);
			tickets = getStoredTickets();
			if (selectedTicket?.code === code) {
				selectedTicket = null;
			}
			onTicketsChange?.();
		}
	}

	function handleClearDevice() {
		clearDialogOpen = false;
		clearStoredTickets();
		tickets = [];
		selectedTicket = null;
		onTicketsChange?.();
		toast.success(copy.clearedDeviceToast);
	}

	function handleConfirmVerified(code: string, e?: MouseEvent) {
		e?.stopPropagation();
		if (confirm(copy.confirmVerified)) {
			removeStoredTicket(code);
			tickets = getStoredTickets();
			if (selectedTicket?.code === code) {
				selectedTicket = null;
			}
			onTicketsChange?.();
			toast.success(copy.verifiedToast);
		}
	}

	function formatDate(dateStr: string): string {
		return formatDisplayDateTime(dateStr, langState.current === 'en' ? 'en' : 'th');
	}
</script>

<div class="space-y-6">
	{#if selectedTicket}
		<div class="space-y-4">
			<button
				type="button"
				onclick={() => (selectedTicket = null)}
				class="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
			>
				<ArrowLeft class="size-4" />
				<span>{copy.backToList}</span>
			</button>

			<BookingTicketView ticket={selectedTicket} showSuccessHeader={false} />
		</div>
	{:else if tickets.length === 0}
		<div class="flex flex-col gap-4">
			<h2 class="text-lg font-bold text-foreground">{copy.title}</h2>
			<div class="rounded-2xl border border-dashed border-border bg-card px-4 py-8 text-center">
				<div
					class="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground"
				>
					<QrCode class="size-6" />
				</div>
				<p class="text-sm font-bold text-foreground">{copy.emptyTitle}</p>
				<p class="mt-1 text-xs text-muted-foreground">
					{copy.emptyDesc}
				</p>
				{#if onNewBooking}
					<div class="mt-5">
						<Button onclick={onNewBooking} class="min-h-11 font-semibold">
							<Plus class="mr-1.5 size-4" />
							<span>{copy.startBooking}</span>
						</Button>
					</div>
				{/if}
			</div>
		</div>
	{:else}
		<div class="space-y-4">
			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div class="min-w-0">
					<h2 class="text-lg font-bold text-foreground">{copy.title}</h2>
					<p class="text-xs text-muted-foreground">
						{copy.subtitle}
					</p>
				</div>
				<div class="flex flex-col gap-2 sm:shrink-0 sm:flex-row sm:items-center">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-11 min-h-11 w-full gap-1.5 text-muted-foreground hover:text-destructive sm:h-8 sm:min-h-0 sm:w-auto"
						onclick={() => (clearDialogOpen = true)}
					>
						<Trash2 class="size-4" />
						<span>{copy.clearDevice}</span>
					</Button>
					{#if onNewBooking}
						<Button
							size="sm"
							onclick={onNewBooking}
							class="h-11 min-h-11 w-full gap-1.5 font-semibold sm:h-8 sm:min-h-0 sm:w-auto"
						>
							<Plus class="size-4" />
							<span>{copy.newBooking}</span>
						</Button>
					{/if}
				</div>
			</div>
			<TicketRetentionNotice />
			<div class="grid gap-3">
				{#each tickets as t (t.code)}
					<div
						role="button"
						tabindex="0"
						onclick={() => (selectedTicket = t)}
						onkeydown={(e) => {
							// A key pressed on a button inside the card belongs to that button.
							if (e.target !== e.currentTarget) return;
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								selectedTicket = t;
							}
						}}
						class="flex cursor-pointer flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs transition-all hover:border-primary/50 hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
					>
						<div class="min-w-0 flex-1 space-y-1.5">
							<div class="flex flex-wrap items-center gap-2">
								<span
									class="rounded-full {t.shelter_code === 'unassigned' ||
									t.type === 'unassigned_queue'
										? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
										: 'bg-primary/10 text-primary'} px-2 py-0.5 text-2xs font-bold"
								>
									{t.shelter_code === 'unassigned' || t.type === 'unassigned_queue'
										? copy.unassignedBadge
										: t.code}
								</span>
								<!-- No name on the device (#1516 C-FR-4): shelter, time and members tell slips apart. -->
								<span class="text-sm font-bold text-foreground">
									{t.shelter_code === 'unassigned' || t.type === 'unassigned_queue'
										? copy.unassignedShelter
										: t.shelter_name || t.shelter_code}
								</span>
							</div>

							<div
								class="flex flex-col gap-1 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-1"
							>
								{#if t.booked_at}
									<span class="flex items-center gap-1">
										<Calendar class="size-3.5 shrink-0" />
										{formatDate(t.booked_at)}
									</span>
								{/if}
								{#if t.member_count}
									<span class="flex items-center gap-1">
										<Users class="size-3.5 shrink-0" />
										{copy.memberCount(t.member_count)}
									</span>
								{/if}
							</div>
						</div>

						<div
							class="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3 sm:shrink-0 sm:gap-2 sm:border-0 sm:pt-0"
						>
							<Button
								type="button"
								size="sm"
								class="h-11 min-h-11 flex-1 gap-1 px-2.5 text-xs font-semibold sm:h-8 sm:min-h-0 sm:flex-none"
								onclick={() => (selectedTicket = t)}
							>
								<QrCode class="size-3.5" />
								<span>{copy.viewQr}</span>
							</Button>
							<Button
								type="button"
								variant="secondary"
								size="sm"
								title={copy.markVerifiedTitle}
								class="h-11 min-h-11 flex-1 gap-1 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 sm:h-8 sm:min-h-0 sm:flex-none dark:text-emerald-300 dark:hover:bg-emerald-950/50"
								onclick={(e) => handleConfirmVerified(t.code, e)}
							>
								<CheckCircle class="size-3.5 text-emerald-600" />
								<span>{copy.markVerified}</span>
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label={copy.removeAria}
								class="h-11 min-h-11 shrink-0 text-muted-foreground hover:text-destructive sm:h-8 sm:min-h-0"
								onclick={(e) => handleRemove(t.code, e)}
							>
								<Trash2 class="size-4" />
							</Button>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>

<AlertDialog.Root bind:open={clearDialogOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{copy.clearDeviceTitle}</AlertDialog.Title>
			<AlertDialog.Description>{copy.clearDeviceDesc}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{copy.clearDeviceCancel}</AlertDialog.Cancel>
			<AlertDialog.Action
				class="bg-destructive text-white hover:bg-destructive/90"
				onclick={handleClearDevice}
			>
				{copy.clearDeviceConfirm}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
