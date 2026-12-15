<script lang="ts">
	/* eslint-disable @typescript-eslint/no-unused-vars */
	import { untrack } from 'svelte';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import * as Form from '$lib/components/ui/form/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import ReferralSubmitBar from './referral-submit-bar.svelte';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Check from '@lucide/svelte/icons/check';
	import { capacityInputSchema, type ReferralInput } from '../domain/referral.schema';
	import type { ReferralSubmitIntent } from '../data/referral.repository';
	import UrgencySelect from './urgency-select.svelte';
	import {
		DRAWER_FIELD,
		DRAWER_FIELDS,
		DRAWER_HINT,
		DRAWER_LABEL,
		DRAWER_REQ,
		DRAWER_TEXTAREA,
		DRAWER_WIDE,
		DRAWER_COMBO
	} from './referral.drawer-styles';
	import ShelterCombobox from './shelter-combobox.svelte';
	import { getShelterCode } from '$lib/db/shelter';

	let {
		evacueeId,
		onSubmit,
		submitting = false,
		variant = 'page',
		formId
	}: {
		evacueeId: string;
		onSubmit: (data: ReferralInput, intent: ReferralSubmitIntent) => void | Promise<void>;
		submitting?: boolean;
		/**
		 * `drawer` = the evacuee-profile drawer layout: only the fields, no step headings and no
		 * submit bar. The drawer shell submits by `formId`; a button's `value` (draft / send) is the intent.
		 */
		variant?: 'page' | 'drawer';
		formId?: string;
	} = $props();

	let submitIntent = $state<ReferralSubmitIntent>('draft');

	const initialData = {
		referral_type: 'capacity' as const,
		// Seeded here (not only by the effect below) so mount fires no programmatic change event.
		evacuee_id: untrack(() => evacueeId),
		reason: '',
		urgency: 'normal' as const,
		to_shelter_code: '',
		notes: ''
	};

	const form = superForm(defaults(initialData, zod4(capacityInputSchema)), {
		id: 'referral-create-capacity',
		SPA: true,
		// Keep the typed values: the send confirm dialog can be cancelled, and the default reset-on-valid
		// would blank the form so it could not be submitted again.
		resetForm: false,
		dataType: 'json',
		validators: zod4(capacityInputSchema),
		// Awaited so superforms' default `multipleSubmits: 'prevent'` holds until the save finishes.
		onUpdate: async ({ form: f }) => {
			if (f.valid) {
				await onSubmit(f.data, submitIntent);
			}
		}
	});

	const { form: formData, errors, enhance, validate } = form;

	$effect(() => {
		if ($formData.evacuee_id !== evacueeId) $formData.evacuee_id = evacueeId;
	});

	function takeIntentFromSubmitter(event: SubmitEvent) {
		const value = (event.submitter as HTMLButtonElement | null)?.value;
		if (value === 'draft' || value === 'send') submitIntent = value;
	}
</script>

{#if variant === 'drawer'}
	<form
		id={formId}
		method="POST"
		use:enhance
		class="contents"
		onsubmitcapture={takeIntentFromSubmitter}
	>
		<section class={DRAWER_FIELDS}>
			<Form.Field {form} name="to_shelter_code" class="{DRAWER_FIELD} {DRAWER_WIDE}">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class={DRAWER_LABEL}
							>ศูนย์ปลายทาง <span class={DRAWER_REQ} aria-hidden="true">*</span></Form.Label
						>
						<ShelterCombobox
							id={props.id}
							bind:value={$formData.to_shelter_code}
							error={$errors.to_shelter_code}
							hideErrorText
							excludeCode={getShelterCode() ?? ''}
							inputClass={DRAWER_COMBO}
							validate={() => {
								// Only re-check once an error is showing, so picking a shelter clears it.
								if ($errors.to_shelter_code?.length) void validate('to_shelter_code');
							}}
							onSelect={(code) => {
								$formData.to_shelter_code = code;
							}}
						/>
					{/snippet}
				</Form.Control>
				<Form.Description class={DRAWER_HINT}>แสดงเฉพาะศูนย์ที่ยังรับได้</Form.Description>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="urgency" class={DRAWER_FIELD}>
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class={DRAWER_LABEL}
							>ระดับความเร่งด่วน <span class={DRAWER_REQ} aria-hidden="true">*</span></Form.Label
						>
						<UrgencySelect bind:value={$formData.urgency} triggerProps={props} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="reason" class="{DRAWER_FIELD} {DRAWER_WIDE}">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class={DRAWER_LABEL}
							>เหตุผลการส่งต่อ / ความจำเป็น <span class={DRAWER_REQ} aria-hidden="true">*</span
							></Form.Label
						>
						<Textarea {...props} bind:value={$formData.reason} class={DRAWER_TEXTAREA} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="notes" class="{DRAWER_FIELD} {DRAWER_WIDE}">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label class={DRAWER_LABEL}>บันทึกข้อความเพิ่มเติม / หมายเหตุ</Form.Label>
						<Textarea {...props} bind:value={$formData.notes} class={DRAWER_TEXTAREA} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</section>
	</form>
{:else}
	<!-- display: contents so the sticky submit bar spans the whole card, not just this form. -->
	<form method="POST" use:enhance class="contents">
		<!-- Step 3: Target Destination -->
		<div class="space-y-4">
			<span class="text-sm font-semibold text-foreground">3. ข้อมูลปลายทางที่ส่งต่อ</span>
			<Form.Field {form} name="to_shelter_code">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label
							>ศูนย์พักพิงปลายทาง (Target Shelter) <span class="text-red-600">*</span></Form.Label
						>
						<ShelterCombobox
							id={props.id}
							bind:value={$formData.to_shelter_code}
							error={$errors.to_shelter_code}
							validate={() => validate('to_shelter_code')}
							excludeCode={getShelterCode() ?? ''}
							onSelect={(code) => {
								$formData.to_shelter_code = code;
							}}
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<hr class="border-border/60" />

		<!-- Step 4: Referral Details -->
		<div class="space-y-4">
			<span class="text-sm font-semibold text-foreground">4. รายละเอียดความจำเป็น</span>

			<div class="grid grid-cols-1 gap-4">
				<Form.Field {form} name="urgency">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>ระดับความเร่งด่วน <span class="text-red-600">*</span></Form.Label>
							<div role="group" aria-label="ระดับความเร่งด่วน" class="mt-1 flex gap-2 md:max-w-md">
								<button
									type="button"
									aria-pressed={$formData.urgency === 'normal'}
									onclick={() => ($formData.urgency = 'normal')}
									class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-center text-sm font-medium transition-all focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none md:min-h-0 md:whitespace-nowrap
								{$formData.urgency === 'normal'
										? 'border-primary bg-primary text-primary-foreground shadow-xs'
										: 'border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground'}"
								>
									<Check class="h-3.5 w-3.5" aria-hidden="true" />
									ปกติ (Normal)
								</button>
								<button
									type="button"
									aria-pressed={$formData.urgency === 'urgent'}
									onclick={() => ($formData.urgency = 'urgent')}
									class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-center text-sm font-medium transition-all focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none md:min-h-0 md:whitespace-nowrap
								{$formData.urgency === 'urgent'
										? 'border-red-600 bg-red-600 text-white shadow-xs dark:border-red-700 dark:bg-red-700'
										: 'border-input bg-background text-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/20 dark:hover:text-red-400'}"
								>
									<AlertTriangle class="h-3.5 w-3.5" aria-hidden="true" />
									เร่งด่วน (Urgent)
								</button>
							</div>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<Form.Field {form} name="reason">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>เหตุผลการส่งต่อ / ความจำเป็น <span class="text-red-600">*</span></Form.Label
						>
						<Textarea
							{...props}
							bind:value={$formData.reason}
							placeholder="ระบุรายละเอียดเหตุผลความจำเป็นในการส่งต่อผู้เข้าพัก"
							rows={3}
							class="min-h-20"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="notes">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>บันทึกข้อความเพิ่มเติม / หมายเหตุ</Form.Label>
						<Textarea
							{...props}
							bind:value={$formData.notes}
							placeholder="ระบุข้อมูลเพิ่มเติม (ถ้ามี)"
							rows={2}
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<ReferralSubmitBar {submitting} onIntent={(intent) => (submitIntent = intent)} />
	</form>
{/if}
