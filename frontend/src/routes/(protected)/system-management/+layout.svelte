<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { LayoutProps } from './$types';
	import {
		systemManagementNavbarGroups,
		isGroup
	} from '$lib/components/system-management-navbar/static';
	import SystemManagementNavbar from '$lib/components/system-management-navbar.svelte';
	import Building from '@lucide/svelte/icons/building';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';

	let { children }: LayoutProps = $props();

	const currentPageNode = $derived.by(() => {
		const currentPath = page.url.pathname;
		for (const group of systemManagementNavbarGroups) {
			for (const item of group.items) {
				if (isGroup(item)) {
					for (const child of item.children) {
						if (child.href && currentPath.startsWith(child.href)) return child;
					}
				} else if (item.href && currentPath.startsWith(item.href)) {
					return item;
				}
			}
		}
		return null;
	});

	const pageTitle = $derived(currentPageNode?.label ?? 'ระบบส่วนกลาง');
	const PageIcon = $derived(currentPageNode?.icon ?? Building);
</script>

<!-- Below lg the mobile bar covers the page header (both pin at the top), so only its height is
     taken; the back-office default stacks the two. -->
<div
	class="flex w-full flex-1 flex-col items-stretch bg-muted/30 text-foreground max-lg:[--bo-sticky-top:var(--bo-mobile-nav-height)] lg:flex-row"
>
	<SystemManagementNavbar />
	<div class="flex w-full min-w-0 flex-1 flex-col">
		<header
			class="sticky top-0 z-30 flex h-16 shrink-0 flex-col justify-center border-b border-sidebar-border bg-card px-4 md:px-6"
		>
			<div class="flex items-center justify-between gap-4">
				<div class="flex min-w-0 flex-1 items-center gap-2.5">
					<a
						href={resolve('/portal')}
						class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border/70 bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
						title="กลับหน้าเลือกเมนูหลัก"
						aria-label="กลับหน้าเลือกเมนูหลัก"
					>
						<ChevronLeft class="size-3.5" />
						<span class="hidden sm:inline">Portal</span>
					</a>
					<span class="text-muted-foreground/40">/</span>
					<div class="flex min-w-0 items-center gap-2">
						<PageIcon class="size-4 shrink-0 text-primary" />
						<h1 class="min-w-0 truncate text-sm font-bold text-foreground">{pageTitle}</h1>
					</div>
				</div>

				<div class="flex shrink-0 items-center gap-2 md:gap-3">
					<span
						class="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-2xs font-bold text-emerald-600"
					>
						<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
						Online
					</span>
				</div>
			</div>
		</header>

		<div class="flex flex-1 flex-col">
			{@render children()}
		</div>
	</div>
</div>
