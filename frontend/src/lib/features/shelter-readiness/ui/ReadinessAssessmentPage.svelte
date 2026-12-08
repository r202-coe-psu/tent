<script lang="ts">
	import { untrack } from 'svelte';
	import { defaults, setError, superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import type {
		ReadinessSectionId,
		ReadinessTier,
		ShelterReadinessAssessmentDoc
	} from '../domain/readiness.types';
	import {
		ReadinessAssessmentFormSchema,
		ReadinessSubmitFormSchema,
		applyFormValuesToDoc,
		assessmentToFormValues
	} from '../domain/readiness.form';
	import { READINESS_SECTIONS, getReadinessCatalogByTier } from '../domain/readiness-catalog';
	import {
		buildInitialAnswersFromCatalog,
		createAssessmentDocPrefilledFromLatest,
		createNewAssessmentDoc,
		tallyAssessmentSummary
	} from '../domain/readiness.utils';
	import {
		useReadinessAssessments,
		useSaveReadinessDraft,
		useSubmitReadinessVerdict
	} from '../application/queries';
	import ReadinessHeaderCard from './ReadinessHeaderCard.svelte';
	import ReadinessStickyNav from './ReadinessStickyNav.svelte';
	import ReadinessQuestionItem from './ReadinessQuestionItem.svelte';
	import ReadinessVerdictCard from './ReadinessVerdictCard.svelte';
	import ReadinessHistoryTimeline from './ReadinessHistoryTimeline.svelte';
	import ResetTierConfirmModal from './ResetTierConfirmModal.svelte';
	import StartAssessmentDialog from './StartAssessmentDialog.svelte';
	import ReadinessStatusBadge from './ReadinessStatusBadge.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import StaffPageShell from '$lib/components/staff-page-shell.svelte';
	import { toast } from 'svelte-sonner';
	import { formatThaiDateTime } from '$lib/utils/date';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import CopyPlus from '@lucide/svelte/icons/copy-plus';
	import Lock from '@lucide/svelte/icons/lock';
	import PlusCircle from '@lucide/svelte/icons/plus-circle';

	interface Props {
		shelterCode: string;
		shelterName: string;
		currentUser: string;
	}

	let { shelterCode, shelterName, currentUser }: Props = $props();

	const assessmentsQuery = useReadinessAssessments(() => shelterCode);
	const draftMutation = useSaveReadinessDraft();
	const submitMutation = useSubmitReadinessVerdict();

	const assessments = $derived(assessmentsQuery.data ?? []);

	// Default view is 'history' (หน้ารวมประวัติการประเมิน เหมือน Daily SOP)
	let view = $state<'history' | 'form'>('history');

	function getInitialDoc(): ShelterReadinessAssessmentDoc {
		return createNewAssessmentDoc({
			shelterCode,
			tier: 'local_admin',
			header: {
				shelter_name: shelterName,
				operating_agency: '',
				max_capacity: 0,
				phone_contact: '',
				building_type: '',
				location_address: '',
				assessor_name: currentUser,
				assessed_date: new Date().toISOString().split('T')[0]
			},
			createdBy: currentUser
		});
	}

	// Active working document. The assessor-edited part (tier, header, answers, verdict,
	// justification) lives in the superform below; the rest (ids, status, audit fields) stays here.
	let currentDoc = $state<ShelterReadinessAssessmentDoc>(getInitialDoc());

	/** Which button started the current submit: `form.submit()` runs `onUpdate` for both. */
	let intent = $state<'draft' | 'submit'>('draft');
	/** Set by `onUpdate` once the verdict is submitted; the view switches in `onUpdated`. */
	let verdictSubmitted = false;

	// Modals state
	let startModalOpen = $state(false);
	let resetModalOpen = $state(false);
	let pendingTier = $state<ReadinessTier | null>(null);

	const isReadOnly = $derived(currentDoc.status === 'submitted');
	const latestCompleted = $derived(assessments.find((d) => d.status === 'submitted') ?? null);

	/** First human-readable message in a Superforms error tree (field errors, nested or array). */
	function firstFormError(errors: unknown): string | null {
		if (typeof errors === 'string') return errors;
		if (Array.isArray(errors)) {
			for (const entry of errors) {
				const found = firstFormError(entry);
				if (found) return found;
			}
			return null;
		}
		if (errors && typeof errors === 'object') {
			for (const value of Object.values(errors)) {
				const found = firstFormError(value);
				if (found) return found;
			}
		}
		return null;
	}

	const form = superForm(
		defaults(
			untrack(() => assessmentToFormValues(currentDoc)),
			zod4Client(ReadinessAssessmentFormSchema)
		),
		{
			SPA: true,
			dataType: 'json',
			validators: zod4Client(ReadinessAssessmentFormSchema),
			resetForm: false,
			invalidateAll: false,
			applyAction: false,
			onUpdate: async ({ form: validated }) => {
				verdictSubmitted = false;
				if (isReadOnly) return;
				const isSubmit = intent === 'submit';

				if (isSubmit) {
					// Verdict + justification are only required for the final submit.
					const extra = ReadinessSubmitFormSchema.safeParse(validated.data);
					if (!extra.success) {
						for (const issue of extra.error.issues) {
							const field = issue.path[0];
							if (field === 'verdict' || field === 'justification_note') {
								setError(validated, field, issue.message);
							}
						}
					}
				}

				if (!validated.valid) {
					toast.error(
						`บันทึกไม่ได้ — ${firstFormError(validated.errors) ?? 'กรุณาตรวจสอบข้อมูลที่กรอก'}`
					);
					return;
				}

				const next = applyFormValuesToDoc(currentDoc, validated.data);
				try {
					if (isSubmit && next.verdict) {
						currentDoc = await submitMutation.mutateAsync({
							doc: next,
							verdict: next.verdict,
							justificationNote: next.justification_note,
							submittedBy: currentUser
						});
						verdictSubmitted = true;
					} else {
						currentDoc = await draftMutation.mutateAsync(next);
					}
				} catch {
					// The mutation hooks already toasted the failure; the form stays as the assessor left it.
				}
			},
			onUpdated: () => {
				if (!verdictSubmitted) return;
				verdictSubmitted = false;
				view = 'history';
			}
		}
	);

	const { form: formData, enhance, submitting: formSubmitting } = form;

	const savingDraft = $derived(draftMutation.isPending);
	const submitting = $derived(submitMutation.isPending);

	// Auto-calculated summary
	const liveSummary = $derived(tallyAssessmentSummary($formData.items));

	/** Load a doc into the working state and the form (start new / prefill / open from history). */
	function loadDoc(doc: ShelterReadinessAssessmentDoc) {
		currentDoc = doc;
		form.reset({ data: assessmentToFormValues(doc) });
	}

	function requestSubmit(next: 'draft' | 'submit') {
		if (isReadOnly || $formSubmitting) return;
		intent = next;
		form.submit();
	}

	function handleTierChangeRequest(newTier: ReadinessTier) {
		if (newTier === $formData.tier) return;
		const hasAnswered = $formData.items.some((i) => i.status !== 'unassessed');
		if (hasAnswered) {
			pendingTier = newTier;
			resetModalOpen = true;
		} else {
			applyTierChange(newTier);
		}
	}

	function applyTierChange(newTier: ReadinessTier) {
		$formData.tier = newTier;
		$formData.items = buildInitialAnswersFromCatalog(getReadinessCatalogByTier(newTier));
	}

	function confirmResetTier() {
		if (pendingTier) {
			applyTierChange(pendingTier);
			pendingTier = null;
			toast.info('รีเซ็ตแบบประเมินตามระดับใหม่เรียบร้อยแล้ว');
		}
		resetModalOpen = false;
	}

	function scrollToSection(sectionId: ReadinessSectionId) {
		const el = document.getElementById(`section-${sectionId}`);
		if (el) {
			el.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	}

	function handleStartNew(tier: ReadinessTier) {
		const previous = $formData.header;
		loadDoc(
			createNewAssessmentDoc({
				shelterCode,
				tier,
				header: {
					shelter_name: shelterName,
					operating_agency: previous.operating_agency,
					max_capacity: previous.max_capacity,
					phone_contact: previous.phone_contact,
					building_type: previous.building_type,
					location_address: previous.location_address,
					assessor_name: currentUser,
					assessed_date: new Date().toISOString().split('T')[0]
				},
				createdBy: currentUser
			})
		);
		view = 'form';
		toast.info(
			`เปิดแบบประเมินฉบับใหม่ (${tier === 'community' ? 'ระดับชุมชน' : tier === 'local_admin' ? 'ระดับ อปท.' : 'ระดับเมือง'})`
		);
	}

	function handleStartPrefilled(latest: ShelterReadinessAssessmentDoc) {
		loadDoc(
			createAssessmentDocPrefilledFromLatest({
				latestDoc: latest,
				createdBy: currentUser
			})
		);
		view = 'form';
		toast.info(
			'คัดลอกผลจากรอบล่าสุดมาตั้งต้นเรียบร้อยแล้ว คุณสามารถตรวจปรับปรุงเฉพาะข้อที่เปลี่ยนได้'
		);
	}

	function handleSelectAssessment(doc: ShelterReadinessAssessmentDoc) {
		loadDoc(doc);
		view = 'form';
	}
</script>

<div
	class={view === 'history'
		? 'relative w-full'
		: 'relative w-full space-y-5 p-4 pb-16 sm:p-6 lg:p-8'}
>
	{#if view === 'history'}
		<!-- View 1: หน้ารวมประวัติการประเมินความพร้อม (History Overview) -->
		{#if assessmentsQuery.isPending}
			<StaffPageShell title="การประเมินความพร้อมศูนย์">
				<div class="space-y-3" role="status" aria-live="polite">
					<span class="sr-only">กำลังโหลดประวัติการประเมิน</span>
					<Skeleton class="h-20 w-full rounded-xl" />
					<Skeleton class="h-24 w-full rounded-xl" />
					<Skeleton class="h-24 w-full rounded-xl" />
				</div>
			</StaffPageShell>
		{:else if assessmentsQuery.isError}
			<StaffPageShell title="การประเมินความพร้อมศูนย์">
				<div
					class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
					role="alert"
				>
					<p>โหลดประวัติการประเมินไม่สำเร็จ: {assessmentsQuery.error.message}</p>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={() => assessmentsQuery.refetch()}>ลองอีกครั้ง</Button
					>
				</div>
			</StaffPageShell>
		{:else}
			<ReadinessHistoryTimeline
				{shelterName}
				{shelterCode}
				{assessments}
				onOpenStartModal={() => (startModalOpen = true)}
				onSelectAssessment={handleSelectAssessment}
			/>
		{/if}
	{:else}
		<!-- View 2: หน้าทำแบบประเมิน (Assessment Form View) -->
		<div
			class="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs sm:p-5 lg:flex-row lg:items-center lg:justify-between"
		>
			<div class="min-w-0 space-y-1.5">
				<div class="flex flex-wrap items-center gap-2.5">
					<Button
						variant="ghost"
						size="sm"
						onclick={() => (view = 'history')}
						class="-ml-2 h-8 cursor-pointer gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
					>
						<ArrowLeft class="size-4" />
						<span>กลับหน้ารวมประวัติ</span>
					</Button>
					<span class="text-slate-300">|</span>
					<h2 class="text-base leading-tight font-bold text-slate-900 sm:text-lg">
						แบบประเมินความพร้อมศูนย์พักพิงอัจฉริยะ
					</h2>
					<ReadinessStatusBadge verdict={$formData.verdict} status={currentDoc.status} size="sm" />
				</div>
				<p class="pl-0 text-xs text-slate-500 sm:pl-1">
					ศูนย์พักพิง: <strong class="text-slate-800">{shelterName}</strong>
					<span class="text-slate-400">({shelterCode})</span>
				</p>
			</div>

			<!-- Form Actions -->
			<div class="flex shrink-0 flex-wrap items-center gap-2">
				<Button
					variant="outline"
					size="sm"
					onclick={() => (startModalOpen = true)}
					class="h-9 gap-1.5 border-primary/30 bg-primary/10 text-xs font-bold text-primary hover:bg-primary/10"
				>
					<PlusCircle class="size-3.5" />
					<span>เริ่มรอบใหม่</span>
				</Button>
			</div>
		</div>

		{#if isReadOnly}
			<div
				class="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900"
			>
				<div class="flex items-center gap-2">
					<span class="inline-flex items-center gap-1.5 font-bold">
						<Lock class="size-3.5" aria-hidden="true" />
						คุณกำลังดูผลการตรวจรอบที่เสร็จสมบูรณ์แล้ว
					</span>
					<span
						>• ตรวจเมื่อ {formatThaiDateTime(currentDoc.submitted_at ?? currentDoc.created_at)} โดย {currentDoc.submitted_by}</span
					>
				</div>
				<Button
					size="sm"
					variant="outline"
					onclick={() => handleStartPrefilled(currentDoc)}
					class="h-7 gap-1.5 border-blue-300 bg-white text-xs font-semibold hover:bg-blue-100"
				>
					<CopyPlus class="size-3" />
					เปิดรอบใหม่โดยใช้ผลนี้
				</Button>
			</div>
		{/if}

		<form method="POST" use:enhance novalidate class="space-y-5">
			<!-- Sticky Nav Bar -->
			<ReadinessStickyNav
				summary={liveSummary}
				{savingDraft}
				readOnly={isReadOnly}
				onSaveDraft={() => requestSubmit('draft')}
				onScrollToSection={scrollToSection}
			/>

			<!-- Header Details Card -->
			<ReadinessHeaderCard
				{form}
				readOnly={isReadOnly}
				onTierChangeRequest={handleTierChangeRequest}
			/>

			<!-- Checklist Sections -->
			<div class="space-y-8 pt-2">
				{#each READINESS_SECTIONS as section (section.id)}
					{@const sectionItems = $formData.items.filter((i) => i.section_id === section.id)}
					<div id={`section-${section.id}`} class="scroll-mt-36 space-y-3">
						<div class="flex items-center justify-between border-b border-slate-200 pb-2">
							<h3 class="text-base font-bold text-slate-900">
								{section.label}
							</h3>
							<span class="text-xs font-semibold text-slate-500 tabular-nums">
								{sectionItems.filter((i) => i.status !== 'unassessed').length} / {sectionItems.length}
								ข้อ
							</span>
						</div>

						<div class="grid grid-cols-1 gap-3">
							{#each $formData.items as item, idx (item.question_id)}
								{#if item.section_id === section.id}
									<ReadinessQuestionItem {form} itemIndex={idx} readOnly={isReadOnly} />
								{/if}
							{/each}
						</div>
					</div>
				{/each}
			</div>

			<!-- Final Verdict and Submission Card -->
			<div class="pt-6">
				<ReadinessVerdictCard
					{form}
					summary={liveSummary}
					{submitting}
					readOnly={isReadOnly}
					onSubmitVerdict={() => requestSubmit('submit')}
				/>
			</div>
		</form>
	{/if}

	<!-- Modal 1: เลือกรูปแบบการเริ่มแบบประเมินใหม่ -->
	<StartAssessmentDialog
		bind:open={startModalOpen}
		latestAssessment={latestCompleted ?? (assessments.length > 0 ? assessments[0] : null)}
		onStartNew={handleStartNew}
		onStartPrefilled={handleStartPrefilled}
		onCancel={() => (startModalOpen = false)}
	/>

	<!-- Modal 2: ยืนยันการรีเซ็ตคำตอบเมื่อเปลี่ยน Tier กลางคัน -->
	<ResetTierConfirmModal
		bind:open={resetModalOpen}
		targetTierLabel={pendingTier === 'community'
			? 'ระดับชุมชน'
			: pendingTier === 'local_admin'
				? 'ระดับ อปท.'
				: 'ระดับเมือง'}
		onConfirm={confirmResetTier}
		onCancel={() => {
			pendingTier = null;
			resetModalOpen = false;
		}}
	/>
</div>
