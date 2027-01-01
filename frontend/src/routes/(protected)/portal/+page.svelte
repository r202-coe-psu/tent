<script lang="ts">
	import Building2 from '@lucide/svelte/icons/building-2';
	import IdCard from '@lucide/svelte/icons/id-card';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import User from '@lucide/svelte/icons/user';

	import { dev } from '$app/environment';
	import { authStore } from '$lib/stores/auth.svelte';
	import {
		shelterStore,
		persistSelectedShelter,
		applyActiveShelterChoice,
		isSelectionProvisional
	} from '$lib/stores/shelter.svelte';
	import { endpointStore } from '$lib/stores/endpoint.svelte';
	import { useDeletedShelterCodes, useShelters } from '$lib/features/shelters';
	import {
		isSystemAdmin,
		roleDisplayLabel,
		shelterCodesFromRoles,
		parseCompoundCapability
	} from '$lib/auth/roles';
	import {
		PortalMenuSections,
		PortalRolePreview,
		createPortalPreviewState,
		resolveActiveShelter,
		resolvePortalPreview,
		type PortalFeatures,
		type PortalPreviewState
	} from '$lib/features/portal';
	import { useModuleStatus } from '$lib/features/deploy-modules';
	import { MyAccessNotice, MyCardDialog, holdsNoShelterRole } from '$lib/features/me';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Select from '$lib/components/ui/select';
	import { STAFF_CHROME_I18N } from '$lib/constants/i18n/staff-chrome';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';

	const t = $derived(getTranslation(STAFF_CHROME_I18N, langState.current).portalPage);

	const roles = $derived(authStore.user?.roles ?? []);
	const isSA = $derived(isSystemAdmin(roles));
	// Query shelters
	const sheltersQuery = useShelters();
	const deletedCodesQuery = useDeletedShelterCodes();
	const moduleStatusQuery = useModuleStatus();
	const userShelterCodes = $derived(shelterCodesFromRoles(roles));
	const allowedShelters = $derived(
		sheltersQuery.data?.filter((s) => isSA || userShelterCodes.includes(s.code)) ?? []
	);

	const selectedCode = $derived(shelterStore.selectedShelterCode);
	const currentShelter = $derived(
		allowedShelters.find((s) => s.code === selectedCode) ??
			sheltersQuery.data?.find((s) => s.code === selectedCode)
	);

	// Station 2 depends on the selected shelter's flag; `null` while shelters load → skeleton tile.
	const features = $derived<PortalFeatures>({
		medicalScreening: sheltersQuery.isPending
			? null
			: (currentShelter?.feature_flags?.enable_medical_screening ?? false)
	});

	// Multi-shelter or System Admin can switch shelters
	const canSwitchShelters = $derived(isSA || allowedShelters.length > 1);

	// The remembered shelter can name one this account has no role in (another account, or a
	// logout, left it behind): follow the roles instead, without waiting for the shelter list,
	// in the same order as the onsite navbar (#1473).
	const activeShelter = $derived(
		resolveActiveShelter({
			current: shelterStore.selectedShelterCode,
			currentProvisional: isSelectionProvisional(),
			listLoaded: sheltersQuery.isSuccess,
			allowedCodes: allowedShelters.map((s) => s.code),
			userShelterCodes,
			deletedCodes: deletedCodesQuery.data ?? [],
			isSystemAdmin: isSA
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

	// User details
	const displayName = $derived(authStore.user?.display_name || authStore.user?.name || t.operator);
	const username = $derived(authStore.user?.name ?? '');

	// System-admin role preview (UI-only, not persisted, dev server only): what the menu shows for
	// the previewed roles and features. Real roles/permissions and the auth store are never touched.
	let preview = $state<PortalPreviewState>(createPortalPreviewState());
	const menu = $derived(
		resolvePortalPreview({
			realRoles: roles,
			shelterCode: selectedCode,
			features,
			preview
		})
	);

	let myCardOpen = $state(false);

	// Role display labels (Thai)
	const userRoleLabels = $derived.by(() => {
		if (isSA) return [t.systemAdminRole];
		const labels: string[] = [];
		for (const r of roles) {
			if (r.startsWith('shelter:')) continue;
			const parsed = parseCompoundCapability(r);
			if (parsed) {
				const label = roleDisplayLabel(parsed.capability);
				if (!labels.includes(label)) labels.push(label);
			} else {
				const label = roleDisplayLabel(r);
				if (!labels.includes(label)) labels.push(label);
			}
		}
		return labels.length > 0 ? labels : [t.generalUserRole];
	});
</script>

{#snippet accessNotice()}
	<MyAccessNotice />
{/snippet}

<svelte:head>
	<title>SmartShelter</title>
</svelte:head>

<div class="flex flex-1 flex-col justify-start bg-[#F8FAFC] px-0 py-3 sm:p-6">
	<div class="mx-auto w-full max-w-7xl min-w-0 px-4 sm:px-0">
		<!-- Welcome & Operational Context Banner -->
		<section
			aria-label={t.contextAria}
			class="mb-4 rounded-xl border border-border/80 bg-card px-3 py-2.5 shadow-xs sm:mb-6"
		>
			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
				<!-- Left: User Identity & Roles -->
				<div class="flex min-w-0 items-center gap-2.5">
					<div
						class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
					>
						<User class="size-4" />
					</div>
					<div class="min-w-0 flex-1">
						<div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
							<span class="text-sm font-semibold text-foreground">
								{t.greeting(displayName)}
							</span>
							{#if username && username !== displayName}
								<span class="text-2xs text-muted-foreground">(@{username})</span>
							{/if}
						</div>
						<div class="mt-0.5 flex flex-wrap items-center gap-1">
							<ShieldCheck class="size-3 text-muted-foreground" />
							{#each userRoleLabels as roleLabel (roleLabel)}
								<Badge variant="secondary" class="h-5 px-1.5 text-2xs font-normal">
									{roleLabel}
								</Badge>
							{/each}
						</div>
					</div>
					<Button
						variant="outline"
						size="sm"
						class="ml-1 min-h-11 shrink-0 gap-1.5 sm:min-h-8"
						onclick={() => (myCardOpen = true)}
					>
						<IdCard class="size-4" aria-hidden="true" />
						{t.myCard}
					</Button>
				</div>

				<!-- Right: Active Shelter Context & Sync Status -->
				<div class="flex flex-wrap items-center gap-2 sm:gap-3">
					<!-- Shelter context -->
					{#if canSwitchShelters && allowedShelters.length > 0}
						<div class="min-w-0 flex-1 sm:w-[220px] sm:flex-none">
							<Select.Root type="single" value={selectedCode ?? ''} onValueChange={onShelterChange}>
								<Select.Trigger
									class="h-11 w-full border-border bg-background text-xs font-medium sm:h-8"
									aria-label={t.activeShelterAria}
								>
									<div class="flex items-center gap-1.5 truncate">
										<Building2 class="size-3.5 shrink-0 text-primary" />
										<span class="truncate">
											{currentShelter?.name ?? t.selectShelter}
										</span>
									</div>
								</Select.Trigger>
								<Select.Content class="w-[320px]">
									<Select.Group>
										{#each allowedShelters as shelter (shelter.code)}
											<Select.Item value={shelter.code} label={shelter.name}>
												<div class="flex items-center gap-2">
													<span>{shelter.name}</span>
													<span class="font-mono text-xs text-muted-foreground"
														>({shelter.code})</span
													>
												</div>
											</Select.Item>
										{/each}
									</Select.Group>
								</Select.Content>
							</Select.Root>
						</div>
					{:else if currentShelter}
						<div
							class="inline-flex h-8 max-w-full items-center gap-1.5 rounded-md border border-border/80 bg-muted/40 px-2.5 text-xs font-medium text-foreground"
							aria-label={t.activeShelterAria}
						>
							<Building2 class="size-3.5 shrink-0 text-primary" />
							<span class="truncate">{currentShelter.name}</span>
							<span class="font-mono text-2xs text-muted-foreground">({currentShelter.code})</span>
						</div>
					{:else if sheltersQuery.isPending}
						<div class="inline-flex h-8 items-center gap-1.5 text-2xs text-muted-foreground">
							<RefreshCw class="size-3 animate-spin text-muted-foreground" />
							<span>{t.loadingShelters}</span>
						</div>
					{:else}
						<div
							class="inline-flex h-8 items-center gap-1.5 rounded-md border border-dashed border-border px-2.5 text-2xs text-muted-foreground"
						>
							<Building2 class="size-3.5 text-muted-foreground" />
							<span>{t.noShelter}</span>
						</div>
					{/if}

					<div class="hidden h-6 w-px bg-border/60 sm:block" aria-hidden="true"></div>

					<!-- Sync status indicator -->
					<div class="flex h-8 items-center gap-1.5" aria-label={t.systemStatusAria}>
						{#if endpointStore.status === 'connected'}
							<span class="relative flex size-2">
								<span
									class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"
								></span>
								<span class="relative inline-flex size-2 rounded-full bg-emerald-500"></span>
							</span>
							<span class="text-2xs font-medium text-foreground">{t.connected}</span>
						{:else if endpointStore.status === 'connecting'}
							<span class="relative flex size-2">
								<span class="relative inline-flex size-2 animate-pulse rounded-full bg-amber-500"
								></span>
							</span>
							<span class="text-2xs font-medium text-muted-foreground">{t.connecting}</span>
						{:else}
							<span class="relative flex size-2">
								<span class="relative inline-flex size-2 rounded-full bg-rose-500"></span>
							</span>
							<span class="text-2xs font-medium text-destructive">{t.offline}</span>
						{/if}
					</div>
				</div>
			</div>
		</section>

		<MyCardDialog bind:open={myCardOpen} shelterName={currentShelter?.name ?? null} />

		<main>
			<!-- Dev-server only: stripped from production builds (`dev` is false there). -->
			{#if dev}
				<PortalRolePreview bind:preview realRoles={roles} selectedShelterCode={selectedCode} />
			{/if}
			<PortalMenuSections
				roles={menu.roles}
				selectedShelterCode={selectedCode}
				features={menu.features}
				moduleStatus={moduleStatusQuery.data}
				{username}
				emptyNotice={authStore.user && holdsNoShelterRole(roles) ? accessNotice : undefined}
			/>
		</main>
	</div>
</div>
