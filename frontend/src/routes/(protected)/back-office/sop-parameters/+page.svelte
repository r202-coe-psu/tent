<script lang="ts">
	import {
		useFoodSphereStandards,
		useRequirementGroups,
		useReplenishmentPolicies
	} from '$lib/features/sop-ratios';
	import {
		SopTypeList,
		FoodSphereStandardTab,
		RequirementGroupTab,
		ReplenishmentPolicyTab,
		type SopTabType
	} from '$lib/features/sop-ratios/components';

	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { authStore } from '$lib/stores/auth.svelte';
	import { isSystemAdmin, canEditStockParameters } from '$lib/auth/roles';
	import ConsoleBanner from '$lib/components/console-banner.svelte';
	import StaffHub from '$lib/components/staff-hub.svelte';

	let activeTab = $state<SopTabType>('requirement_group');

	const shelterCode = $derived(shelterStore.selectedShelterCode ?? '');

	const foodSphereQuery = useFoodSphereStandards(() => shelterCode);
	const reqGroupQuery = useRequirementGroups(() => shelterCode);
	const replenishmentQuery = useReplenishmentPolicies(() => shelterCode);

	const roles = $derived(authStore.user?.roles ?? []);
	const isSA = $derived(isSystemAdmin(roles));
	const canEditStockParams = $derived(canEditStockParameters(roles, shelterCode));
</script>

<svelte:head>
	<title>พารามิเตอร์มาตรฐาน — SmartShelter</title>
	<meta
		name="description"
		content="จัดการกลุ่มสำหรับการคำนวณ พารามิเตอร์อ้างอิงอาหาร และนโยบายการเติมสต็อกของศูนย์พักพิง"
	/>
</svelte:head>

<main class="container mx-auto space-y-4 px-4 py-6">
	<ConsoleBanner
		title="พารามิเตอร์มาตรฐานและกฎเกณฑ์ (SOP Parameters & Rules)"
		description="กำหนดกลุ่มสำหรับการคำนวณ พารามิเตอร์อ้างอิงอาหาร และนโยบายการเติมสต็อกของศูนย์พักพิง"
	/>

	<StaffHub>
		{#snippet nav()}
			<SopTypeList
				bind:activeTab
				showSphereStandard={false}
				foodSphereCount={foodSphereQuery.data ? foodSphereQuery.data.length : 0}
				reqGroupCount={reqGroupQuery.data ? reqGroupQuery.data.length : 0}
				replenishmentCount={replenishmentQuery.data ? replenishmentQuery.data.length : 0}
			/>
		{/snippet}

		<div class="min-w-0 p-4 sm:p-6">
			{#if activeTab === 'food_sphere_standard'}
				<FoodSphereStandardTab {shelterCode} {isSA} canEditOverride={canEditStockParams} />
			{:else if activeTab === 'replenishment_policy'}
				<ReplenishmentPolicyTab {shelterCode} {isSA} canEditOverride={canEditStockParams} />
			{:else}
				<RequirementGroupTab {shelterCode} {isSA} canEditOverride={canEditStockParams} />
			{/if}
		</div>
	</StaffHub>
</main>
