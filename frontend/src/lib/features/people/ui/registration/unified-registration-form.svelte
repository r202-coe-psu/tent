<script lang="ts">
	import Home from '@lucide/svelte/icons/home';
	import PawPrint from '@lucide/svelte/icons/paw-print';
	import Package from '@lucide/svelte/icons/package';
	import Users from '@lucide/svelte/icons/users';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Search from '@lucide/svelte/icons/search';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import IdCard from '@lucide/svelte/icons/id-card';
	import ScanLine from '@lucide/svelte/icons/scan-line';
	import { onMount, tick, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { beforeNavigate, goto, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { Button } from '$lib/components/ui/button/index.js';
	import { useShelter } from '$lib/features/shelters';
	import * as Alert from '$lib/components/ui/alert/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import { STAFF_REGISTRATION_DESK_I18N } from '$lib/constants/i18n/staff-registration-desk';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { PUBLIC_BOOKING_FORM_I18N } from '$lib/constants/i18n';
	import {
		matchResidence,
		type ResidenceMatchChip
	} from '$lib/features/public-register/data/public-register.api';
	import { Input } from '$lib/components/ui/input/index.js';
	import {
		ConsentBlock,
		ConsentBlockState,
		type ConsentAcknowledgement
	} from '$lib/features/consent';
	import HouseholdAddressFields from '../forms/household-address-fields.svelte';
	import UnifiedRegistrationSection from './unified-registration-section.svelte';
	import UnifiedRegistrationStickyNav from './unified-registration-sticky-nav.svelte';
	import UnifiedRegistrationSubmitBar from './unified-registration-submit-bar.svelte';
	import UnifiedRegistrationPetsSection from './unified-registration-pets-section.svelte';
	import UnifiedRegistrationVehiclesSection from './unified-registration-vehicles-section.svelte';
	import UnifiedRegistrationMembersSection from './unified-registration-members-section.svelte';
	import UnifiedRegistrationSummaryCard from './unified-registration-summary-card.svelte';
	import UnifiedRegistrationStepper from './unified-registration-stepper.svelte';
	import ThaidActionButton from './thaid-action-button.svelte';
	import ThaidMemberScanDialog from './thaid-member-scan-dialog.svelte';
	import type { ThaiDAutofillProfile } from '../../domain/thaid-profile';
	import { applyThaidToHead, canScanThaidForHead } from '../../domain/thaid-autofill';
	import {
		applyCardAddressToHousehold,
		applyScannedCard,
		cardToUnifiedMember,
		digitsOnly,
		scannerCardErrorSchema,
		scannerCardPhotoSchema,
		scannerCardSchema,
		type ScannedCardDuplicate,
		type ScannerCard
	} from '../../domain/scanner-card';
	import { fetchThaidRegistrationStatus } from '$lib/api/thaid-status';
	import { readRegistrationStickyTopPx } from './registration-sticky-offset';
	import { firstInvalidField, focusTargetFor } from './registration-focus';
	import {
		applyIntersectionEntries,
		isScrollNearEnd,
		pickActiveSectionId
	} from './registration-scroll-spy';
	import {
		parseInitialPets,
		syncPetsToHousehold,
		type PetCardItem
	} from './unified-registration-pets';
	import {
		blankUnifiedMember,
		memberFormKey,
		membersMissingPhoneChoice,
		unifiedRegistrationInputSchema,
		type MemberPhotoUploadMode,
		type RegistrationConsent,
		type RegistrationConsentConfig,
		type UnifiedMemberWithMeta,
		type UnifiedRegistrationChannel,
		type UnifiedRegistrationInput,
		type UnifiedHouseholdInput
	} from '../../domain/unified-registration';
	import {
		collectMemberRuleIssues,
		dormFieldsFor,
		formatPersonName,
		hasMedicalInput,
		type HousingType,
		type HouseholdVehicle,
		type PetGroup
	} from '../../domain/people';
	import {
		stillInvalidEntries,
		toRegistrationEntries,
		toRegistrationFieldErrors,
		type RegistrationErrorEntry,
		type RegistrationIssue
	} from '../../domain/registration-validation';
	import { isThaiMobilePhone, normalizeThaiPhone, sanitizePhoneTyping } from '$lib/db/model';
	import {
		hasMinimumResidence,
		suggestHouseholdsByPhone,
		type ResidenceFields,
		type ResidenceMatchCandidate,
		type PhoneHouseholdMatchCandidate
	} from '../../domain/registration-shell';
	import {
		peopleKeys,
		useEvacuees,
		useHouseholds,
		useSearchEvacuees
	} from '../../application/queries';
	import { peopleRepository } from '../../data/people.remote';
	import {
		readResidenceSuggestDeps,
		residenceSuggestTick
	} from './residence-suggest-reactivity.svelte';
	import { createQuery } from '@tanstack/svelte-query';
	import { imageRepository, useSaveImage } from '$lib/features/images';
	import { authStore } from '$lib/stores/auth.svelte';
	import { rememberPhotoPreview } from './registration-photo-preview';
	import {
		clearRegistrationDraft,
		loadRegistrationDraft,
		saveRegistrationDraft
	} from '../../data/registration-draft.storage';
	import { hasRegistrationDraftContent } from '../../domain/registration-draft';
	import {
		canJumpToRegistrationStep,
		countRegistrationFieldsToFix,
		editRegistrationStepFromReview,
		goToNextRegistrationStep,
		goToPreviousRegistrationStep,
		initialRegistrationWizardState,
		jumpToRegistrationStep,
		memberIndexesWithErrors,
		petIndexesWithErrors,
		registrationEntriesForStep,
		registrationStepsWithErrors,
		registrationWizardProgress,
		registrationWizardStepIndex,
		registrationWizardSteps,
		type RegistrationWizardState,
		type RegistrationWizardStepId
	} from '../../domain/registration-wizard';
	import { REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import RegistrationWizardShell from './registration-wizard-shell.svelte';
	import UnifiedRegistrationMemberCard from './unified-registration-member-card.svelte';
	import type { WizardRailStep, WizardSummaryItem } from './registration-wizard-view';
	import type { Snippet } from 'svelte';

	type FormSectionId = 'address' | 'pets' | 'vehicles' | 'members';
	type ActiveRegistrationItem = { kind: 'member' | 'pet'; index: number; total: number };

	function safeQuery<T>(fn: () => T, fallback: T): T {
		try {
			return fn();
		} catch {
			return fallback;
		}
	}

	let {
		channel = 'onsite',
		mode = 'create',
		initialHousehold = null,
		initialMembers = null,
		pending = false,
		submitDisabled = false,
		/** Fully read-only display: blocks all interaction and hides the submit bar. */
		readOnly = false,
		submitLabel,
		submitAlign = 'right',
		stickyTopOffset,
		includeVehiclesAssets,
		claimedPets = [],
		enableUnassignedPhoto = false,
		allowHouseholdJoin = false,
		shelterCode = '',
		shelterName = '',
		initialThaidProfile = null,
		onsubmit,
		onselectshelter,
		onDirtyChange,
		findScannedCardDuplicate,
		scannerEnabled = false,
		/** Increment from parent to clear a stale public join selection (bad token / missing target). */
		joinResetKey = 0,
		draftKey = '',
		/** Shelter codes that accept public pre-registration (fallback when chip lacks the flag). */
		bookableShelterCodes = [],
		consent,
		consentAcknowledgement,
		wizard = false,
		shelterStep,
		shelterSummary = null,
		onShelterStepNext,
		reviewTop,
		wizardHeader,
		requestedStep = $bindable(null),
		children: extras
	}: {
		channel?: UnifiedRegistrationChannel;
		mode?: 'create' | 'report-in';
		initialHousehold?: UnifiedHouseholdInput | null;
		initialMembers?: UnifiedMemberWithMeta[] | null;
		pending?: boolean;
		/** Disable the confirm button without locking fields or showing submit spinner. */
		submitDisabled?: boolean;
		/** Fully read-only display: blocks all interaction and hides the submit bar. */
		readOnly?: boolean;
		submitLabel?: string;
		submitAlign?: 'right' | 'center';
		stickyTopOffset?: string;
		includeVehiclesAssets?: boolean;
		claimedPets?: Array<{ species: string; name?: string; count?: number; details?: string }>;
		enableUnassignedPhoto?: boolean;
		/** Report-in flows with no household must explicitly join or create. */
		allowHouseholdJoin?: boolean;
		shelterCode?: string;
		shelterName?: string;
		initialThaidProfile?: ThaiDAutofillProfile | null;
		onsubmit: (
			input: UnifiedRegistrationInput,
			meta?: {
				reportingInMembers: UnifiedMemberWithMeta[];
				allMembers: UnifiedMemberWithMeta[];
				consent: RegistrationConsent | null;
			}
		) => Promise<void> | void;
		onselectshelter?: (shelterCode: string, shelterName?: string) => void;
		onDirtyChange?: (dirty: boolean) => void;
		/**
		 * Duplicate lookup for a scanned card's citizen ID (shelter + central queue), run before the
		 * card is placed. Resolves null when nobody is found; throws when the lookup fails.
		 */
		findScannedCardDuplicate?: (citizenId: string) => Promise<ScannedCardDuplicate | null>;
		/**
		 * Listen to the desktop scanner client (#1326 `scanner:*` events). Only the staff walk-in page
		 * turns it on; every other form leaves the events unacknowledged.
		 */
		scannerEnabled?: boolean;
		joinResetKey?: number;
		/**
		 * Public pre-register (#358): keep the form in `sessionStorage` under this key, so a phone
		 * camera that drops the tab does not empty it. Cleared once the form is sent.
		 */
		draftKey?: string;
		bookableShelterCodes?: string[];
		/** Shows the PDPA consent block at the end of the form; its confirm is this form's submit. */
		consent?: RegistrationConsentConfig;
		/**
		 * Pre-register group A (FR-22), built from the current household: rendered inside the consent
		 * block and required for submit. Return undefined when nothing needs acknowledging.
		 */
		consentAcknowledgement?: (
			household: UnifiedRegistrationInput['household']
		) => ConsentAcknowledgement | undefined;
		wizard?: boolean;
		shelterStep?: Snippet;
		shelterSummary?: string | null;
		onShelterStepNext?: () => boolean;
		reviewTop?: Snippet;
		wizardHeader?: Snippet<[{ reading: boolean }]>;
		requestedStep?: RegistrationWizardStepId | null;
		children?: Snippet<[{ household: UnifiedRegistrationInput['household'] }]>;
	} = $props();

	const t = $derived(getTranslation(PUBLIC_BOOKING_FORM_I18N, langState.current));
	const ts = $derived(getTranslation(STAFF_REGISTRATION_DESK_I18N, langState.current).scanner);

	/** Locks every field/control (pending submit OR explicit read-only view). */
	const fieldsLocked = $derived(pending || readOnly);
	const showVehiclesAssets = $derived(includeVehiclesAssets ?? channel === 'onsite');
	/** Onsite pages pass only the code — look the shelter up so the summary shows its name. */
	const onsiteShelter = (() => {
		try {
			return useShelter(() => (channel === 'onsite' && !shelterName ? shelterCode : ''));
		} catch {
			return null;
		}
	})();
	const summaryShelterName = $derived(shelterName || onsiteShelter?.data?.name || '');
	const shelterPhotoEnabled = $derived(
		channel === 'public' && !enableUnassignedPhoto && Boolean(shelterCode.trim())
	);
	/** Onsite / public-shelter → Couch image; public unassigned → GridFS. */
	const showPetPhotoUpload = $derived(
		channel === 'onsite' || enableUnassignedPhoto || shelterPhotoEnabled
	);
	const memberPhotoUpload = $derived.by((): MemberPhotoUploadMode => {
		if (channel === 'public') return 'none';
		if (channel === 'onsite') return 'onsite-couch';
		if (enableUnassignedPhoto) return 'unassigned-gridfs';
		if (shelterPhotoEnabled) return 'shelter-couch';
		return 'none';
	});

	function buildInitialHousehold(): UnifiedRegistrationInput['household'] {
		if (initialHousehold) {
			return {
				housing_type: initialHousehold.housing_type ?? 'owned_house',
				residence_landmark: initialHousehold.residence_landmark ?? null,
				dorm_name: initialHousehold.dorm_name ?? null,
				dorm_building: initialHousehold.dorm_building ?? null,
				dorm_floor: initialHousehold.dorm_floor ?? null,
				dorm_room: initialHousehold.dorm_room ?? null,
				address_no: initialHousehold.address_no ?? '',
				village_no: initialHousehold.village_no ?? '',
				subdistrict: initialHousehold.subdistrict ?? '',
				district: initialHousehold.district ?? '',
				province: initialHousehold.province ?? '',
				postal_code: initialHousehold.postal_code ?? '',
				pets: (initialHousehold.pets ?? []) as PetGroup[],
				vehicles: (initialHousehold.vehicles ?? []) as HouseholdVehicle[],
				assets: initialHousehold.assets ?? null
			};
		}
		return {
			housing_type: 'owned_house',
			residence_landmark: null,
			// Keep defined — Svelte 5 rejects bind:x={undefined} when $bindable has a fallback.
			dorm_name: null,
			dorm_building: null,
			dorm_floor: null,
			dorm_room: null,
			address_no: '',
			village_no: '',
			subdistrict: '',
			district: '',
			province: '',
			postal_code: '',
			pets: [] as PetGroup[],
			vehicles: [] as HouseholdVehicle[],
			assets: null
		};
	}

	function buildInitialMembers(): UnifiedMemberWithMeta[] {
		if (initialMembers && initialMembers.length > 0) {
			return initialMembers.map((m) => ({
				...blankUnifiedMember(),
				...m,
				// Deterministic for loaded people: a refetch rebuilding `members` keeps guardian picks.
				form_key: m.form_key ?? m._id ?? blankUnifiedMember().form_key,
				// Keep defined — Svelte 5 rejects bind:x={undefined} when $bindable has a fallback.
				religion_other: m.religion_other ?? null,
				disability_other_detail: m.disability_other_detail ?? null,
				reporting_in: m.reporting_in ?? (m.stay_status === 'pre_registered' || !m._id)
			}));
		}
		return [blankUnifiedMember()];
	}

	// A draft only stands in for a blank form, never for the household a page passes in.
	const restoredDraft = untrack(() =>
		draftKey && !initialHousehold && !initialMembers?.length
			? loadRegistrationDraft(draftKey)
			: null
	);
	let members = $state<UnifiedMemberWithMeta[]>(
		untrack(() => restoredDraft?.members ?? buildInitialMembers())
	);

	const consentBlock = untrack(() =>
		consent
			? new ConsentBlockState({
					channel: consent.channel,
					staff: consent.staff,
					initialSearchVisible: consent.initialSearchVisible
				})
			: null
	);
	/** FR-41: the block is for members without consent, including ones added during report-in. */
	const consentActive = $derived(
		consentBlock !== null &&
			members.some((m) => !consent?.consentedKeys?.includes(memberFormKey(m)))
	);
	const consentHasMedicalInput = $derived(members.some(hasMedicalInput));
	let household = $state<UnifiedRegistrationInput['household']>(
		untrack(() => restoredDraft?.household ?? buildInitialHousehold())
	);
	// Not state: once the form is sent, the effect below must not write the draft back.
	let draftSent = false;

	// Drop the draft when navigating away — to another route or off the site (`to` is null) — so no
	// personal data is left in sessionStorage.
	beforeNavigate(({ to }) => {
		if (draftKey && (!to || to.url.pathname !== page.url.pathname)) {
			clearRegistrationDraft(draftKey);
		}
	});

	let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
	$effect(() => {
		if (!draftKey || readOnly) return;
		const currentHousehold = {
			...household,
			assets: assetDescription.trim()
				? { description: assetDescription.trim(), image_url: null }
				: null
		};
		const current = $state.snapshot({ household: currentHousehold, members });
		const draftStep = wizard ? wizardState.step : null;
		if (draftSent) return;
		// Only autosave when the user has actually edited the form, preventing mount-time
		// re-saving of restored drafts which slides the 2-hour TTL indefinitely.
		if (!touched) return;
		if (autosaveTimer) clearTimeout(autosaveTimer);
		autosaveTimer = setTimeout(() => {
			if (draftSent) return;
			saveRegistrationDraft(draftKey, current.household, current.members, Date.now(), draftStep);
		}, 500);
		return () => {
			if (autosaveTimer) clearTimeout(autosaveTimer);
		};
	});
	onMount(() => {
		if (restoredDraft && hasRegistrationDraftContent(restoredDraft)) {
			toast.info(t.draftRestored);
		}
	});
	let assetDescription = $state(
		untrack(
			() =>
				restoredDraft?.household?.assets?.description ?? initialHousehold?.assets?.description ?? ''
		)
	);
	/** What `children` and the acknowledgement see: vehicles/assets only where the form shows them. */
	const visibleHousehold = $derived({
		...household,
		vehicles: showVehiclesAssets ? (household.vehicles ?? []) : [],
		assets:
			showVehiclesAssets && assetDescription.trim()
				? { description: assetDescription.trim(), image_url: null }
				: null
	});
	const acknowledgement = $derived(consentAcknowledgement?.(visibleHousehold));
	/** FR-11/FR-22: C1 (and the pre-register acknowledgement) must be ticked to submit. */
	const consentBlocksSubmit = $derived(
		consentActive &&
			(!consentBlock!.canConfirm || (acknowledgement !== undefined && !acknowledgement.checked))
	);
	const consentNeedId = $props.id();
	const effectiveSubmitDisabled = $derived(submitDisabled || readOnly || consentBlocksSubmit);
	/** Errors reported by the last failed submit; `null` until the first submit. */
	let submittedEntries = $state.raw<RegistrationErrorEntry[] | null>(null);
	/** Bumped on every failed submit — collapsed sections holding an error re-open on it. */
	let validationSeq = $state(0);
	/** Member card with the first error of the last failed submit (tab to show for large families). */
	let firstErrorMember = $state<number | null>(null);
	let formRootEl = $state<HTMLFormElement | null>(null);
	let touched = $state(false);
	let hasAutofilled = $state(false);
	let activeSection = $state<FormSectionId>('address');
	let activeRegistrationItem = $state<ActiveRegistrationItem | null>(null);
	let scrollSpyPaused = $state(false);
	let isVirtualKeyboardOpen = $state(false);
	/** Mobile-only: summary sheet opened from chip near sticky CTA. */
	let mobileSummaryOpen = $state(false);
	const formStickyStyle = $derived(
		[
			stickyTopOffset ? `--registration-sticky-top: ${stickyTopOffset}` : '',
			// Sticky section headers (sm+) sit below the member/pet position bar while it shows.
			activeRegistrationItem && !readOnly ? '--registration-indicator-height: 2.5rem' : ''
		]
			.filter(Boolean)
			.join('; ') || undefined
	);

	let petItems = $state<PetCardItem[]>(
		untrack(() => parseInitialPets(household.pets as PetGroup[]).items)
	);

	const tw = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const resumeAtContact = untrack(
		() =>
			wizard &&
			channel === 'public' &&
			typeof window !== 'undefined' &&
			new URLSearchParams(window.location.search).get('thaid') === 'autofill'
	);
	let wizardState = $state<RegistrationWizardState>(
		untrack(() =>
			initialRegistrationWizardState(
				channel,
				resumeAtContact ? 'contact' : (restoredDraft?.step ?? null)
			)
		)
	);
	let wizardAlertKind = $state<'continue' | 'save' | 'names' | null>(null);
	let wizardTopEl = $state<HTMLElement | null>(null);
	let editingMemberIndex = $state<number | null>(null);
	let memberEditSnapshot: UnifiedMemberWithMeta | null = null;
	let memberEditIsNew = false;
	let editingPetId = $state<number | null>(null);
	let petEditSnapshot: PetCardItem | null = null;
	let petEditIsNew = false;
	const splitEditors = untrack(() => channel === 'onsite');
	let selectedMemberIndex = $state(0);
	let selectedPetId = $state<number | null>(null);
	let petsAnswer = $state<'no' | 'yes' | null>(untrack(() => (petItems.length > 0 ? 'yes' : null)));
	let vehiclesAnswer = $state<'no' | 'yes' | null>(
		untrack(() =>
			(household.vehicles?.length ?? 0) > 0 || assetDescription.trim() !== '' ? 'yes' : null
		)
	);

	/** Create-path residence join — at most one of id (onsite) / token (public). */
	let joinHouseholdId = $state<string | null>(null);
	let joinMatchToken = $state<string | null>(null);
	let joinSelectedSummary = $state<string | null>(null);

	/** Quick search bar for member phone (household search enhancement). */
	let searchPhoneQuery = $state('');
	let searchPhoneTouched = $state(false);
	/** Feedback from a completed phone search driven by the search bar (not head-phone fallback). */
	let phoneSearchFeedback = $state<'found' | 'not-found' | null>(null);
	/** Families last scrolled to — scroll again only when a different set of families is found. */
	let lastScrolledMatchKey = $state('');
	// CR-148 FR-11: inline error once the user leaves an incomplete / malformed number
	const searchPhoneError = $derived(
		searchPhoneTouched && searchPhoneQuery.trim() !== '' && !isThaiPhone(searchPhoneQuery)
			? t.familySearchPhoneInvalid
			: ''
	);

	function isThaiPhone(value: string): boolean {
		return isThaiMobilePhone(value);
	}

	function clearPhoneSearchFeedback() {
		phoneSearchFeedback = null;
		lastScrolledMatchKey = '';
	}

	/** Currently selected match chip from public residence match (for address prefill & pets). */
	let selectedMatchChip = $state<ResidenceMatchChip | null>(null);
	const readOnlyPets = $derived(selectedMatchChip ? (selectedMatchChip.pets ?? []) : claimedPets);
	/**
	 * Durable existing-member count for join UI (header badges / summary).
	 * Captured at confirm time so it survives chip list refreshes / optional field loss.
	 */
	let joinExistingMemberCount = $state<number | null>(null);
	let publicMatchChips = $state<ResidenceMatchChip[]>([]);

	const hasJoinSelection = $derived(Boolean(joinHouseholdId || joinMatchToken));

	/** Prefer dedicated join state; fall back to chip / match list by token. */
	const resolvedExistingMemberCount = $derived.by(() => {
		if (!hasJoinSelection) return null;
		if (joinExistingMemberCount != null && joinExistingMemberCount > 0) {
			return joinExistingMemberCount;
		}
		const fromChip = selectedMatchChip?.member_count;
		if (typeof fromChip === 'number' && fromChip > 0) return fromChip;
		if (joinMatchToken) {
			const listed = publicMatchChips.find((c) => c.match_token === joinMatchToken);
			const fromList = listed?.member_count;
			if (typeof fromList === 'number' && fromList > 0) return fromList;
		}
		return null;
	});

	let residenceSuggestTimer: ReturnType<typeof setTimeout> | null = null;
	let residenceSuggestions = $state<ResidenceMatchCandidate[]>([]);
	let residenceSuggestPending = $state(false);
	let residenceSuggestCheckedEmpty = $state(false);
	/** Public lookup request failed — not the same as "no family matched". */
	let residenceSuggestFailed = $state(false);
	/** Stay false until GET /api/public/v1/thaid/status confirms ON. */
	let thaidEnabled = $state(false);
	/** Onsite head: cross-device QR scan, so the half-filled form never leaves the page (#588). */
	let headScanOpen = $state(false);

	const enableResidenceJoin = $derived(mode === 'create' || allowHouseholdJoin);
	let householdDecision = $state<'join' | 'create' | null>(null);
	$effect(() => {
		if (!allowHouseholdJoin && householdDecision === null) householdDecision = 'create';
	});
	/** Same as `useHouseholds`, but `enabled` only for onsite create (no Couch fetch on public). */
	const householdsQuery = safeQuery(
		() =>
			createQuery(() => ({
				queryKey: peopleKeys.households(),
				queryFn: () => peopleRepository().listHouseholds(),
				enabled: channel === 'onsite' && enableResidenceJoin
			})),
		{
			data: [],
			isLoading: false
		} as unknown as ReturnType<typeof useHouseholds>
	);

	const phoneSearchQuery = $derived(normalizeThaiPhone(searchPhoneQuery.trim()));
	const phoneSearchEnabled = $derived(
		channel === 'onsite' &&
			enableResidenceJoin &&
			isThaiPhone(phoneSearchQuery) &&
			!hasJoinSelection
	);
	const phoneSearch = useSearchEvacuees(
		() => phoneSearchQuery,
		() => phoneSearchEnabled
	);
	const phoneHouseholdSuggestions = $derived.by((): PhoneHouseholdMatchCandidate[] =>
		suggestHouseholdsByPhone(phoneSearchQuery, phoneSearch.data ?? [], householdsQuery.data ?? [])
	);

	/**
	 * Onsite create: the joined family's read-only list and the members on search results.
	 * Declared after the suggestions its `enabled` reads (an earlier read would throw and
	 * safeQuery would silently fall back to an empty list).
	 */
	const evacueesQuery = safeQuery(
		() =>
			createQuery(() => ({
				queryKey: peopleKeys.evacuees(),
				queryFn: () => peopleRepository().listEvacuees(),
				// Joined family's read-only list, and the members shown on onsite search results.
				enabled:
					channel === 'onsite' &&
					mode === 'create' &&
					(Boolean(joinHouseholdId) ||
						phoneHouseholdSuggestions.length > 0 ||
						residenceSuggestions.length > 0)
			})),
		{
			data: [],
			isLoading: false
		} as unknown as ReturnType<typeof useEvacuees>
	);
	const phoneSearchPending = $derived(phoneSearchEnabled && phoneSearch.isFetching);
	const phoneSearchCheckedEmpty = $derived(
		phoneSearchEnabled && !phoneSearch.isFetching && phoneHouseholdSuggestions.length === 0
	);

	function normalizedName(first?: string | null, last?: string | null): string {
		return `${first ?? ''} ${last ?? ''}`.replace(/\s+/g, ' ').trim().toLowerCase();
	}

	/** The joined family's existing member this card duplicates (same ID number or same full name). */
	function findExistingFamilyMember(m: UnifiedMemberWithMeta) {
		const idNo = m.person_id?.number?.replace(/\D/g, '') ?? '';
		const name = normalizedName(m.first_name, m.last_name);
		return joinedFamilyMembers.find((e) => {
			if (m._id && m._id === e._id) return false;
			const existingNo = e.person_id?.number?.replace(/\D/g, '') ?? '';
			if (idNo && existingNo && idNo === existingNo) return true;
			return Boolean(name) && name === normalizedName(e.first_name, e.last_name);
		});
	}

	/** The joined family's head stays its primary contact (onsite). */
	const joinedFamilyHeadName = $derived.by(() => {
		if (joinedFamilyMembers.length === 0) return '';
		const headId = (householdsQuery.data ?? []).find(
			(h) => h._id === joinHouseholdId
		)?.head_evacuee_id;
		const head = joinedFamilyMembers.find((e) => e._id === headId) ?? joinedFamilyMembers[0]!;
		return formatPersonName(head);
	});

	const GONE_STAY_STATUSES = new Set(['cancelled', 'checked_out', 'deceased', 'transferred']);

	/** One search-result card, the same on Station 1 and the public pre-register form. */
	type FamilyMatchCardView = {
		key: string;
		addressNo?: string | null;
		landmark?: string | null;
		primaryContact?: string | null;
		notes: string[];
		phoneMatch?: string | null;
		memberNames: string[];
		memberCount: number;
		petCount: number;
		canJoin: boolean;
		onJoin: () => void;
		joinHint?: string | null;
	};

	/** Onsite: staff see the household's current members by name (no masking on the staff plane). */
	function onsiteFamilyCard(
		candidate: ResidenceMatchCandidate & { matched_member_name?: string },
		onJoin: () => void
	): FamilyMatchCardView {
		const household = (householdsQuery.data ?? []).find((h) => h._id === candidate._id);
		const familyMembers = (evacueesQuery.data ?? []).filter(
			(e) => e.household_id === candidate._id && !GONE_STAY_STATUSES.has(e.current_stay.status)
		);
		const head = familyMembers.find((e) => e._id === household?.head_evacuee_id);
		return {
			key: candidate._id,
			addressNo: candidate.address_no,
			landmark: candidate.residence_landmark?.trim() || candidate.label?.trim() || null,
			primaryContact: head ? formatPersonName(head) : null,
			notes: [],
			phoneMatch: candidate.matched_member_name ?? null,
			memberNames: familyMembers.map((e) => formatPersonName(e)),
			memberCount: familyMembers.length,
			petCount: (household?.pets ?? []).length,
			canJoin: true,
			onJoin
		};
	}

	function publicFamilyCard(chip: ResidenceMatchChip): FamilyMatchCardView {
		const canJoin = canJoinPublicChip(chip);
		const notes: string[] = [];
		if (chip.is_in_shelter && chip.shelter_name) {
			notes.push(
				`${t.joinChipInShelter(chip.shelter_name)}${canJoin ? '' : ` ${t.joinChipNoWebPreReg}`}`
			);
		} else if (chip.shelter_code || chip.shelter_name) {
			notes.push(t.joinChipMembersAtShelter(chip.shelter_name || chip.shelter_code || ''));
		}
		return {
			key: chip.match_token,
			addressNo: chip.address?.address_no,
			landmark: chip.address?.address_no
				? chip.address.residence_landmark
				: chip.landmark?.trim() || null,
			primaryContact: chip.primary_contact_masked,
			notes,
			phoneMatch: chip.matched_member_masked,
			memberNames: chip.members_masked ?? [],
			memberCount: chip.member_count ?? 0,
			petCount: (chip.pets ?? []).length,
			canJoin,
			onJoin: () => confirmPublicJoin(chip),
			joinHint: canJoin
				? chip.is_in_shelter
					? null
					: t.joinFamilyCtaQueueHint
				: t.joinChipShelterClosed(chip.shelter_name ?? '')
		};
	}

	/** Found / not-found under the search box: public sets it from the BFF; onsite derives it. */
	const searchFeedback = $derived.by((): 'found' | 'not-found' | null => {
		if (channel !== 'onsite') return phoneSearchFeedback;
		if (!phoneSearchEnabled || phoneSearch.isFetching) return null;
		return phoneHouseholdSuggestions.length > 0 ? 'found' : 'not-found';
	});

	// Onsite: bring newly found families into view, once per set (same as the public form).
	$effect(() => {
		if (channel !== 'onsite') return;
		const list =
			phoneHouseholdSuggestions.length > 0 ? phoneHouseholdSuggestions : residenceSuggestions;
		const key = list
			.map((h) => h._id)
			.sort()
			.join('|');
		if (!key || key === untrack(() => lastScrolledMatchKey)) return;
		lastScrolledMatchKey = key;
		void tick().then(() => {
			document
				.getElementById('family-match-results')
				?.scrollIntoView({ behavior: 'smooth', block: 'center' });
		});
	});
	/** Onsite join: the family's current members, shown read-only so staff see who is already in. */
	const joinedFamilyMembers = $derived(
		channel === 'onsite' && joinHouseholdId
			? (evacueesQuery.data ?? []).filter(
					(e) =>
						e.household_id === joinHouseholdId && !GONE_STAY_STATUSES.has(e.current_stay.status)
				)
			: []
	);

	/** Public join: the matched family's head and members, masked (no member docs reach the browser). */
	const publicJoinChip = $derived(
		channel === 'public' && hasJoinSelection ? selectedMatchChip : null
	);
	const summaryExistingHeadName = $derived(
		joinedFamilyHeadName || publicJoinChip?.primary_contact_masked || ''
	);

	/** Everyone already in the joined family: onsite lists them, public knows the count. */
	const summaryExistingMemberCount = $derived(
		hasJoinSelection ? Math.max(joinedFamilyMembers.length, resolvedExistingMemberCount ?? 0) : 0
	);
	const summaryExistingPetsCount = $derived(
		readOnlyPets.reduce((sum, p) => sum + (Number(p.count) || 1), 0)
	);
	const summaryTotalMembers = $derived(summaryExistingMemberCount + members.length);
	const summaryTotalPets = $derived(summaryExistingPetsCount + petItems.length);
	const mobileSummaryChipLabel = $derived(
		`${t.memberLabel} ${summaryTotalMembers} · ${t.sectionPets} ${summaryTotalPets}`
	);

	$effect(() => {
		if (initialMembers && !touched) {
			members = buildInitialMembers();
		}
	});

	$effect(() => {
		if (initialHousehold && !touched) {
			household = buildInitialHousehold();
			assetDescription = initialHousehold.assets?.description ?? '';
			petItems = parseInitialPets((initialHousehold.pets ?? []) as PetGroup[]).items;
		}
	});

	/** Onsite: debounce local household list suggest (FR-03b-H pattern). */
	$effect(() => {
		if (!enableResidenceJoin || channel !== 'onsite') {
			residenceSuggestions = [];
			return;
		}

		const households = householdsQuery.data ?? [];

		const deps = readResidenceSuggestDeps(
			'create',
			household,
			households,
			Boolean(householdsQuery.isLoading) && households.length === 0
		);
		const tick = residenceSuggestTick(deps);

		if (residenceSuggestTimer) clearTimeout(residenceSuggestTimer);

		if (tick.kind === 'clear') {
			residenceSuggestions = [];
			residenceSuggestPending = false;
			residenceSuggestCheckedEmpty = false;
			if (untrack(() => joinHouseholdId) && !untrack(() => joinViaPhone)) dropJoinWithNotice();
			return;
		}

		if (tick.kind === 'pending') {
			residenceSuggestions = [];
			residenceSuggestPending = true;
			residenceSuggestCheckedEmpty = false;
			return;
		}

		residenceSuggestPending = true;
		residenceSuggestCheckedEmpty = false;
		const matches = tick.matches;
		const selectedId = untrack(() => joinHouseholdId);
		residenceSuggestTimer = setTimeout(() => {
			residenceSuggestions = matches;
			residenceSuggestPending = false;
			residenceSuggestCheckedEmpty = matches.length === 0;
			if (
				selectedId &&
				!untrack(() => joinViaPhone) &&
				!matches.some((m) => m._id === selectedId)
			) {
				dropJoinWithNotice();
			}
		}, 350);
		return () => {
			if (residenceSuggestTimer) clearTimeout(residenceSuggestTimer);
		};
	});

	/** Public: debounce BFF residence-match (token + non-PII chips only). */
	$effect(() => {
		if (!enableResidenceJoin || channel !== 'public') {
			publicMatchChips = [];
			return;
		}

		// Active join: skip rematch. HMAC match_tokens rotate on every matchResidence call, so
		// re-running (e.g. typing head phone) would mint new tokens and wipe the selection. Read
		// joinMatchToken without untrack so clearing ("สร้างใหม่แทน") re-enters and rematches.
		if (joinMatchToken) {
			phoneSearchFeedback = null;
			return;
		}

		const form: ResidenceFields = {
			housing_type: household.housing_type,
			residence_landmark: household.residence_landmark,
			// Dorm: match on the same composed address_no that gets persisted (CR-148 FR-16)
			address_no: dormFieldsFor(household).address_no,
			village_no: household.village_no,
			subdistrict: household.subdistrict,
			district: household.district,
			province: household.province,
			postal_code: household.postal_code
		};

		/** Phone from quick search bar only — drives found/not-found feedback + scroll. */
		const searchBarPhone = normalizeThaiPhone(searchPhoneQuery.trim());
		const isPhoneSearchFromBar = isThaiPhone(searchBarPhone);
		/** Phone from quick search bar, or fallback to head member's phone (match request). */
		const phone = normalizeThaiPhone(searchPhoneQuery.trim() || members[0]?.phone?.trim() || '');
		const hasSearchPhone = isThaiPhone(phone);

		if (!isPhoneSearchFromBar) phoneSearchFeedback = null;

		if (!hasMinimumResidence(form) && !hasSearchPhone) {
			publicMatchChips = [];
			residenceSuggestPending = false;
			residenceSuggestCheckedEmpty = false;
			residenceSuggestFailed = false;
			return;
		}

		const useUnassigned = enableUnassignedPhoto || !shelterCode.trim();
		const request = useUnassigned
			? {
					unassigned: true as const,
					housing_type: form.housing_type,
					residence_landmark: form.residence_landmark,
					address_no: form.address_no,
					village_no: form.village_no,
					subdistrict: form.subdistrict,
					district: form.district,
					province: form.province,
					postal_code: form.postal_code,
					phone: hasSearchPhone ? phone : undefined
				}
			: {
					shelter_code: shelterCode.trim(),
					housing_type: form.housing_type,
					residence_landmark: form.residence_landmark,
					address_no: form.address_no,
					village_no: form.village_no,
					subdistrict: form.subdistrict,
					district: form.district,
					province: form.province,
					postal_code: form.postal_code,
					phone: hasSearchPhone ? phone : undefined
				};

		residenceSuggestPending = true;
		residenceSuggestCheckedEmpty = false;
		residenceSuggestFailed = false;
		let ignore = false;
		const timer = setTimeout(() => {
			void matchResidence(request).then((result) => {
				if (ignore) return;
				publicMatchChips = result.matches;
				residenceSuggestPending = false;
				residenceSuggestFailed = result.failed;
				residenceSuggestCheckedEmpty = !result.failed && result.matches.length === 0;

				if (result.failed) return;

				// Families found (by phone or by address): bring the list into view so the user sees
				// them before filling in the rest. Keyed on the families themselves (match tokens
				// rotate on every call), so typing that finds the same families never scrolls again.
				const matchKey = result.matches
					.map((m) =>
						[m.shelter_code, m.address?.address_no, m.landmark, m.primary_contact_masked].join('|')
					)
					.sort()
					.join('||');
				if (result.matches.length > 0 && lastScrolledMatchKey !== matchKey) {
					lastScrolledMatchKey = matchKey;
					void tick().then(() => {
						// Centre it: the address section's header is sticky and would cover the top.
						document
							.getElementById('family-match-results')
							?.scrollIntoView({ behavior: 'smooth', block: 'center' });
					});
				}

				if (isPhoneSearchFromBar) {
					phoneSearchFeedback = result.matches.length > 0 ? 'found' : 'not-found';
				}
			});
		}, 350);

		return () => {
			ignore = true;
			clearTimeout(timer);
		};
	});

	const formSectionNav = $derived.by(() => {
		const items: { id: FormSectionId; label: string; icon: typeof Home }[] = [
			{ id: 'address', label: t.sectionAddress, icon: Home },
			{
				id: 'members',
				label: hasJoinSelection ? t.sectionMembersJoin : t.sectionMembers,
				icon: Users
			},
			{ id: 'pets', label: t.sectionPets, icon: PawPrint }
		];
		if (showVehiclesAssets) {
			items.push({ id: 'vehicles', label: t.sectionVehicles, icon: Package });
		}
		return items;
	});

	const membersSectionDesc = $derived(
		joinedFamilyMembers.length > 0
			? t.membersDescJoined
			: mode === 'report-in'
				? t.membersDescReportIn
				: showVehiclesAssets
					? `${t.sectionMembersDesc} ${t.sectionMembersDescOnsite}`
					: t.sectionMembersDesc
	);

	const effectiveSubmitLabel = $derived(
		submitLabel ??
			(mode === 'report-in'
				? t.submitReportIn
				: channel === 'public'
					? t.submitConfirm
					: t.submitOnsite)
	);

	onMount(() => {
		onDirtyChange?.(false);

		if (initialThaidProfile && !hasAutofilled) {
			hasAutofilled = true;
			void tick().then(() => {
				handleThaiDAutofill(initialThaidProfile);
			});
		}

		if (typeof window !== 'undefined') {
			void fetchThaidRegistrationStatus().then((s) => {
				thaidEnabled = s.enabled;
			});
		}

		if (channel === 'public' && typeof window !== 'undefined') {
			const params = new URLSearchParams(window.location.search);
			const errorParam = params.get('error');
			if (errorParam) {
				if (errorParam === 'thaid_disabled') {
					toast.error(t.thaidDisabledToast);
				} else if (errorParam === 'invalid_state') {
					toast.error(t.thaidInvalidStateToast);
				} else {
					toast.error(t.thaidFailedToast(errorParam));
				}
				const cleanUrl = new URL(window.location.href);
				cleanUrl.searchParams.delete('error');
				void tick().then(() =>
					replaceState(resolve((cleanUrl.pathname + cleanUrl.search) as '/'), {})
				);
			}

			if (params.get('thaid') === 'autofill' && !hasAutofilled) {
				hasAutofilled = true;
				void fetch('/api/public/v1/thaid/claim')
					.then(async (res) => {
						if (!res.ok) return null;
						return (await res.json()) as { profile?: ThaiDAutofillProfile | null };
					})
					.then((data) => {
						if (data?.profile) {
							void tick().then(() => {
								handleThaiDAutofill(data.profile!);
							});
						}
					})
					.catch(() => {
						toast.error(t.thaidClaimFailedToast);
					})
					.finally(() => {
						const cleanUrl = new URL(window.location.href);
						cleanUrl.searchParams.delete('thaid');
						replaceState(resolve((cleanUrl.pathname + cleanUrl.search) as '/'), {});
					});
			}
		}
	});

	function findScrollParent(element: Element): Element | null {
		let parent = element.parentElement;
		while (parent) {
			const { overflowY } = getComputedStyle(parent);
			if (overflowY === 'auto' || overflowY === 'scroll') return parent;
			parent = parent.parentElement;
		}
		return null;
	}

	function createScrollSpy(): import('svelte/attachments').Attachment {
		return (node) => {
			const sectionNodes = () =>
				formSectionNav
					.map((s) => document.getElementById(`unified-${s.id}`))
					.filter((el): el is HTMLElement => el instanceof HTMLElement);

			const scrollRoot = findScrollParent(node);
			const stickyTopPx = readRegistrationStickyTopPx(node);
			const ratiosById = new Map<string, number>();

			const syncActive = () => {
				if (scrollSpyPaused) return;
				const sectionIds = formSectionNav.map((s) => s.id);
				const next = pickActiveSectionId(sectionIds, ratiosById, {
					atScrollEnd: isScrollNearEnd(scrollRoot)
				});
				if (next && formSectionNav.some((s) => s.id === next)) {
					activeSection = next as FormSectionId;
				}
			};

			const observer = new IntersectionObserver(
				(entries) => {
					applyIntersectionEntries(
						ratiosById,
						entries.flatMap((entry) => {
							const target = entry.target;
							if (!(target instanceof HTMLElement) || !target.id.startsWith('unified-')) {
								return [];
							}
							return [
								{
									id: target.id.replace('unified-', ''),
									isIntersecting: entry.isIntersecting,
									intersectionRatio: entry.intersectionRatio
								}
							];
						})
					);
					syncActive();
				},
				{
					root: scrollRoot,
					rootMargin: `-${Math.round(stickyTopPx + 8)}px 0px -55% 0px`,
					threshold: [0, 0.1, 0.25, 0.5, 0.75, 1]
				}
			);

			for (const el of sectionNodes()) observer.observe(el);
			const scrollTarget: Element | Window = scrollRoot ?? window;
			scrollTarget.addEventListener('scroll', syncActive, { passive: true });
			return () => {
				observer.disconnect();
				scrollTarget.removeEventListener('scroll', syncActive);
			};
		};
	}

	function createRegistrationItemSpy(): import('svelte/attachments').Attachment {
		return (node) => {
			const scrollRoot = findScrollParent(node);
			const scrollTarget: Element | Window = scrollRoot ?? window;
			let frame = 0;

			const syncActiveItem = () => {
				frame = 0;
				const rootRect = scrollRoot?.getBoundingClientRect();
				const viewportTop = Math.max(0, rootRect?.top ?? 0);
				const viewportBottom = Math.min(window.innerHeight, rootRect?.bottom ?? window.innerHeight);
				const viewportHeight = Math.max(0, viewportBottom - viewportTop);
				const readingLine = viewportTop + viewportHeight * 0.35;
				const visibleItems = [...node.querySelectorAll<HTMLElement>('[data-registration-item]')]
					.map((element) => {
						const rect = element.getBoundingClientRect();
						return {
							rect,
							kind: element.dataset.registrationItem,
							index: Number(element.dataset.registrationIndex),
							total: Number(element.dataset.registrationTotal),
							distance: Math.abs((rect.top + rect.bottom) / 2 - readingLine)
						};
					})
					.filter(
						(item) =>
							(item.kind === 'member' || item.kind === 'pet') &&
							item.total > 1 &&
							item.index > 0 &&
							item.rect.bottom > viewportTop &&
							item.rect.top < viewportBottom
					);

				const inReadingLine = visibleItems.find(
					(item) => item.rect.top <= readingLine && item.rect.bottom >= readingLine
				);
				const active = inReadingLine ?? visibleItems.sort((a, b) => a.distance - b.distance)[0];
				const next = active
					? {
							kind: active.kind as 'member' | 'pet',
							index: active.index,
							total: active.total
						}
					: null;

				if (
					activeRegistrationItem?.kind !== next?.kind ||
					activeRegistrationItem?.index !== next?.index ||
					activeRegistrationItem?.total !== next?.total
				) {
					activeRegistrationItem = next;
				}
			};

			const scheduleSync = () => {
				if (frame) cancelAnimationFrame(frame);
				frame = requestAnimationFrame(syncActiveItem);
			};
			const mutations = new MutationObserver(scheduleSync);
			mutations.observe(node, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: [
					'data-registration-item',
					'data-registration-index',
					'data-registration-total'
				]
			});
			scrollTarget.addEventListener('scroll', scheduleSync, { passive: true });
			window.addEventListener('resize', scheduleSync, { passive: true });
			scheduleSync();

			return () => {
				mutations.disconnect();
				scrollTarget.removeEventListener('scroll', scheduleSync);
				window.removeEventListener('resize', scheduleSync);
				if (frame) cancelAnimationFrame(frame);
				activeRegistrationItem = null;
			};
		};
	}

	$effect(() => {
		if (typeof window === 'undefined' || !window.visualViewport) return;
		const vv = window.visualViewport;
		const checkViewport = () => {
			if (window.innerWidth < 640) {
				const heightDiff = window.innerHeight - vv.height;
				isVirtualKeyboardOpen = heightDiff > 150;
			} else {
				isVirtualKeyboardOpen = false;
			}
		};

		vv.addEventListener('resize', checkViewport);
		vv.addEventListener('scroll', checkViewport);

		return () => {
			vv.removeEventListener('resize', checkViewport);
			vv.removeEventListener('scroll', checkViewport);
		};
	});

	function scrollToSection(sectionId: FormSectionId) {
		scrollSpyPaused = true;
		activeSection = sectionId;
		document.getElementById(`unified-${sectionId}`)?.scrollIntoView({
			behavior: 'smooth',
			block: 'start'
		});
		window.setTimeout(() => {
			scrollSpyPaused = false;
		}, 700);
	}

	function markDirty() {
		if (readOnly || touched) return;
		touched = true;
		onDirtyChange?.(true);
	}

	function clearDirty() {
		if (!touched) return;
		touched = false;
		onDirtyChange?.(false);
	}

	const addrGap = $derived(langState.current === 'en' ? ' ' : '');

	function formatResidenceSummary(r: ResidenceFields): string {
		const parts = [
			r.residence_landmark,
			r.address_no,
			r.village_no,
			r.subdistrict ? `${t.addrSubdistrictAbbr}${addrGap}${r.subdistrict}` : '',
			r.district ? `${t.addrDistrictAbbr}${addrGap}${r.district}` : '',
			r.province ? `${t.addrProvinceAbbr}${addrGap}${r.province}` : '',
			r.postal_code
		].filter((p) => (p ?? '').toString().trim());
		return parts.join(' ') || '—';
	}

	/**
	 * Join picked from the phone search. The address suggest must not drop it: the family's
	 * copied address may be too sparse to re-match itself, and a silently dropped join turns
	 * the save into a brand-new (duplicate) household.
	 */
	let joinViaPhone = $state(false);

	function clearJoinSelection() {
		joinViaPhone = false;
		joinHouseholdId = null;
		joinMatchToken = null;
		joinSelectedSummary = null;
		selectedMatchChip = null;
		joinExistingMemberCount = null;
		if (allowHouseholdJoin) householdDecision = null;
	}

	/**
	 * The search changed under an active join (address / phone edited). Clearing it silently
	 * would turn the next save into a brand-new household — a duplicate family — so say so.
	 */
	function dropJoinWithNotice() {
		if (!joinHouseholdId && !joinMatchToken) return;
		clearJoinSelection();
		toast.warning(t.joinDroppedToast);
	}

	function captureJoinExistingMemberCount(chip: ResidenceMatchChip): number | null {
		const fromChip = chip.member_count;
		if (typeof fromChip === 'number' && fromChip > 0) return fromChip;
		const listed = publicMatchChips.find((c) => c.match_token === chip.match_token);
		const fromList = listed?.member_count;
		if (typeof fromList === 'number' && fromList > 0) return fromList;
		return null;
	}

	$effect(() => {
		if (joinResetKey > 0) {
			clearJoinSelection();
		}
	});

	function confirmOnsiteJoin(suggestion: ResidenceMatchCandidate) {
		createNewConfirmed = false;
		joinHouseholdId = suggestion._id;
		joinMatchToken = null;
		selectedMatchChip = null;
		joinExistingMemberCount = null;
		joinSelectedSummary = suggestion.label?.trim() || formatResidenceSummary(suggestion);

		// A phone search finds the family before any address is typed — copy theirs in
		// (the fields lock while joined). Reassign so the cascading selects follow.
		const source = suggestion as ResidenceMatchCandidate &
			Pick<UnifiedHouseholdInput, 'dorm_name' | 'dorm_building' | 'dorm_floor' | 'dorm_room'>;
		household = {
			...household,
			housing_type: (source.housing_type as HousingType) || household.housing_type,
			residence_landmark: source.residence_landmark ?? household.residence_landmark,
			dorm_name: source.dorm_name ?? household.dorm_name ?? null,
			dorm_building: source.dorm_building ?? household.dorm_building ?? null,
			dorm_floor: source.dorm_floor ?? household.dorm_floor ?? null,
			dorm_room: source.dorm_room ?? household.dorm_room ?? null,
			address_no: source.address_no || household.address_no,
			village_no: source.village_no || household.village_no,
			province: source.province || household.province,
			district: source.district || household.district,
			subdistrict: source.subdistrict || household.subdistrict,
			postal_code: source.postal_code || household.postal_code
		};
		toast.success(t.joinFamilyLoadedToast);
		if (allowHouseholdJoin) householdDecision = 'join';
		markDirty();
	}

	function confirmOnsitePhoneJoin(suggestion: PhoneHouseholdMatchCandidate) {
		confirmOnsiteJoin(suggestion);
		household = {
			...household,
			housing_type: suggestion.housing_type ?? household.housing_type,
			residence_landmark: suggestion.residence_landmark ?? null,
			address_no: suggestion.address_no ?? '',
			village_no: suggestion.village_no ?? '',
			subdistrict: suggestion.subdistrict ?? '',
			district: suggestion.district ?? '',
			province: suggestion.province ?? '',
			postal_code: suggestion.postal_code ?? '',
			dorm_name: suggestion.dorm_name ?? null,
			dorm_building: suggestion.dorm_building ?? null,
			dorm_floor: suggestion.dorm_floor ?? null,
			dorm_room: suggestion.dorm_room ?? null
		};
		joinSelectedSummary = `${suggestion.label || t.joinThisFamily} · ${t.joinFoundViaMember(suggestion.matched_member_name)}`;
		joinViaPhone = true;
	}

	function canJoinPublicChip(chip: ResidenceMatchChip): boolean {
		// Mongo-queue family — always append-join (including after closed / claim).
		if (!chip.is_in_shelter) return true;

		// Shelter Couch HH hard-join only when that shelter accepts public pre-registration.
		if (chip.accepts_pre_registration === true) return true;
		const code = chip.shelter_code?.trim();
		return Boolean(code && bookableShelterCodes.includes(code));
	}

	function confirmPublicJoin(chip: ResidenceMatchChip) {
		createNewConfirmed = false;
		joinMatchToken = chip.match_token;
		joinHouseholdId = null;
		selectedMatchChip = chip;
		joinExistingMemberCount = captureJoinExistingMemberCount(chip);
		phoneSearchFeedback = null;

		// Build summary with masked primary contact
		const addrPart = chip.address
			? `${t.addrHouseNo} ${chip.address.address_no || '-'} ${chip.address.residence_landmark || ''}`.trim()
			: chip.landmark?.trim() || '';
		const contactPart = chip.primary_contact_masked
			? `${t.joinPrimaryContact} ${chip.primary_contact_masked}`
			: '';
		const shelterPart = chip.shelter_name ? `${t.joinShelter} ${chip.shelter_name}` : '';
		joinSelectedSummary =
			[addrPart, contactPart, shelterPart].filter(Boolean).join(' · ') || t.joinFamilyAtAddress;

		// Prefill address from chip (read-only lock via hasJoinSelection)
		if (chip.address) {
			household.housing_type = (chip.address.housing_type as HousingType) || household.housing_type;
			household.residence_landmark =
				chip.address.residence_landmark ?? household.residence_landmark;
			household.address_no = chip.address.address_no || household.address_no;
			household.village_no = chip.address.village_no || household.village_no;
			household.subdistrict = chip.address.subdistrict || household.subdistrict;
			household.district = chip.address.district || household.district;
			household.province = chip.address.province || household.province;
			household.postal_code = chip.address.postal_code || household.postal_code;
		}

		markDirty();
		toast.success(
			chip.pets && chip.pets.length > 0 ? t.joinFamilyLoadedWithPetsToast : t.joinFamilyLoadedToast
		);
	}

	/** ThaiD autofill: head member (index 0) + residence; joining a family keeps its residence. */
	function handleThaiDAutofill(profile: ThaiDAutofillProfile) {
		const next = applyThaidToHead({ members, household, hasJoinSelection }, profile);
		members = next.members;
		// Reassign the object to trigger the reactive cascading selects
		household = next.household;

		markDirty();
		const head = members[0];
		toast.success(t.thaidHeadFetchedToast((head && formatPersonName(head)) || t.thaidScanHead));
	}

	$effect(() => {
		if (initialThaidProfile && !hasAutofilled) {
			hasAutofilled = true;
			void tick().then(() => {
				handleThaiDAutofill(initialThaidProfile);
			});
		}
	});

	/** One progress toast per card: every scanner step updates this same toast instead of stacking new ones. */
	const SCANNER_TOAST_ID = 'scanner-card';

	/** A card photo that arrived before its card was placed (staff still choosing in a dialog). */
	let heldScannerPhoto: { citizenId: string; dataUrl: string } | null = null;
	/** A card read again while already in the form: its photo must not replace the already-in-form notice. */
	let quietPhotoCitizenId: string | null = null;
	/** Citizen ID of a card rejected while a dialog was open: its photo must be dropped, not held. */
	let rejectedScannerCitizenId: string | null = null;
	/** A duplicate lookup is running: the card is not placed yet, so its photo is still held. */
	let scannerLookupRunning = false;
	/** Give up on the duplicate lookup after this long and carry on as if it failed. */
	const SCANNER_DUPLICATE_LOOKUP_MAX_MS = 8_000;

	/** The blocking "reading the card" popup: from `scanner:card-reading` until the text read ends. */
	let scannerReading = $state(false);
	let headCardRead = $state<{ citizenId: string; checked: boolean } | null>(null);
	let lastClearLookup: string | null = null;
	const headCardBanner = $derived(
		headCardRead && digitsOnly(members[0]?.person_id?.number ?? '') === headCardRead.citizenId
			? headCardRead
			: null
	);
	/** The client gives up on an unacknowledged event after 15 s; never leave the popup stuck longer. */
	const SCANNER_READING_MAX_MS = 20_000;
	let scannerReadingTimer: ReturnType<typeof setTimeout> | undefined;

	function stopScannerReading() {
		clearTimeout(scannerReadingTimer);
		scannerReading = false;
	}

	/** `scanner:card-reading`: the client started reading a card. */
	function handleScannerCardReading(event: Event) {
		event.preventDefault();
		heldScannerPhoto = null;
		quietPhotoCitizenId = null;
		rejectedScannerCitizenId = null;
		toast.dismiss(SCANNER_TOAST_ID);
		clearTimeout(scannerReadingTimer);
		scannerReading = true;
		scannerReadingTimer = setTimeout(stopScannerReading, SCANNER_READING_MAX_MS);
	}

	/** `scanner:card-error`: the client could not read the card or its photo. */
	function handleScannerCardError(event: Event) {
		const parsed = scannerCardErrorSchema.safeParse((event as CustomEvent).detail);
		if (!parsed.success) return;
		event.preventDefault();
		stopScannerReading();
		toast.error(parsed.data.code === 'READ_FAILED' ? ts.readFailed : ts.photoReadFailed, {
			id: SCANNER_TOAST_ID
		});
	}

	/** A scanned card waiting for staff to choose a member to overwrite; held only while the dialog is open. */
	let pendingScannerCard = $state.raw<ScannerCard | null>(null);

	/**
	 * Desktop scanner client (#1326): `scanner:card-read` fills the first empty member and, while the household address is empty, that address.
	 * A card already on a member changes nothing; when every member has data, staff choose overwrite / add-new / cancel.
	 * `preventDefault()` is the acknowledgement the scanner client waits for.
	 */
	function handleScannerCardRead(event: Event) {
		const parsed = scannerCardSchema.safeParse((event as CustomEvent).detail);
		if (!parsed.success) {
			// Acknowledge so the client stops resending a card that can never parse, and tell staff.
			event.preventDefault();
			stopScannerReading();
			toast.error(ts.readFailed, { id: SCANNER_TOAST_ID });
			return;
		}
		event.preventDefault();
		stopScannerReading();
		const card = parsed.data;
		if (discardCardWhenLocked()) return;
		// One decision at a time: a new card never replaces the one staff are still deciding on.
		if (pendingScannerCard || pendingScannerDuplicate) {
			rejectedScannerCitizenId = card.citizen_id;
			toast.warning(ts.finishOpenDialog, { id: SCANNER_TOAST_ID });
			return;
		}
		if (applyScannedCard(members, card).kind === 'already-in-form') {
			showAlreadyInForm(card);
			return;
		}
		if (!findScannedCardDuplicate) {
			placeScannedCardAsUsual(card);
			return;
		}
		void checkScannedCardDuplicate(card);
	}

	/** Ask the page whether this citizen ID is already registered before the card is placed (#1326 D3). */
	async function checkScannedCardDuplicate(card: ScannerCard) {
		toast.loading(ts.checkingDuplicate, { id: SCANNER_TOAST_ID });
		let duplicate: ScannedCardDuplicate | null;
		scannerLookupRunning = true;
		let deadline: ReturnType<typeof setTimeout> | undefined;
		try {
			const timedOut = new Promise<never>((_, reject) => {
				deadline = setTimeout(
					() => reject(new Error('duplicate lookup timed out')),
					SCANNER_DUPLICATE_LOOKUP_MAX_MS
				);
			});
			duplicate =
				(await Promise.race([findScannedCardDuplicate?.(card.citizen_id), timedOut])) ?? null;
		} catch {
			scannerLookupRunning = false;
			toast.warning(ts.duplicateLookupFailed);
			placeScannedCardAsUsual(card);
			return;
		} finally {
			clearTimeout(deadline);
		}
		scannerLookupRunning = false;
		if (!duplicate) lastClearLookup = card.citizen_id;
		if (duplicate && !fieldsLocked) {
			toast.dismiss(SCANNER_TOAST_ID);
			pendingScannerDuplicate = { card, duplicate };
			return;
		}
		placeScannedCardAsUsual(card);
	}

	function showAlreadyInForm(card: ScannerCard) {
		quietPhotoCitizenId = card.citizen_id;
		toast.info(ts.alreadyInForm, { id: SCANNER_TOAST_ID });
	}

	/**
	 * Saving (or read-only): the form must not change under the save, so the card is dropped — and staff
	 * are told to insert it again. Returns true when the card was discarded.
	 */
	function discardCardWhenLocked(): boolean {
		if (!fieldsLocked) return false;
		heldScannerPhoto = null;
		toast.warning(ts.formLocked, { id: SCANNER_TOAST_ID });
		return true;
	}

	/** Fill / already-in-form / ask-overwrite, decided against the members as they are now. */
	function placeScannedCardAsUsual(card: ScannerCard) {
		if (discardCardWhenLocked()) return;
		const placement = applyScannedCard(members, card);
		if (placement.kind === 'already-in-form') {
			showAlreadyInForm(card);
			return;
		}
		if (placement.kind === 'ask-overwrite') {
			toast.dismiss(SCANNER_TOAST_ID);
			pendingScannerCard = card;
			return;
		}
		placeScannedCard(card, placement.index);
	}

	/** A scanned card whose citizen ID is already registered, waiting for staff to open that person or continue. */
	let pendingScannerDuplicate = $state.raw<{
		card: ScannerCard;
		duplicate: ScannedCardDuplicate;
	} | null>(null);

	function goToScannedCardDuplicate() {
		const pending = pendingScannerDuplicate;
		pendingScannerDuplicate = null;
		heldScannerPhoto = null;
		if (pending) void goto(resolve(pending.duplicate.href));
	}

	function continueWithScannedCard() {
		const pending = pendingScannerDuplicate;
		pendingScannerDuplicate = null;
		if (pending) placeScannedCardAsUsual(pending.card);
	}

	/** A fresh member as staff would add one — same defaults for add-new and overwrite. */
	const freshReportingInMember = () => ({ ...blankUnifiedMember(), reporting_in: true });

	function placeScannedCard(card: ScannerCard, index: number) {
		if (discardCardWhenLocked()) return;
		members[index] = cardToUnifiedMember(card, members[index]);
		if (wizard && splitEditors) selectedMemberIndex = index;
		if (index === 0) {
			headCardRead = {
				citizenId: card.citizen_id,
				checked: lastClearLookup === card.citizen_id
			};
		}
		household = applyCardAddressToHousehold(household, card);
		markDirty();
		toast.loading(ts.filledReadingPhoto(index + 1), { id: SCANNER_TOAST_ID });
		const held = heldScannerPhoto;
		heldScannerPhoto = null;
		if (held?.citizenId === card.citizen_id) void attachScannerPhoto(held.citizenId, held.dataUrl);
	}

	function overwriteMemberWithPendingCard(index: number) {
		const card = pendingScannerCard;
		pendingScannerCard = null;
		if (!card) return;
		if (discardCardWhenLocked()) return;
		// Overwrite =  a different person takes this slot: start from a fresh member so none of the
		// previous person's phone, photo, medical/needs fields carry over.
		members[index] = freshReportingInMember();
		placeScannedCard(card, index);
	}

	function addPendingCardAsNewMember() {
		const card = pendingScannerCard;
		pendingScannerCard = null;
		if (!card) return;
		if (discardCardWhenLocked()) return;
		members = [...members, freshReportingInMember()];
		placeScannedCard(card, members.length - 1);
	}

	const saveScannerPhoto = useSaveImage();

	/** The member holding this citizen ID right now — looked up fresh, never by a remembered index. */
	const findMemberByCitizenId = (citizenId: string) =>
		members.find((m) => digitsOnly(m.person_id?.number) === citizenId);

	function jpegDataUrlToFile(dataUrl: string): File {
		const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
		const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
		return new File([bytes], 'card-photo.jpg', { type: 'image/jpeg' });
	}

	/**
	 * Desktop scanner client (#1326 D2): `scanner:card-photo` belongs to the member with that citizen ID.
	 * Held when that member is not in the form yet, so a card placed from a dialog still gets its photo.
	 * Saved in the background (never blocks the save button); discarded when nobody matches, or when by the
	 * time the upload finishes that member is gone, has another ID number, or the form is locked/submitted.
	 */
	function handleScannerCardPhoto(event: Event) {
		const parsed = scannerCardPhotoSchema.safeParse((event as CustomEvent).detail);
		if (!parsed.success) return;
		event.preventDefault();
		stopScannerReading();
		const { citizen_id: citizenId, photo_base64: dataUrl } = parsed.data;
		if (citizenId === rejectedScannerCitizenId) return;
		const member = findMemberByCitizenId(citizenId);
		if (!member) {
			// Hold only while that card can still be placed (dialog open / lookup running); else discard (FR-7).
			if (pendingScannerCard || pendingScannerDuplicate || scannerLookupRunning) {
				heldScannerPhoto = { citizenId, dataUrl };
			}
			toast.dismiss(SCANNER_TOAST_ID);
			return;
		}
		if (quietPhotoCitizenId === citizenId) {
			quietPhotoCitizenId = null;
			if (!member.photo) void attachScannerPhoto(citizenId, dataUrl, { quiet: true });
			return;
		}
		void attachScannerPhoto(citizenId, dataUrl);
	}

	/** `quiet`: leave the toast alone on success (the already-in-form notice stays readable). */
	async function attachScannerPhoto(citizenId: string, dataUrl: string, { quiet = false } = {}) {
		const createdBy = authStore.user?.name;
		if (!createdBy) {
			// Never store an image owned by nobody; the walk-in page needs a signed-in staff anyway.
			toast.error(ts.photoSaveFailed, { id: SCANNER_TOAST_ID });
			return;
		}
		// Never replace a photo staff (or an earlier scan) already set, on either path.
		const target = () => {
			const found = fieldsLocked ? undefined : findMemberByCitizenId(citizenId);
			return found && !found.photo ? found : undefined;
		};
		if (!target()) {
			if (!quiet) toast.dismiss(SCANNER_TOAST_ID);
			return;
		}
		let photoId: string;
		let file: File;
		try {
			file = jpegDataUrlToFile(dataUrl);
			const saved = await saveScannerPhoto.mutateAsync({ file, ctx: { shelterCode, createdBy } });
			photoId = saved._id;
		} catch {
			toast.error(ts.photoSaveFailed, { id: SCANNER_TOAST_ID });
			return;
		}
		const member = target();
		if (!member) {
			// Discarded after the upload: do not leave an orphan image doc behind.
			void imageRepository()
				.deleteImage(photoId)
				.catch(() => {});
			if (!quiet) toast.dismiss(SCANNER_TOAST_ID);
			return;
		}
		member.photo = photoId;
		rememberPhotoPreview(photoId, URL.createObjectURL(file));
		markDirty();
		if (!quiet) toast.success(ts.readDone, { id: SCANNER_TOAST_ID });
	}

	$effect(() => {
		if (!scannerEnabled) return;
		window.addEventListener('scanner:card-reading', handleScannerCardReading);
		window.addEventListener('scanner:card-read', handleScannerCardRead);
		window.addEventListener('scanner:card-photo', handleScannerCardPhoto);
		window.addEventListener('scanner:card-error', handleScannerCardError);
		return () => {
			clearTimeout(scannerReadingTimer);
			window.removeEventListener('scanner:card-reading', handleScannerCardReading);
			window.removeEventListener('scanner:card-read', handleScannerCardRead);
			window.removeEventListener('scanner:card-photo', handleScannerCardPhoto);
			window.removeEventListener('scanner:card-error', handleScannerCardError);
		};
	});

	/** 「สร้างใหม่」 always asks first — skipping a found family is how duplicate households start. */
	let confirmCreateNewOpen = $state(false);
	/** Staff confirmed a new family; hide the found-family list until they ask for it again. */
	let createNewConfirmed = $state(false);

	function continueCreateDespiteSuggest() {
		confirmCreateNewOpen = true;
	}

	function confirmCreateNew() {
		confirmCreateNewOpen = false;
		createNewConfirmed = true;
		clearJoinSelection();
		if (allowHouseholdJoin) householdDecision = 'create';
		markDirty();
	}

	function chooseHouseholdJoin() {
		householdDecision = null;
		createNewConfirmed = false;
		clearJoinSelection();
		markDirty();
	}

	function onPetsSynced() {
		household.pets = syncPetsToHousehold(petItems);
		markDirty();
	}

	/** Section that owns an issue — the scroll fallback when no field carries `aria-invalid`. */
	function sectionForIssue(issue: RegistrationIssue | undefined): FormSectionId {
		const [root, key] = issue?.path ?? [];
		if (root !== 'household') return 'members';
		return key === 'pets' || key === 'vehicles' ? key : 'address';
	}

	/** Public channel only: primary contact needs a 10-digit phone (join flows may leave it blank). */
	function publicHeadPhoneMessage(): string | null {
		const headPhone = members[0]?.phone?.trim() ?? '';
		const phoneOk = isThaiMobilePhone(headPhone);
		if (hasJoinSelection) return headPhone && !phoneOk ? t.joinPhoneInvalid : null;
		return phoneOk ? null : t.headPhoneRequired;
	}

	/** The registration as it would be sent — a pure copy, so it is safe to build while typing. */
	function buildPayload(): UnifiedRegistrationInput {
		return {
			// Empty phone → null so phoneSchema accepts optional join / 「ไม่มีเบอร์」.
			members: members.map((m) => (m.phone?.trim() ? m : { ...m, phone: null })),
			household: {
				...household,
				pets: syncPetsToHousehold(petItems),
				vehicles: showVehiclesAssets ? (household.vehicles ?? []) : [],
				assets:
					showVehiclesAssets && assetDescription.trim()
						? { description: assetDescription.trim(), image_url: null }
						: null
			},
			...(enableResidenceJoin
				? {
						join_household_id: joinHouseholdId || undefined,
						join_match_token: joinMatchToken || undefined
					}
				: {})
		};
	}

	/**
	 * Every problem with the form right now, in one pass (schema + member rules + the UI-only
	 * rules), so the user sees all of them after a single submit. Pure — it also drives the live
	 * re-validation that clears a field's error as soon as it is fixed.
	 */
	function collectValidation(): {
		parsed: ReturnType<typeof unifiedRegistrationInputSchema.safeParse>;
		entries: RegistrationErrorEntry[];
		fallbackSection: FormSectionId | undefined;
	} {
		const payload = buildPayload();
		const parsed = unifiedRegistrationInputSchema.safeParse(payload);
		// Zod 4 skips `superRefine` (checksum, age ↔ birth year, …) once the base schema aborts,
		// so collect the member rules separately and report them in the same pass.
		const issues: RegistrationIssue[] = parsed.success
			? []
			: [...parsed.error.issues, ...collectMemberRuleIssues(payload.members)];
		let fallbackSection: FormSectionId | undefined = issues.length
			? sectionForIssue(issues[0])
			: undefined;

		const extras: RegistrationIssue[] = [];
		const reported = (path: (string | number)[]) =>
			issues.some((i) => path.every((part, n) => i.path[n] === part));

		const headPhoneMessage = channel === 'public' ? publicHeadPhoneMessage() : null;
		if (headPhoneMessage && !reported(['members', 0, 'phone'])) {
			extras.push({ path: ['members', 0, 'phone'], message: headPhoneMessage });
			fallbackSection ??= 'members';
		}

		petItems.forEach((pet, index) => {
			if (
				pet.species === 'other' &&
				!pet.customSpecies.trim() &&
				!reported(['household', 'pets', index])
			) {
				extras.push({
					path: ['household', 'pets', index, 'notes'],
					message: t.petOtherSpeciesRequired
				});
				fallbackSection ??= 'pets';
			}
		});

		// Station 1 join: staff must pick the family or confirm a new one (no silent duplicate).
		if (allowHouseholdJoin && !hasJoinSelection && householdDecision !== 'create') {
			extras.push({ path: ['household_decision'], message: t.joinChooseOrCreate });
			fallbackSection ??= 'address';
		}

		// Joining: a card that is already in the family would be saved as a second copy of them.
		if (joinedFamilyMembers.length > 0) {
			members.forEach((member, index) => {
				const dup = findExistingFamilyMember(member);
				if (dup && !reported(['members', index, 'first_name'])) {
					extras.push({
						path: ['members', index, 'first_name'],
						message: t.joinMemberAlreadyIn(formatPersonName(dup))
					});
					fallbackSection ??= 'members';
				}
			});
		}

		// Blank phone with "ไม่มีเบอร์" unticked. Joining makes phones optional, and the public
		// head has its own rule (publicHeadPhoneMessage) — the field shows no tick box there.
		const phoneChoiceMissing = hasJoinSelection
			? []
			: membersMissingPhoneChoice(members).filter((i) => !(channel === 'public' && i === 0));
		for (const index of phoneChoiceMissing) {
			if (!reported(['members', index, 'phone'])) {
				extras.push({ path: ['members', index, 'phone'], message: t.phoneOrNoPhoneRequired });
				fallbackSection ??= 'members';
			}
		}

		if (mode === 'report-in' && !members.some((m) => m.reporting_in)) {
			extras.push({ path: ['reporting_in'], message: t.reportInPickMember });
			fallbackSection ??= 'members';
		}

		return {
			parsed,
			entries: toRegistrationEntries([...issues, ...extras], langState.current),
			fallbackSection
		};
	}

	/**
	 * After a failed submit the form re-validates as the user types: a field keeps its error only
	 * while it is still invalid. Fields the submit did not flag never show an error before the next
	 * submit.
	 */
	const liveEntries = $derived(submittedEntries ? collectValidation().entries : null);
	const shownEntries = $derived(
		submittedEntries && liveEntries ? stillInvalidEntries(submittedEntries, liveEntries) : []
	);
	const visibleErrors = $derived(toRegistrationFieldErrors(shownEntries));

	const wizardLiveEntries = $derived(wizard ? collectValidation().entries : []);
	const wizardSteps = $derived(registrationWizardSteps(channel));
	const wizardFlaggedSteps = $derived(new Set(registrationStepsWithErrors(shownEntries, channel)));
	const flaggedMembers = $derived(memberIndexesWithErrors(shownEntries));
	const incompleteMembers = $derived(memberIndexesWithErrors(wizardLiveEntries));
	const flaggedPets = $derived(petIndexesWithErrors(wizardLiveEntries));
	const activePetEditId = $derived(
		editingPetId !== null && petItems.some((pet) => pet.id === editingPetId) ? editingPetId : null
	);
	const activeMemberIndex = $derived(
		members.length > 0 ? Math.min(selectedMemberIndex, members.length - 1) : null
	);
	const activeSelectedPetId = $derived(
		selectedPetId !== null && petItems.some((pet) => pet.id === selectedPetId)
			? selectedPetId
			: (petItems[0]?.id ?? null)
	);
	const wizardEditing = $derived(editingMemberIndex !== null || activePetEditId !== null);
	const wizardProgress = $derived(registrationWizardProgress(channel, wizardState.step));
	const wizardAlert = $derived.by(() => {
		if (!wizardAlertKind || shownEntries.length === 0) return null;
		if (wizardAlertKind === 'names') return tw.membersMissingNames;
		const count = countRegistrationFieldsToFix(shownEntries);
		return wizardAlertKind === 'save' ? tw.fixFieldsToSave(count) : tw.fixFieldsToContinue(count);
	});
	const onsiteFooterSummary = $derived(
		[
			tw.footerMembers(summaryTotalMembers),
			summaryTotalPets > 0 ? tw.footerPets(summaryTotalPets) : '',
			(household.vehicles?.length ?? 0) > 0 ? tw.vehiclesCount(household.vehicles?.length ?? 0) : ''
		]
			.filter(Boolean)
			.join(' · ')
	);
	const wizardFocusTitle = $derived(
		editingMemberIndex !== null
			? tw.editMemberTitle
			: activePetEditId !== null
				? tw.editPetTitle
				: null
	);

	function wizardStepLabel(step: RegistrationWizardStepId): string {
		switch (step) {
			case 'shelter':
				return tw.stepShelter;
			case 'contact':
				return hasJoinSelection ? tw.stepContactJoin : tw.stepContact;
			case 'address':
				return tw.stepAddress;
			case 'members':
				return tw.stepMembers;
			case 'pets':
				return tw.stepPets;
			case 'vehicles':
				return tw.stepVehicles;
			case 'review':
				return channel === 'public' ? tw.stepReviewPublic : tw.stepReviewOnsite;
		}
	}

	function wizardStepSummary(step: RegistrationWizardStepId): string | null {
		switch (step) {
			case 'shelter':
				return shelterSummary;
			case 'contact': {
				const head = members[0];
				if (!head) return null;
				const name = formatPersonName({
					first_name: head.first_name ?? '',
					last_name: head.last_name
				});
				return [name, head.phone?.trim()].filter(Boolean).join(' · ') || null;
			}
			case 'address':
				return (
					[household.address_no, household.subdistrict, household.district, household.province]
						.map((part) => part?.trim())
						.filter(Boolean)
						.join(' ') || null
				);
			case 'members': {
				const vulnerable = members.filter((m) => (m.vulnerable_groups?.length ?? 0) > 0).length;
				return [
					tw.peopleCount(summaryTotalMembers),
					vulnerable ? tw.vulnerableCount(vulnerable) : ''
				]
					.filter(Boolean)
					.join(' · ');
			}
			case 'pets':
				return summaryTotalPets > 0 ? tw.petsCount(summaryTotalPets) : tw.none;
			case 'vehicles': {
				const count = household.vehicles?.length ?? 0;
				return (
					[count ? tw.vehiclesCount(count) : '', assetDescription.trim() ? tw.hasAssets : '']
						.filter(Boolean)
						.join(' · ') || tw.none
				);
			}
			case 'review':
				return null;
		}
	}

	const wizardRailSteps = $derived.by((): WizardRailStep[] => {
		const reachedIndex = registrationWizardStepIndex(channel, wizardState.reached);
		return wizardSteps.map((id, index) => {
			const status: WizardRailStep['status'] =
				id === wizardState.step ? 'current' : index <= reachedIndex ? 'done' : 'todo';
			return {
				id,
				label: wizardStepLabel(id),
				summary: status === 'done' ? wizardStepSummary(id) : null,
				status,
				hasErrors: wizardFlaggedSteps.has(id),
				enabled:
					!fieldsLocked && !wizardEditing && canJumpToRegistrationStep(wizardState, channel, id)
			};
		});
	});

	const wizardSummaryItems = $derived.by((): WizardSummaryItem[] | undefined => {
		if (channel !== 'public') return undefined;
		const currentIndex = registrationWizardStepIndex(channel, wizardState.step);
		const reachedIndex = registrationWizardStepIndex(channel, wizardState.reached);
		return wizardSteps
			.filter((id) => id !== 'review')
			.map((id) => {
				const index = registrationWizardStepIndex(channel, id);
				const filled = index < currentIndex || (index < reachedIndex && id !== wizardState.step);
				return { id, label: wizardStepLabel(id), value: filled ? wizardStepSummary(id) : null };
			});
	});

	const reviewItems = $derived(
		wizardSteps
			.filter((id) => id !== 'review')
			.map((id) => ({ id, label: wizardStepLabel(id), value: wizardStepSummary(id) }))
	);

	$effect(() => {
		if (!wizard) return;
		const head = members[0];
		const phone = head?.phone ? sanitizePhoneTyping(head.phone) : '';
		if (untrack(() => searchPhoneQuery) !== phone) searchPhoneQuery = phone;
	});

	$effect(() => {
		if (!wizard || !requestedStep) return;
		const target = requestedStep;
		untrack(() => {
			moveWizard(jumpToRegistrationStep(wizardState, channel, target));
			requestedStep = null;
		});
	});

	async function scrollWizardIntoView() {
		await tick();
		wizardTopEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function clearWizardErrors() {
		submittedEntries = null;
		firstErrorMember = null;
		wizardAlertKind = null;
	}

	function moveWizard(next: RegistrationWizardState) {
		if (next === wizardState) return;
		clearWizardErrors();
		wizardState = next;
		void scrollWizardIntoView();
	}

	async function showWizardIssues(
		issues: RegistrationErrorEntry[],
		kind: 'continue' | 'save' | 'names' = 'continue'
	) {
		submittedEntries = issues;
		firstErrorMember =
			issues
				.map((entry) => (entry.path[0] === 'members' ? entry.path[1] : undefined))
				.filter((index): index is number => typeof index === 'number')
				.sort((a, b) => a - b)[0] ?? null;
		validationSeq += 1;
		wizardAlertKind = kind;
		if (splitEditors && firstErrorMember !== null) selectedMemberIndex = firstErrorMember;
		if (splitEditors) {
			const petIndex = [...petIndexesWithErrors(issues)].sort((a, b) => a - b)[0];
			if (petIndex !== undefined && petItems[petIndex]) selectedPetId = petItems[petIndex].id;
		}
		await tick();
		if (!focusFirstInvalid()) wizardTopEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function wizardNext() {
		if (fieldsLocked) return;
		const step = wizardState.step;
		if (step === 'shelter') {
			if (onShelterStepNext && !onShelterStepNext()) return;
			moveWizard(goToNextRegistrationStep(wizardState, channel));
			return;
		}
		const issues = registrationEntriesForStep(collectValidation().entries, step, channel);
		if (issues.length > 0) {
			const missingName = issues.some(
				(entry) => entry.path[0] === 'members' && entry.path[2] === 'first_name'
			);
			void showWizardIssues(
				issues,
				step === 'members' && missingName && channel === 'onsite' ? 'names' : 'continue'
			);
			return;
		}
		moveWizard(goToNextRegistrationStep(wizardState, channel));
	}

	function wizardBack() {
		if (fieldsLocked) return;
		moveWizard(goToPreviousRegistrationStep(wizardState, channel));
	}

	function wizardJump(step: RegistrationWizardStepId) {
		if (fieldsLocked || wizardEditing) return;
		moveWizard(jumpToRegistrationStep(wizardState, channel, step));
	}

	function wizardEditFromReview(step: RegistrationWizardStepId) {
		if (fieldsLocked) return;
		moveWizard(editRegistrationStepFromReview(wizardState, channel, step));
	}

	function memberIssues(index: number): RegistrationErrorEntry[] {
		return collectValidation().entries.filter(
			(entry) => entry.path[0] === 'members' && entry.path[1] === index
		);
	}

	function beginMemberEdit(index: number, isNew: boolean) {
		if (fieldsLocked || !members[index]) return;
		const current = editingMemberIndex;
		if (current !== null && current !== index) {
			const issues = memberIssues(current);
			if (issues.length > 0) {
				if (isNew) members = members.filter((_, i) => i !== index);
				void showWizardIssues(issues, 'save');
				return;
			}
			submittedEntries = null;
		}
		memberEditSnapshot = isNew ? null : ($state.snapshot(members[index]) as UnifiedMemberWithMeta);
		memberEditIsNew = isNew;
		editingMemberIndex = index;
		void scrollWizardIntoView();
	}

	function closeMemberEditor() {
		editingMemberIndex = null;
		memberEditSnapshot = null;
		memberEditIsNew = false;
		wizardAlertKind = null;
		void scrollWizardIntoView();
	}

	function cancelMemberEdit() {
		const index = editingMemberIndex;
		if (index === null) return;
		if (memberEditIsNew) {
			members = members.filter((_, i) => i !== index);
		} else if (memberEditSnapshot) {
			members[index] = memberEditSnapshot;
			members = [...members];
		}
		submittedEntries = null;
		closeMemberEditor();
	}

	function saveMemberEdit() {
		const index = editingMemberIndex;
		if (index === null) return;
		const issues = memberIssues(index);
		if (issues.length > 0) {
			void showWizardIssues(issues, 'save');
			return;
		}
		submittedEntries = null;
		markDirty();
		closeMemberEditor();
	}

	function removeWizardMember(index: number) {
		if (fieldsLocked || index === 0 || !members[index]) return;
		members = members.filter((_, i) => i !== index);
		submittedEntries = null;
		markDirty();
		closeMemberEditor();
	}

	function selectMember(index: number) {
		if (fieldsLocked || !members[index]) return;
		selectedMemberIndex = index;
	}

	function removeSplitMember(index: number) {
		if (fieldsLocked || index === 0 || !members[index]) return;
		members = members.filter((_, i) => i !== index);
		selectedMemberIndex = Math.max(0, index - 1);
		submittedEntries = null;
		markDirty();
	}

	function selectPet(id: number) {
		if (fieldsLocked) return;
		selectedPetId = id;
	}

	function beginPetEdit(id: number, isNew: boolean) {
		const pet = petItems.find((item) => item.id === id);
		if (fieldsLocked || !pet) return;
		petEditSnapshot = isNew ? null : ($state.snapshot(pet) as PetCardItem);
		petEditIsNew = isNew;
		editingPetId = id;
		void scrollWizardIntoView();
	}

	function closePetEditor() {
		editingPetId = null;
		petEditSnapshot = null;
		petEditIsNew = false;
		wizardAlertKind = null;
		submittedEntries = null;
		void scrollWizardIntoView();
	}

	function cancelPetEdit() {
		const id = activePetEditId;
		if (id === null) return;
		if (petEditIsNew) {
			petItems = petItems.filter((pet) => pet.id !== id);
		} else if (petEditSnapshot) {
			const snapshot = petEditSnapshot;
			petItems = petItems.map((pet) => (pet.id === id ? snapshot : pet));
		}
		onPetsSynced();
		closePetEditor();
	}

	function savePetEdit() {
		const id = activePetEditId;
		if (id === null) return;
		const index = petItems.findIndex((pet) => pet.id === id);
		const issues = collectValidation().entries.filter(
			(entry) =>
				entry.path[0] === 'household' && entry.path[1] === 'pets' && entry.path[2] === index
		);
		if (issues.length > 0) {
			void showWizardIssues(issues, 'save');
			return;
		}
		onPetsSynced();
		closePetEditor();
	}

	/**
	 * Lists every issue in the summary banner, then takes the user straight to the
	 * first invalid field (same for public and staff). Errors with no field to
	 * point at land on `fallbackSection`, or on the banner when none is given.
	 */
	async function revealValidation(messages: string[], fallbackSection?: FormSectionId) {
		const message = messages[0] ?? t.validationError;
		// The toast title already carries `message` — list only the other issues underneath.
		const extraMessages = messages.filter((m) => m !== message).slice(0, 3);
		toast.error(message, {
			description: extraMessages.length > 0 ? extraMessages.join('\n') : undefined,
			duration: 6000
		});
		validationSeq += 1;
		await tick();
		if (focusFirstInvalid()) return;
		// A collapsed section may still be opening — give it one frame before falling back.
		await new Promise<void>((done) => requestAnimationFrame(() => done()));
		if (focusFirstInvalid()) return;
		if (fallbackSection) scrollToSection(fallbackSection);
		else formRootEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function focusFirstInvalid(): boolean {
		const field = firstInvalidField(formRootEl);
		if (!field) return false;
		// Composite controls (the gender radio group) flag a wrapper — focus the control inside it.
		const target = focusTargetFor(field);
		field.scrollIntoView({ behavior: 'smooth', block: 'center' });
		requestAnimationFrame(() => target.focus({ preventScroll: true }));
		return true;
	}

	function jumpToFirstError() {
		if (!focusFirstInvalid()) scrollToSection('members');
	}

	function handleSubmit(e: Event) {
		e.preventDefault();
		if (wizard && wizardState.step !== 'review') {
			if (editingMemberIndex !== null) saveMemberEdit();
			else if (activePetEditId !== null) savePetEdit();
			else wizardNext();
			return;
		}
		void submit();
	}

	async function submit() {
		if (pending || readOnly) return;

		household.pets = syncPetsToHousehold(petItems);

		const { parsed, entries, fallbackSection } = collectValidation();

		if (!parsed.success || entries.length > 0) {
			if (wizard) {
				const target = registrationStepsWithErrors(entries, channel)[0] ?? 'review';
				if (target !== wizardState.step) {
					wizardState = jumpToRegistrationStep(wizardState, channel, target);
				}
				await showWizardIssues(registrationEntriesForStep(entries, target, channel));
				return;
			}
			submittedEntries = entries;
			firstErrorMember =
				entries
					.map((entry) => (entry.path[0] === 'members' ? entry.path[1] : undefined))
					.filter((index): index is number => typeof index === 'number')
					.sort((a, b) => a - b)[0] ?? null;
			await revealValidation(toRegistrationFieldErrors(entries).messages, fallbackSection);
			return;
		}

		submittedEntries = null;
		firstErrorMember = null;
		try {
			let registrationConsent: RegistrationConsent | null = null;
			if (consentActive && consentBlock) {
				const gate = consentBlock.confirm();
				if (gate.kind !== 'decided') return;
				registrationConsent = {
					decision: gate.decision,
					memberKeys: members.map(memberFormKey),
					recordedBy: consentBlock.staff?.userId ?? null
				};
			}
			// Only now: a blank phone that passed validation is saved as "no phone".
			for (const m of members) {
				if (!m.phone?.trim()) m.phone = null;
			}
			await onsubmit(parsed.data as UnifiedRegistrationInput, {
				reportingInMembers: members.filter((m) => m.reporting_in),
				allMembers: members,
				consent: registrationConsent
			});
			clearDirty();
			draftSent = true;
			if (autosaveTimer) {
				clearTimeout(autosaveTimer);
				autosaveTimer = null;
			}
			if (draftKey) clearRegistrationDraft(draftKey);
		} catch {
			// Caller surfaces save errors.
		}
	}
</script>

{#snippet familyMatchList(title: string, cards: FamilyMatchCardView[])}
	<div
		id="family-match-results"
		class="mt-3 space-y-2 rounded-xl border border-border bg-muted/20 p-3"
	>
		<p class="text-xs font-semibold text-foreground">{title}</p>
		<p class="text-2xs text-muted-foreground">{t.joinFamilyMatchesHint}</p>
		<ul class="space-y-2">
			{#each cards as card (card.key)}
				<li class="rounded-lg border border-border/60 bg-card p-2.5">
					<div class="flex flex-wrap items-start justify-between gap-2">
						<div class="flex min-w-0 flex-col gap-1">
							<span class="text-sm font-medium text-foreground">
								{#if card.addressNo}
									{t.addrHouseNo}
									{card.addressNo}
									{card.landmark || ''}
								{:else}
									{card.landmark || t.joinFamilyAtAddress}
								{/if}
							</span>
							{#if card.primaryContact}
								<span class="text-xs text-muted-foreground">
									{t.joinPrimaryContact}
									{card.primaryContact}
								</span>
							{/if}
							{#each card.notes as note (note)}
								<span class="text-2xs text-muted-foreground">{note}</span>
							{/each}
							{#if card.phoneMatch}
								<span
									class="mt-0.5 inline-flex w-fit items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-700"
								>
									<CheckCircle2 class="size-3" />
									{t.joinChipPhoneMatch}
									{card.phoneMatch}
								</span>
							{/if}
							{#if card.memberNames.length > 0}
								<span class="text-xs text-muted-foreground">
									{t.joinChipMembersMasked}
									{card.memberNames.join(', ')}
								</span>
							{/if}
							<div class="mt-0.5 flex flex-wrap gap-1.5">
								{#if card.memberCount > 0}
									<span
										class="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground"
									>
										<Users class="size-3" />
										{t.joinChipMemberCount(card.memberCount)}
									</span>
								{/if}
								{#if card.petCount > 0}
									<span
										class="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground"
									>
										<PawPrint class="size-3" />
										{t.joinChipPetCount(card.petCount)}
									</span>
								{/if}
							</div>
						</div>
						<div class="flex shrink-0 flex-col items-end gap-1.5">
							<div class="flex flex-wrap items-center justify-end gap-2">
								{#if card.canJoin}
									<Button type="button" size="sm" disabled={fieldsLocked} onclick={card.onJoin}>
										{t.joinFamilyCta}
									</Button>
								{/if}
								<Button
									type="button"
									size="sm"
									variant="outline"
									disabled={fieldsLocked}
									onclick={continueCreateDespiteSuggest}
								>
									{t.joinCreateNew}
								</Button>
							</div>
							{#if card.joinHint}
								<p class="max-w-[14rem] text-right text-2xs text-muted-foreground">
									{card.joinHint}
								</p>
							{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>
	</div>
{/snippet}

{#snippet headThaid()}
	{#if thaidEnabled && canScanThaidForHead({ channel, mode })}
		<ThaidActionButton
			shelterCode={shelterCode || (enableUnassignedPhoto ? 'unassigned' : '')}
			disabled={fieldsLocked}
			onConnect={channel === 'public' ? undefined : () => (headScanOpen = true)}
		/>
		{#if channel !== 'public'}
			<ThaidMemberScanDialog
				bind:open={headScanOpen}
				memberLabel={t.thaidScanHead}
				onscanned={handleThaiDAutofill}
			/>
		{/if}
	{/if}
{/snippet}

{#snippet familyPhoneSearch()}
	{#if enableResidenceJoin}
		<div class="my-4 space-y-3 rounded-xl border border-border/60 bg-muted/10 p-3 sm:mb-5">
			<div class="flex items-center justify-between gap-2">
				<p class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
					<Search class="size-3.5 text-primary" />
					<span>
						{channel === 'public' ? t.familySearchTitlePublic : t.familySearchTitle}
					</span>
				</p>
			</div>
			<div class="relative w-full">
				<Input
					type="tel"
					inputmode="tel"
					maxlength={15}
					aria-label={channel === 'public' ? t.familySearchTitlePublic : t.familySearchTitle}
					placeholder={t.familySearchPlaceholder}
					value={searchPhoneQuery}
					oninput={(e) => {
						searchPhoneQuery = sanitizePhoneTyping((e.currentTarget as HTMLInputElement).value);
						createNewConfirmed = false;
					}}
					onblur={() => (searchPhoneTouched = true)}
					disabled={fieldsLocked || hasJoinSelection}
					aria-invalid={!!searchPhoneError}
					aria-describedby={searchPhoneError ? 'family-search-phone-error' : undefined}
					class="h-9 w-full pr-7 text-sm"
				/>
				{#if searchPhoneQuery && !hasJoinSelection}
					<button
						type="button"
						class="absolute top-2.5 right-2.5 text-xs text-muted-foreground hover:text-foreground"
						onclick={() => {
							searchPhoneQuery = '';
							searchPhoneTouched = false;
							clearPhoneSearchFeedback();
						}}
						title={t.familySearchClear}
						aria-label={t.familySearchClear}
					>
						✕
					</button>
				{/if}
			</div>
			{#if searchPhoneError}
				<p id="family-search-phone-error" class="text-2xs text-destructive">
					{searchPhoneError}
				</p>
			{/if}
			{#if channel === 'public'}
				<p class="text-2xs text-muted-foreground">{t.familySearchHint}</p>
			{/if}
			{#if searchFeedback === 'found'}
				<p
					class="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900"
					role="status"
				>
					<CheckCircle2 class="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
					{t.familySearchFound}
				</p>
			{:else if searchFeedback === 'not-found'}
				<p
					class="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"
					role="status"
				>
					<CircleAlert class="size-4 shrink-0 text-amber-600" aria-hidden="true" />
					{t.familySearchNotFound}
				</p>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet addressFields()}
	<div
		class={{
			'space-y-2 rounded-xl transition-colors': true,
			'bg-primary/5 p-3 ring-2 ring-primary/40': hasJoinSelection
		}}
	>
		{#if hasJoinSelection}
			<p
				class="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary"
				role="status"
			>
				<CheckCircle2 class="size-3.5" aria-hidden="true" />
				{t.joinAddressLocked}
			</p>
		{/if}
		<HouseholdAddressFields
			bind:housing_type={household.housing_type}
			bind:residence_landmark={
				() => household.residence_landmark ?? '',
				(v) => {
					household.residence_landmark = v || null;
				}
			}
			bind:address_no={
				() => household.address_no ?? '',
				(v) => {
					household.address_no = v;
				}
			}
			bind:village_no={
				() => household.village_no ?? '',
				(v) => {
					household.village_no = v;
				}
			}
			bind:subdistrict={
				() => household.subdistrict ?? '',
				(v) => {
					household.subdistrict = v;
				}
			}
			bind:district={
				() => household.district ?? '',
				(v) => {
					household.district = v;
				}
			}
			bind:province={
				() => household.province ?? '',
				(v) => {
					household.province = v;
				}
			}
			bind:postal_code={
				() => household.postal_code ?? '',
				(v) => {
					household.postal_code = v;
				}
			}
			bind:dorm_name={household.dorm_name}
			bind:dorm_building={household.dorm_building}
			bind:dorm_floor={household.dorm_floor}
			bind:dorm_room={household.dorm_room}
			dormFields={true}
			errors={visibleErrors.household}
			loadMasterHousingTypes={channel !== 'public'}
			required={true}
			disabled={fieldsLocked || hasJoinSelection}
		/>
	</div>
{/snippet}

{#snippet familyMatches()}
	{#if enableResidenceJoin}
		{#if hasJoinSelection}
			<div
				class="mt-3 space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3"
				role="status"
				aria-live="polite"
			>
				<p class="text-sm font-semibold text-foreground">{t.joinWillJoinTitle}</p>
				{#if joinSelectedSummary}
					<p class="text-xs text-muted-foreground">{joinSelectedSummary}</p>
				{/if}
				{#if joinedFamilyMembers.length > 0}
					<p class="text-xs text-muted-foreground">
						{t.joinExistingSeeBelow(joinedFamilyMembers.length)}
					</p>
				{:else if channel === 'public' && selectedMatchChip?.member_count}
					<p class="text-xs text-muted-foreground">
						{t.joinExistingCount(selectedMatchChip.member_count)}
					</p>
					{#if selectedMatchChip.members_masked?.length}
						<!-- Masked names only (first name + hidden surname) — enough to recognise the family -->
						<ol class="grid gap-1 text-xs text-foreground sm:grid-cols-2">
							{#each selectedMatchChip.members_masked as name, i (`${i}:${name}`)}
								<li class="rounded-md bg-background/80 px-2 py-1">{i + 1}. {name}</li>
							{/each}
						</ol>
					{/if}
				{/if}
				<p class="text-xs text-muted-foreground">
					{t.joinFillNewOnly}
				</p>
				{#if selectedMatchChip?.shelter_code && selectedMatchChip.shelter_code !== shelterCode}
					<div
						class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-background/80 p-2 text-2xs"
					>
						<span class="text-muted-foreground">
							{t.joinAtShelterPrefix}

							<strong class="text-foreground"
								>{selectedMatchChip.shelter_name || selectedMatchChip.shelter_code}</strong
							>
							{t.joinAtShelterSuffix}
						</span>
						{#if onselectshelter}
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-6 border-primary/30 px-2 text-2xs text-primary hover:bg-primary/10"
								onclick={() =>
									onselectshelter?.(
										selectedMatchChip!.shelter_code!,
										selectedMatchChip!.shelter_name ?? undefined
									)}
							>
								{t.joinViewShelter}
							</Button>
						{/if}
					</div>
				{/if}
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={fieldsLocked}
					onclick={continueCreateDespiteSuggest}
				>
					{t.joinCreateInstead}
				</Button>
			</div>
		{:else if phoneSearchPending}
			<div
				class="mt-3 flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
				role="status"
				aria-live="polite"
			>
				<Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
				{t.joinSearchingPhone}
			</div>
		{:else if createNewConfirmed && (phoneHouseholdSuggestions.length > 0 || residenceSuggestions.length > 0 || publicMatchChips.length > 0)}
			<div
				class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
				role="status"
			>
				<span>{t.joinWillCreateNew}</span>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					class="h-7 text-xs"
					disabled={fieldsLocked}
					onclick={() => (createNewConfirmed = false)}
				>
					{t.joinShowMatchesAgain}
				</Button>
			</div>
		{:else if channel === 'onsite' && phoneHouseholdSuggestions.length > 0}
			{@render familyMatchList(
				t.joinPublicMatchTitle,
				phoneHouseholdSuggestions.map((suggestion) =>
					onsiteFamilyCard(suggestion, () => confirmOnsitePhoneJoin(suggestion))
				)
			)}
		{:else if residenceSuggestPending}
			<div
				class="mt-3 flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
				role="status"
				aria-live="polite"
			>
				<Loader2 class="size-3.5 animate-spin" aria-hidden="true" />
				{t.joinSearchingAddress}
			</div>
		{:else if channel === 'onsite' && residenceSuggestions.length > 0}
			{@render familyMatchList(
				t.joinNearbyTitle,
				residenceSuggestions.map((suggestion) =>
					onsiteFamilyCard(suggestion, () => confirmOnsiteJoin(suggestion))
				)
			)}
		{:else if channel === 'public' && publicMatchChips.length > 0}
			{@render familyMatchList(t.joinPublicMatchTitle, publicMatchChips.map(publicFamilyCard))}
		{:else if phoneSearchCheckedEmpty}
			<p class="mt-3 text-xs text-muted-foreground">
				{t.joinPhoneNotFound}
			</p>
		{:else if residenceSuggestFailed}
			<p class="mt-3 text-xs text-amber-800 dark:text-amber-200" role="status">
				{t.residenceMatchFailed}
			</p>
		{:else if residenceSuggestCheckedEmpty}
			<p class="mt-3 text-xs text-muted-foreground">
				{searchPhoneQuery.trim() ? t.joinPhoneNoMatch : t.joinAddressNoMatch}
			</p>
		{/if}

		{#if allowHouseholdJoin && !hasJoinSelection}
			<div
				class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-amber-50/60 p-3"
			>
				<div class="min-w-0 text-xs">
					<p class="font-semibold text-foreground">
						{householdDecision === 'create' ? t.joinDecisionCreate : t.joinDecisionRequired}
					</p>
					<p class="text-muted-foreground">
						{t.joinDecisionHint}
					</p>
				</div>
				{#if householdDecision === 'create'}
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={fieldsLocked}
						onclick={chooseHouseholdJoin}
					>
						{t.joinBackToExisting}
					</Button>
				{:else}
					<Button
						type="button"
						size="sm"
						disabled={fieldsLocked}
						onclick={continueCreateDespiteSuggest}
					>
						{t.joinConfirmCreate}
					</Button>
				{/if}
			</div>
		{/if}
	{/if}
{/snippet}

<form
	class="space-y-6"
	class:pointer-events-none={readOnly}
	class:opacity-70={readOnly}
	inert={readOnly || undefined}
	style={formStickyStyle}
	bind:this={formRootEl}
	onsubmit={handleSubmit}
	oninput={markDirty}
	{@attach wizard ? undefined : createScrollSpy()}
	{@attach wizard ? undefined : createRegistrationItemSpy()}
>
	{#if wizard}
		<div bind:this={wizardTopEl} class="scroll-mt-[calc(var(--registration-sticky-top,0px)+1rem)]">
			{@render wizardHeader?.({ reading: scannerReading })}
			<RegistrationWizardShell
				steps={wizardRailSteps}
				current={wizardProgress.current}
				total={wizardProgress.total}
				railHint={channel === 'onsite' ? tw.railJumpHint : undefined}
				focusTitle={wizardFocusTitle}
				summaryItems={wizardSummaryItems}
				summaryNote={channel === 'public' ? tw.summaryNote : undefined}
				onjump={wizardJump}
			>
				{#if wizardAlert}
					<Alert.Root
						variant="destructive"
						class="mb-5 border-red-200 bg-red-50 text-red-900"
						role="alert"
						data-testid="wizard-step-alert"
					>
						<CircleAlert class="size-4" />
						<Alert.Title class="font-semibold">{wizardAlert}</Alert.Title>
					</Alert.Root>
				{/if}

				{#if wizardState.step === 'shelter'}
					{@render shelterStep?.()}
				{:else if wizardState.step === 'contact'}
					<div class="space-y-5">
						<div>
							<h2 class="text-xl font-bold text-slate-900 sm:text-2xl">
								{hasJoinSelection ? tw.contactJoinTitle : tw.contactTitle}
							</h2>
							<p class="mt-1 text-base text-slate-600">
								{hasJoinSelection
									? tw.contactJoinDesc
									: channel === 'public'
										? tw.contactDescPublic
										: tw.contactDescOnsite}
							</p>
						</div>
						{#if channel === 'onsite'}
							<div class="grid gap-3 sm:grid-cols-2">
								<div
									class="flex min-h-18 items-center gap-3 rounded-xl border p-4 {scannerReading ||
									headCardBanner
										? 'border-domain-registration-strong bg-domain-registration-subtle'
										: 'border-slate-200/80 bg-white'}"
									data-testid="entry-card-reader"
								>
									<span
										class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-domain-registration-subtle text-domain-registration"
										aria-hidden="true"
									>
										<IdCard class="size-5" />
									</span>
									<span class="min-w-0">
										<span class="block text-base font-bold text-slate-900">{tw.entryCardTitle}</span
										>
										<span class="block text-sm text-slate-600">
											{scannerReading ? ts.reading : tw.entryCardHint}
										</span>
									</span>
								</div>
								{#if thaidEnabled && canScanThaidForHead({ channel, mode })}
									<button
										type="button"
										disabled={fieldsLocked}
										onclick={() => (headScanOpen = true)}
										class="flex min-h-18 items-center gap-3 rounded-xl border border-slate-200/80 bg-white p-4 text-left transition-colors hover:border-domain-registration-border focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
									>
										<span
											class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-domain-registration-subtle text-domain-registration"
											aria-hidden="true"
										>
											<ScanLine class="size-5" />
										</span>
										<span class="min-w-0">
											<span class="block text-base font-bold text-slate-900"
												>{tw.entryThaidTitle}</span
											>
											<span class="block text-sm text-slate-600">{tw.entryThaidHint}</span>
										</span>
									</button>
									<ThaidMemberScanDialog
										bind:open={headScanOpen}
										memberLabel={t.thaidScanHead}
										onscanned={handleThaiDAutofill}
									/>
								{/if}
							</div>
							{#if headCardBanner}
								<p
									class="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
									role="status"
									data-testid="card-read-banner"
								>
									<CheckCircle2 class="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
									<span>
										<span class="font-semibold">{tw.cardReadOk}</span>
										{#if headCardBanner.checked}
											· {tw.cardReadClear}
										{/if}
									</span>
								</p>
							{/if}
						{:else}
							{@render headThaid()}
						{/if}
						{#if members[0]}
							<UnifiedRegistrationMemberCard
								bind:member={
									() => members[0]!,
									(v) => {
										members[0] = v;
										members = [...members];
									}
								}
								index={0}
								part="identity"
								phoneFirst={channel === 'public'}
								{mode}
								disabled={fieldsLocked}
								photoUpload={memberPhotoUpload}
								shelterCode={shelterCode.trim()}
								{channel}
								excludeIds={members.map((m) => m._id).filter((id): id is string => Boolean(id))}
								fieldErrors={visibleErrors.members[0]}
								{validationSeq}
								isJoiningExistingHousehold={hasJoinSelection}
								primaryContactPhone={members[0]?.phone ?? null}
							/>
						{/if}
						{#if searchFeedback === 'not-found' && !hasJoinSelection}
							<p
								class="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"
								role="status"
							>
								<CircleAlert class="size-4 shrink-0 text-amber-600" aria-hidden="true" />
								{tw.phoneNotFoundNewFamily}
							</p>
						{/if}
						{@render familyMatches()}
					</div>
				{:else if wizardState.step === 'address'}
					<div class="space-y-5">
						<div>
							<h2 class="text-xl font-bold text-slate-900 sm:text-2xl">
								{channel === 'public' ? tw.addressTitlePublic : tw.addressTitleOnsite}
							</h2>
							<p class="mt-1 text-base text-slate-600">{tw.addressDesc}</p>
						</div>
						{@render addressFields()}
						{@render familyMatches()}
						{#if channel === 'onsite' && residenceSuggestions.length > 0 && !hasJoinSelection}
							<p
								class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
							>
								<CircleAlert class="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
								{tw.nearbyFamilyWarning}
							</p>
						{/if}
					</div>
				{:else if wizardState.step === 'members'}
					<UnifiedRegistrationMembersSection
						bind:members
						variant="wizard"
						layout={splitEditors ? 'split' : 'swap'}
						editingIndex={splitEditors ? activeMemberIndex : editingMemberIndex}
						flagged={flaggedMembers}
						incomplete={incompleteMembers}
						onbeginedit={splitEditors ? selectMember : beginMemberEdit}
						onremove={splitEditors ? removeSplitMember : removeWizardMember}
						memberFieldErrors={visibleErrors.members}
						membersError={visibleErrors.membersLimit}
						{validationSeq}
						{firstErrorMember}
						pending={fieldsLocked}
						{mode}
						{channel}
						{memberPhotoUpload}
						{shelterCode}
						{membersSectionDesc}
						isJoiningExistingHousehold={hasJoinSelection}
						existingMembers={joinedFamilyMembers}
						existingMemberCount={summaryExistingMemberCount}
						primaryContactPhone={members[0]?.phone ?? null}
						{thaidEnabled}
						onDirty={markDirty}
					/>
				{:else if wizardState.step === 'pets'}
					<UnifiedRegistrationPetsSection
						bind:petItems
						bind:petsAnswer
						variant="wizard"
						layout={splitEditors ? 'split' : 'swap'}
						editingPetId={splitEditors ? activeSelectedPetId : activePetEditId}
						{flaggedPets}
						onbeginedit={splitEditors ? selectPet : beginPetEdit}
						pending={fieldsLocked}
						{showPetPhotoUpload}
						{channel}
						{enableUnassignedPhoto}
						{shelterCode}
						existingPets={readOnlyPets}
						petErrors={visibleErrors.pets}
						{validationSeq}
						onsync={onPetsSynced}
					/>
				{:else if wizardState.step === 'vehicles'}
					<UnifiedRegistrationVehiclesSection
						bind:vehicles={
							() => household.vehicles ?? [],
							(v) => {
								household.vehicles = v;
							}
						}
						bind:assetDescription
						bind:answer={vehiclesAnswer}
						variant="wizard"
						pending={fieldsLocked}
						onDirty={markDirty}
					/>
				{:else}
					<div class="space-y-5">
						<div>
							<h2 class="text-xl font-bold text-slate-900 sm:text-2xl">{tw.reviewTitle}</h2>
							<p class="mt-1 text-base text-slate-600">
								{channel === 'public' ? tw.reviewDesc : tw.reviewDescOnsite}
							</p>
						</div>
						{@render reviewTop?.()}
						<ul
							class="divide-y divide-slate-200/80 rounded-xl border border-slate-200/80 bg-white"
							data-testid="wizard-review-list"
						>
							{#each reviewItems as item (item.id)}
								<li class="flex items-start justify-between gap-3 px-4 py-3">
									<div class="min-w-0">
										<p class="text-xs text-slate-500">{item.label}</p>
										<p class="text-base font-semibold break-words text-slate-900">
											{item.value ?? tw.notFilled}
										</p>
									</div>
									<Button
										type="button"
										variant="link"
										class="min-h-11 shrink-0 px-2 text-domain-registration-text"
										disabled={fieldsLocked}
										onclick={() => wizardEditFromReview(item.id)}
									>
										{tw.edit}
										<span class="sr-only">{item.label}</span>
									</Button>
								</li>
							{/each}
						</ul>
						{#if channel === 'public' && enableUnassignedPhoto}
							<p
								class="flex items-start gap-2 rounded-xl border border-domain-registration-border bg-domain-registration-subtle p-3 text-sm text-domain-registration-text"
							>
								<CircleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
								{tw.queueNoPolicy}
							</p>
						{/if}
						{#if consentActive && consentBlock}
							<ConsentBlock
								block={consentBlock}
								hasMedicalInput={consentHasMedicalInput}
								disabled={fieldsLocked}
								{acknowledgement}
								needId={consentNeedId}
							/>
						{/if}
						{#if extras}
							{@render extras({ household: visibleHousehold })}
						{/if}
					</div>
				{/if}

				{#snippet footer()}
					{#if editingMemberIndex !== null}
						<span></span>
						<div class="ml-auto flex gap-2">
							<Button
								type="button"
								variant="outline"
								class="min-h-11"
								disabled={fieldsLocked}
								onclick={cancelMemberEdit}
							>
								{tw.cancel}
							</Button>
							<Button
								type="button"
								class="min-h-11 min-w-32"
								disabled={fieldsLocked}
								onclick={saveMemberEdit}
							>
								{tw.saveMember}
							</Button>
						</div>
					{:else if activePetEditId !== null}
						<span></span>
						<div class="ml-auto flex gap-2">
							<Button
								type="button"
								variant="outline"
								class="min-h-11"
								disabled={fieldsLocked}
								onclick={cancelPetEdit}
							>
								{tw.cancel}
							</Button>
							<Button
								type="button"
								class="min-h-11 min-w-32"
								disabled={fieldsLocked}
								onclick={savePetEdit}
							>
								{tw.savePet}
							</Button>
						</div>
					{:else}
						<div class="min-w-0 text-sm">
							{#if wizardState.step === 'review' && consentBlocksSubmit}
								<p class="flex items-center gap-1.5 font-semibold text-red-700" role="status">
									<CircleAlert class="size-4 shrink-0" aria-hidden="true" />
									{tw.consentNeedFirst}
								</p>
							{:else if channel === 'onsite'}
								<p class="text-slate-500 tabular-nums">{onsiteFooterSummary}</p>
							{/if}
						</div>
						<div class="ml-auto flex flex-wrap justify-end gap-2">
							{#if wizardProgress.current > 1}
								<Button
									type="button"
									variant="outline"
									class="min-h-11"
									disabled={fieldsLocked}
									onclick={wizardBack}
								>
									{tw.back}
								</Button>
							{/if}
							{#if wizardState.step === 'pets' && petItems.length === 0 && !wizardState.returnToReview}
								<Button
									type="button"
									variant="outline"
									class="min-h-11"
									disabled={fieldsLocked}
									onclick={() => {
										petsAnswer = 'no';
										wizardNext();
									}}
								>
									{tw.skipNoPets}
								</Button>
							{/if}
							{#if wizardState.step === 'review'}
								{#if !readOnly}
									<Button
										type="submit"
										class="min-h-11 min-w-40"
										disabled={pending || effectiveSubmitDisabled}
										aria-describedby={consentBlocksSubmit ? consentNeedId : undefined}
									>
										{#if pending}
											<Loader2 class="size-4 animate-spin" aria-hidden="true" />
											{t.submitting}
										{:else}
											{effectiveSubmitLabel}
										{/if}
									</Button>
								{/if}
							{:else}
								<Button
									type="button"
									class="min-h-11 min-w-32"
									disabled={fieldsLocked}
									onclick={wizardNext}
								>
									{wizardState.returnToReview ? tw.backToReview : tw.next}
								</Button>
							{/if}
						</div>
					{/if}
				{/snippet}
			</RegistrationWizardShell>
		</div>
	{:else}
		{#if visibleErrors.messages.length > 0}
			<Alert.Root variant="destructive" class="border-destructive/40 bg-destructive/5" role="alert">
				<CircleAlert class="size-4" />
				<Alert.Title class="font-semibold">{t.validationSummaryTitle}</Alert.Title>
				<Alert.Description>
					<ul class="mt-2 list-disc space-y-1 pl-5">
						{#each visibleErrors.messages as msg (msg)}
							<li>{msg}</li>
						{/each}
					</ul>
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="mt-3 h-9 border-destructive/40 text-destructive hover:bg-destructive/10"
						onclick={jumpToFirstError}
					>
						{t.jumpToFirstError}
					</Button>
				</Alert.Description>
			</Alert.Root>
		{/if}

		<!-- 2-Column Responsive Layout on Desktop (lg:grid lg:grid-cols-12 lg:gap-8 lg:items-start) -->
		<div class="lg:grid lg:grid-cols-12 lg:items-start lg:gap-8">
			<!-- Left Column: Sticky Summary Card on desktop -->
			<aside
				class="hidden lg:sticky lg:top-[calc(var(--registration-sticky-top,0px)+1rem)] lg:col-span-4 lg:block"
			>
				<UnifiedRegistrationSummaryCard
					shelterName={summaryShelterName}
					{shelterCode}
					{household}
					{members}
					{showVehiclesAssets}
					{activeSection}
					{pending}
					submitDisabled={effectiveSubmitDisabled}
					submitLabel={effectiveSubmitLabel}
					submittingLabel={t.submitting}
					existingHeadName={summaryExistingHeadName}
					existingMemberCount={summaryExistingMemberCount}
					existingPets={readOnlyPets}
					newPets={petItems}
					onNavigate={(id) => scrollToSection(id as FormSectionId)}
				/>
			</aside>

			<!-- Right Column: Form Area (Full width on mobile, 8-col on lg+) -->
			<div class="space-y-6 lg:col-span-8">
				<!-- Member/pet position, pinned under the public navbar. Zero-height sticky rail: the bar
				spans the form column (full-bleed on mobile) and never shifts the layout. -->
				{#if activeRegistrationItem && !readOnly}
					<div
						class="sticky top-(--public-navbar-offset,0px) z-40 mb-0! h-0 transition-[top] duration-200 ease-out motion-reduce:transition-none"
					>
						<div
							class="absolute inset-x-0 top-0 flex h-10 items-center justify-between gap-3 border-b border-domain-registration-border bg-domain-registration-subtle px-4 text-sm text-domain-registration-text shadow-xs max-sm:-mx-4 sm:rounded-b-lg sm:border-x"
							aria-live="off"
						>
							<span class="inline-flex min-w-0 items-center gap-2 font-semibold">
								{#if activeRegistrationItem.kind === 'member'}
									<Users class="size-4 shrink-0" aria-hidden="true" />
									<span class="truncate">{t.sectionMembers}</span>
								{:else}
									<PawPrint class="size-4 shrink-0" aria-hidden="true" />
									<span class="truncate">{t.sectionPets}</span>
								{/if}
							</span>
							<span
								class="shrink-0 rounded-md border border-domain-registration-border bg-white px-2 py-0.5 font-bold tabular-nums"
							>
								{activeRegistrationItem.index} / {activeRegistrationItem.total}
							</span>
						</div>
					</div>
				{/if}
				<!-- Top Progress Stepper (Mobile & Desktop) -->
				{#if channel !== 'public'}
					<UnifiedRegistrationStepper
						sections={formSectionNav}
						{activeSection}
						onNavigate={(id) => scrollToSection(id as FormSectionId)}
					/>
				{/if}

				<!-- ── Section 1: Address ─────────────────────────────────── -->
				<UnifiedRegistrationSection
					id="unified-address"
					title={t.sectionAddress}
					description={t.sectionAddressDesc}
					icon={Home}
					tone="blue"
					mobileSurface="dark"
				>
					{@render headThaid()}
					{@render familyPhoneSearch()}
					{@render addressFields()}
					{@render familyMatches()}
				</UnifiedRegistrationSection>

				<!-- ── Section 2: Members ─────────────────────────────────── -->
				<UnifiedRegistrationMembersSection
					bind:members
					memberFieldErrors={visibleErrors.members}
					membersError={visibleErrors.membersLimit}
					{validationSeq}
					{firstErrorMember}
					pending={fieldsLocked}
					{mode}
					{channel}
					{memberPhotoUpload}
					{shelterCode}
					{membersSectionDesc}
					isJoiningExistingHousehold={hasJoinSelection}
					existingMembers={joinedFamilyMembers}
					existingMemberCount={summaryExistingMemberCount}
					primaryContactPhone={members[0]?.phone ?? null}
					{thaidEnabled}
					onDirty={markDirty}
				/>

				<!-- ── Section 3: Pets ────────────────────────────────────────── -->
				<UnifiedRegistrationPetsSection
					bind:petItems
					pending={fieldsLocked}
					{showPetPhotoUpload}
					{channel}
					{enableUnassignedPhoto}
					{shelterCode}
					existingPets={readOnlyPets}
					petErrors={visibleErrors.pets}
					{validationSeq}
					onsync={onPetsSynced}
				/>

				<!-- ── Section 4: Vehicles + assets (optional; onsite default) ──────── -->
				{#if showVehiclesAssets}
					<UnifiedRegistrationVehiclesSection
						bind:vehicles={
							() => household.vehicles ?? [],
							(v) => {
								household.vehicles = v;
							}
						}
						bind:assetDescription
						pending={fieldsLocked}
						onDirty={markDirty}
					/>
				{/if}

				{#if extras}
					<div class="pt-2">
						{@render extras({ household: visibleHousehold })}
					</div>
				{/if}

				{#if consentActive && consentBlock}
					<ConsentBlock
						block={consentBlock}
						hasMedicalInput={consentHasMedicalInput}
						disabled={fieldsLocked}
						{acknowledgement}
						needId={consentNeedId}
					/>
				{/if}

				<div class="unified-reg-bottom-chrome {isVirtualKeyboardOpen ? 'max-sm:hidden' : ''}">
					<div class="space-y-2">
						<button
							type="button"
							class="touch-target inline-flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 text-left text-xs font-semibold text-foreground shadow-2xs transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none lg:hidden"
							aria-haspopup="dialog"
							aria-expanded={mobileSummaryOpen}
							onclick={() => (mobileSummaryOpen = true)}
						>
							<span class="inline-flex min-w-0 items-center gap-1.5">
								<Users class="size-3.5 shrink-0 text-primary" aria-hidden="true" />
								<span class="truncate tabular-nums">{mobileSummaryChipLabel}</span>
							</span>
							<ChevronUp class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
						</button>
						<div class="flex items-center gap-2">
							<div class="lg:hidden">
								<UnifiedRegistrationStickyNav
									compact={true}
									sections={formSectionNav}
									{activeSection}
									ariaLabel={t.sectionNavAria}
									onNavigate={(id) => scrollToSection(id as FormSectionId)}
								/>
							</div>
							{#if !readOnly}
								<div class="min-w-0 flex-1">
									<UnifiedRegistrationSubmitBar
										{pending}
										submitDisabled={effectiveSubmitDisabled}
										describedBy={consentBlocksSubmit ? consentNeedId : undefined}
										label={effectiveSubmitLabel}
										submittingLabel={t.submitting}
										align={submitAlign}
										sticky={false}
									/>
								</div>
							{/if}
						</div>
					</div>
				</div>

				<Sheet.Root bind:open={mobileSummaryOpen}>
					<Sheet.Content
						side="bottom"
						class="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)] lg:hidden"
					>
						<Sheet.Header class="sr-only">
							<Sheet.Title>{t.summaryTitle}</Sheet.Title>
							<Sheet.Description>{mobileSummaryChipLabel}</Sheet.Description>
						</Sheet.Header>
						<div class="min-h-0 flex-1 overflow-y-auto p-3">
							<UnifiedRegistrationSummaryCard
								shelterName={summaryShelterName}
								{shelterCode}
								{household}
								{members}
								{showVehiclesAssets}
								{activeSection}
								{pending}
								submitDisabled={effectiveSubmitDisabled}
								submitLabel={effectiveSubmitLabel}
								submittingLabel={t.submitting}
								showSubmit={false}
								existingHeadName={summaryExistingHeadName}
								existingMemberCount={summaryExistingMemberCount}
								existingPets={readOnlyPets}
								newPets={petItems}
								onNavigate={(id) => {
									mobileSummaryOpen = false;
									scrollToSection(id as FormSectionId);
								}}
							/>
						</div>
					</Sheet.Content>
				</Sheet.Root>
			</div>
		</div>
	{/if}
</form>

<AlertDialog.Root bind:open={confirmCreateNewOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{t.createNewDialogTitle}</AlertDialog.Title>
			<AlertDialog.Description>
				{t.createNewDialogDesc}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{t.createNewDialogCancel}</AlertDialog.Cancel>
			<AlertDialog.Action onclick={confirmCreateNew}>{t.createNewDialogConfirm}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
	open={scannerReading}
	onOpenChange={(open) => {
		if (!open) stopScannerReading();
	}}
>
	<AlertDialog.Content class="sm:max-w-sm" data-testid="scanner-reading-dialog">
		<div class="flex flex-col items-center gap-4 py-4 text-center" role="status">
			<Loader2 class="size-10 animate-spin text-primary" aria-hidden="true" />
			<AlertDialog.Title>{ts.reading}</AlertDialog.Title>
			<AlertDialog.Description>{ts.readingHint}</AlertDialog.Description>
		</div>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
	open={pendingScannerDuplicate !== null}
	onOpenChange={(open) => {
		if (!open) pendingScannerDuplicate = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{ts.duplicateTitle}</AlertDialog.Title>
			<AlertDialog.Description>
				{ts.duplicateDescription(pendingScannerDuplicate?.duplicate.name ?? '')}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer class="sm:flex-wrap">
			<AlertDialog.Action onclick={goToScannedCardDuplicate}>{ts.goToPerson}</AlertDialog.Action>
			<AlertDialog.Action onclick={continueWithScannedCard}
				>{ts.continueRegistering}</AlertDialog.Action
			>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root
	open={pendingScannerCard !== null}
	onOpenChange={(open) => {
		if (!open) pendingScannerCard = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{ts.dialogTitle}</AlertDialog.Title>
			<AlertDialog.Description>
				{ts.dialogDescription(
					pendingScannerCard
						? `${pendingScannerCard.first_name_th} ${pendingScannerCard.last_name_th}`.trim()
						: ''
				)}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer class="sm:flex-wrap">
			{#each members as member, index (memberFormKey(member))}
				<AlertDialog.Action onclick={() => overwriteMemberWithPendingCard(index)}>
					{ts.overwriteMember(index + 1)}
				</AlertDialog.Action>
			{/each}
			<AlertDialog.Action onclick={addPendingCardAsNewMember}
				>{ts.addAsNewMember}</AlertDialog.Action
			>
			<AlertDialog.Cancel>{ts.cancel}</AlertDialog.Cancel>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
