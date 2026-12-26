<script lang="ts">
	import { untrack } from 'svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import type { HouseholdVehicle } from '../../domain/people';
	import HouseholdSaveDialog from './household-save-dialog.svelte';
	import {
		CONTROL,
		EMPTY_HINT,
		REMOVE_ICON_BUTTON,
		SECONDARY_BUTTON,
		VEHICLE_LABEL
	} from './household-profile-display';

	let {
		vehicles,
		busy,
		error,
		onClose,
		onSave
	}: {
		vehicles: HouseholdVehicle[];
		busy: boolean;
		error: string;
		onClose: () => void;
		onSave: (vehicles: HouseholdVehicle[]) => void;
	} = $props();

	let nextId = 0;
	const row = (vehicle?: HouseholdVehicle) => ({
		id: nextId++,
		type: vehicle?.type ?? ('car' as const),
		plate: vehicle?.license_plate ?? ''
	});
	type Row = Omit<ReturnType<typeof row>, 'type'> & Pick<HouseholdVehicle, 'type'>;

	// Opened with none, the first row is ready to fill in.
	let rows = $state<Row[]>(
		untrack(() => (vehicles.length > 0 ? vehicles.map((v) => row(v)) : [row()]))
	);

	const save = () =>
		onSave(rows.map(({ type, plate }) => ({ type, license_plate: plate.trim() || null })));
</script>

<HouseholdSaveDialog
	title="แก้ไขยานพาหนะ"
	description="เลขทะเบียนเว้นว่างได้ถ้ายังไม่ทราบ"
	titleId="household-vehicles-title"
	widthClass="max-w-[600px]"
	{busy}
	{error}
	{onClose}
	onSave={save}
>
	{#if rows.length > 0}
		<ul class="m-0 flex list-none flex-col gap-2.5 p-0">
			{#each rows as vehicle, i (vehicle.id)}
				<li
					class="grid grid-cols-[minmax(0,1fr)_46px] items-center gap-2 min-[641px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_46px]"
				>
					<Select.Root type="single" bind:value={vehicle.type} disabled={busy}>
						<Select.Trigger class={CONTROL} aria-label="ประเภทยานพาหนะ">
							{VEHICLE_LABEL[vehicle.type]}
						</Select.Trigger>
						<Select.Content>
							{#each Object.entries(VEHICLE_LABEL) as [value, label] (value)}
								<Select.Item {value} {label} />
							{/each}
						</Select.Content>
					</Select.Root>
					<Input
						aria-label="เลขทะเบียน"
						placeholder="เลขทะเบียน"
						bind:value={vehicle.plate}
						disabled={busy}
						class="{CONTROL} max-[640px]:col-start-1 max-[640px]:row-start-2"
					/>
					<button
						type="button"
						aria-label="ลบยานพาหนะคันที่ {i + 1}"
						title="ลบยานพาหนะ"
						disabled={busy}
						class={REMOVE_ICON_BUTTON}
						onclick={() => (rows = rows.filter((r) => r.id !== vehicle.id))}
					>
						<Trash2 class="size-5" />
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class={EMPTY_HINT}>ไม่มียานพาหนะ</p>
	{/if}
	<button
		type="button"
		class="{SECONDARY_BUTTON} self-start"
		disabled={busy}
		onclick={() => rows.push(row())}
	>
		<Plus class="size-4" />
		เพิ่มยานพาหนะ
	</button>
</HouseholdSaveDialog>
