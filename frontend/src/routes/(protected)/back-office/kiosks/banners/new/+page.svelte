<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import { spatial } from '$lib/tokens';
	import { kioskScreenTypeSchema, type KioskScreenType } from '$lib/features/shared';
	import { getShelterCode } from '$lib/db/shelter';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import {
		KioskBannerForm,
		useCreateKioskBanner,
		useKioskBannerGroups,
		type KioskBannerSavePayload
	} from '$lib/features/kiosk-banners';
	import BackLink from '$lib/components/back-link.svelte';

	/** Every role (SA included) works on the shelter picked in the back-office shelter switcher. */
	const activeShelter = $derived(shelterStore.selectedShelterCode ?? getShelterCode());

	const create = useCreateKioskBanner();
	const groupsQuery = useKioskBannerGroups(() => activeShelter);
	const groups = $derived(groupsQuery.data ?? []);
	/** `?group=` of the group page this one was opened from; ignored unless it is a group of this shelter. */
	const groupParam = $derived(page.url.searchParams.get('group'));
	const defaultGroupId = $derived(
		groupParam && groups.some((group) => group._id === groupParam) ? groupParam : undefined
	);
	/** `?screen=` of the page this one was opened from; the form starts on that screen type. */
	const screenParam = $derived(
		kioskScreenTypeSchema.safeParse(page.url.searchParams.get('screen'))
	);
	const defaultScreen = $derived<KioskScreenType | undefined>(
		screenParam.success ? screenParam.data : undefined
	);

	/** From the food dashboard's 「สร้างประกาศ」 via `goto` state; gone on reload, the form then starts empty. */
	const prefill = page.state.bannerPrefill;

	/** A failed call is already toasted by the mutation hook. */
	async function handleSave(payload: KioskBannerSavePayload) {
		if (!payload.image) return;
		try {
			await create.mutateAsync({
				shelterCode: activeShelter,
				input: payload.input,
				image: payload.image,
				templateImage: payload.templateImage
			});
		} catch {
			return;
		}
		toast.success('สร้างแบนเนอร์แล้ว');
		await goto(
			resolve(
				`/back-office/kiosks/banners/groups/${encodeURIComponent(payload.input.group_id)}/${payload.input.screen_type}`
			)
		);
	}

	const backPath = $derived(
		groupParam
			? (`/back-office/kiosks/banners/groups/${encodeURIComponent(groupParam)}` as const)
			: ('/back-office/kiosks/banners' as const)
	);
	const backLabel = $derived(groupParam ? 'กลับไปกลุ่มแบนเนอร์' : 'กลับไปแบนเนอร์ Kiosk');
</script>

<svelte:head>
	<title>สร้างแบนเนอร์ Kiosk — SmartShelter</title>
</svelte:head>

<StaffPageShell title="สร้างแบนเนอร์" maxWidth="6xl">
	{#snippet backLink()}
		<BackLink href={resolve(backPath)} label={backLabel} class="-ml-3" />
	{/snippet}

	<div class="{spatial.container.staffPageCard} p-4 sm:p-6">
		{#if groupsQuery.isLoading}
			<p class="py-16 text-center text-muted-foreground">กำลังโหลดกลุ่มแบนเนอร์...</p>
		{:else if groupsQuery.isError}
			<p class="py-16 text-center text-sm text-destructive">โหลดกลุ่มแบนเนอร์ไม่สำเร็จ</p>
		{:else}
			<KioskBannerForm
				shelterCode={activeShelter}
				{defaultScreen}
				{groups}
				{defaultGroupId}
				{prefill}
				onsave={handleSave}
			/>
		{/if}
	</div>
</StaffPageShell>
