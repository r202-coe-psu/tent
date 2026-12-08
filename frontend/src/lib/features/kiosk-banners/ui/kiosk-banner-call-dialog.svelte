<script lang="ts">
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import { useScannerDevices } from '$lib/features/kiosk-devices';
	import { KIOSK_SCREENS, KIOSK_SCREEN_TYPES } from '$lib/features/shared';
	import type { KioskScreenType } from '$lib/features/shared';
	import { useKioskBannerGroups } from '../application/kiosk-banner.queries';
	import type { CallBannerPrefill } from '../domain/kiosk-banner-call-prefill';

	/**
	 * 「เรียกพบ」 step before the banner form: pick the banner group (= a set of kiosks) and the screen
	 * type the call banner goes on. Confirming hands the choice and the prefill to the caller.
	 */
	let {
		open = $bindable(false),
		shelterCode,
		prefill,
		onconfirm
	}: {
		open?: boolean;
		shelterCode: string;
		prefill: CallBannerPrefill | null;
		onconfirm: (choice: {
			groupId: string;
			screen: KioskScreenType;
			prefill: CallBannerPrefill;
		}) => void;
	} = $props();

	const groupsQuery = useKioskBannerGroups(() => shelterCode);
	const devicesQuery = useScannerDevices(() => shelterCode);

	let groupId = $state('');
	let screen = $state<KioskScreenType>('compact');

	const groups = $derived(groupsQuery.data ?? []);
	const picked = $derived(groups.find((group) => group._id === groupId));
	const members = $derived(
		(devicesQuery.data ?? []).filter((device) => picked?.device_ids.includes(device.device_id))
	);
	const canConfirm = $derived(picked !== undefined && prefill !== null);

	function confirm() {
		if (!picked || !prefill) return;
		onconfirm({ groupId: picked._id, screen, prefill });
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[95dvh] gap-4 overflow-y-auto rounded-2xl sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title class="text-xl font-bold text-slate-900"
				>เรียกพบเจ้าหน้าที่ผ่านแบนเนอร์</Dialog.Title
			>
			<Dialog.Description class="text-sm text-slate-600">
				เลือกกลุ่มเครื่อง kiosk และประเภทหน้าจอที่จะขึ้นแบนเนอร์
			</Dialog.Description>
		</Dialog.Header>

		<section class="flex flex-col gap-2">
			<h3 id="call-banner-group-label" class="font-semibold text-slate-900">กลุ่มแบนเนอร์</h3>
			{#if groupsQuery.isPending}
				<p class="text-sm text-slate-600" role="status">กำลังโหลดกลุ่มแบนเนอร์…</p>
			{:else if groups.length === 0}
				<p
					class="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-slate-700"
				>
					ยังไม่มีกลุ่มแบนเนอร์ กรุณาสร้างกลุ่มก่อน
				</p>
			{:else}
				<RadioGroup.Root
					bind:value={groupId}
					aria-labelledby="call-banner-group-label"
					class="gap-2"
				>
					{#each groups as group (group._id)}
						<label
							class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
						>
							<RadioGroup.Item value={group._id} />
							<span class="font-medium break-words">{group.name}</span>
						</label>
					{/each}
				</RadioGroup.Root>
			{/if}
		</section>

		{#if picked}
			<section class="flex flex-col gap-1 text-sm" aria-live="polite">
				{#if members.length === 0}
					<p class="flex items-center gap-1.5 font-semibold text-amber-900" role="status">
						<TriangleAlert class="size-4 shrink-0" aria-hidden="true" />
						กลุ่มนี้ยังไม่มีเครื่อง แบนเนอร์จะยังไม่ขึ้นจอ
					</p>
				{:else}
					<p class="font-semibold text-slate-900">เครื่องในกลุ่มนี้</p>
					<ul class="list-disc pl-5 text-slate-700">
						{#each members as device (device.device_id)}
							<li>{device.name}</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		<section class="flex flex-col gap-2">
			<h3 id="call-banner-screen-label" class="font-semibold text-slate-900">ประเภทหน้าจอ</h3>
			<RadioGroup.Root bind:value={screen} aria-labelledby="call-banner-screen-label" class="gap-2">
				{#each KIOSK_SCREEN_TYPES as type (type)}
					{@const meta = KIOSK_SCREENS[type]}
					<label
						class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-slate-900"
					>
						<RadioGroup.Item value={type} />
						<span class="font-medium">{meta.label} {meta.size}</span>
					</label>
				{/each}
			</RadioGroup.Root>
		</section>

		<Dialog.Footer>
			<Button variant="outline" onclick={() => (open = false)}>ยกเลิก</Button>
			<Button disabled={!canConfirm} onclick={confirm}>ไปสร้างแบนเนอร์</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
