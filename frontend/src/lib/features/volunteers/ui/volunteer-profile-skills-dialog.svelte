<script lang="ts">
	/**
	 * "แก้ไขทักษะ" of the volunteer profile (#1743). General skills can be ticked and unticked;
	 * controlled skills are shown but locked, as in the roster's manage dialog — their certificate
	 * is handled by the review dialog. Stored values the catalog cannot resolve are kept as they
	 * are. Mounted only while open.
	 */
	import Award from '@lucide/svelte/icons/award';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { Skeleton } from '$lib/components/ui/skeleton/index.js';
	import { EvacueeEditModalShell } from '$lib/features/people';
	import { useSkillOptions, useUpdateVolunteer } from '../application/queries';
	import { toSkillCodes } from '../domain/skill-catalog';
	import { skillVerificationStatus, VERIFICATION_STATUS_LABEL } from '../domain/verification';
	import type { Volunteer } from '../domain/volunteer.schema';

	let { volunteer, onClose }: { volunteer: Volunteer; onClose: () => void } = $props();

	const updateMutation = useUpdateVolunteer(useQueryClient());
	const catalog = useSkillOptions();
	const held = $derived(toSkillCodes(volunteer.skills, catalog.options));
	/** Only what was changed here, so a late catalog cannot overwrite the profile's own list. */
	let changes = $state<Record<string, boolean>>({});
	const isTicked = (code: string) => changes[code] ?? held.includes(code);

	async function save() {
		const added = Object.keys(changes).filter((code) => changes[code] && !held.includes(code));
		const skills = [...held.filter((code) => changes[code] !== false), ...added];
		try {
			await updateMutation.mutateAsync({ ...volunteer, skills });
			toast.success('บันทึกทักษะแล้ว');
			onClose();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'บันทึกทักษะไม่สำเร็จ');
		}
	}
</script>

<EvacueeEditModalShell
	show
	title="แก้ไขทักษะ"
	description="{volunteer.first_name} {volunteer.last_name}"
	titleId="volunteer-profile-skills-title"
	icon={Award}
	cancelLabel="ยกเลิก"
	submitLabel="บันทึก"
	savingLabel="กำลังบันทึก..."
	saving={updateMutation.isPending}
	submitDisabled={catalog.isPending || catalog.options.length === 0}
	{onClose}
	onSubmit={save}
>
	<p class="mb-3 text-sm text-[#64748B]">
		ทักษะควบคุมแก้ที่นี่ไม่ได้ ใช้ปุ่ม "ตรวจสอบและอนุมัติ" ในหน้าโปรไฟล์
	</p>
	{#if catalog.isPending}
		<div class="space-y-2" role="status" aria-label="กำลังโหลดทักษะ">
			<Skeleton class="h-14 rounded-xl" />
			<Skeleton class="h-14 rounded-xl" />
		</div>
	{:else if catalog.isError}
		<div role="alert" class="space-y-2 text-sm text-destructive">
			<p>โหลดทะเบียนทักษะไม่สำเร็จ</p>
			<Button variant="outline" class="min-h-11" onclick={() => void catalog.refetch()}>
				ลองอีกครั้ง
			</Button>
		</div>
	{:else if catalog.options.length === 0}
		<p class="rounded-xl border border-dashed border-[#CBD5E1] p-6 text-center text-[#64748B]">
			ยังไม่มีทักษะในทะเบียนกลาง
		</p>
	{:else}
		<ul class="space-y-2">
			{#each catalog.options as skill (skill.code)}
				<li>
					<label
						class="flex min-h-14 items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 {skill.controlled
							? 'opacity-70'
							: 'cursor-pointer'}"
					>
						<Checkbox
							checked={isTicked(skill.code)}
							disabled={skill.controlled}
							onCheckedChange={(value) => (changes[skill.code] = value === true)}
						/>
						<span class="min-w-0 flex-1">
							<span class="block font-semibold text-[#0F172A]">{skill.label}</span>
							{#if skill.controlled}
								<span class="block text-sm font-normal text-[#64748B]">
									ทักษะควบคุม{isTicked(skill.code)
										? ` · ${VERIFICATION_STATUS_LABEL[skillVerificationStatus(volunteer, skill.code)]}`
										: ''}
								</span>
							{/if}
						</span>
					</label>
				</li>
			{/each}
		</ul>
	{/if}
</EvacueeEditModalShell>
