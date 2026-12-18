<script lang="ts">
	import { enhance } from '$app/forms';
	import { toast } from 'svelte-sonner';
	import * as Card from '$lib/components/ui/card';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import * as Accordion from '$lib/components/ui/accordion';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { SubmitFunction } from '@sveltejs/kit';
	import {
		FOOTER_LOGO_PRIMARY_MAX,
		FOOTER_LOGO_TIER_LABEL,
		FOOTER_LOGO_TIERS,
		canBePrimary,
		matchesFooterLogoQuery,
		type FooterLogoRecord,
		type FooterLogoTier
	} from '../domain/footer-logo';
	import FooterLogoDialog from './footer-logo-dialog.svelte';
	import { logoActionResult } from './footer-logo-action';

	let {
		logos,
		rev,
		canEdit
	}: {
		logos: FooterLogoRecord[];
		rev: string;
		canEdit: boolean;
	} = $props();

	let dialogOpen = $state(false);
	let dialogKey = $state(0);
	let editing = $state<FooterLogoRecord | null>(null);
	let deleting = $state<FooterLogoRecord | null>(null);
	let pending = $state(false);

	const byTier = $derived(
		Object.fromEntries(
			FOOTER_LOGO_TIERS.map((tier) => [tier, logos.filter((logo) => logo.tier === tier)])
		) as Record<FooterLogoTier, FooterLogoRecord[]>
	);
	const primaryCount = $derived(byTier.primary.length);
	/** Collapsible tier groups (#1730); the long secondary list starts closed. */
	let openTiers = $state<string[]>(['primary']);

	let query = $state('');
	const searching = $derived(query.trim() !== '');
	const shown = $derived(
		Object.fromEntries(
			FOOTER_LOGO_TIERS.map((tier) => [
				tier,
				byTier[tier].filter((logo) => matchesFooterLogoQuery(logo, query))
			])
		) as Record<FooterLogoTier, FooterLogoRecord[]>
	);
	const matchCount = $derived(shown.primary.length + shown.secondary.length);

	/** Typing opens every group that has a match, so results are never hidden in a closed group. */
	function onSearch(value: string) {
		query = value;
		if (value.trim() === '') return;
		const withMatches = FOOTER_LOGO_TIERS.filter((tier) =>
			byTier[tier].some((logo) => matchesFooterLogoQuery(logo, value))
		);
		openTiers = [...new Set([...openTiers, ...withMatches])];
	}
	const TIER_HINT: Record<FooterLogoTier, string> = {
		primary: 'ตารางบนหน้าหลัก 2 แถว แถวละ 6',
		secondary: 'แถบเลื่อนอัตโนมัติใต้โลโก้หลัก · ไม่จำกัดจำนวน'
	};

	function openDialog(logo: FooterLogoRecord | null) {
		editing = logo;
		dialogKey += 1;
		dialogOpen = true;
	}

	const submitRow: SubmitFunction = () => {
		pending = true;
		return async ({ result, update }) => {
			pending = false;
			if (logoActionResult(result, toast)) deleting = null;
			await update({ reset: false });
		};
	};
</script>

{#snippet rowAction(
	action: string,
	logo: FooterLogoRecord,
	label: string,
	extra: Record<string, string>,
	disabled: boolean,
	icon: typeof Eye
)}
	{@const Icon = icon}
	<form method="POST" {action} use:enhance={submitRow}>
		<input type="hidden" name="rev" value={rev} />
		<input type="hidden" name="id" value={logo.id} />
		{#each Object.entries(extra) as [name, value] (name)}
			<input type="hidden" {name} {value} />
		{/each}
		<Button
			type="submit"
			variant="outline"
			size="icon"
			class="size-11"
			disabled={disabled || pending}
			title={label}
		>
			<Icon class="size-4" />
			<span class="sr-only">{label}</span>
		</Button>
	</form>
{/snippet}

{#snippet logoRow(logo: FooterLogoRecord, i: number, total: number)}
	<li class="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center">
		<div
			class="flex h-16 w-32 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-white p-2"
		>
			{#if logo.image_url}
				<img src={logo.image_url} alt={logo.alt_th} class="max-h-full max-w-full object-contain" />
			{:else}
				<span class="text-xs text-slate-500">ไม่มีรูป</span>
			{/if}
		</div>

		<div class="min-w-0 flex-1 space-y-1">
			<div class="flex flex-wrap items-center gap-2">
				<span class="text-sm text-slate-500 tabular-nums">#{logo.order}</span>
				<span class="font-semibold text-slate-900">{logo.alt_th}</span>
				{#if logo.is_published}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900"
					>
						<Eye class="size-3" /> แสดง
					</span>
				{:else}
					<span
						class="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600"
					>
						<EyeOff class="size-3" /> ซ่อน
					</span>
				{/if}
			</div>
			{#if logo.alt_en}
				<p class="truncate text-sm text-slate-500">{logo.alt_en}</p>
			{/if}
			{#if logo.link_url}
				<p class="truncate text-sm text-sky-700">{logo.link_url}</p>
			{/if}
		</div>

		{#if canEdit}
			<div class="flex flex-wrap items-center gap-2">
				{@render rowAction(
					'?/moveLogo',
					logo,
					searching ? 'ล้างคำค้นหาก่อนจัดลำดับ' : 'เลื่อนขึ้น',
					{ direction: 'up' },
					searching || i === 0,
					ArrowUp
				)}
				{@render rowAction(
					'?/moveLogo',
					logo,
					searching ? 'ล้างคำค้นหาก่อนจัดลำดับ' : 'เลื่อนลง',
					{ direction: 'down' },
					searching || i === total - 1,
					ArrowDown
				)}
				{@render rowAction(
					'?/toggleLogo',
					logo,
					logo.is_published ? 'ซ่อนโลโก้' : 'แสดงโลโก้',
					{ is_published: String(!logo.is_published) },
					false,
					logo.is_published ? EyeOff : Eye
				)}
				<Button
					variant="outline"
					size="icon"
					class="size-11"
					title="แก้ไข"
					onclick={() => openDialog(logo)}
				>
					<Pencil class="size-4" />
					<span class="sr-only">แก้ไข</span>
				</Button>
				<Button
					variant="outline"
					size="icon"
					class="size-11 text-red-600 hover:text-red-700"
					title="ลบ"
					onclick={() => (deleting = logo)}
				>
					<Trash2 class="size-4" />
					<span class="sr-only">ลบ</span>
				</Button>
			</div>
		{/if}
	</li>
{/snippet}

<Card.Root class="gap-0 overflow-hidden rounded-xl border border-slate-200/80 py-0 shadow-2xs">
	<Card.Content class="p-0">
		{#if !canEdit}
			<p
				class="mx-6 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
			>
				ดูได้อย่างเดียว — เฉพาะผู้ดูแลระบบ (System Admin) แก้ไขโลโก้ได้
			</p>
		{/if}

		{#if logos.length > 0 || canEdit}
			<!-- Toolbar: search left, add button right (#1730) -->
			<div class="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center">
				{#if logos.length > 0}
					<div class="relative w-full sm:max-w-sm">
						<Search
							class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
						/>
						<Input
							type="search"
							value={query}
							oninput={(event) => onSearch(event.currentTarget.value)}
							placeholder="ค้นหาชื่อหน่วยงาน (ไทย / English)"
							aria-label="ค้นหาโลโก้ตามชื่อหน่วยงาน"
							class="min-h-11 pr-11 pl-9 [&::-webkit-search-cancel-button]:appearance-none"
						/>
						{#if searching}
							<Button
								variant="ghost"
								size="icon"
								class="absolute top-1/2 right-0.5 size-10 -translate-y-1/2"
								title="ล้างคำค้นหา"
								onclick={() => onSearch('')}
							>
								<X class="size-4" />
								<span class="sr-only">ล้างคำค้นหา</span>
							</Button>
						{/if}
					</div>
					{#if searching}
						<p class="text-sm text-slate-500" aria-live="polite">
							พบ {matchCount} จาก {logos.length} รายการ · ปิดการจัดลำดับระหว่างค้นหา
						</p>
					{/if}
				{/if}
				{#if canEdit}
					<Button class="min-h-11 sm:ml-auto" onclick={() => openDialog(null)}>
						<Plus class="mr-1.5 size-4" /> เพิ่มโลโก้
					</Button>
				{/if}
			</div>
		{/if}

		{#if logos.length === 0}
			<p class="border-t border-slate-200/80 px-6 py-10 text-center text-sm text-slate-500">
				ยังไม่มีโลโก้ · ส่วนท้ายของหน้าเว็บสาธารณะจะไม่แสดงแถวโลโก้
			</p>
		{:else}
			<Accordion.Root type="multiple" bind:value={openTiers}>
				{#each FOOTER_LOGO_TIERS as tier (tier)}
					{@const list = shown[tier]}
					<Accordion.Item value={tier} class="border-b border-slate-200/80 last:border-b-0">
						<Accordion.Trigger
							class="items-center gap-3 rounded-none bg-slate-50 px-6 py-3 hover:bg-slate-100 hover:no-underline"
						>
							<span class="flex flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
								<span class="text-sm font-semibold text-slate-900">
									โลโก้{FOOTER_LOGO_TIER_LABEL[tier]}
									<span class="ml-1 font-normal text-slate-500 tabular-nums">
										{tier === 'primary'
											? `${primaryCount}/${FOOTER_LOGO_PRIMARY_MAX}`
											: `${byTier.secondary.length} รายการ`}{searching
											? ` · พบ ${list.length}`
											: ''}
									</span>
								</span>
								<span class="text-xs font-normal text-slate-500">{TIER_HINT[tier]}</span>
							</span>
						</Accordion.Trigger>
						<Accordion.Content class="pb-0 [&_p:not(:last-child)]:mb-0">
							{#if tier === 'primary' && primaryCount > FOOTER_LOGO_PRIMARY_MAX}
								<p
									class="mx-6 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
								>
									โลโก้หลักเกิน {FOOTER_LOGO_PRIMARY_MAX} รายการ — หน้าหลักแสดงเฉพาะ {FOOTER_LOGO_PRIMARY_MAX}
									รายการแรกที่เผยแพร่ ย้ายรายการที่เหลือเป็นโลโก้รอง
								</p>
							{/if}
							{#if list.length === 0}
								<p class="px-6 py-6 text-center text-sm text-slate-500">
									{#if searching}
										ไม่พบโลโก้{FOOTER_LOGO_TIER_LABEL[tier]}ที่ตรงกับ
										<strong class="font-semibold text-slate-700">{query.trim()}</strong>
									{:else}
										ยังไม่มีโลโก้{FOOTER_LOGO_TIER_LABEL[tier]}
									{/if}
								</p>
							{:else}
								<ul class="divide-y divide-slate-200/80 border-t border-slate-200/80">
									{#each list as logo, i (logo.id)}
										{@render logoRow(logo, i, list.length)}
									{/each}
								</ul>
							{/if}
						</Accordion.Content>
					</Accordion.Item>
				{/each}
			</Accordion.Root>
		{/if}
	</Card.Content>
</Card.Root>

{#if canEdit}
	{#key dialogKey}
		<FooterLogoDialog
			bind:open={dialogOpen}
			logo={editing}
			{rev}
			primaryAvailable={canBePrimary(logos, editing?.id)}
			onSaved={(tier) => {
				if (!openTiers.includes(tier)) openTiers = [...openTiers, tier];
			}}
		/>
	{/key}

	<AlertDialog.Root
		open={deleting !== null}
		onOpenChange={(open) => {
			if (!open) deleting = null;
		}}
	>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>ยืนยันที่จะลบโลโก้</AlertDialog.Title>
				<AlertDialog.Description>
					<strong class="font-semibold text-slate-900">{deleting?.alt_th}</strong>
					จะถูกลบพร้อมรูป และหายจากส่วนท้ายของหน้าเว็บสาธารณะทันที
				</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>ยกเลิก</AlertDialog.Cancel>
				<form method="POST" action="?/deleteLogo" use:enhance={submitRow}>
					<input type="hidden" name="rev" value={rev} />
					<input type="hidden" name="id" value={deleting?.id ?? ''} />
					<Button type="submit" variant="destructive" disabled={pending}>ยืนยัน</Button>
				</form>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}
