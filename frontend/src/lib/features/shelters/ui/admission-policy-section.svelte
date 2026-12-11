<script lang="ts">
	import PawPrint from '@lucide/svelte/icons/paw-print';
	import type { SuperFormData } from 'sveltekit-superforms/client';
	import type { Shelter, PetCategory, PetCategoryEntry, PetCondition } from '../domain/schema';
	import {
		petCategoryLabels,
		petCategoryConditions,
		petConditionLabels,
		petCategoryOrder
	} from '../domain/policy-labels';
	import { applyPetPolicy } from '../domain/feature-flag-policy-sync';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { useMasterData, formatMasterLabel } from '$lib/features/master-data';

	let {
		formData,
		disabled = false,
		embedded = false
	}: {
		formData: SuperFormData<Shelter>;
		disabled?: boolean;
		embedded?: boolean;
	} = $props();

	const vulnerableGroupQuery = useMasterData(() => 'vulnerable_group');
	const vulnerableGroups = $derived(
		(vulnerableGroupQuery.data?.items ?? [])
			.filter((i) => i.status === 'active')
			.map((i) => ({ value: i.code, label: formatMasterLabel(i, 'th') }))
	);

	const selectedVulnerable = $derived(
		$formData.admission_policy?.supported_vulnerable_groups ?? []
	);
	const knownVulnerableCodes = $derived(new Set(vulnerableGroups.map((g) => g.value)));
	// Codes stored on this shelter that no longer exist in the master list.
	// Gate on `isSuccess` so valid selections are not flagged as orphans while
	// the master query is still loading (empty list → everything looks orphaned).
	const orphanVulnerable = $derived(
		vulnerableGroupQuery.isSuccess
			? selectedVulnerable.filter((code) => !knownVulnerableCodes.has(code))
			: []
	);

	/** Each pet category has its own condition whitelist (CR-023 Addendum A, D-A2 revised). */
	const petCategories: {
		value: PetCategory;
		label: string;
		conditions: { value: PetCondition; label: string }[];
	}[] = petCategoryOrder.map((cat) => ({
		value: cat,
		label: petCategoryLabels[cat],
		conditions: petCategoryConditions[cat].map((cond) => ({
			value: cond,
			label: petConditionLabels[cond]
		}))
	}));

	function ensurePolicy() {
		if (!$formData.admission_policy) {
			$formData.admission_policy = {
				supported_vulnerable_groups: [],
				pet_policy: { policy: null, categories: [] }
			};
		}
		if (!$formData.admission_policy.pet_policy) {
			$formData.admission_policy.pet_policy = { policy: null, categories: [] };
		}
	}

	function toggleVulnerable(code: string, checked: boolean) {
		ensurePolicy();
		const cur = $formData.admission_policy!.supported_vulnerable_groups ?? [];
		$formData.admission_policy!.supported_vulnerable_groups = checked
			? [...new Set([...cur, code])]
			: cur.filter((c) => c !== code);
	}

	function setPetPolicy(value: 'no_pets' | 'conditional') {
		const next = applyPetPolicy($formData, value);
		$formData.feature_flags = next.feature_flags;
		$formData.admission_policy = next.admission_policy;
	}

	function categoryEntry(cat: PetCategory) {
		return $formData.admission_policy?.pet_policy?.categories?.find((c) => c.category === cat);
	}

	// TS narrows `.includes()`'s argument to `never` for a union of differently-typed
	// arrays; widening the return type here keeps the template's `.includes` check simple.
	function conditionsOf(entry: PetCategoryEntry): PetCondition[] {
		return entry.conditions ?? [];
	}

	function newEntry(cat: PetCategory): PetCategoryEntry {
		if (cat === 'livestock') {
			return { category: cat, max_capacity: null, location: null, conditions: [], other: null };
		}
		return { category: cat, conditions: [], other: null };
	}

	function toggleCategory(cat: PetCategory, checked: boolean) {
		ensurePolicy();
		const cats = $formData.admission_policy!.pet_policy!.categories ?? [];
		$formData.admission_policy!.pet_policy!.categories = checked
			? [...cats, newEntry(cat)]
			: cats.filter((c) => c.category !== cat);
	}

	function toggleCondition(cat: PetCategory, cond: PetCondition, checked: boolean) {
		ensurePolicy();
		$formData.admission_policy!.pet_policy!.categories = (
			$formData.admission_policy!.pet_policy!.categories ?? []
		).map((c): PetCategoryEntry => {
			if (c.category !== cat) return c;
			// Each branch keeps its own literal condition type — the array-typed
			// discriminated union only narrows correctly per-branch, not generically.
			if (c.category === 'small_general') {
				const cs = c.conditions ?? [];
				return {
					...c,
					conditions: checked
						? [...new Set([...cs, cond as (typeof cs)[number]])]
						: cs.filter((x) => x !== cond)
				};
			}
			if (c.category === 'large_dog') {
				const cs = c.conditions ?? [];
				return {
					...c,
					conditions: checked
						? [...new Set([...cs, cond as (typeof cs)[number]])]
						: cs.filter((x) => x !== cond)
				};
			}
			const cs = c.conditions ?? [];
			return {
				...c,
				conditions: checked
					? [...new Set([...cs, cond as (typeof cs)[number]])]
					: cs.filter((x) => x !== cond)
			};
		});
	}

	function setCategoryOther(cat: PetCategory, text: string) {
		ensurePolicy();
		$formData.admission_policy!.pet_policy!.categories = (
			$formData.admission_policy!.pet_policy!.categories ?? []
		).map((c) => (c.category === cat ? { ...c, other: text || null } : c));
	}

	function setLivestockCapacity(text: string) {
		ensurePolicy();
		$formData.admission_policy!.pet_policy!.categories = (
			$formData.admission_policy!.pet_policy!.categories ?? []
		).map((c) =>
			c.category === 'livestock' ? { ...c, max_capacity: text === '' ? null : Number(text) } : c
		);
	}

	function setLivestockLocation(text: string) {
		ensurePolicy();
		$formData.admission_policy!.pet_policy!.categories = (
			$formData.admission_policy!.pet_policy!.categories ?? []
		).map((c) => (c.category === 'livestock' ? { ...c, location: text || null } : c));
	}

	const petPolicy = $derived($formData.admission_policy?.pet_policy?.policy ?? null);
</script>

<section
	id="admission-policy"
	class={embedded
		? 'space-y-6'
		: 'shelter-form-scroll-mt mb-6 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition-shadow hover:shadow-sm sm:p-8'}
>
	{#if !embedded}
		<div class="flex items-center gap-3 border-b border-slate-100 pb-4">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"
			>
				<PawPrint class="h-5 w-5" />
			</div>
			<div>
				<div class="flex items-center gap-2">
					<span class="text-xs font-bold tracking-wider text-[#0284C7] uppercase">ส่วนที่ 7</span>
				</div>
				<h2 class="text-base font-bold text-[#0A2647] sm:text-lg">
					นโยบายการรับผู้พักพิงและกลุ่มเปราะบาง
				</h2>
			</div>
		</div>
	{/if}

	<!-- Vulnerable groups -->
	<div class="space-y-3">
		<h3 class="text-sm font-bold text-slate-800">
			กลุ่มเปราะบางที่ศูนย์รองรับได้ (Supported Vulnerable Groups)
		</h3>
		{#if vulnerableGroups.length === 0 && orphanVulnerable.length === 0}
			<p class="text-sm text-slate-500">
				ยังไม่มีข้อมูลกลุ่มเปราะบาง — เพิ่มได้ที่หน้า “ตั้งค่าข้อมูลลงทะเบียน”
			</p>
		{:else}
			<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
				{#each vulnerableGroups as group (group.value)}
					<label
						class="flex cursor-pointer items-center space-x-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-sm font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300"
					>
						<Checkbox
							checked={selectedVulnerable.includes(group.value)}
							onCheckedChange={(v) => toggleVulnerable(group.value, v === true)}
							{disabled}
						/>
						<span>{group.label}</span>
					</label>
				{/each}

				{#each orphanVulnerable as code (code)}
					<label
						class="flex items-center space-x-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm"
					>
						<Checkbox
							checked={true}
							onCheckedChange={(v) => toggleVulnerable(code, v === true)}
							{disabled}
						/>
						<span class="flex flex-col">
							<span class="font-mono text-xs">{code}</span>
							<span class="text-xs text-destructive">ถูกลบจากมาสเตอร์แล้ว — ติ๊กออกเพื่อลบ</span>
						</span>
					</label>
				{/each}
			</div>
		{/if}
	</div>

	<!-- Pet policy -->
	<div class="space-y-3">
		<h3 class="text-sm font-bold text-slate-800">นโยบายการรับสัตว์เลี้ยง (Pet Policy)</h3>

		<div class="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs">
			<label class="flex cursor-pointer items-center space-x-3 text-sm font-medium text-slate-800">
				<input
					type="radio"
					name="pet-policy"
					value="no_pets"
					checked={petPolicy === 'no_pets'}
					onchange={() => setPetPolicy('no_pets')}
					{disabled}
					class="h-4 w-4 accent-[#0A2647]"
				/>
				<span>🚫 ไม่อนุญาตให้นำสัตว์เลี้ยงเข้าศูนย์ (No Pets Allowed)</span>
			</label>
			<label class="flex cursor-pointer items-center space-x-3 text-sm font-medium text-slate-800">
				<input
					type="radio"
					name="pet-policy"
					value="conditional"
					checked={petPolicy === 'conditional'}
					onchange={() => setPetPolicy('conditional')}
					{disabled}
					class="h-4 w-4 accent-[#0A2647]"
				/>
				<span>✅ อนุญาตให้นำสัตว์เลี้ยงเข้าได้ภายใต้เงื่อนไข (Pets Allowed with Conditions)</span>
			</label>
		</div>

		{#if petPolicy === 'conditional'}
			<div class="space-y-3">
				{#each petCategories as cat (cat.value)}
					{@const entry = categoryEntry(cat.value)}
					<div class="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 shadow-2xs">
						<label
							class="flex cursor-pointer items-center space-x-3 text-sm font-semibold text-slate-900"
						>
							<Checkbox
								checked={!!entry}
								onCheckedChange={(v) => toggleCategory(cat.value, v === true)}
								{disabled}
							/>
							<span>{cat.label}</span>
						</label>

						{#if entry}
							<div class="mt-3 space-y-2 border-t border-slate-200/80 pt-3 pl-7">
								{#if entry.category === 'livestock'}
									<div class="flex items-center gap-2 pb-1">
										<span class="shrink-0 text-sm text-muted-foreground">จำนวนรองรับสูงสุด:</span>
										<Input
											type="number"
											min="0"
											value={entry.max_capacity ?? ''}
											oninput={(e) => setLivestockCapacity(e.currentTarget.value)}
											{disabled}
											class="w-24"
											placeholder="0"
										/>
										<span class="text-sm text-muted-foreground">ตัว</span>
									</div>
									<div class="flex items-center gap-2 pb-1">
										<span class="shrink-0 text-sm text-muted-foreground">พิกัด/สถานที่จัดเก็บ:</span
										>
										<Input
											value={entry.location ?? ''}
											oninput={(e) => setLivestockLocation(e.currentTarget.value)}
											{disabled}
											class="flex-1"
											placeholder="เช่น สนามหญ้าหลังอาคารเรียน"
										/>
									</div>
								{/if}
								{#each cat.conditions as cond (cond.value)}
									<label class="flex items-start space-x-2 text-sm">
										<Checkbox
											checked={conditionsOf(entry).includes(cond.value)}
											onCheckedChange={(v) => toggleCondition(cat.value, cond.value, v === true)}
											{disabled}
										/>
										<span>{cond.label}</span>
									</label>
								{/each}
								<div class="flex items-center gap-2 pt-1">
									<span class="shrink-0 text-sm text-muted-foreground">อื่นๆ (โปรดระบุ):</span>
									<Input
										value={entry.other ?? ''}
										oninput={(e) => setCategoryOther(cat.value, e.currentTarget.value)}
										{disabled}
										class="flex-1"
									/>
								</div>
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>
</section>
