<script lang="ts">
	import type { SuperForm } from 'sveltekit-superforms';
	import type { SuperFormData } from 'sveltekit-superforms/client';
	import type { Zone, Shelter, ZoneType } from '../domain/schema';
	import { ZONE_TYPE_LABELS } from '../domain/schema';
	import {
		canDeleteZone,
		isOpenZone,
		sumClosedZoneCapacity,
		sumOpenZoneCapacity
	} from '../domain/zone-capacity';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Form from '$lib/components/ui/form/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { toast } from 'svelte-sonner';
	import { ulid } from '$lib/db/ulid';
	import { useCloseZone, useReopenZone } from '../application/queries';
	import type { ZoneTransitionResponse } from '../data/shelters.api';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	let {
		form,
		formData,
		shelterCode = '',
		savedZoneCodes = [],
		onZoneTransitioned,
		disabled = false
	}: {
		form: SuperForm<Shelter>;
		formData: SuperFormData<Shelter>;
		shelterCode?: string;
		savedZoneCodes?: readonly string[];
		onZoneTransitioned?: (result: ZoneTransitionResponse) => void;
		disabled?: boolean;
	} = $props();

	const ZONE_COLORS = ['#0A2647', '#0284C7', '#0D9488', '#D97706', '#7C3AED', '#DB2777'];

	const zoneTypeOptions: { value: ZoneType; label: string }[] = (
		Object.keys(ZONE_TYPE_LABELS) as ZoneType[]
	).map((value) => ({ value, label: ZONE_TYPE_LABELS[value] }));

	const zones = $derived($formData.zones ?? []);
	const openZones = $derived(zones.filter(isOpenZone));
	const totalCapacity = $derived(sumOpenZoneCapacity(zones));
	const closedCapacity = $derived(sumClosedZoneCapacity(zones));
	const totalArea = $derived(openZones.reduce((sum, z) => sum + (Number(z.area_m2) || 0), 0));

	function zoneColor(code: string) {
		const index = zones.findIndex((z) => z.code === code);
		return ZONE_COLORS[Math.max(index, 0) % ZONE_COLORS.length];
	}

	const closeZoneMutation = useCloseZone();
	const reopenZoneMutation = useReopenZone();
	const zoneActionPending = $derived(closeZoneMutation.isPending || reopenZoneMutation.isPending);

	let confirmAction = $state<'close' | 'reopen' | null>(null);
	let confirmZoneCode = $state('');
	let confirmReason = $state('');
	const confirmOpen = $derived(confirmAction !== null);
	const confirmZoneName = $derived(
		zones.find((z) => z.code === confirmZoneCode)?.name?.trim() || confirmZoneCode
	);

	function openConfirm(action: 'close' | 'reopen', zoneCode: string) {
		if (!shelterCode) {
			toast.error(
				action === 'close' ? 'บันทึกศูนย์พักพิงก่อนปิดโซน' : 'บันทึกศูนย์พักพิงก่อนเปิดโซน'
			);
			return;
		}
		if (!savedZoneCodes.includes(zoneCode)) {
			toast.error(
				action === 'close'
					? 'โซนนี้ยังไม่ได้บันทึก — กด「บันทึกข้อมูลทั่วไป」ก่อนจึงปิดโซนได้ หรือลบโซนนี้แทน'
					: 'โซนนี้ยังไม่ได้บันทึก — กด「บันทึกข้อมูลทั่วไป」ก่อนจึงเปิดโซนได้'
			);
			return;
		}
		confirmAction = action;
		confirmZoneCode = zoneCode;
		confirmReason = '';
	}

	function cancelConfirm() {
		confirmAction = null;
		confirmZoneCode = '';
		confirmReason = '';
	}

	function setZoneStatus(zoneCode: string, status: Zone['status']) {
		$formData.zones = $formData.zones.map((z) => (z.code === zoneCode ? { ...z, status } : z));
		cancelConfirm();
	}

	function afterTransition(result: ZoneTransitionResponse, status: Zone['status']) {
		if (onZoneTransitioned) {
			onZoneTransitioned(result);
			cancelConfirm();
		} else {
			setZoneStatus(result.zoneCode, status);
		}
	}

	function withZoneName(label: string, name: string | null | undefined): string {
		const trimmed = name?.trim();
		return trimmed ? `${label} — ${trimmed}` : label;
	}

	function submitConfirm() {
		if (!confirmAction || !confirmZoneCode) return;
		const zoneCode = confirmZoneCode;
		if (confirmAction === 'close') {
			closeZoneMutation.mutate(
				{
					code: shelterCode,
					zoneCode,
					zoneName: confirmZoneName,
					reason: confirmReason.trim() || undefined
				},
				{ onSuccess: (result) => afterTransition(result, 'closed'), onError: cancelConfirm }
			);
		} else {
			reopenZoneMutation.mutate(
				{ code: shelterCode, zoneCode, zoneName: confirmZoneName },
				{ onSuccess: (result) => afterTransition(result, 'active'), onError: cancelConfirm }
			);
		}
	}

	function onStatusChange(zone: Zone, value: string) {
		const next = value === 'closed' ? 'closed' : 'active';
		if (next === (zone.status ?? 'active')) return;
		openConfirm(next === 'closed' ? 'close' : 'reopen', zone.code);
	}

	function addNewZone() {
		let newCode = `Z${zones.length + 1}`;
		while (zones.some((z: Zone) => z.code === newCode)) {
			newCode = `Z${ulid()}`;
		}
		$formData.zones = [
			...zones,
			{
				code: newCode,
				name: '',
				capacity: 0,
				type: 'general' as ZoneType,
				status: 'active' as const,
				closed_at: null,
				closed_by: null,
				reopened_at: null,
				reopened_by: null,
				reason: null
			}
		];
	}

	function deleteZone(code: string) {
		$formData.zones = $formData.zones.filter((z: Zone) => z.code !== code);
	}

	let shortNameDrafts = $state<Record<string, string>>({});

	function numberOrNull(value: string) {
		return value === '' ? null : Number(value);
	}
</script>

<section id="zones" class="space-y-4" data-testid="zones-section">
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div class="min-w-0 space-y-0.5">
			<h3 class="text-base font-bold text-[#0A2647]">โซนที่พักและความจุ</h3>
			<p class="text-xs text-slate-500">
				แก้ความจุ ปิด/เปิด เพิ่ม-ลบโซน — ความจุรวมคำนวณใหม่ทันที · ความจุของศูนย์ =
				ผลรวมความจุโซนที่เปิดอยู่ · ไม่ต้องกรอกความจุศูนย์แยก · ทุกศูนย์มี "โซนปกติ" อย่างน้อย 1 โซน
			</p>
		</div>
		<div class="text-right" data-testid="zones-total-capacity">
			<p class="text-xs text-slate-500">ความจุรวม</p>
			<p class="text-3xl leading-none font-bold text-[#0A2647] tabular-nums">
				{totalCapacity}
				<span class="text-sm font-semibold text-slate-500">คน</span>
			</p>
		</div>
	</div>

	{#if totalCapacity > 0}
		<div class="flex h-2 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
			{#each openZones as zone (zone.code)}
				{#if Number(zone.capacity) > 0}
					<div
						style:width="{(Number(zone.capacity) / totalCapacity) * 100}%"
						style:background-color={zoneColor(zone.code)}
					></div>
				{/if}
			{/each}
		</div>
	{/if}
	<ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
		{#each zones as zone (zone.code)}
			<li class="inline-flex items-center gap-1.5">
				<span
					class="h-2.5 w-2.5 rounded-sm"
					style:background-color={isOpenZone(zone) ? zoneColor(zone.code) : '#CBD5E1'}
				></span>
				<span class={isOpenZone(zone) ? '' : 'text-slate-400'}>
					{zone.name || zone.code} · {Number(zone.capacity) || 0}
					{#if !isOpenZone(zone)}(ปิด · ไม่นับ){/if}
				</span>
			</li>
		{/each}
	</ul>

	{#if openZones.length > 0 && totalCapacity === 0}
		<p
			class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
			data-testid="zones-warning"
		>
			ความจุรวมเป็น 0 — รับผู้เข้าพักเพิ่มไม่ได้
		</p>
	{:else if zones.length > 0 && openZones.length === 0}
		<p
			class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
			data-testid="zones-warning"
		>
			ทุกโซนปิดอยู่ ความจุรวมเป็น 0 — รับผู้เข้าพักเพิ่มไม่ได้ (ไม่บล็อกการบันทึก)
		</p>
	{/if}

	<div class="overflow-hidden rounded-xl border border-slate-200 bg-white">
		<div
			class="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_2.25rem] gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 md:grid"
		>
			<span>ชื่อโซน<span class="text-destructive">*</span></span>
			<span>ชื่อย่อ</span>
			<span>ประเภท</span>
			<span class="text-right">ความจุ (คน)<span class="text-destructive">*</span></span>
			<span class="text-right">พื้นที่ (ตร.ม.)</span>
			<span>สถานะ</span>
			<span></span>
		</div>

		{#each $formData.zones ?? [] as zone, index (zone.code)}
			{@const open = isOpenZone(zone)}
			<div
				class="space-y-2 border-b border-slate-100 px-3 py-3 last:border-b-0 {open
					? ''
					: 'bg-slate-50/70'}"
				data-testid="zone-row"
				data-zone-code={zone.code}
			>
				<div
					class="grid grid-cols-1 items-start gap-2 md:grid-cols-[minmax(0,2.2fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_2.25rem]"
				>
					<div>
						<span class="mb-1 block text-xs font-medium text-slate-600 md:hidden"
							>ชื่อโซน <span class="text-destructive">*</span></span
						>
						<div class="flex items-start gap-2">
							<span
								class="mt-3 h-2.5 w-2.5 shrink-0 rounded-sm"
								style:background-color={open ? zoneColor(zone.code) : '#CBD5E1'}
							></span>
							<Form.Field {form} name={`zones[${index}].name`} class="min-w-0 flex-1">
								<Form.Control>
									{#snippet children({ props })}
										<Input
											{...props}
											bind:value={$formData.zones[index].name}
											{disabled}
											placeholder="ชื่อโซน"
											aria-label={withZoneName('ชื่อโซน', zone.code)}
										/>
									{/snippet}
								</Form.Control>
								<Form.FieldErrors />
							</Form.Field>
							{#if zone.is_default}
								<span
									class="mt-2 shrink-0 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800"
								>
									ค่าเริ่มต้น
								</span>
							{/if}
						</div>
					</div>

					<div class="min-w-0">
						<span class="mb-1 block text-xs font-medium text-slate-600 md:hidden">ชื่อย่อ</span>
						<Input
							value={shortNameDrafts[zone.code] ?? zone.short_name ?? ''}
							oninput={(e) => {
								shortNameDrafts[zone.code] = e.currentTarget.value;
								$formData.zones[index].short_name = e.currentTarget.value || null;
							}}
							onblur={() => delete shortNameDrafts[zone.code]}
							{disabled}
							maxlength={10}
							placeholder="ชื่อย่อ"
							aria-label={withZoneName('ชื่อย่อโซน', zone.name)}
						/>
					</div>

					<div class="min-w-0">
						<span class="mb-1 block text-xs font-medium text-slate-600 md:hidden">ประเภท</span>
						<Select.Root type="single" bind:value={$formData.zones[index].type} {disabled}>
							<Select.Trigger class="w-full" aria-label={withZoneName('ประเภทโซน', zone.name)}>
								{zoneTypeOptions.find((o) => o.value === zone.type)?.label ?? '— เลือกประเภท —'}
							</Select.Trigger>
							<Select.Content>
								{#each zoneTypeOptions as opt (opt.value)}
									<Select.Item value={opt.value} label={opt.label} />
								{/each}
							</Select.Content>
						</Select.Root>
					</div>

					<div class="min-w-0">
						<span class="mb-1 block text-xs font-medium text-slate-600 md:hidden"
							>ความจุ (คน) <span class="text-destructive">*</span></span
						>
						<Form.Field {form} name={`zones[${index}].capacity`}>
							<Form.Control>
								{#snippet children({ props })}
									<Input
										{...props}
										type="number"
										min="1"
										bind:value={$formData.zones[index].capacity}
										{disabled}
										inputmode="numeric"
										class="[appearance:textfield] font-semibold tabular-nums md:text-right [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
										aria-label={withZoneName('ความจุโซน', zone.name)}
									/>
								{/snippet}
							</Form.Control>
							<Form.FieldErrors />
						</Form.Field>
					</div>

					<div class="min-w-0">
						<span class="mb-1 block text-xs font-medium text-slate-600 md:hidden"
							>พื้นที่ (ตร.ม.)</span
						>
						<Input
							type="number"
							min="0"
							step="any"
							value={zone.area_m2 ?? ''}
							oninput={(e) =>
								($formData.zones[index].area_m2 = numberOrNull(e.currentTarget.value))}
							{disabled}
							inputmode="decimal"
							class="[appearance:textfield] tabular-nums md:text-right [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
							aria-label={withZoneName('พื้นที่โซน', zone.name)}
						/>
					</div>

					<div class="min-w-0">
						<span class="mb-1 block text-xs font-medium text-slate-600 md:hidden">สถานะ</span>
						<Select.Root
							type="single"
							value={open ? 'active' : 'closed'}
							onValueChange={(v) => onStatusChange(zone, v)}
							disabled={disabled || zoneActionPending}
						>
							<Select.Trigger
								class="w-full {open
									? 'border-emerald-200 bg-emerald-50 text-emerald-900'
									: 'border-amber-200 bg-amber-50 text-amber-900'}"
								aria-label={withZoneName('สถานะโซน', zone.name)}
							>
								{open ? 'เปิด' : 'ปิด'}
							</Select.Trigger>
							<Select.Content>
								<Select.Item value="active" label="เปิด" />
								<Select.Item value="closed" label="ปิด" />
							</Select.Content>
						</Select.Root>
					</div>

					<div class="flex items-end justify-end self-end">
						<Button
							variant="ghost"
							size="icon"
							class="h-9 w-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
							onclick={() => deleteZone(zone.code)}
							disabled={disabled || !canDeleteZone(zone)}
							title={canDeleteZone(zone) ? 'ลบโซน' : 'โซนปกติลบไม่ได้ (เปลี่ยนชื่อหรือปิดได้)'}
							aria-label={withZoneName('ลบโซน', zone.name)}
						>
							<Trash2 class="h-4 w-4" />
						</Button>
					</div>
				</div>

				<div class="flex flex-col gap-1 md:flex-row md:items-center md:gap-2 md:pl-[1.125rem]">
					<span class="shrink-0 text-xs font-medium text-slate-500">ข้อจำกัดเฉพาะโซน</span>
					<Input
						value={zone.specifics ?? ''}
						oninput={(e) => ($formData.zones[index].specifics = e.currentTarget.value || null)}
						{disabled}
						placeholder="ข้อจำกัด/สิ่งอำนวยความสะดวกเฉพาะโซน เช่น ใกล้ห้องน้ำคนพิการ · มีพัดลม"
						aria-label={withZoneName('ข้อจำกัดเฉพาะโซน', zone.name)}
					/>
				</div>
			</div>
		{/each}

		{#if zones.length === 0}
			<p class="py-6 text-center text-sm text-muted-foreground">ยังไม่มีโซน กรุณาเพิ่มโซนใหม่</p>
		{/if}

		<div
			class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-800"
			data-testid="zones-footer"
		>
			<span>ความจุรวม (เฉพาะ {openZones.length} โซนที่เปิด)</span>
			<span class="tabular-nums">
				{totalCapacity} คน · {totalArea} ตร.ม.
				{#if closedCapacity > 0}
					<span class="font-normal text-slate-500">· ไม่นับ {closedCapacity}</span>
				{/if}
			</span>
		</div>
	</div>

	<div class="flex flex-wrap items-center justify-between gap-3">
		<Button variant="outline" size="sm" onclick={addNewZone} {disabled} class="gap-1">
			<Plus class="h-4 w-4" /> เพิ่มโซน
		</Button>
		<p class="text-xs text-slate-500">
			"โซนปกติ" เปลี่ยนชื่อได้ แต่ลบไม่ได้ · ปิด/เปิดโซนมีผลทันทีหลังยืนยัน (ไม่ต้องกดบันทึก) ·
			ปุ่มบันทึกจะกดไม่ได้จนกว่าทุกโซนมีความจุมากกว่า 0
		</p>
	</div>

	<Dialog.Root open={confirmOpen} onOpenChange={(isOpen) => !isOpen && cancelConfirm()}>
		<Dialog.Content class="sm:max-w-md">
			<Dialog.Header>
				<Dialog.Title>
					{confirmAction === 'close'
						? `ปิดโซน ${confirmZoneName}`
						: `เปิดโซน ${confirmZoneName} อีกครั้ง`}
				</Dialog.Title>
				<Dialog.Description>
					{confirmAction === 'close'
						? 'โซนนี้จะไม่รับการ assign ใหม่ (ผู้อยู่เดิมไม่ถูกย้ายออก) และความจุรวมของศูนย์จะลดลง'
						: 'โซนนี้จะกลับมารับการ assign อีกครั้ง และนับรวมในความจุของศูนย์'}
				</Dialog.Description>
			</Dialog.Header>

			<div class="space-y-2 py-2">
				<Label for="zone-action-reason" class="text-sm">
					เหตุผล {confirmAction === 'close' ? '(อาจเว้นว่างได้)' : '(ไม่บังคับ)'}
				</Label>
				<Input
					id="zone-action-reason"
					bind:value={confirmReason}
					placeholder={confirmAction === 'close' ? 'เช่น ห้องน้ำพัง, พื้นที่ไม่ปลอดภัย' : ''}
				/>
			</div>

			<Dialog.Footer class="gap-2">
				<Button variant="outline" onclick={cancelConfirm} disabled={zoneActionPending}>
					ยกเลิก
				</Button>
				<Button
					variant={confirmAction === 'close' ? 'destructive' : 'default'}
					onclick={submitConfirm}
					disabled={zoneActionPending}
				>
					{confirmAction === 'close' ? 'ยืนยันปิดโซน' : 'ยืนยันเปิดโซน'}
				</Button>
			</Dialog.Footer>
		</Dialog.Content>
	</Dialog.Root>
</section>
