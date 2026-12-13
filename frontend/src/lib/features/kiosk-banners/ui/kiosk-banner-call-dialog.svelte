<script lang="ts">
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import { useScannerDevices } from '$lib/features/kiosk-devices';
	import { KIOSK_SCREENS, KIOSK_SCREEN_TYPES } from '$lib/features/shared';
	import type { KioskScreenType } from '$lib/features/shared';
	import { useKioskBannerGroups } from '../application/kiosk-banner.queries';
	import {
		buildCallBannerPrefill,
		CALL_BANNER_DEFAULT_POINT,
		CALL_BANNER_INVITE,
		CALL_BANNER_POINT_MAX,
		type CallBannerCandidate,
		type CallBannerPrefill
	} from '../domain/kiosk-banner-call-prefill';
	import { KIOSK_BANNER_TEMPLATE_LIMITS } from '../domain/kiosk-banner-template';

	/**
	 * 「สร้างประกาศ」 before the banner form, in two steps: tick the people to list, then name the
	 * meeting point and pick the banner group (= a set of kiosks) and the screen type. Confirming hands the choice and the
	 * prefill to the caller.
	 */
	let {
		open = $bindable(false),
		shelterCode,
		candidates,
		skipPeopleStep = false,
		onconfirm
	}: {
		open?: boolean;
		shelterCode: string;
		/** Everyone who may be listed; none start ticked. */
		candidates: readonly CallBannerCandidate[];
		/**
		 * The caller already knows who to announce (e.g. one person's page): every candidate is
		 * listed and the dialog opens on the meeting point / group / screen step.
		 */
		skipPeopleStep?: boolean;
		onconfirm: (choice: {
			groupId: string;
			screen: KioskScreenType;
			prefill: CallBannerPrefill;
		}) => void;
	} = $props();

	const groupsQuery = useKioskBannerGroups(() => shelterCode);
	const devicesQuery = useScannerDevices(() => shelterCode);

	// svelte-ignore state_referenced_locally
	let step = $state<'people' | 'target'>(skipPeopleStep ? 'target' : 'people');
	let pickedIds = $state<string[]>([]);
	let query = $state('');
	let groupId = $state('');
	let screen = $state<KioskScreenType>('compact');
	let meetingPoint = $state(CALL_BANNER_DEFAULT_POINT);
	const pointMissing = $derived(meetingPoint.trim() === '');

	const picked = $derived(
		skipPeopleStep ? [...candidates] : candidates.filter((c) => pickedIds.includes(c.id))
	);
	// Search narrows the list only: ticks outside it are kept, and select all acts on what is shown.
	const shown = $derived(candidates.filter((c) => c.name.includes(query.trim())));
	const shownPicked = $derived(shown.filter((c) => pickedIds.includes(c.id)));
	const allShownPicked = $derived(shown.length > 0 && shownPicked.length === shown.length);
	const selectAllLabel = $derived(
		`${query.trim() ? 'เลือกทั้งหมดที่ค้นพบ' : 'เลือกทั้งหมด'} (${shownPicked.length}/${shown.length} คน)`
	);
	// The point only shapes the heading; step 1 checks the body, so a cleared point never blocks it.
	const check = $derived(
		buildCallBannerPrefill(
			picked.map((c) => c.name),
			new Date(),
			pointMissing ? CALL_BANNER_DEFAULT_POINT : meetingPoint
		)
	);
	const bodyLength = $derived(
		check.ok ? check.prefill.template.body.length : check.reason === 'too_long' ? check.length : 0
	);

	const groups = $derived(groupsQuery.data ?? []);
	const group = $derived(groups.find((g) => g._id === groupId));
	const members = $derived(
		(devicesQuery.data ?? []).filter((device) => group?.device_ids.includes(device.device_id))
	);

	// Design variant (`skipPeopleStep`, opened from one person's page): see MobileAnnounce.dc.html.
	const optionClass = (on: boolean) =>
		skipPeopleStep
			? `flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-slate-900 ${on ? 'border-[#0A2647] bg-slate-50' : 'border-slate-200 bg-white'}`
			: 'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-slate-900';
	const radioClass = $derived(
		skipPeopleStep
			? 'size-[18px] border-2 border-[#94A3B8] bg-white shadow-none data-[state=checked]:border-[#0A2647] data-[state=checked]:bg-white data-[state=checked]:text-[#0A2647]'
			: ''
	);
	const buttonClass = $derived(skipPeopleStep ? 'h-11 rounded-[10px] px-4 font-semibold' : '');
	// Everyone `confirm` will list, so the row never names fewer people than the banner does.
	const callees = $derived(picked.map((c) => c.name).join(', '));

	function toggle(id: string, on: boolean) {
		pickedIds = on ? [...pickedIds, id] : pickedIds.filter((x) => x !== id);
	}

	function toggleShown(on: boolean) {
		const ids = shown.map((c) => c.id);
		pickedIds = on
			? [...new Set([...pickedIds, ...ids])]
			: pickedIds.filter((id) => !ids.includes(id));
	}

	function confirm() {
		// Built again so the window starts at the moment of confirming, not when the list was ticked.
		const result = buildCallBannerPrefill(
			picked.map((c) => c.name),
			new Date(),
			meetingPoint
		);
		if (!group || !result.ok) return;
		onconfirm({ groupId: group._id, screen, prefill: result.prefill });
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		class={skipPeopleStep
			? 'max-h-[95dvh] gap-4 overflow-y-auto rounded-2xl bg-white p-5 text-base shadow-md ring-0 sm:max-w-[520px] [&>[data-slot=dialog-close]]:hidden'
			: 'max-h-[95dvh] gap-4 overflow-y-auto rounded-2xl sm:max-w-lg'}
	>
		<Dialog.Header class={skipPeopleStep ? 'gap-1' : ''}>
			<Dialog.Title
				class="text-xl font-bold text-slate-900 {skipPeopleStep ? 'leading-normal' : ''}"
				>สร้างประกาศผ่านแบนเนอร์</Dialog.Title
			>
			<Dialog.Description class="text-sm text-slate-600">
				{step === 'people'
					? 'ขั้นที่ 1 จาก 2 · เลือกรายชื่อที่จะประกาศ'
					: `${skipPeopleStep ? '' : 'ขั้นที่ 2 จาก 2 · '}ระบุจุดเรียกพบ เลือกกลุ่มเครื่อง kiosk และประเภทหน้าจอ`}
			</Dialog.Description>
		</Dialog.Header>

		{#if skipPeopleStep}
			<div
				class="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
			>
				<span
					class="flex size-8 shrink-0 items-center justify-center rounded-xl border border-[#BFD4F2] bg-[#E4F0FF] text-sm font-bold text-[#124481]"
					aria-hidden="true">{[...callees][0] ?? ''}</span
				>
				<span class="flex min-w-0 flex-col">
					<span class="text-sm text-slate-500">ประกาศเรียก</span>
					<span class="font-semibold break-words text-slate-900">{callees}</span>
				</span>
			</div>
		{/if}

		{#if step === 'people'}
			<section class="flex flex-col gap-2" aria-labelledby="call-banner-people-label">
				<h3 id="call-banner-people-label" class="font-semibold text-slate-900">รายชื่อ</h3>
				{#if candidates.length === 0}
					<p
						class="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-slate-700"
					>
						ไม่มีผู้ที่ยังรับอาหารไม่ครบ
					</p>
				{:else}
					<Input
						type="search"
						bind:value={query}
						placeholder="ค้นหาชื่อ"
						aria-label="ค้นหาชื่อ"
						class="h-11"
					/>
					{#if shown.length === 0}
						<p class="px-3 py-4 text-center text-sm text-slate-600">ไม่พบชื่อที่ค้นหา</p>
					{:else}
						<label
							class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-slate-900"
						>
							<Checkbox
								checked={allShownPicked}
								indeterminate={shownPicked.length > 0 && !allShownPicked}
								onCheckedChange={(v) => toggleShown(v === true)}
							/>
							{selectAllLabel}
						</label>
						<ul class="flex max-h-72 flex-col gap-1 overflow-y-auto">
							{#each shown as candidate (candidate.id)}
								<li>
									<label
										class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-slate-900 hover:bg-slate-50"
									>
										<Checkbox
											checked={pickedIds.includes(candidate.id)}
											onCheckedChange={(v) => toggle(candidate.id, v === true)}
										/>
										<span class="break-words">{candidate.name}</span>
									</label>
								</li>
							{/each}
						</ul>
					{/if}
					<p class="text-sm font-semibold text-slate-900 tabular-nums">
						เลือกแล้ว {picked.length} จาก {candidates.length} คน
					</p>
					<p
						class="text-sm tabular-nums {check.ok || check.reason === 'empty'
							? 'text-slate-600'
							: 'font-semibold text-red-700'}"
						role="status"
					>
						{#if !check.ok && check.reason === 'too_long'}
							รายชื่อยาวเกินแบนเนอร์ ({bodyLength}/{KIOSK_BANNER_TEMPLATE_LIMITS.bodyMax} ตัวอักษร) —
							ลดจำนวนคน
						{:else}
							ข้อความ {bodyLength}/{KIOSK_BANNER_TEMPLATE_LIMITS.bodyMax} ตัวอักษร
						{/if}
					</p>
				{/if}
			</section>
		{:else}
			<section class="flex flex-col gap-2">
				<Label for="call-banner-point" class="font-semibold text-slate-900">
					จุดเรียกพบ <span class="text-red-600" aria-hidden="true">*</span>
				</Label>
				<Input
					id="call-banner-point"
					bind:value={meetingPoint}
					maxlength={CALL_BANNER_POINT_MAX}
					required
					aria-invalid={pointMissing}
					aria-describedby="call-banner-point-hint"
					placeholder="เช่น จุดแจกอาหาร, โต๊ะลงทะเบียน"
					class="h-11 {skipPeopleStep ? 'rounded-[10px] border-slate-300 shadow-none' : ''}"
				/>
				<p
					id="call-banner-point-hint"
					class="text-sm break-words {pointMissing
						? 'font-semibold text-red-700'
						: 'text-slate-600'}"
				>
					{pointMissing
						? 'กรุณาระบุจุดเรียกพบ'
						: `หัวข้อประกาศ: ${CALL_BANNER_INVITE}${meetingPoint.trim()}`}
				</p>
			</section>

			<section class="flex flex-col gap-2">
				<h3 id="call-banner-group-label" class="font-semibold text-slate-900">กลุ่มแบนเนอร์</h3>
				{#if groupsQuery.isPending}
					<p class="text-sm text-slate-600" role="status">กำลังโหลดกลุ่มแบนเนอร์…</p>
				{:else if groupsQuery.isError}
					<p
						class="rounded-xl border border-red-200 bg-red-50 px-4 py-6 text-center text-red-800"
						role="status"
					>
						โหลดกลุ่มแบนเนอร์ไม่สำเร็จ
					</p>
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
						{#each groups as g (g._id)}
							<label class={optionClass(groupId === g._id)}>
								<RadioGroup.Item value={g._id} class={radioClass} />
								<span class="font-medium break-words">{g.name}</span>
							</label>
						{/each}
					</RadioGroup.Root>
				{/if}
			</section>

			{#if group}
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
				<RadioGroup.Root
					bind:value={screen}
					aria-labelledby="call-banner-screen-label"
					class="gap-2"
				>
					{#each KIOSK_SCREEN_TYPES as type (type)}
						{@const meta = KIOSK_SCREENS[type]}
						<label class={optionClass(screen === type)}>
							<RadioGroup.Item value={type} class={radioClass} />
							<span class="font-medium">{meta.label} {meta.size}</span>
						</label>
					{/each}
				</RadioGroup.Root>
			</section>

			{#if !check.ok && check.reason !== 'no_point'}
				<!-- Without the people step (`skipPeopleStep`) this is the only place the block is explained. -->
				<p class="text-sm font-semibold text-red-700 tabular-nums" role="status">
					{#if check.reason === 'too_long'}
						รายชื่อยาวเกินแบนเนอร์ ({bodyLength}/{KIOSK_BANNER_TEMPLATE_LIMITS.bodyMax} ตัวอักษร)
					{:else}
						ไม่มีรายชื่อที่จะประกาศ
					{/if}
				</p>
			{/if}
		{/if}

		<Dialog.Footer
			class={skipPeopleStep
				? 'mx-0 mb-0 flex-row flex-wrap justify-end border-0 bg-transparent p-0'
				: ''}
		>
			{#if step === 'people'}
				<Button variant="outline" onclick={() => (open = false)}>ยกเลิก</Button>
				<Button disabled={!check.ok} onclick={() => (step = 'target')}>ถัดไป</Button>
			{:else}
				{#if skipPeopleStep}
					<Button
						variant="outline"
						class="{buttonClass} border-slate-300 bg-white text-slate-900"
						onclick={() => (open = false)}>ยกเลิก</Button
					>
				{:else}
					<Button variant="outline" onclick={() => (step = 'people')}>ย้อนกลับ</Button>
				{/if}
				<Button
					class="{buttonClass} {skipPeopleStep
						? 'border-[#0A2647] bg-[#0A2647] text-white hover:bg-[#0A2647]/90'
						: ''}"
					disabled={!group || !check.ok || pointMissing}
					onclick={confirm}>ไปสร้างแบนเนอร์</Button
				>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
