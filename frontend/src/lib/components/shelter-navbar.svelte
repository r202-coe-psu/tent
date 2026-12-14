<script lang="ts">
	import * as Select from '$lib/components/ui/select';
	import StaffAccountMenu from '$lib/components/staff-account-menu.svelte';
	import LanguageSwitcher from '$lib/components/language-switcher.svelte';
	import { useDeletedShelterCodes, useShelters } from '$lib/features/shelters';
	import { resolveActiveShelter } from '$lib/features/portal';
	import {
		shelterStore,
		persistSelectedShelter,
		applyActiveShelterChoice,
		isSelectionProvisional
	} from '$lib/stores/shelter.svelte';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterCodesFromRoles, isSystemAdmin } from '$lib/auth/roles';
	import { STAFF_CHROME_I18N } from '$lib/constants/i18n/staff-chrome';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';

	const t = $derived(getTranslation(STAFF_CHROME_I18N, langState.current).navbar);

	const sheltersQuery = useShelters();
	const deletedCodesQuery = useDeletedShelterCodes();

	const selectedCode = $derived(shelterStore.selectedShelterCode);

	const userShelterCodes = $derived(shelterCodesFromRoles(authStore.user?.roles ?? []));
	const isAdmin = $derived(isSystemAdmin(authStore.user?.roles ?? []));

	const allowedShelters = $derived(
		sheltersQuery.data?.filter((s) => isAdmin || userShelterCodes.includes(s.code)) ?? []
	);

	const selectedShelterName = $derived(
		allowedShelters.find((s) => s.code === selectedCode)?.name ?? t.selectShelter
	);

	// Same resolver and order as /portal (#1473): list order once loaded, a role stand-in before.
	const activeShelter = $derived(
		resolveActiveShelter({
			current: shelterStore.selectedShelterCode,
			currentProvisional: isSelectionProvisional(),
			listLoaded: sheltersQuery.isSuccess,
			allowedCodes: allowedShelters.map((s) => s.code),
			userShelterCodes,
			deletedCodes: deletedCodesQuery.data ?? [],
			isSystemAdmin: isAdmin
		})
	);
	$effect(() => {
		if (authStore.user) applyActiveShelterChoice(activeShelter);
	});

	function onShelterChange(code: string | undefined) {
		if (!code) return;
		shelterStore.selectedShelterCode = code;
		persistSelectedShelter(code);
	}
</script>

<nav
	class="flex h-[52px] w-full items-center justify-between gap-2 bg-[#0A2647] px-3 text-white shadow-sm sm:gap-3 sm:px-6"
>
	<div class="flex min-w-0 shrink items-center gap-2.5">
		<img
			src="/logo.png"
			alt="PSU Smart Shelter"
			class="h-8 w-8 shrink-0 rounded-lg object-contain"
		/>
		<span class="hidden truncate text-sm font-medium text-white sm:inline">PSU Smart Shelter</span>
	</div>

	<div class="flex min-w-0 items-center gap-2">
		{#if sheltersQuery.isPending}
			<span class="pr-2 text-sm font-medium text-white/80">{t.loading}</span>
		{:else if sheltersQuery.isError}
			<span class="pr-2 text-sm font-medium text-red-400">{t.loadError}</span>
		{:else if sheltersQuery.data}
			<Select.Root type="single" value={selectedCode ?? ''} onValueChange={onShelterChange}>
				<Select.Trigger
					class="h-11 min-h-11 w-full max-w-[min(100%,20rem)] min-w-0 border-none bg-transparent text-sm font-medium text-white shadow-none hover:bg-white/5 focus:ring-0 focus-visible:ring-0 sm:min-w-[12rem] [&_svg]:text-white/80"
				>
					<span class="truncate">{selectedShelterName}</span>
				</Select.Trigger>
				<Select.Content align="end" class="w-[min(100vw-2rem,22rem)]">
					<Select.Group>
						{#each allowedShelters as shelter (shelter.code)}
							<Select.Item value={shelter.code} label={shelter.name}>
								{shelter.name}
							</Select.Item>
						{/each}
					</Select.Group>
				</Select.Content>
			</Select.Root>
		{/if}

		<LanguageSwitcher class="shrink-0" />

		<StaffAccountMenu
			class="text-white hover:bg-white/5 focus-visible:ring-offset-[#0A2647] [&_svg]:text-white/80"
		/>
	</div>
</nav>
