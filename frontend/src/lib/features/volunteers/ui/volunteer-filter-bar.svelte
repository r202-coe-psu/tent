<script lang="ts" module>
	export type AccountFilter = '' | 'has_account' | 'no_account';
</script>

<script lang="ts">
	/**
	 * "People" tab search + filter row (owner-approved mockup, 2026-08-28).
	 *
	 * `search`/`skill`/`shiftStatus`/`source` are wired to real data: `search`
	 * and `source` map onto `VolunteerFilter` (`data/volunteer.repository.ts`)
	 * and re-query the server; `skill` and `shiftStatus` filter the already-
	 * fetched list client-side (there is no server-side index for either).
	 *
	 * The roster only reads the active shelter (remote-first, CONTRIBUTING.md §4), so there is
	 * no shelter picker; the disabled "ทุกศูนย์พักพิง" placeholder was dropped (#1520).
	 *
	 * Laid out like a job's applicants toolbar (#1520): search on top, the pickers in one even grid, and "ล้างตัวกรอง" at the bottom right;
	 * every control is always on screen.
	 *
	 * "บุคลากร" (personnel type) filters on `volunteer.personnel_type`
	 * (CR-095, schema_v 3) client-side, same pattern as `source`.
	 */
	import type { Snippet } from 'svelte';
	import Search from '@lucide/svelte/icons/search';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { useSkillOptions } from '../application/queries';
	import { shiftAssignmentStatusSchema } from '../domain/shift-assignment.schema';
	import {
		volunteerSourceSchema,
		personnelTypeSchema,
		type VolunteerSource,
		type PersonnelType
	} from '../domain/volunteer.schema';
	import type { ShiftAssignmentStatus } from '../domain/shift-assignment.schema';

	let {
		search = $bindable(''),
		skill = $bindable(''),
		shiftStatus = $bindable<ShiftAssignmentStatus | ''>(''),
		source = $bindable<VolunteerSource | ''>(''),
		personnelType = $bindable<PersonnelType | ''>(''),
		account = $bindable<AccountFilter>(''),
		leading
	}: {
		search?: string;
		skill?: string;
		shiftStatus?: ShiftAssignmentStatus | '';
		source?: VolunteerSource | '';
		personnelType?: PersonnelType | '';
		account?: AccountFilter;
		/** Shown on the bottom row, left of "ล้างตัวกรอง" (e.g. the approval chips). */
		leading?: Snippet;
	} = $props();

	// Keep the filter value as the Master Data code. Legacy volunteer documents
	// containing labels are handled by `skillMatches` in `people-tab.svelte`.
	const skillCatalog = useSkillOptions();
	const skillOptions = $derived([
		{ value: '', label: 'ทุกทักษะ' },
		...skillCatalog.options.map((s) => ({ value: s.code, label: s.label }))
	]);

	const SHIFT_STATUS_LABELS: Record<ShiftAssignmentStatus, string> = {
		assigned: 'รับกะแล้ว',
		standby: 'รอเข้ากะ',
		checked_in: 'กำลังปฏิบัติหน้าที่',
		completed: 'เสร็จสิ้นงานอาสาสมัคร',
		no_show: 'ขาดปฏิบัติงาน',
		cancelled: 'ยกเลิก'
	};
	const shiftStatusOptions = [
		{ value: '', label: 'ทุกสถานะกะ' },
		...shiftAssignmentStatusSchema.options.map((v) => ({ value: v, label: SHIFT_STATUS_LABELS[v] }))
	];

	const SOURCE_LABELS: Record<VolunteerSource, string> = {
		public_apply: 'สมัครออนไลน์',
		walk_in: 'ลงทะเบียนหน้างาน',
		staff_entry: 'เจ้าหน้าที่บันทึก',
		transfer: 'โอนย้ายจากศูนย์อื่น'
	};
	const sourceOptions = [
		{ value: '', label: 'ทั้งหมด' },
		...volunteerSourceSchema.options.map((v) => ({ value: v, label: SOURCE_LABELS[v] }))
	];

	const PERSONNEL_TYPE_LABELS: Record<PersonnelType, string> = {
		volunteer: 'อาสาสมัคร',
		staff: 'จนท.ประจำ'
	};
	const personnelTypeOptions = [
		{ value: '', label: 'ทั้งหมด' },
		...personnelTypeSchema.options.map((v) => ({ value: v, label: PERSONNEL_TYPE_LABELS[v] }))
	];

	const accountOptions: { value: AccountFilter; label: string }[] = [
		{ value: '', label: 'ทั้งหมด' },
		{ value: 'has_account', label: 'มีบัญชีแล้ว' },
		{ value: 'no_account', label: 'ยังไม่มีบัญชี' }
	];

	const uid = $props.id();

	const anySet = $derived(
		search.trim() !== '' ||
			skill !== '' ||
			shiftStatus !== '' ||
			source !== '' ||
			personnelType !== '' ||
			account !== ''
	);
	function clearAll() {
		search = '';
		skill = '';
		shiftStatus = '';
		source = '';
		personnelType = '';
		account = '';
	}

	// `data-[size=default]:h-10` beats the trigger's own default height (#1520).
	const selectTriggerClass =
		'h-10 data-[size=default]:h-10 w-full min-w-0 rounded-xl bg-background px-3 shadow-xs';
</script>

<div role="search" aria-label="ค้นหาและกรองอาสา" class="space-y-2" data-testid="people-toolbar">
	<div>
		<div class="relative min-w-0">
			<Search
				class="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				type="search"
				placeholder="ค้นหาชื่อ นามสกุล ชื่อเล่น เบอร์โทร หรือรหัส V-xxx"
				aria-label="ค้นหาอาสา"
				bind:value={search}
				class="h-10 rounded-xl bg-background pl-9 shadow-xs"
			/>
		</div>
	</div>

	<div class="grid grid-cols-2 gap-2 lg:grid-cols-5">
		<div class="flex min-w-0 flex-col gap-1.5">
			<Label id="{uid}-skill-label" for="{uid}-skill" class="text-xs font-semibold text-slate-600">
				ทักษะ
			</Label>
			<Select.Root type="single" bind:value={skill}>
				<Select.Trigger
					class={selectTriggerClass}
					id="{uid}-skill"
					aria-labelledby="{uid}-skill-label {uid}-skill"
				>
					<span class="truncate">
						{skillOptions.find((o) => o.value === skill)?.label ?? 'ทุกทักษะ'}
					</span>
				</Select.Trigger>
				<Select.Content>
					{#each skillOptions as opt (opt.value)}
						<Select.Item value={opt.value} label={opt.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>

		<div class="flex min-w-0 flex-col gap-1.5">
			<Label id="{uid}-shift-label" for="{uid}-shift" class="text-xs font-semibold text-slate-600">
				สถานะกะ
			</Label>
			<Select.Root type="single" bind:value={shiftStatus}>
				<Select.Trigger
					class={selectTriggerClass}
					id="{uid}-shift"
					aria-labelledby="{uid}-shift-label {uid}-shift"
				>
					<span class="truncate">
						{shiftStatusOptions.find((o) => o.value === shiftStatus)?.label ?? 'ทุกสถานะกะ'}
					</span>
				</Select.Trigger>
				<Select.Content>
					{#each shiftStatusOptions as opt (opt.value)}
						<Select.Item value={opt.value} label={opt.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>

		<div class="flex min-w-0 flex-col gap-1.5">
			<Label
				id="{uid}-source-label"
				for="{uid}-source"
				class="text-xs font-semibold text-slate-600"
			>
				แหล่งที่มา
			</Label>
			<Select.Root type="single" bind:value={source}>
				<Select.Trigger
					class={selectTriggerClass}
					id="{uid}-source"
					aria-labelledby="{uid}-source-label {uid}-source"
				>
					<span class="truncate">
						{sourceOptions.find((o) => o.value === source)?.label ?? 'ทั้งหมด'}
					</span>
				</Select.Trigger>
				<Select.Content>
					{#each sourceOptions as opt (opt.value)}
						<Select.Item value={opt.value} label={opt.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>

		<div class="flex min-w-0 flex-col gap-1.5">
			<Label
				id="{uid}-personnel-label"
				for="{uid}-personnel"
				class="text-xs font-semibold text-slate-600"
			>
				บุคลากร
			</Label>
			<Select.Root type="single" bind:value={personnelType}>
				<Select.Trigger
					class={selectTriggerClass}
					id="{uid}-personnel"
					aria-labelledby="{uid}-personnel-label {uid}-personnel"
				>
					<span class="truncate">
						{personnelTypeOptions.find((o) => o.value === personnelType)?.label ?? 'ทั้งหมด'}
					</span>
				</Select.Trigger>
				<Select.Content>
					{#each personnelTypeOptions as opt (opt.value)}
						<Select.Item value={opt.value} label={opt.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>

		<div class="col-span-2 flex min-w-0 flex-col gap-1.5 lg:col-span-1">
			<Label
				id="{uid}-account-label"
				for="{uid}-account"
				class="text-xs font-semibold text-slate-600"
			>
				บัญชีใช้งานระบบ
			</Label>
			<Select.Root type="single" bind:value={account}>
				<Select.Trigger
					class={selectTriggerClass}
					id="{uid}-account"
					aria-labelledby="{uid}-account-label {uid}-account"
				>
					<span class="truncate">
						{accountOptions.find((o) => o.value === account)?.label ?? 'ทั้งหมด'}
					</span>
				</Select.Trigger>
				<Select.Content>
					{#each accountOptions as opt (opt.value)}
						<Select.Item value={opt.value} label={opt.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
	</div>

	<div class="flex flex-wrap items-center justify-between gap-2">
		{@render leading?.()}
		<Button
			type="button"
			variant="ghost"
			size="sm"
			class="ml-auto h-9 shrink-0"
			disabled={!anySet}
			onclick={clearAll}
		>
			ล้างตัวกรอง
		</Button>
	</div>
</div>
