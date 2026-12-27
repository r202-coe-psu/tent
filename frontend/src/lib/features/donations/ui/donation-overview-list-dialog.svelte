<script lang="ts">
	import { untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import Search from '@lucide/svelte/icons/search';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import type { OverviewSlip } from '../domain/donation-overview';
	import DialogHeader from './donation-overview-dialog-header.svelte';
	import SlipRow from './donation-overview-slip-row.svelte';
	import {
		searchSlips,
		slipDays,
		slipsByWindow,
		windowKey,
		type LineName
	} from './donation-overview-view';

	interface Props {
		title: string;
		slips: readonly OverviewSlip[];
		/** Opens on the day of this slip, scrolled to its window. */
		start?: OverviewSlip;
		today: string;
		lineName: LineName;
		onOpen: (slip: OverviewSlip) => void;
		onClose: () => void;
	}

	let { title, slips, start, today, lineName, onOpen, onClose }: Props = $props();

	const id = $props.id();
	let query = $state('');
	let picked = $state<string | null>(untrack(() => start?.appointment.day ?? null));

	const found = $derived(searchSlips(slips, query));
	const days = $derived(slipDays(slips, found, today));
	// The list is refetched while open: a day whose last slip is gone falls back to every day.
	const day = $derived(days.some((d) => d.day === picked) ? picked : null);
	// Bookings may span a month: past the first days, the rest goes into one menu.
	const shownDays = $derived(days.length > 3 ? days.slice(0, 2) : days);
	const otherDays = $derived(days.slice(shownDays.length));
	const otherPicked = $derived(otherDays.find((d) => d.day === day));
	const windows = $derived(
		slipsByWindow(day ? found.filter((slip) => slip.appointment.day === day) : found, today)
	);

	const dayClass = (active: boolean) =>
		`h-11 shrink-0 rounded-lg px-3.5 text-sm font-semibold ${
			active
				? 'border-primary bg-primary text-white hover:bg-primary hover:text-white'
				: 'border-slate-300 bg-white text-slate-700'
		}`;

	const startKey = untrack(() => (start ? windowKey(start.appointment) : null));
	// Moves only the list, once on opening: `scrollIntoView` would also scroll the popup around it.
	const scrollToStart: Attachment<HTMLElement> = (list) => {
		const window = [...list.querySelectorAll<HTMLElement>('[data-window]')].find(
			(node) => node.dataset.window === startKey
		);
		if (window) list.scrollTop = window.offsetTop;
	};
</script>

{#snippet dayButton(value: string | null, label: string, count: number)}
	<Button
		variant="outline"
		aria-pressed={day === value}
		class={dayClass(day === value)}
		onclick={() => (picked = value)}
	>
		{label} <span class="font-medium">· {count} ใบ</span>
	</Button>
{/snippet}

<Dialog.Root open onOpenChange={(open) => !open && onClose()}>
	<Dialog.Content
		class="top-4 flex h-[calc(100dvh-2rem)] translate-y-0 flex-col gap-4 overflow-hidden rounded-2xl bg-white p-4 text-base text-slate-700 tabular-nums shadow-md ring-0 sm:top-12 sm:h-[calc(100dvh-6rem)] sm:max-w-[760px] sm:p-6 [&>[data-slot=dialog-close]]:hidden"
	>
		<DialogHeader title="{title} · {slips.length} ใบ" description="เลือกวัน หรือค้นหาใบบริจาค" />
		<div class="flex flex-col gap-1.5">
			<Label for="{id}-search" class="text-sm font-semibold text-slate-700">ค้นหา</Label>
			<div class="relative">
				<Search
					class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
					aria-hidden="true"
				/>
				<Input
					id="{id}-search"
					type="search"
					autocomplete="off"
					placeholder="ชื่อ เบอร์โทร ทะเบียนรถ หรือเลขใบ"
					bind:value={query}
					class="h-11 rounded-lg bg-white pl-9 text-sm"
				/>
			</div>
		</div>
		{#if days.length > 1 || day}
			<div role="group" aria-label="เลือกวัน" class="flex shrink-0 flex-wrap gap-2">
				{@render dayButton(null, 'ทุกวัน', found.length)}
				{#each shownDays as option (option.day)}
					{@render dayButton(option.day, option.label, option.count)}
				{/each}
				{#if otherDays.length > 0}
					<Select.Root
						type="single"
						bind:value={() => otherPicked?.day ?? '', (value) => value && (picked = value)}
					>
						<Select.Trigger
							aria-label="เลือกวันอื่นที่มีนัด"
							class="data-placeholder:text-sm data-placeholder:text-slate-700 data-[size=default]:h-11 {dayClass(
								otherPicked !== undefined
							)} {otherPicked ? '[&_svg]:text-white' : ''}"
						>
							{#if otherPicked}
								<span>
									{otherPicked.label} <span class="font-medium">· {otherPicked.count} ใบ</span>
								</span>
							{:else}
								<span>วันอื่น <span class="font-medium">· อีก {otherDays.length} วัน</span></span>
							{/if}
						</Select.Trigger>
						<Select.Content>
							{#each otherDays as option (option.day)}
								<Select.Item
									value={option.day}
									label="{option.label} · {option.count} ใบ"
									class="min-h-11 tabular-nums"
								/>
							{/each}
						</Select.Content>
					</Select.Root>
				{/if}
			</div>
		{/if}
		<!-- `relative` keeps the `sr-only` texts of the rows inside the scroll area. -->
		<div class="relative min-h-0 flex-1 overflow-y-auto" {@attach scrollToStart}>
			{#if windows.length === 0}
				<p class="rounded-lg bg-slate-50 px-3 py-6 text-center text-sm text-slate-500">
					ไม่พบใบที่ตรงกับที่ค้นหา
				</p>
			{/if}
			<ul>
				{#each windows as window (window.key)}
					<li data-window={window.key} class="flex flex-col gap-2.5 pb-5">
						<h3 class="sticky top-0 bg-white py-1.5 font-semibold text-slate-900">
							{window.day} <span class="whitespace-nowrap">{window.time}</span>
							<span class="text-sm font-medium whitespace-nowrap text-slate-500">
								· {window.slips.length} ใบ
							</span>
						</h3>
						{#each window.slips as slip (slip.id)}
							<SlipRow {slip} {lineName} {onOpen} />
						{/each}
					</li>
				{/each}
			</ul>
		</div>
	</Dialog.Content>
</Dialog.Root>
