<script lang="ts">
	import Zap from '@lucide/svelte/icons/zap';
	import type { SuperForm } from 'sveltekit-superforms';
	import type { SuperFormData } from 'sveltekit-superforms/client';
	import type { Shelter, PowerSource, WaterSource, CommunicationChannel } from '../domain/schema';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as Form from '$lib/components/ui/form/index.js';
	import * as Select from '$lib/components/ui/select/index.js';

	let {
		form,
		formData,
		disabled = false,
		embedded = false
	}: {
		form: SuperForm<Shelter>;
		formData: SuperFormData<Shelter>;
		disabled?: boolean;
		embedded?: boolean;
	} = $props();

	const powerSourceOptions: { value: PowerSource; label: string }[] = [
		{ value: 'city_grid', label: '🔌 ไฟฟ้านครหลวง/ภูมิภาค (City Grid)' },
		{ value: 'generator', label: '⚡ เครื่องปั่นไฟ (Generator)' },
		{ value: 'solar', label: '☀️ โซลาร์เซลล์ (Solar)' }
	];

	const waterSourceOptions: { value: WaterSource; label: string }[] = [
		{ value: 'city_water', label: '💧 น้ำประปา (City Water)' },
		{ value: 'water_tank', label: '🛢 แท็งก์น้ำสำรอง (Water Tank)' },
		{ value: 'groundwater', label: '⛲ บ่อบาดาล (Groundwater)' }
	];

	const communicationOptions: { value: CommunicationChannel; label: string; icon: string }[] = [
		{ value: 'cellular', label: 'สัญญาณมือถือ (Cellular)', icon: '📱' },
		{ value: 'wifi', label: 'Wi-Fi ของศูนย์', icon: '🌐' },
		{ value: 'vhf_radio', label: 'วิทยุสื่อสาร VHF (Analog/Local)', icon: '📻' }
	];

	function toggleComm(value: CommunicationChannel) {
		const current = $formData.utilities.communications ?? [];
		const next = current.includes(value)
			? current.filter((c: string) => c !== value)
			: [...current, value];
		$formData.utilities = { ...$formData.utilities, communications: next };
		// Clear vhf_channel if vhf_radio removed
		if (value === 'vhf_radio' && !next.includes('vhf_radio')) {
			$formData.utilities = { ...$formData.utilities, vhf_channel: null };
		}
	}

	const showVhfChannel = $derived(($formData.utilities.communications ?? []).includes('vhf_radio'));
</script>

<section
	id="utilities"
	class={embedded
		? 'space-y-6'
		: 'shelter-form-scroll-mt mb-6 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition-shadow hover:shadow-sm sm:p-8'}
>
	{#if !embedded}
		<div class="flex items-center gap-3 border-b border-slate-100 pb-4">
			<div
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0A2647]/5 text-[#0A2647]"
			>
				<Zap class="h-5 w-5" />
			</div>
			<div>
				<div class="flex items-center gap-2">
					<span class="text-xs font-bold tracking-wider text-[#0284C7] uppercase">ส่วนที่ 5</span>
				</div>
				<h2 class="text-base font-bold text-[#0A2647] sm:text-lg">สถานะสาธารณูปโภคพื้นฐาน</h2>
			</div>
		</div>
	{/if}

	<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
		<Form.Field {form} name="utilities.power_source">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>แหล่งพลังงานหลัก</Form.Label>
					<Select.Root
						type="single"
						value={$formData.utilities.power_source ?? ''}
						onValueChange={(v) =>
							($formData.utilities = {
								...$formData.utilities,
								power_source: (v || null) as PowerSource | null
							})}
						{disabled}
					>
						<Select.Trigger
							{...props}
							class="flex !h-9 w-full items-start rounded-md border border-input bg-background px-3 !pt-1.5 text-sm font-medium shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-placeholder:text-muted-foreground [&_svg]:self-center [&_svg:not([class*='size-'])]:size-4"
						>
							{powerSourceOptions.find((o) => o.value === $formData.utilities.power_source)
								?.label ?? '— เลือก —'}
						</Select.Trigger>
						<Select.Content>
							{#each powerSourceOptions as opt (opt.value)}
								<Select.Item value={opt.value} label={opt.label} />
							{/each}
						</Select.Content>
					</Select.Root>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>

		<Form.Field {form} name="utilities.water_source">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>แหล่งน้ำหลัก</Form.Label>
					<Select.Root
						type="single"
						value={$formData.utilities.water_source ?? ''}
						onValueChange={(v) =>
							($formData.utilities = {
								...$formData.utilities,
								water_source: (v || null) as WaterSource | null
							})}
						{disabled}
					>
						<Select.Trigger
							{...props}
							class="flex !h-9 w-full items-start rounded-md border border-input bg-background px-3 !pt-1.5 text-sm font-medium shadow-xs focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-placeholder:text-muted-foreground [&_svg]:self-center [&_svg:not([class*='size-'])]:size-4"
						>
							{waterSourceOptions.find((o) => o.value === $formData.utilities.water_source)
								?.label ?? '— เลือก —'}
						</Select.Trigger>
						<Select.Content>
							{#each waterSourceOptions as opt (opt.value)}
								<Select.Item value={opt.value} label={opt.label} />
							{/each}
						</Select.Content>
					</Select.Root>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
	</div>

	<Form.Field {form} name="utilities.communications">
		<Form.Control>
			{#snippet children({ props })}
				<Form.Label>ระบบสื่อสารที่มี (เลือกได้หลายตัว)</Form.Label>
				<div class="grid grid-cols-1 gap-2 md:grid-cols-3">
					{#each communicationOptions as opt (opt.value)}
						{@const isSelected = ($formData.utilities.communications ?? []).includes(opt.value)}
						<button
							type="button"
							{...props}
							onclick={() => toggleComm(opt.value)}
							{disabled}
							class="flex items-center justify-center gap-2 rounded-xl border py-3.5 text-sm font-bold transition-colors {isSelected
								? 'border-primary bg-primary text-primary-foreground'
								: 'border-border bg-background hover:bg-muted'}"
						>
							<span>{opt.icon}</span>
							<span>{opt.label}</span>
						</button>
					{/each}
				</div>
			{/snippet}
		</Form.Control>
		<Form.FieldErrors />
	</Form.Field>

	{#if showVhfChannel}
		<Form.Field {form} name="utilities.vhf_channel">
			<Form.Control>
				{#snippet children({ props })}
					<Form.Label>คลื่นความถี่ VHF (free text)</Form.Label>
					<Input
						{...props}
						bind:value={$formData.utilities.vhf_channel}
						{disabled}
						placeholder="เช่น CH-16 / KHO-01"
					/>
				{/snippet}
			</Form.Control>
			<Form.FieldErrors />
		</Form.Field>
	{/if}
</section>
