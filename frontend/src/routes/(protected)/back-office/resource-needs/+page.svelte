<script lang="ts">
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ResourceNeedsDashboard } from '$lib/features/resource-calc';
	import { SphereParametersSheet } from '$lib/features/sop-ratios/components';
	import { canAccessWarehouse, canEditSopOverride, isSystemAdmin } from '$lib/auth/roles';
	import { authStore } from '$lib/stores/auth.svelte';
	import { shelterStore } from '$lib/stores/shelter.svelte';

	const shelterCode = $derived(shelterStore.selectedShelterCode ?? '');
	const roles = $derived(authStore.user?.roles ?? []);
	const isSA = $derived(isSystemAdmin(roles));
	const canEditOverride = $derived(canEditSopOverride(roles, shelterCode));
	const canOpenParameters = $derived(canAccessWarehouse(roles, shelterCode || null));

	let parametersOpen = $state(false);
</script>

<svelte:head>
	<title>วิเคราะห์ความต้องการ · SmartShelter</title>
</svelte:head>

{#snippet parametersButton()}
	<Button
		type="button"
		class="min-h-11 gap-2 rounded-lg bg-[#0A2647] px-4 text-sm font-semibold text-white hover:bg-[#051930]"
		onclick={() => (parametersOpen = true)}
	>
		<Settings2 class="h-4 w-4" aria-hidden="true" />
		{canEditOverride ? 'ตั้งค่าพารามิเตอร์' : 'ดูพารามิเตอร์'}
	</Button>
{/snippet}

<StaffPageShell
	title="วิเคราะห์ความต้องการ"
	description="ประเมินความต้องการทรัพยากรตามมาตรฐาน Sphere แบบรายวัน คำนวณจากยอดผู้พักพิงและตัวคูณมาตรฐานดำรงชีพ"
	actions={canOpenParameters ? parametersButton : undefined}
>
	<ResourceNeedsDashboard />
</StaffPageShell>

{#if canOpenParameters}
	<SphereParametersSheet bind:open={parametersOpen} {shelterCode} {isSA} {canEditOverride} />
{/if}
