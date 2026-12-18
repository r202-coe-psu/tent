<script lang="ts" module>
	/**
	 * The back-office layout remounts the page when another shelter is selected, so what the last
	 * mount showed is kept here: the same address under another shelter means it was switched.
	 */
	let lastView: { shelter: string; search: string } | null = null;
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import PaginationControls from '$lib/components/pagination-controls.svelte';
	import SearchSelect from '$lib/components/search-select.svelte';
	import DatePicker from '$lib/components/date-picker.svelte';
	import { formatThaiShortDate } from '$lib/utils/date';
	import * as Select from '$lib/components/ui/select/index.js';
	import { useAuditActors, useAuditLogPage } from '../application/queries';
	import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../domain/audit-event';
	import {
		auditFilterFormFromParams,
		auditFilterFormToParams,
		auditFiltersFromForm,
		auditPageFromParams,
		EMPTY_AUDIT_FILTER_FORM,
		type AuditFilterForm
	} from '../domain/audit-filters';
	import {
		AUDIT_ACTION_LABELS,
		AUDIT_ENTITY_LABELS,
		AUDIT_MODULE_LABELS,
		auditEntityLabel
	} from '../domain/labels';
	import { AUDIT_MODULES } from '$lib/features/shared/domain/audit-module';
	import { AUDIT_CENTRAL_SCOPE, AUDIT_LOG_WINDOW } from '../domain/audit-query';
	import AuditEventList from './audit-event-list.svelte';
	import AuditEventTable from './audit-event-table.svelte';

	type Props =
		/** One shelter: the back-office page. */
		| { scope: 'shelter'; shelterCode: string | null }
		/** Every shelter and central: the system-management page. */
		| { scope: 'all'; shelters: { code: string; name: string }[]; sheltersLoading?: boolean };

	let props: Props = $props();
	const allShelters = $derived(props.scope === 'all');
	const shelterCode = $derived(props.scope === 'shelter' ? props.shelterCode : null);
	const ready = $derived(allShelters || Boolean(shelterCode));

	/** Compared as text, so turning a page keeps filters that are picked but not applied yet. */
	const appliedQuery = $derived(
		auditFilterFormToParams(auditFilterFormFromParams(page.url.searchParams)).toString()
	);
	const applied = $derived(auditFilterFormFromParams(new URLSearchParams(appliedQuery)));
	let entityType = $derived(applied.entity_type);
	let action = $derived(applied.action);
	let moduleFilter = $derived(applied.module);
	let actor = $derived(applied.actor);
	let fromDate = $derived(applied.from_date);
	let toDate = $derived(applied.to_date);
	let shelterFilter = $derived(applied.shelter_code);

	const PAGE_SIZE = 20;

	const filters = $derived({
		...auditFiltersFromForm(applied, shelterCode),
		limit: PAGE_SIZE
	});
	const pageNumber = $derived(auditPageFromParams(page.url.searchParams));
	const query = useAuditLogPage(
		() => ({ ...filters, page: pageNumber }),
		() => ready
	);
	const actorsQuery = useAuditActors(
		() => (allShelters ? shelterFilter || undefined : (shelterCode ?? undefined)),
		() => ready
	);
	const actorOptions = $derived.by(() => {
		const options = (actorsQuery.data ?? []).map(({ name, display_name }) => ({
			value: name,
			label: display_name && display_name !== name ? `${display_name} (${name})` : name
		}));
		// A name from the URL may no longer be listed, such as a deleted account.
		if (actor && !options.some((o) => o.value === actor)) {
			options.unshift({ value: actor, label: actor });
		}
		return [{ value: '', label: 'ทุกคน' }, ...options];
	});
	const shelterOptions = $derived.by(() => {
		const options = [
			{ value: '', label: 'ทุกศูนย์' },
			{ value: AUDIT_CENTRAL_SCOPE, label: 'ส่วนกลาง (ไม่ผูกศูนย์)' },
			...(props.scope === 'all' ? props.shelters : []).map(({ code, name }) => ({
				value: code,
				label: `${code} — ${name}`
			}))
		];
		// A filter that applies is always shown, even when the list is missing its shelter.
		if (!options.some((o) => o.value === shelterFilter)) {
			options.push({ value: shelterFilter, label: shelterFilter });
		}
		return options;
	});

	/** The actor list follows the shelter, so a name picked for the previous one is dropped. */
	function pickShelter(code: string) {
		if (code === shelterFilter) return;
		shelterFilter = code;
		actor = '';
	}

	const items = $derived(query.data?.items ?? []);
	const total = $derived(query.data?.total ?? 0);

	$effect(() => {
		if (actorsQuery.isError) toast.error('โหลดรายชื่อผู้ดำเนินการไม่สำเร็จ');
	});

	$effect(() => {
		if (query.isError) toast.error(query.error?.message || 'โหลดประวัติการแก้ไขข้อมูลไม่สำเร็จ');
	});

	$effect(() => {
		if (!shelterCode) return;
		const { search } = page.url;
		const switched = lastView?.search === search && lastView.shelter !== shelterCode;
		lastView = { shelter: shelterCode, search };
		// The page number and the person belong to the previous shelter.
		if (switched) navigate({ ...applied, actor: '' });
	});

	/** A shared link may name a page that no longer exists. */
	$effect(() => {
		if (!query.data || query.isPlaceholderData) return;
		const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
		if (pageNumber > lastPage) navigate(applied, lastPage);
	});

	/** Filters replace the current address; turning a page adds one, so Back returns to it. */
	function navigate(next: AuditFilterForm, toPage = 1, replaceState = true) {
		const qs = auditFilterFormToParams(next, toPage).toString();
		if (qs === page.url.searchParams.toString()) {
			void query.refetch();
			return;
		}
		void goto(
			resolve(
				`${allShelters ? '/system-management' : '/back-office'}/audit-log${qs ? `?${qs}` : ''}` as
					'/back-office/audit-log' | `/back-office/audit-log?${string}`
			),
			{ replaceState, keepFocus: true, noScroll: true }
		);
	}

	function clearFilters() {
		entityType = '';
		action = '';
		moduleFilter = '';
		actor = '';
		fromDate = '';
		toDate = '';
		shelterFilter = '';
		navigate({ ...EMPTY_AUDIT_FILTER_FORM });
	}

	function apply(event: SubmitEvent) {
		event.preventDefault();
		navigate({
			entity_type: entityType,
			action,
			module: moduleFilter,
			actor,
			from_date: fromDate,
			to_date: toDate,
			shelter_code: allShelters ? shelterFilter : ''
		});
	}

	const entityOptions = AUDIT_ENTITY_TYPES.map((value) => ({
		value,
		label: AUDIT_ENTITY_LABELS[value]
	}));
	const moduleOptions = AUDIT_MODULES.map((value) => ({
		value,
		label: AUDIT_MODULE_LABELS[value]
	}));
	const actionOptions = AUDIT_ACTIONS.map((value) => ({
		value,
		label: AUDIT_ACTION_LABELS[value]
	}));
</script>

<div class="mx-auto flex w-full max-w-7xl flex-col gap-6 p-4 sm:p-6">
	<header class="space-y-1 border-b border-border/60 pb-5">
		<h1 class="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
			ประวัติการแก้ไขข้อมูล
		</h1>
		<p class="text-sm text-slate-500">
			{allShelters
				? 'ดูว่าใครเพิ่ม แก้ไข หรือลบข้อมูลอะไร เมื่อไร พร้อมค่าเดิมและค่าใหม่ ของทุกศูนย์และส่วนกลาง'
				: `ดูว่าใครเพิ่ม แก้ไข หรือลบข้อมูลอะไร เมื่อไร พร้อมค่าเดิมและค่าใหม่ ของศูนย์ ${shelterCode ?? ''}`}
		</p>
	</header>

	<form
		class="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs sm:grid-cols-2 lg:grid-cols-3"
		onsubmit={apply}
	>
		<div class="space-y-1.5">
			<Label for="audit-entity-type" class="text-sm font-semibold text-slate-700"
				>ประเภทข้อมูล</Label
			>
			<Select.Root type="single" bind:value={entityType}>
				<Select.Trigger
					id="audit-entity-type"
					class="h-11! w-full text-sm data-placeholder:text-sm"
				>
					{entityOptions.find((o) => o.value === entityType)?.label ??
						(entityType ? auditEntityLabel(entityType) : 'ทั้งหมด')}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label="ทั้งหมด" />
					{#each entityOptions as option (option.value)}
						<Select.Item value={option.value} label={option.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
		<div class="space-y-1.5">
			<Label for="audit-action" class="text-sm font-semibold text-slate-700">การดำเนินการ</Label>
			<Select.Root type="single" bind:value={action}>
				<Select.Trigger id="audit-action" class="h-11! w-full text-sm data-placeholder:text-sm">
					{actionOptions.find((o) => o.value === action)?.label ?? 'ทั้งหมด'}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label="ทั้งหมด" />
					{#each actionOptions as option (option.value)}
						<Select.Item value={option.value} label={option.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
		<div class="space-y-1.5">
			<Label for="audit-module" class="text-sm font-semibold text-slate-700">ฝ่าย</Label>
			<Select.Root type="single" bind:value={moduleFilter}>
				<Select.Trigger id="audit-module" class="h-11! w-full text-sm data-placeholder:text-sm">
					{moduleOptions.find((o) => o.value === moduleFilter)?.label ?? 'ทั้งหมด'}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label="ทั้งหมด" />
					{#each moduleOptions as option (option.value)}
						<Select.Item value={option.value} label={option.label} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
		{#if props.scope === 'all'}
			<div class="space-y-1.5">
				<Label for="audit-shelter" class="text-sm font-semibold text-slate-700">ศูนย์พักพิง</Label>
				<SearchSelect
					id="audit-shelter"
					name="audit-shelter"
					bind:value={() => shelterFilter, pickShelter}
					options={shelterOptions}
					loading={props.sheltersLoading}
					searchPlaceholder="ค้นหารหัสหรือชื่อศูนย์"
					emptyText="ไม่พบศูนย์"
					class="h-11! text-sm [&>span]:text-sm"
				/>
			</div>
		{/if}
		<div class="space-y-1.5">
			<Label for="audit-actor" class="text-sm font-semibold text-slate-700">ผู้ดำเนินการ</Label>
			<SearchSelect
				id="audit-actor"
				name="audit-actor"
				bind:value={actor}
				options={actorOptions}
				loading={actorsQuery.isLoading}
				disabled={!ready}
				searchPlaceholder="ค้นหาชื่อหรือชื่อผู้ใช้"
				emptyText="ไม่พบผู้ใช้"
				class="h-11! text-sm [&>span]:text-sm"
			/>
		</div>
		<div class="space-y-1.5">
			<Label for="audit-from" class="text-sm font-semibold text-slate-700">วันที่เริ่มต้น</Label>
			<DatePicker
				id="audit-from"
				bind:value={fromDate}
				max={toDate || undefined}
				format={formatThaiShortDate}
				class="h-11! text-sm placeholder:text-sm"
			/>
		</div>
		<div class="space-y-1.5">
			<Label for="audit-to" class="text-sm font-semibold text-slate-700">วันที่สิ้นสุด</Label>
			<DatePicker
				id="audit-to"
				bind:value={toDate}
				min={fromDate || undefined}
				format={formatThaiShortDate}
				class="h-11! text-sm placeholder:text-sm"
			/>
		</div>
		<div class="flex flex-col gap-2 sm:col-span-2 sm:flex-row-reverse lg:col-span-3">
			<Button type="submit" class="min-h-11 w-full sm:w-auto">ค้นหา</Button>
			<Button
				type="button"
				variant="outline"
				class="min-h-11 w-full sm:w-auto"
				onclick={clearFilters}
			>
				ล้างตัวกรอง
			</Button>
		</div>
	</form>

	<section>
		{#if !ready}
			<p
				class="rounded-xl border border-dashed border-border bg-white py-16 text-center text-sm text-slate-500"
			>
				เลือกศูนย์พักพิงที่คุณเป็นผู้จัดการก่อน
			</p>
		{:else if query.isLoading}
			<p
				class="rounded-xl border border-dashed border-border bg-white py-16 text-center text-sm text-slate-500"
				role="status"
			>
				กำลังโหลด...
			</p>
		{:else if query.isError}
			<div
				class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-white py-12 text-center text-sm text-slate-500"
			>
				<p role="status">โหลดประวัติการแก้ไขข้อมูลไม่สำเร็จ</p>
				<Button
					type="button"
					variant="outline"
					class="min-h-11"
					disabled={query.isFetching}
					onclick={() => query.refetch()}
				>
					ลองใหม่
				</Button>
			</div>
		{:else}
			{#if items.length === 0}
				<p
					class="rounded-xl border border-dashed border-border bg-white py-16 text-center text-sm text-slate-500"
				>
					ไม่พบรายการ
				</p>
			{:else}
				<div
					class={query.isPlaceholderData ? 'opacity-60' : ''}
					aria-busy={query.isPlaceholderData}
				>
					<div class="hidden md:block">
						<AuditEventTable {items} showShelter={allShelters} />
					</div>
					<div
						class="rounded-xl border border-slate-200/80 bg-white px-4 py-1 shadow-2xs md:hidden"
					>
						<AuditEventList {items} showShelter={allShelters} />
					</div>
				</div>
			{/if}
			<div class="space-y-2 pt-4">
				<PaginationControls
					bind:page={() => pageNumber, (next) => navigate(applied, next, false)}
					count={total}
					perPage={PAGE_SIZE}
					class="min-h-11 min-w-10 px-0 sm:min-w-11 sm:px-2.5"
				/>
				{#if total > 0}
					<p class="text-center text-sm text-slate-500 tabular-nums">
						ทั้งหมด {total.toLocaleString('th-TH')} รายการ
					</p>
				{/if}
				{#if query.data?.capped}
					<p class="text-center text-sm text-slate-500">
						ค้นจาก {AUDIT_LOG_WINDOW.toLocaleString('th-TH')} รายการล่าสุด เลือกช่วงวันที่เพื่อดูรายการที่เก่ากว่านี้
					</p>
				{/if}
			</div>
		{/if}
	</section>
</div>
