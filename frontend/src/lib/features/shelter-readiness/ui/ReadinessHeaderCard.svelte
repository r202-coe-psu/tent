<script lang="ts">
	import type { SuperForm } from 'sveltekit-superforms';
	import type { ReadinessTier } from '../domain/readiness.types';
	import type { ReadinessAssessmentFormValues } from '../domain/readiness.form';
	import * as Card from '$lib/components/ui/card';
	import * as Form from '$lib/components/ui/form';
	import { sanitizePhoneTyping } from '$lib/db/model';
	import { Input } from '$lib/components/ui/input';
	import { DatePicker } from '$lib/components/ui/date-picker';
	import * as Select from '$lib/components/ui/select';
	import Building2 from '@lucide/svelte/icons/building-2';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';

	type TextKey =
		'shelter_name' | 'community_name' | 'operating_agency' | 'building_type' | 'assessor_name';

	interface Props {
		form: SuperForm<ReadinessAssessmentFormValues>;
		readOnly?: boolean;
		onTierChangeRequest: (newTier: ReadinessTier) => void;
	}

	let { form, readOnly = false, onTierChangeRequest }: Props = $props();

	// The form instance is created once by the page and never swapped.
	// svelte-ignore state_referenced_locally
	const { form: formData } = form;

	const tier = $derived($formData.tier);

	const tierOptions: { value: ReadinessTier; label: string }[] = [
		{ value: 'community', label: 'ระดับชุมชน (10+ คน / บ้านพัก)' },
		{ value: 'local_admin', label: 'ระดับ อปท. (50-500 คน / วัด โรงเรียน)' },
		{ value: 'city', label: 'ระดับเมือง (5,000+ คน / มหาวิทยาลัย)' }
	];

	const tierDescriptions: Record<ReadinessTier, { title: string; subtitle: string }> = {
		community: {
			title: 'ระดับชุมชน',
			subtitle: 'ความจุ 10+ คนต่อหลัง เช่น บ้านพัก 1-2 ชั้น ชุมชน'
		},
		local_admin: {
			title: 'ระดับองค์กรปกครองส่วนท้องถิ่น',
			subtitle: 'ความจุ 50–500 คนขึ้นไป เช่น วัด โรงเรียน มัสยิด โรงแรม'
		},
		city: {
			title: 'ระดับเมือง',
			subtitle: 'ความจุ 5,000 คนขึ้นไป เช่น มหาวิทยาลัย ศูนย์ประชุมนานาชาติ'
		}
	};
</script>

{#snippet textField(key: TextKey, label: string, placeholder: string, span = '')}
	<Form.Field {form} name={`header.${key}` as const} class="space-y-1.5 {span}">
		<Form.Control>
			{#snippet children({ props })}
				<Form.Label class="text-xs font-medium text-slate-600">{label}</Form.Label>
				<Input
					{...props}
					bind:value={$formData.header[key]}
					disabled={readOnly}
					{placeholder}
					class="h-9 text-xs"
				/>
			{/snippet}
		</Form.Control>
		<Form.FieldErrors class="text-xs" />
	</Form.Field>
{/snippet}

<Card.Root class="border border-slate-200/80 bg-white shadow-2xs">
	<Card.Header class="border-b border-slate-100 pb-3">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex items-center gap-2.5">
				<div class="rounded-lg bg-primary/10 p-2 text-primary">
					<Building2 class="size-5" />
				</div>
				<div>
					<Card.Title class="text-base font-bold text-slate-800">
						ข้อมูลทั่วไปของศูนย์พักพิงและระดับการตรวจประเมิน
					</Card.Title>
					<Card.Description class="text-xs text-slate-500">
						อ้างอิงตามคู่มือการจัดตั้งและการบริหารจัดการศูนย์พักพิงชั่วคราว ปภ. (2565)
					</Card.Description>
				</div>
			</div>

			<!-- Tier Selector Dropdown / Segment -->
			<Form.Field {form} name="tier" class="flex flex-col gap-1 space-y-0 sm:items-end">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class="flex items-center gap-1 text-xs font-semibold text-slate-700">
							<ShieldAlert class="size-3.5 text-primary" />
							ระดับเกณฑ์มาตรฐาน:
						</Form.Label>
						{#if readOnly}
							<span
								class="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-bold text-primary"
							>
								{tierDescriptions[tier].title}
							</span>
						{:else}
							<!-- The confirm dialog (answers reset) lives in the page: it applies the new tier. -->
							<Select.Root
								type="single"
								bind:value={() => tier, (v) => onTierChangeRequest(v as ReadinessTier)}
							>
								<Select.Trigger {...props} class="text-xs font-semibold text-slate-800">
									{tierOptions.find((o) => o.value === tier)?.label}
								</Select.Trigger>
								<Select.Content align="end">
									{#each tierOptions as opt (opt.value)}
										<Select.Item value={opt.value} label={opt.label}>{opt.label}</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						{/if}
					{/snippet}
				</Form.Control>
				<Form.FieldErrors class="text-xs" />
			</Form.Field>
		</div>
	</Card.Header>

	<Card.Content class="space-y-4 pt-4">
		<!-- ศูนย์ -->
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
			{@render textField(
				'shelter_name',
				'ชื่อศูนย์พักพิง',
				'เช่น ศูนย์พักพิงวัดคลองแห',
				'sm:col-span-2'
			)}
			{@render textField('building_type', 'ประเภทอาคาร / สถานที่', 'เช่น อาคารเรียน, ศาลาวัด')}

			<!-- ความจุสูงสุด -->
			<Form.Field {form} name="header.max_capacity" class="space-y-1.5">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class="text-xs font-medium text-slate-600">ความจุสูงสุด (คน)</Form.Label>
						<Input
							{...props}
							type="number"
							bind:value={
								() => $formData.header.max_capacity,
								// A cleared number input gives null/NaN — kept as is so the schema can say so.
								(v) => ($formData.header.max_capacity = v as number)
							}
							disabled={readOnly}
							min="0"
							class="h-9 text-right text-xs tabular-nums"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors class="text-xs" />
			</Form.Field>
		</div>

		<!-- ผู้ดูแล -->
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
			{@render textField('community_name', 'ชุมชน / หมู่บ้าน', 'เช่น บ้านคลองแห')}
			{@render textField(
				'operating_agency',
				'หน่วยงาน / ผู้รับผิดชอบ',
				'เช่น เทศบาลเมืองคลองแห',
				'sm:col-span-2'
			)}
			<!-- เบอร์โทรศัพท์ -->
			<Form.Field {form} name="header.phone_contact" class="space-y-1.5">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class="text-xs font-medium text-slate-600">เบอร์โทรศัพท์ติดต่อ</Form.Label>
						<Input
							{...props}
							type="tel"
							inputmode="tel"
							autocomplete="tel"
							bind:value={
								() => $formData.header.phone_contact,
								(v) => ($formData.header.phone_contact = sanitizePhoneTyping(v))
							}
							disabled={readOnly}
							placeholder="เช่น 074-123456"
							class="h-9 text-xs tabular-nums"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors class="text-xs" />
			</Form.Field>
		</div>

		<!-- การประเมิน -->
		<div
			class="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-4"
		>
			{@render textField('assessor_name', 'ผู้ประเมิน', 'ชื่อ-นามสกุล ผู้ประเมิน')}

			<!-- วันที่ประเมิน -->
			<Form.Field {form} name="header.assessed_date" class="space-y-1.5">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class="text-xs font-medium text-slate-600">วันที่ประเมิน</Form.Label>
						<DatePicker
							{...props}
							bind:value={$formData.header.assessed_date}
							disabled={readOnly}
							ariaLabel="วันที่ประเมิน"
							placeholder="วว/ดด/ปปปป"
							class="h-9 text-xs"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors class="text-xs" />
			</Form.Field>
		</div>
	</Card.Content>
</Card.Root>
