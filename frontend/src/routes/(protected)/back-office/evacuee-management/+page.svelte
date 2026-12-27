<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Users from '@lucide/svelte/icons/users';
	import Home from '@lucide/svelte/icons/home';
	import EvacueeTab from './evacuee-tab.svelte';
	import HouseholdTab from './household-tab.svelte';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import { staffTabClass } from '$lib/components/staff-tab-class';

	// The dashboard and meals tabs moved to /back-office/overview (redirected in +page.ts).
	type TabKey = 'evacuee' | 'household';
	const tabKeys: readonly TabKey[] = ['evacuee', 'household'];
	const activeTab = $derived.by<TabKey>(() => {
		const requestedTab = page.url.searchParams.get('tab') as TabKey | null;
		return requestedTab && tabKeys.includes(requestedTab) ? requestedTab : 'evacuee';
	});

	function selectTab(tab: TabKey) {
		void goto(resolve(`/back-office/evacuee-management?tab=${tab}`), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}
</script>

<svelte:head>
	<title>จัดการผู้เข้าพัก · SmartShelter</title>
</svelte:head>

<StaffPageShell title="จัดการผู้เข้าพัก">
	<!--
	  --bo-evacuee-tabs-height: sticky tab strip (pt-4 + min-h-11 tabs ≈ 3.75rem).
	  --bo-evacuee-selection-top: selection bars in tab bodies stick under BO chrome + tabs.
	-->
	<div
		class="flex flex-col"
		style="--bo-evacuee-tabs-height: 3.75rem; --bo-evacuee-selection-top: calc(var(--bo-sticky-top) + var(--bo-evacuee-tabs-height));"
	>
		<!-- Sticks under BO chrome (--bo-sticky-top, app.css); bleeds across the shell padding. -->
		<div
			class="sticky top-[var(--bo-sticky-top)] z-20 -mx-4 -mt-4 border-b border-border bg-[#F8FAFC] px-4 pt-4 sm:-mx-6 sm:px-6"
		>
			<nav class="-mx-1 flex gap-1 overflow-x-auto px-1">
				<button
					type="button"
					onclick={() => selectTab('evacuee')}
					aria-current={activeTab === 'evacuee' ? 'page' : undefined}
					class={staffTabClass(activeTab === 'evacuee')}
				>
					<Users class="h-4 w-4" />
					รายชื่อผู้เข้าพัก
				</button>
				<button
					type="button"
					onclick={() => selectTab('household')}
					aria-current={activeTab === 'household' ? 'page' : undefined}
					class={staffTabClass(activeTab === 'household')}
				>
					<Home class="h-4 w-4" />
					รายการครอบครัว
				</button>
			</nav>
		</div>

		<!-- Tab content scrolls with the document -->
		<div class="[scrollbar-gutter:stable] pt-4 sm:pt-6">
			{#if activeTab === 'evacuee'}
				<EvacueeTab />
			{:else}
				<HouseholdTab />
			{/if}
		</div>
	</div>
</StaffPageShell>
