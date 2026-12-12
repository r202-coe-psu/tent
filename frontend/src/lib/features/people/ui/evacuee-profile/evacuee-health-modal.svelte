<script lang="ts">
	import { untrack } from 'svelte';
	import HeartPulse from '@lucide/svelte/icons/heart-pulse';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import HeartHandshake from '@lucide/svelte/icons/heart-handshake';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import {
		evacueeHealthEditFormSchema,
		type BloodGroup,
		type CareTrack,
		type Evacuee,
		type Medical,
		type Screening
	} from '$lib/features/people';
	import { resolveMasterCodes, useMasterData } from '$lib/features/master-data';
	import { defaults, superForm } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import {
		EwarSymptomsFields,
		HealthMedicalFields,
		SpecialNeedsFields,
		VulnerableGroupsFields
	} from '../forms/index.js';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_MODALS_I18N } from '../_constants/evacuee-profile-modals.i18n';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeEditModalShell from './evacuee-edit-modal-shell.svelte';

	export type EvacueeHealthEditData = {
		careTrack: CareTrack;
		conditions: string[];
		medications: string[];
		allergies: string[];
		generalSymptoms: string;
		vulnerableGroups: string[];
		specialNeeds: string[];
		ewarSymptoms: string[];
		// Legacy fields (optional for backwards compatibility)
		bloodGroup?: BloodGroup;
		medicalNotes?: string;
		screeningNotes?: string;
		temperatureC?: number | null;
		referral?: boolean;
	};

	let {
		show,
		evacuee,
		medical,
		screening,
		onClose,
		onSave
	}: {
		show: boolean;
		evacuee: Evacuee;
		medical: Medical | null;
		screening: Screening | null;
		onClose: () => void;
		onSave: (data: EvacueeHealthEditData) => Promise<void>;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_MODALS_I18N, langState.current).health);
	const shellT = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).editShell);

	// CR-186 FR-7 / #648 — legacy โรคประจำตัว / ประวัติการแพ้ labels become master codes on save.
	const chronicDiseaseQuery = useMasterData(() => 'chronic_disease');
	const allergyQuery = useMasterData(() => 'allergy');
	// Hold save until the first master fetch lands, else labels are stored as free text.
	const masterLoading = $derived(chronicDiseaseQuery.isLoading || allergyQuery.isLoading);

	let careTrack = $state<CareTrack>('normal');
	let conditions = $state('');
	let medications = $state('');
	let allergies = $state('');
	let generalSymptoms = $state('');
	let vulnerableGroups = $state<string[]>([]);
	let specialNeeds = $state<string[]>([]);
	let selectedSymptoms = $state<string[]>([]);
	let saving = $state(false);
	let validationError = $state('');
	let lastOpenedEvacueeId = $state<string | null>(null);

	function snapshot() {
		return {
			careTrack: medical?.track ?? screening?.track ?? 'normal',
			conditions: (medical?.conditions ?? []).join(', '),
			medications: (medical?.medications ?? []).join(', '),
			allergies: (medical?.allergies ?? []).join(', '),
			generalSymptoms: screening?.notes ?? medical?.notes ?? '',
			vulnerableGroups: [...(evacuee.vulnerable_groups ?? [])],
			specialNeeds: [...(evacuee.special_needs ?? [])],
			selectedSymptoms: [...(screening?.symptoms ?? [])],
			bloodGroup: 'unknown' as BloodGroup,
			medicalNotes: medical?.notes ?? '',
			screeningNotes: screening?.notes ?? '',
			temperature: null,
			referral: false
		};
	}

	function resetForm() {
		const initial = untrack(snapshot);
		careTrack = initial.careTrack;
		conditions = initial.conditions;
		medications = initial.medications;
		allergies = initial.allergies;
		generalSymptoms = initial.generalSymptoms;
		vulnerableGroups = initial.vulnerableGroups;
		specialNeeds = initial.specialNeeds;
		selectedSymptoms = initial.selectedSymptoms;
		validationError = '';
		saving = false;
	}

	$effect(() => {
		if (!show) {
			lastOpenedEvacueeId = null;
			return;
		}
		if (lastOpenedEvacueeId !== evacuee._id) {
			lastOpenedEvacueeId = evacuee._id;
			resetForm();
		}
	});

	function listFromText(value: string): string[] {
		return [
			...new Set(
				value
					.split(',')
					.map((item) => item.trim())
					.filter(Boolean)
			)
		];
	}

	const form = superForm(defaults(snapshot(), zod4(evacueeHealthEditFormSchema)), {
		SPA: true,
		validators: zod4(evacueeHealthEditFormSchema),
		resetForm: false
	});
	const { form: formData, validateForm } = form;

	async function save() {
		$formData = {
			careTrack,
			conditions,
			medications,
			allergies,
			generalSymptoms,
			vulnerableGroups,
			specialNeeds,
			selectedSymptoms,
			bloodGroup: 'unknown',
			medicalNotes: '',
			screeningNotes: generalSymptoms,
			temperature: null,
			referral: false
		};
		const validation = await validateForm({ update: true, focusOnError: true });
		if (saving || masterLoading || !validation.valid) {
			if (!validation.valid) validationError = t.invalidForm;
			return;
		}

		saving = true;
		try {
			await onSave({
				careTrack: validation.data.careTrack,
				conditions: resolveMasterCodes(
					listFromText(validation.data.conditions),
					chronicDiseaseQuery.data?.items ?? []
				),
				medications: listFromText(validation.data.medications),
				allergies: resolveMasterCodes(
					listFromText(validation.data.allergies),
					allergyQuery.data?.items ?? []
				),
				generalSymptoms: validation.data.generalSymptoms,
				vulnerableGroups: validation.data.vulnerableGroups,
				specialNeeds: validation.data.specialNeeds,
				ewarSymptoms: validation.data.selectedSymptoms
			});
		} finally {
			saving = false;
		}
	}

	function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		void save();
	}
</script>

<form class="contents" onsubmit={handleSubmit}>
	<EvacueeEditModalShell
		{show}
		title={t.title}
		description={shellT.desc.health}
		tone="rose"
		cancelLabel={t.cancel}
		submitLabel={t.save}
		savingLabel={t.saving}
		titleId="evacuee-health-modal-title"
		{saving}
		{onClose}
		submitType="submit"
		submitDisabled={masterLoading}
	>
		<!-- Section 1: Health history, care track & general symptoms -->
		<div class="space-y-4 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
			<div class="flex items-center gap-2 border-b border-border/60 pb-2.5">
				<HeartPulse class="size-4 text-primary" />
				<div>
					<h3 class="text-sm font-bold text-foreground">
						{t.historyTitle}
					</h3>
					<p class="text-xs text-muted-foreground">
						{t.historyDesc}
					</p>
				</div>
			</div>

			<HealthMedicalFields
				bind:care_track={careTrack}
				bind:conditions
				bind:medications
				bind:allergies
				bind:general_symptoms={generalSymptoms}
				disabled={saving}
				idPrefix="edit"
				showGeneralSymptoms={true}
			/>
		</div>

		<!-- Section 2: Vulnerable Groups (CR112 checkbox grid) -->
		<div class="space-y-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
			<div class="flex items-center gap-2 border-b border-border/60 pb-2.5">
				<ShieldAlert class="size-4 text-primary" />
				<div>
					<h3 class="text-sm font-bold text-foreground">
						{t.vulnerableTitle}
					</h3>
					<p class="text-xs text-muted-foreground">{t.vulnerableDesc}</p>
				</div>
			</div>

			<VulnerableGroupsFields
				showDisabilityDetail={false}
				bind:vulnerable_groups={vulnerableGroups}
				disabled={saving}
				idPrefix="edit-vg"
				label=""
			/>
		</div>

		<!-- Section 3: Special needs -->
		<div class="space-y-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
			<div class="flex items-center gap-2 border-b border-border/60 pb-2.5">
				<HeartHandshake class="size-4 text-primary" />
				<div>
					<h3 class="text-sm font-bold text-foreground">
						{t.specialNeedsTitle}
					</h3>
					<p class="text-xs text-muted-foreground">
						{t.specialNeedsDesc}
					</p>
				</div>
			</div>

			<SpecialNeedsFields bind:special_needs={specialNeeds} disabled={saving} label="" />
		</div>

		<!-- Section 4: EWAR surveillance symptoms (without temperature) -->
		<div class="space-y-3 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
			<div class="flex items-center gap-2 border-b border-border/60 pb-2.5">
				<AlertCircle class="size-4 text-primary" />
				<div>
					<h3 class="text-sm font-bold text-foreground">
						{t.ewarTitle}
					</h3>
					<p class="text-xs text-muted-foreground">
						{t.ewarDesc}
					</p>
				</div>
			</div>

			<EwarSymptomsFields
				bind:symptoms={selectedSymptoms}
				showTemperature={false}
				disabled={saving}
			/>
		</div>

		{#if validationError}
			<p
				class="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
				role="alert"
				aria-live="polite"
			>
				{validationError}
			</p>
		{/if}
	</EvacueeEditModalShell>
</form>
