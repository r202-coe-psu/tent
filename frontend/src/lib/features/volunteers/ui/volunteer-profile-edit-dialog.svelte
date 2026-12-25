<script lang="ts">
	/**
	 * "แก้ไขข้อมูลส่วนบุคคล" of the volunteer profile (#1743), in the evacuee profile's edit shell.
	 * Saves through the same `useUpdateVolunteer` as the roster's manage dialog, so the
	 * one-phone-per-shelter check applies. Mounted only while open: the form starts from the
	 * profile as it is now.
	 */
	import { resolve } from '$app/paths';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { defaults, setError, superForm } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { EvacueeEditModalShell } from '$lib/features/people';
	import { useUpdateVolunteer } from '../application/queries';
	import {
		isVolunteerPhoneTakenError,
		phoneTakenReactivateHint,
		type ExistingVolunteerSummary
	} from '../domain/phone-errors';
	import {
		applyProfileEdit,
		profileEditSchema,
		profileEditValues
	} from '../domain/volunteer-profile-edit';
	import type { Volunteer } from '../domain/volunteer.schema';

	let { volunteer, onClose }: { volunteer: Volunteer; onClose: () => void } = $props();

	const updateMutation = useUpdateVolunteer(useQueryClient());
	let phoneHolders = $state<ExistingVolunteerSummary[]>([]);
	const reactivateHint = $derived(phoneTakenReactivateHint(phoneHolders));

	// svelte-ignore state_referenced_locally
	const form = superForm(defaults(profileEditValues(volunteer), zod4(profileEditSchema)), {
		SPA: true,
		validators: zod4(profileEditSchema),
		resetForm: false,
		// A dialog, not a page: nothing to reload and no page `form` to fill.
		applyAction: false,
		invalidateAll: false,
		onUpdate: async ({ form: validated }) => {
			if (!validated.valid) return;
			phoneHolders = [];
			try {
				await updateMutation.mutateAsync(applyProfileEdit(volunteer, validated.data));
				toast.success('บันทึกข้อมูลอาสาสมัครแล้ว');
				onClose();
			} catch (err) {
				if (isVolunteerPhoneTakenError(err)) {
					setError(validated, 'phone', err.message);
					phoneHolders = err.existing;
					return;
				}
				toast.error(err instanceof Error ? err.message : 'บันทึกข้อมูลไม่สำเร็จ');
			}
		}
	});
	const { form: formData, errors, submitting } = form;
</script>

{#snippet field(
	name: 'first_name' | 'last_name' | 'nickname' | 'occupation' | 'phone' | 'email' | 'organization',
	label: string,
	required = false,
	type = 'text'
)}
	<div class="space-y-1.5">
		<Label for="vp-{name}" class="text-sm font-semibold text-slate-700">
			{label}{#if required}<span class="text-destructive"> *</span>{/if}
		</Label>
		<Input
			id="vp-{name}"
			class="h-11"
			{type}
			bind:value={$formData[name]}
			aria-invalid={$errors[name] ? true : undefined}
			aria-describedby={$errors[name] ? `vp-${name}-error` : undefined}
		/>
		{#if $errors[name]}
			<p id="vp-{name}-error" class="text-sm text-destructive">{$errors[name]}</p>
		{/if}
	</div>
{/snippet}

<form method="post" use:form.enhance novalidate>
	<EvacueeEditModalShell
		show
		title="แก้ไขข้อมูลส่วนบุคคล"
		description="{volunteer.first_name} {volunteer.last_name}"
		titleId="volunteer-profile-edit-title"
		cancelLabel="ยกเลิก"
		submitLabel="บันทึก"
		savingLabel="กำลังบันทึก..."
		submitType="submit"
		saving={$submitting}
		{onClose}
	>
		<div class="grid gap-4 sm:grid-cols-2">
			{@render field('first_name', 'ชื่อ', true)}
			{@render field('last_name', 'นามสกุล', true)}
			{@render field('nickname', 'ชื่อเล่น')}
			{@render field('occupation', 'อาชีพ')}
			{@render field('phone', 'เบอร์มือถือ', false, 'tel')}
			{@render field('email', 'อีเมล', false, 'email')}
			<div class="sm:col-span-2">
				{@render field('organization', 'หน่วยงาน / สังกัด')}
			</div>
			<fieldset class="space-y-1.5 sm:col-span-2">
				<legend class="text-sm font-semibold text-[#0F172A]">ชนิดบุคคล</legend>
				<div class="grid grid-cols-2 gap-2">
					{#each [['volunteer', 'อาสาสมัคร'], ['staff', 'เจ้าหน้าที่ประจำ']] as const as [value, label] (value)}
						<Button
							type="button"
							variant="outline"
							class="min-h-11 {$formData.personnel_type === value
								? 'border-[#0A2647] bg-[#F0F9FF] text-[#0A2647]'
								: ''}"
							aria-pressed={$formData.personnel_type === value}
							onclick={() => ($formData.personnel_type = value)}
						>
							{label}
						</Button>
					{/each}
				</div>
			</fieldset>
		</div>

		{#if phoneHolders.length > 0}
			<div
				role="alert"
				class="mt-4 space-y-2 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive"
			>
				<p class="font-semibold">พบโปรไฟล์ที่ใช้เบอร์นี้แล้วในศูนย์</p>
				{#if reactivateHint}<p>{reactivateHint}</p>{/if}
				<div class="flex flex-wrap gap-2">
					{#each phoneHolders as holder (holder._id)}
						<Button
							variant="outline"
							class="min-h-11 text-foreground"
							href={resolve(`/back-office/volunteers/profile/${encodeURIComponent(holder._id)}`)}
							onclick={onClose}
						>
							เปิดโปรไฟล์ {holder.volunteer_code || 'ดูข้อมูล'}{holder.status === 'inactive'
								? ' (ปิดใช้งานอยู่)'
								: ''}
						</Button>
					{/each}
				</div>
			</div>
		{/if}
		<p class="mt-4 text-sm text-[#64748B]">
			เลขบัตรประชาชนแก้ไม่ได้ในหน้านี้ ถ้าแก้ต้องให้ยืนยันตัวตนใหม่
		</p>
	</EvacueeEditModalShell>
</form>
