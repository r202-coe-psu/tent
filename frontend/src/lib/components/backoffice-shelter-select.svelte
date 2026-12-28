<script lang="ts">
	import { page } from '$app/state';
	import { Select, SelectTrigger, SelectContent, SelectItem } from '$lib/components/ui/select';
	import Building from '@lucide/svelte/icons/building';
	import { useDeletedShelterCodes, useShelters } from '$lib/features/shelters';
	import {
		shelterStore,
		persistSelectedShelter,
		isSelectionProvisional,
		applyActiveShelterChoice
	} from '$lib/stores/shelter.svelte';
	import { resolveActiveShelter } from '$lib/features/portal';
	import { authStore } from '$lib/stores/auth.svelte';
	import { isSystemAdmin, shelterCodesFromRoles } from '$lib/auth/roles';
	import { cn } from '$lib/utils/shadcn';

	type Props = {
		/** Icon-only trigger for the collapsed desktop sidebar */
		compact?: boolean;
		class?: string;
	};

	let { compact = false, class: className }: Props = $props();

	const sheltersQuery = useShelters();
	const deletedCodesQuery = useDeletedShelterCodes();

	function shelterLabel(code: string, name: string) {
		return `${code} — ${name}`;
	}

	const roles = $derived(authStore.user?.roles ?? []);
	const isSA = $derived(isSystemAdmin(roles));
	const userShelterCodes = $derived(shelterCodesFromRoles(roles));

	const availableShelters = $derived.by(() => {
		const allShelters = sheltersQuery.data ?? [];
		if (isSA) return allShelters;
		if (userShelterCodes.length > 0) {
			return allShelters.filter((s) => userShelterCodes.includes(s.code));
		}
		return [];
	});

	// `?shelter=CODE` deep link (e.g. the system overview "dashboard" link) wins once per
	// distinct value, so a later manual pick isn't overridden while the param lingers.
	let appliedUrlShelter: string | null = null;

	// Prefer URL deep link, then the shared resolver (#1473): the remembered shelter when still
	// allowed, else the list-order pick — never remembering a stand-in chosen before the list loaded.
	$effect(() => {
		const shelters = availableShelters;
		const requested = page.url.searchParams.get('shelter');
		if (
			requested &&
			requested !== appliedUrlShelter &&
			shelters.some((s) => s.code === requested)
		) {
			appliedUrlShelter = requested;
			shelterStore.selectedShelterCode = requested;
			persistSelectedShelter(requested);
			return;
		}
		applyActiveShelterChoice(
			resolveActiveShelter({
				current: shelterStore.selectedShelterCode,
				currentProvisional: isSelectionProvisional(),
				listLoaded: sheltersQuery.isSuccess,
				allowedCodes: shelters.map((s) => s.code),
				userShelterCodes,
				deletedCodes: deletedCodesQuery.data ?? [],
				isSystemAdmin: isSA
			})
		);
	});

	/** A pick is the user's own choice, so remember it (the effect above only persists fallbacks). */
	function onShelterChange(code: string | undefined) {
		if (!code) return;
		shelterStore.selectedShelterCode = code;
		persistSelectedShelter(code);
	}

	const selectedShelter = $derived(
		availableShelters.find((s) => s.code === shelterStore.selectedShelterCode)
	);
	const selectedShelterLabel = $derived(
		selectedShelter
			? shelterLabel(selectedShelter.code, selectedShelter.name)
			: (shelterStore.selectedShelterCode ?? 'เลือกศูนย์พักพิง')
	);
</script>

<div class={cn('flex min-w-0 flex-col gap-1.5', className)}>
	{#if !compact}
		<span class="px-0.5 text-2xs font-bold tracking-wider text-muted-foreground/70 uppercase">
			ศูนย์พักพิง
		</span>
	{/if}
	<Select
		type="single"
		value={shelterStore.selectedShelterCode ?? ''}
		onValueChange={onShelterChange}
	>
		<SelectTrigger
			class={cn(
				'h-11 min-h-11',
				compact ? 'w-11 justify-center px-0 [&_svg:last-child]:hidden' : 'w-full'
			)}
			aria-label="เลือกศูนย์พักพิง"
			title={compact ? selectedShelterLabel : undefined}
		>
			{#if compact}
				<Building class="size-4 shrink-0 text-muted-foreground" />
			{:else}
				<span class="truncate">{selectedShelterLabel}</span>
			{/if}
		</SelectTrigger>
		<SelectContent>
			{#if sheltersQuery.isLoading}
				<SelectItem value="" disabled label="กำลังโหลด..." />
			{:else if availableShelters.length === 0}
				<SelectItem value="" disabled label="ไม่มีศูนย์พักพิงที่เข้าถึงได้" />
			{:else}
				{#each availableShelters as shelter (shelter.code)}
					<SelectItem value={shelter.code} label={shelterLabel(shelter.code, shelter.name)} />
				{/each}
			{/if}
		</SelectContent>
	</Select>
</div>
