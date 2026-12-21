<script lang="ts">
	import type { Snippet } from 'svelte';
	import Camera from '@lucide/svelte/icons/camera';
	import Check from '@lucide/svelte/icons/check';
	import Plus from '@lucide/svelte/icons/plus';
	import ScanLine from '@lucide/svelte/icons/scan-line';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import IdCard from '@lucide/svelte/icons/id-card';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import PhoneCall from '@lucide/svelte/icons/phone-call';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import HeartPulse from '@lucide/svelte/icons/heart-pulse';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ContactRound from '@lucide/svelte/icons/contact-round';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { toast } from 'svelte-sonner';
	import * as Accordion from '$lib/components/ui/accordion/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { useSaveImage } from '$lib/features/images';
	import { authStore } from '$lib/stores/auth.svelte';
	import { getShelterCode } from '$lib/db/shelter';
	import * as Select from '$lib/components/ui/select/index.js';
	import { useShelter, type ZoneType } from '$lib/features/shelters';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import {
		uploadShelterBookingPhoto,
		uploadUnassignedPhoto
	} from '$lib/features/public-register/data/public-register.api';
	import { compressImage } from '$lib/utils/image-compress';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { cn } from '$lib/utils/shadcn.js';
	import { PUBLIC_BOOKING_FORM_I18N, REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import {
		PersonalInfoFields,
		EmergencyContactFields,
		SpecialNeedsFields,
		VulnerableGroupsFields
	} from '../forms/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import UserSearch from '@lucide/svelte/icons/user-search';
	import {
		applyAnonymousIdToMember,
		evacueeToUnifiedMember,
		type MemberPhotoUploadMode,
		type UnifiedMemberWithMeta,
		type UnifiedRegistrationChannel
	} from '../../domain/unified-registration';
	import { formatPersonName, type Evacuee } from '../../domain/people';
	import {
		isValidThaiIdCandidate,
		performFederatedDuplicateLookup,
		checkPublicDuplicate,
		type InstantDuplicateMatch
	} from '../../domain/instant-duplicate';
	import { STATION1_REGISTRATION_I18N } from '../_constants/station1-registration.i18n';
	import { ZONE_SELECTION_FIELDS_I18N } from '../_constants/zone-selection-fields.i18n';
	import PullPreRegisteredDialog from './pull-pre-registered-dialog.svelte';
	import InstantDuplicateDialog from './instant-duplicate-dialog.svelte';
	import {
		forgetPhotoPreview,
		rememberPhotoPreview,
		resolvePhotoPreviewUrl
	} from './registration-photo-preview';

	let {
		member = $bindable<UnifiedMemberWithMeta>(),
		index,
		canRemove = false,
		disabled = false,
		photoUpload = 'none',
		shelterCode = '',
		channel = 'onsite',
		mode = 'create',
		excludeIds = [],
		fieldErrors,
		isJoiningExistingHousehold = false,
		numberOffset = 0,
		sequenceTotal,
		primaryContactPhone = null,
		validationSeq = 0,
		part = 'all',
		layout = 'accordion',
		openParts = $bindable<string[]>([]),
		phoneAfterName = false,
		positionLabel = '',
		onRemove,
		onReportingInChange,
		onScanThaiD
	}: {
		member: UnifiedMemberWithMeta;
		index: number;
		canRemove?: boolean;
		disabled?: boolean;
		photoUpload?: MemberPhotoUploadMode;
		shelterCode?: string;
		channel?: UnifiedRegistrationChannel;
		mode?: 'create' | 'report-in';
		excludeIds?: string[];
		fieldErrors?: Record<string, string | undefined>;
		isJoiningExistingHousehold?: boolean;
		/** Members already in the joined family — new cards are numbered after them. */
		numberOffset?: number;
		/** Public registration total, including known members in the joined family. */
		sequenceTotal?: number;
		primaryContactPhone?: string | null;
		/** Bumped by the form on every failed submit — re-opens a collapsed section holding an error. */
		validationSeq?: number;
		part?: 'all' | 'identity';
		layout?: 'accordion' | 'chips' | 'details';
		openParts?: string[];
		phoneAfterName?: boolean;
		positionLabel?: string;
		onRemove?: () => void;
		onReportingInChange?: (reportingIn: boolean) => void;
		onScanThaiD?: () => void;
	} = $props();

	const t = $derived(getTranslation(PUBLIC_BOOKING_FORM_I18N, langState.current));
	const tm = $derived(getTranslation(STATION1_REGISTRATION_I18N, langState.current).memberCard);
	const zoneTypeLabels = $derived(
		getTranslation(ZONE_SELECTION_FIELDS_I18N, langState.current).zoneTypes
	);
	// Joining keeps the family's existing head; a new card is never the primary contact.
	const isPrimary = $derived(index === 0 && !isJoiningExistingHousehold);
	const sequenceNumber = $derived(numberOffset + index + 1);
	/** Public: fold the family position into the title ("สมาชิกคนที่ 2/5") instead of a second badge. */
	const sequenceSuffix = $derived(
		channel === 'public' && sequenceTotal && sequenceTotal > 1 ? `/${sequenceTotal}` : ''
	);
	const title = $derived(
		isPrimary
			? sequenceSuffix
				? `${t.memberNum} ${sequenceNumber}${sequenceSuffix} (${t.primaryContact})`
				: t.primaryContactCardTitle
			: `${t.memberNum} ${sequenceNumber}${sequenceSuffix}`
	);
	const photoInputId = $derived(`unified-member-photo-${index}`);
	const showPhotoUpload = $derived(photoUpload !== 'none');
	/**
	 * CR-159: Station 1 may note a zone this person would like — a suggestion for Station 3,
	 * never a zone assignment. Onsite only; the public form never asks.
	 */
	const showPreferredZone = $derived(channel === 'onsite');
	const NO_PREFERRED_ZONE = '__none__';
	const shelterForZones = (() => {
		try {
			return useShelter(() =>
				channel === 'onsite' ? (shelterStore.selectedShelterCode ?? getShelterCode() ?? '') : ''
			);
		} catch {
			return null;
		}
	})();
	const openZones = $derived(
		(shelterForZones?.data?.zones ?? []).filter((z) => z.status !== 'closed')
	);
	function zoneOptionLabel(zone: { code: string; name?: string; type?: string }): string {
		const type = zoneTypeLabels[(zone.type || 'general') as ZoneType] ?? '';
		return `${zone.name?.trim() || zone.code}${type ? ` · ${type}` : ''}`;
	}

	const hideNoPhone = $derived(channel === 'public' && index === 0 && !isJoiningExistingHousehold);

	const isReportIn = $derived(mode === 'report-in');
	const isAlreadyReported = $derived(
		isReportIn && !!member.stay_status && member.stay_status !== 'pre_registered'
	);
	const isNewReportInMember = $derived(isReportIn && !member._id);
	const isToggleableReportIn = $derived(
		isReportIn && !!member._id && (!member.stay_status || member.stay_status === 'pre_registered')
	);
	const isReportingInSelected = $derived(member.reporting_in ?? true);
	/** Lock fields when parent says so, or when this member already reported in. */
	const fieldsDisabled = $derived(disabled || isAlreadyReported);
	const cardClass = $derived(
		layout === 'details'
			? 'space-y-5'
			: layout === 'chips' && !isToggleableReportIn && !isAlreadyReported && !isNewReportInMember
				? // Below `lg` the editor is a page of its own, so a card border would only nest a box
					'space-y-5 lg:rounded-xl lg:border lg:border-border/60 lg:bg-card lg:p-5 lg:shadow-xs'
				: cn(
						'rounded-xl p-4 shadow-xs sm:p-5 space-y-5',
						isAlreadyReported && 'pointer-events-none',
						isToggleableReportIn
							? isReportingInSelected
								? 'border-2 border-primary/50 bg-sky-100/5 ring-1 ring-primary/30'
								: 'border-2 border-dashed border-border bg-white text-muted-foreground opacity-70'
							: isAlreadyReported
								? 'border border-border bg-muted/40 text-muted-foreground'
								: isNewReportInMember
									? 'border border-emerald-300 bg-emerald-50/50'
									: cn(
											'border border-border/60 bg-card',
											// Public mobile: alternate surfaces so each person reads as a separate block.
											channel === 'public' && sequenceNumber % 2 === 0 && 'max-sm:bg-slate-100'
										)
					)
	);

	function safeQuery<T>(fn: () => T, fallback: T): T {
		try {
			return fn();
		} catch {
			return fallback;
		}
	}

	const saveImage = safeQuery(() => useSaveImage(), {
		mutateAsync: async () => {
			throw new Error('image upload unavailable');
		}
	} as unknown as ReturnType<typeof useSaveImage>);

	if (!member.person_id) {
		member.person_id = { cardType: 'national_id', number: '' };
	}
	if (!member.emergency_contact) {
		member.emergency_contact = { name: '', phone: '', relation: '' };
	}
	if (!member.vulnerable_groups) member.vulnerable_groups = [];
	if (!member.special_needs) member.special_needs = [];
	if (member.first_name == null) member.first_name = '';
	if (member.last_name == null) member.last_name = '';
	if (member.nickname == null) member.nickname = '';
	if (member.country == null) member.country = 'THAILAND';
	if (member.religion == null) member.religion = 'unknown';
	// ไม่ระบุ = null (default, valid on every channel). Legacy 'other' is preserved as-is — the radio
	// shows it as ไม่ระบุ and only the user's own pick changes it (decision sync 2026-10-09).
	if (member.gender === undefined) member.gender = null;

	let noPhone = $state(member.phone == null);
	let birthYear = $state<string | number | undefined>(
		typeof member.birth_year === 'number' || typeof member.birth_year === 'string'
			? member.birth_year
			: ''
	);
	let age = $state<string | number | undefined>(
		typeof member.age === 'number' || typeof member.age === 'string' ? member.age : ''
	);
	let emergency = $state({
		name: member.emergency_contact?.name ?? '',
		phone: member.emergency_contact?.phone ?? '',
		relation: member.emergency_contact?.relation ?? ''
	});
	/** Open accordion sections; the emergency one opens by itself when it holds an error. */
	let openSections = $state<string[]>([]);
	const emergencyErrors = $derived({
		name: fieldErrors?.['emergency_contact.name'],
		phone: fieldErrors?.['emergency_contact.phone'],
		relation: fieldErrors?.['emergency_contact.relation']
	});
	const hasEmergencyError = $derived(
		Boolean(emergencyErrors.name || emergencyErrors.phone || emergencyErrors.relation)
	);
	/** Index 0 keeps the plain `emergency-*` ids; later members get their own so ids stay unique. */
	const emergencyIdPrefix = $derived(index === 0 ? 'emergency' : `member-${index}-emergency`);
	$effect(() => {
		void validationSeq;
		if (hasEmergencyError && !untrack(() => openSections).includes('emergency')) {
			openSections = [...untrack(() => openSections), 'emergency'];
		}
	});
	const tw = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const identityDetailsHaveError = $derived(
		['person_id', 'cardNumber', 'number', 'birth_year', 'age', 'religion', 'religion_other'].some(
			(key) => Boolean(fieldErrors?.[key])
		)
	);
	const memberPartChips = $derived(
		[
			{ id: 'special-needs', label: t.specialNeedsSection, show: true },
			{ id: 'emergency', label: t.emergencySection, show: true },
			{ id: 'preferred-zone', label: tm.preferredZoneTitle, show: showPreferredZone },
			{ id: 'identity', label: tw.memberIdentityChip, show: true }
		].filter((chip) => chip.show)
	);

	const isAnonymousCard = $derived(member.person_id?.cardType === 'anonymous');
	$effect(() => {
		if (isAnonymousCard && !untrack(() => photoSectionOpen).includes('photo')) {
			photoSectionOpen = [...untrack(() => photoSectionOpen), 'photo'];
		}
	});

	const specialNeedsOpen = $derived(
		openParts.includes('special-needs') || (member.special_needs?.length ?? 0) > 0
	);
	const moreDetailsOpen = $derived(
		openParts.includes('more') || identityDetailsHaveError || hasEmergencyError
	);

	const filledParts = $derived(
		new Set(
			[
				(identityDetailsHaveError ||
					Boolean(member.person_id?.number?.trim()) ||
					resolvedBirthYear !== undefined ||
					resolvedAge !== undefined ||
					(Boolean(member.religion) && member.religion !== 'unknown') ||
					Boolean(member.religion_other?.trim())) &&
					'identity',
				(hasEmergencyError ||
					[emergency.name, emergency.phone, emergency.relation].some((v) => v.trim())) &&
					'emergency',
				(member.special_needs?.length ?? 0) > 0 && 'special-needs',
				Boolean(member.preferred_zone) && 'preferred-zone'
			].filter((id): id is string => typeof id === 'string')
		)
	);
	const keptParts = new SvelteSet<string>();
	$effect(() => {
		for (const id of filledParts) untrack(() => keptParts.add(id));
	});

	function isPartOpen(id: string): boolean {
		return filledParts.has(id) || keptParts.has(id) || openParts.includes(id);
	}

	function togglePart(id: string) {
		if (filledParts.has(id)) return;
		if (isPartOpen(id)) {
			keptParts.delete(id);
			openParts = openParts.filter((part) => part !== id);
		} else {
			openParts = [...openParts, id];
		}
	}

	const hideIdentityDetails = $derived(layout === 'chips' && !isPartOpen('identity'));

	let photoPreviewUrl = $state<string | null>(null);
	let uploadingPhoto = $state(false);
	/** Face photo accordion: collapsed on mobile by default; open from sm+ */
	let photoSectionOpen = $state<string[]>([]);
	let pullDialogOpen = $state(false);
	let wasPulled = $state(false);

	let isCheckingCard = $state(false);
	let duplicateMatches = $state<InstantDuplicateMatch[]>([]);
	let duplicateModalOpen = $state(false);
	let duplicateFieldType = $state<'national_id' | 'phone'>('national_id');
	let duplicateQueryValue = $state('');
	const dismissedThaiIds = new SvelteSet<string>();
	let lastCheckedThaiId = $state<string | null>(null);
	let cardDebounceTimer: ReturnType<typeof setTimeout> | undefined;

	async function runInstantCardDuplicateCheck(rawThaiId: string) {
		if (fieldsDisabled) return;
		const thaiId = rawThaiId.trim().replace(/\D/g, '');
		if (thaiId.length !== 13) return;
		if (isCheckingCard) return;
		if (dismissedThaiIds.has(thaiId) || lastCheckedThaiId === thaiId) return;

		isCheckingCard = true;
		try {
			if (channel === 'onsite') {
				const hits = await performFederatedDuplicateLookup(thaiId);
				lastCheckedThaiId = thaiId;
				const currentId = member.person_id?.number?.trim().replace(/\D/g, '');
				if (currentId === thaiId && hits.length > 0 && !dismissedThaiIds.has(thaiId)) {
					duplicateMatches = hits;
					duplicateFieldType = 'national_id';
					duplicateQueryValue = thaiId;
					duplicateModalOpen = true;
				}
			} else if (channel === 'public') {
				const res = await checkPublicDuplicate({ national_id: thaiId });
				lastCheckedThaiId = thaiId;
				const currentId = member.person_id?.number?.trim().replace(/\D/g, '');
				if (currentId === thaiId && res.duplicate && !dismissedThaiIds.has(thaiId)) {
					duplicateMatches = [];
					duplicateFieldType = 'national_id';
					duplicateQueryValue = thaiId;
					duplicateModalOpen = true;
				}
			}
		} catch {
			// Gracefully handle any error
		} finally {
			isCheckingCard = false;
		}
	}

	$effect(() => {
		if (
			(channel !== 'onsite' && channel !== 'public') ||
			fieldsDisabled ||
			isAlreadyReported ||
			member._id
		)
			return;
		const cardType = member.person_id?.cardType;
		const rawNumber = member.person_id?.number ?? '';

		if (cardDebounceTimer) {
			clearTimeout(cardDebounceTimer);
			cardDebounceTimer = undefined;
		}

		if (!isValidThaiIdCandidate(rawNumber, cardType)) {
			isCheckingCard = false;
			return;
		}

		const cleanId = rawNumber.trim().replace(/\D/g, '');
		if (dismissedThaiIds.has(cleanId) || lastCheckedThaiId === cleanId) {
			return;
		}

		cardDebounceTimer = setTimeout(() => {
			void runInstantCardDuplicateCheck(cleanId);
		}, 400);

		return () => {
			if (cardDebounceTimer) {
				clearTimeout(cardDebounceTimer);
				cardDebounceTimer = undefined;
			}
		};
	});

	function handleCardNumberBlur() {
		if (
			(channel !== 'onsite' && channel !== 'public') ||
			fieldsDisabled ||
			isAlreadyReported ||
			member._id
		)
			return;
		const cardType = member.person_id?.cardType;
		const rawNumber = member.person_id?.number ?? '';
		if (!isValidThaiIdCandidate(rawNumber, cardType)) return;

		const cleanId = rawNumber.trim().replace(/\D/g, '');
		if (dismissedThaiIds.has(cleanId) || lastCheckedThaiId === cleanId) return;

		if (cardDebounceTimer) {
			clearTimeout(cardDebounceTimer);
			cardDebounceTimer = undefined;
		}
		void runInstantCardDuplicateCheck(cleanId);
	}

	function handleDismissDuplicate() {
		duplicateModalOpen = false;
		const currentId = member.person_id?.number?.trim().replace(/\D/g, '');
		if (currentId) dismissedThaiIds.add(currentId);
	}

	onMount(() => {
		if (typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches) {
			photoSectionOpen = ['photo'];
		}
	});

	function handlePopulateFromQueue(ev: Evacuee) {
		const converted = evacueeToUnifiedMember(ev);
		member = {
			...member,
			...converted,
			form_key: member.form_key,
			reporting_in: true
		};
		birthYear = converted.birth_year as string | number | undefined;
		age = converted.age as string | number | undefined;
		noPhone = converted.phone == null;
		emergency.name = converted.emergency_contact?.name ?? '';
		emergency.phone = converted.emergency_contact?.phone ?? '';
		emergency.relation = converted.emergency_contact?.relation ?? '';
		wasPulled = true;
		onReportingInChange?.(true);
		toast.success(tm.pulledToast(converted.first_name));
	}

	function handleUnlinkQueue() {
		member = {
			...member,
			_id: undefined,
			_rev: undefined,
			stay_status: undefined,
			first_name: '',
			last_name: '',
			gender: null,
			birth_year: undefined,
			age: undefined,
			person_id: { cardType: 'national_id', number: '' },
			phone: '',
			nickname: '',
			emergency_contact: { name: '', phone: '', relation: '' },
			vulnerable_groups: [],
			special_needs: [],
			medical_conditions: [],
			medical_allergies: [],
			medical_medications: [],
			medical_note: undefined,
			photo: null,
			reporting_in: true
		};
		birthYear = undefined;
		age = undefined;
		noPhone = false;
		emergency.name = '';
		emergency.phone = '';
		emergency.relation = '';
		wasPulled = false;
		lastCheckedThaiId = null;
		duplicateMatches = [];
		duplicateModalOpen = false;
		onReportingInChange?.(true);
		toast.info(tm.unlinkedToast);
	}

	$effect(() => {
		if (hideNoPhone) {
			noPhone = false;
		}
	});

	$effect(() => {
		if (noPhone) {
			member.phone = null;
		} else if (member.phone == null) {
			member.phone = '';
		}
	});

	const resolvedBirthYear = $derived.by(() => {
		const parsed =
			typeof birthYear === 'string'
				? Number.parseInt(birthYear, 10)
				: typeof birthYear === 'number'
					? birthYear
					: Number.NaN;
		return Number.isFinite(parsed) ? parsed : undefined;
	});

	const resolvedAge = $derived.by(() => {
		const parsed =
			typeof age === 'string'
				? Number.parseInt(age, 10)
				: typeof age === 'number'
					? age
					: Number.NaN;
		return Number.isFinite(parsed) ? parsed : undefined;
	});

	let lastSyncedBirthYear = member.birth_year;
	$effect(() => {
		if (member.birth_year !== lastSyncedBirthYear) {
			lastSyncedBirthYear = member.birth_year;
			birthYear =
				typeof member.birth_year === 'number' || typeof member.birth_year === 'string'
					? member.birth_year
					: '';
		} else {
			member.birth_year = resolvedBirthYear;
			lastSyncedBirthYear = resolvedBirthYear;
		}
	});

	let lastSyncedAge = member.age;
	$effect(() => {
		if (member.age !== lastSyncedAge) {
			lastSyncedAge = member.age;
			age = typeof member.age === 'number' || typeof member.age === 'string' ? member.age : '';
		} else {
			member.age = resolvedAge;
			lastSyncedAge = resolvedAge;
		}
	});

	$effect(() => {
		member.emergency_contact = {
			name: emergency.name,
			phone: emergency.phone,
			relation: emergency.relation
		};
	});

	$effect(() => {
		const photoId = member.photo;
		const mode = photoUpload;
		let cancelled = false;

		if (!photoId || !showPhotoUpload) {
			photoPreviewUrl = null;
			return;
		}

		void resolvePhotoPreviewUrl(photoId, mode).then((url) => {
			if (!cancelled && url) photoPreviewUrl = url;
		});

		return () => {
			cancelled = true;
		};
	});

	onDestroy(() => {
		// Keep session-cached blob URLs for remount restore; only clear local ref.
		photoPreviewUrl = null;
	});

	function applyAnonymous() {
		if (fieldsDisabled) return;
		member = applyAnonymousIdToMember(member);
	}

	async function buildCompressedForm(file: File): Promise<FormData> {
		const compressed = await compressImage(file);
		const contentType = compressed.full.type || 'image/webp';
		const filename = file.name || 'face.webp';
		const form = new FormData();
		form.append('full', compressed.full, filename);
		form.append('thumb', compressed.thumbnail, 'thumb.webp');
		form.append('filename', filename);
		form.append('content_type', contentType);
		form.append('width', String(compressed.width));
		form.append('height', String(compressed.height));
		form.append('original_size', String(compressed.originalSize));
		form.append('compressed_size', String(compressed.compressedSize));
		form.append('thumbnail_size', String(compressed.thumbnailSize));
		return form;
	}

	async function handlePhotoSelect(file: File | null) {
		if (!file || fieldsDisabled || uploadingPhoto || !showPhotoUpload) return;

		uploadingPhoto = true;
		const localPreview = URL.createObjectURL(file);
		photoPreviewUrl = localPreview;

		try {
			let photoId: string;
			if (photoUpload === 'onsite-couch') {
				const ctx = {
					shelterCode: getShelterCode(),
					createdBy: authStore.user?.name ?? 'unknown'
				};
				const res = await saveImage.mutateAsync({ file, ctx });
				photoId = res._id;
			} else if (photoUpload === 'shelter-couch') {
				const code = shelterCode.trim();
				if (!code) throw new Error(t.selectShelterFirst);
				const form = await buildCompressedForm(file);
				const res = await uploadShelterBookingPhoto(code, form);
				photoId = res.photo_id;
			} else {
				const form = await buildCompressedForm(file);
				const res = await uploadUnassignedPhoto(form);
				photoId = res.photo_id;
			}
			if (member.photo && member.photo !== photoId) {
				forgetPhotoPreview(member.photo);
			}
			member.photo = photoId;
			rememberPhotoPreview(photoId, localPreview);
			toast.success(t.facePhotoUploadOk);
		} catch (err) {
			URL.revokeObjectURL(localPreview);
			photoPreviewUrl = null;
			member.photo = null;
			const msg = err instanceof Error ? err.message : t.facePhotoUploadFail;
			toast.error(msg);
		} finally {
			uploadingPhoto = false;
		}
	}

	function clearPhoto() {
		if (fieldsDisabled || uploadingPhoto) return;
		forgetPhotoPreview(member.photo);
		photoPreviewUrl = null;
		member.photo = null;
	}
</script>

{#snippet foldCard(id: string, label: string, hint: string, open: boolean, body: Snippet)}
	<div class="rounded-xl border border-slate-200/80 bg-white">
		<button
			type="button"
			aria-expanded={open}
			aria-controls="member-{id}-{index}"
			disabled={fieldsDisabled}
			onclick={() => togglePart(id)}
			class="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-4 py-2 text-left focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none"
		>
			<span class="min-w-0">
				<span class="block text-base font-semibold text-slate-900">{label}</span>
				<span class="block text-sm text-slate-500">{hint}</span>
			</span>
			<ChevronDown
				class="size-4 shrink-0 text-slate-500 transition-transform {open ? 'rotate-180' : ''}"
				aria-hidden="true"
			/>
		</button>
		{#if open}
			<div id="member-{id}-{index}" class="space-y-4 border-t border-slate-200/80 p-4">
				{@render body()}
			</div>
		{/if}
	</div>
{/snippet}

{#snippet specialNeedsFold()}
	{@render specialNeedsBody()}
{/snippet}

{#snippet moreDetailsFold()}
	<PersonalInfoFields
		bind:person_id={member.person_id}
		bind:birth_year={birthYear}
		bind:age
		bind:religion={member.religion}
		bind:religion_other={member.religion_other}
		disabled={fieldsDisabled}
		idPrefix="member-{index}"
		section="details"
		errors={fieldErrors}
		checkingCardNumber={isCheckingCard}
		onCardNumberBlur={handleCardNumberBlur}
	/>
	<div class="space-y-3">
		<p class="text-sm font-semibold text-slate-700">{t.emergencySection}</p>
		{@render emergencyBody()}
	</div>
{/snippet}

{#snippet photoBody()}
	<div class="flex items-center gap-3 pb-3">
		<div
			class="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-background shadow-2xs"
		>
			{#if uploadingPhoto}
				<Loader2 class="size-5 animate-spin text-primary" />
			{:else if photoPreviewUrl}
				<img src={photoPreviewUrl} alt={t.facePhotoTitle} class="size-full object-cover" />
			{:else}
				<Camera class="size-6 text-muted-foreground/40" />
			{/if}
		</div>
		<div class="flex min-w-0 flex-1 flex-col gap-1.5">
			<div class="flex flex-wrap items-center gap-2">
				<label
					for={photoInputId}
					class="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted {fieldsDisabled ||
					uploadingPhoto
						? 'pointer-events-none opacity-60'
						: ''}"
				>
					<Camera class="size-3.5 text-primary" />
					<span>{photoPreviewUrl || member.photo ? t.facePhotoChange : t.facePhotoPick}</span>
				</label>
				<input
					id={photoInputId}
					type="file"
					accept="image/*"
					capture="user"
					class="sr-only"
					disabled={fieldsDisabled || uploadingPhoto}
					onchange={(e) => {
						const input = e.currentTarget;
						void handlePhotoSelect(input.files?.[0] ?? null);
						input.value = '';
					}}
				/>
				{#if photoPreviewUrl || member.photo}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						class="h-8 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
						disabled={fieldsDisabled || uploadingPhoto}
						onclick={clearPhoto}
					>
						{t.facePhotoRemove}
					</Button>
				{/if}
			</div>
		</div>
	</div>
{/snippet}

{#snippet emergencyBody()}
	<EmergencyContactFields
		bind:name={emergency.name}
		bind:phone={emergency.phone}
		bind:relation={emergency.relation}
		disabled={fieldsDisabled}
		idPrefix={emergencyIdPrefix}
		errors={emergencyErrors}
	/>
{/snippet}

{#snippet vulnerableBody()}
	<VulnerableGroupsFields
		bind:vulnerable_groups={member.vulnerable_groups}
		bind:disability_other_detail={member.disability_other_detail}
		disabled={fieldsDisabled}
		idPrefix="vg-{index}"
		label=""
		variant={layout === 'accordion' ? 'grid' : 'chips'}
	/>
{/snippet}

{#snippet specialNeedsBody()}
	<SpecialNeedsFields
		bind:special_needs={member.special_needs}
		disabled={fieldsDisabled}
		label=""
	/>
{/snippet}

{#snippet zoneBody()}
	{#if openZones.length === 0}
		<p class="text-xs text-muted-foreground">{tm.noOpenZones}</p>
	{:else}
		<Select.Root
			type="single"
			value={member.preferred_zone || NO_PREFERRED_ZONE}
			onValueChange={(value) => {
				member.preferred_zone = value && value !== NO_PREFERRED_ZONE ? value : null;
			}}
			disabled={fieldsDisabled}
		>
			<Select.Trigger class="h-11 w-full text-sm" aria-label={tm.preferredZoneAria}>
				{@const picked = openZones.find((z) => z.code === member.preferred_zone)}
				{picked ? zoneOptionLabel(picked) : tm.unspecified}
			</Select.Trigger>
			<Select.Content>
				<Select.Item value={NO_PREFERRED_ZONE} label={tm.unspecified} />
				{#each openZones as zone (zone.code)}
					<Select.Item value={zone.code} label={zoneOptionLabel(zone)} />
				{/each}
			</Select.Content>
		</Select.Root>
	{/if}
{/snippet}

<section
	id="unified-member-{index}"
	class={cardClass}
	inert={isAlreadyReported || undefined}
	aria-labelledby="member-card-title-{index}"
>
	{#if layout === 'details'}
		<div class="flex items-start justify-between gap-3">
			<div class="min-w-0">
				{#if positionLabel}
					<p class="text-sm font-semibold text-slate-500 tabular-nums">{positionLabel}</p>
				{/if}
				<h3 id="member-card-title-{index}" class="text-xl font-bold break-words text-slate-900">
					{formatPersonName({ first_name: member.first_name ?? '', last_name: member.last_name }) ||
						title}
				</h3>
			</div>
			{#if canRemove && !isAlreadyReported}
				<Button
					type="button"
					variant="ghost"
					disabled={fieldsDisabled}
					onclick={() => onRemove?.()}
					class="min-h-11 shrink-0 gap-1.5 text-red-700 hover:bg-red-50 hover:text-red-800"
				>
					<Trash2 class="size-4" aria-hidden="true" />
					{t.removeBtn}
				</Button>
			{/if}
		</div>
		{#if !isPrimary && onScanThaiD && !isAlreadyReported}
			<Button
				type="button"
				variant="outline"
				disabled={fieldsDisabled}
				onclick={onScanThaiD}
				class="min-h-11 w-full gap-2 rounded-xl text-sm font-semibold"
			>
				<ScanLine class="size-4" aria-hidden="true" />
				{t.memberScanThaid}
			</Button>
		{/if}
	{:else}
		<div class="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
			<div>
				<div class="flex flex-wrap items-center gap-2">
					{#if isPrimary}
						<ContactRound class="size-4 shrink-0 text-primary" aria-hidden="true" />
					{/if}
					<h3
						id="member-card-title-{index}"
						class={cn(
							'text-base font-bold',
							isToggleableReportIn && !isReportingInSelected
								? 'text-muted-foreground'
								: 'text-foreground'
						)}
					>
						{title}
					</h3>
					{#if isReportIn && !isAlreadyReported}
						{#if member._id}
							<Badge
								variant="outline"
								class="border-amber-500/40 bg-amber-500/10 text-2xs text-amber-700 dark:text-amber-400"
							>
								{tm.badgePreRegistered}
							</Badge>
						{:else}
							<Badge variant="default" class="bg-emerald-600 text-2xs text-white">
								{tm.badgeNewMember}
							</Badge>
						{/if}
					{/if}
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				{#if isReportIn}
					{#if isAlreadyReported}
						<span
							class="inline-flex min-h-11 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-500"
						>
							{tm.alreadyReportedIn}
						</span>
					{:else if isNewReportInMember}
						<span
							class="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800"
						>
							<Check class="size-4 shrink-0" aria-hidden="true" />
							{tm.reportingThisRound}
						</span>
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={fieldsDisabled}
							onclick={() => (pullDialogOpen = true)}
							class="h-9 gap-1.5 rounded-xl border-blue-300 bg-blue-50/80 px-3 text-xs font-semibold text-blue-700 shadow-2xs hover:bg-blue-100 hover:text-blue-900"
						>
							<UserSearch class="size-4 text-blue-600" />
							<span>{tm.pullFromQueue}</span>
						</Button>
					{:else}
						<label
							class={cn(
								'flex min-h-12 cursor-pointer items-center gap-2.5 rounded-xl border-2 px-3.5 py-2.5 text-sm font-semibold transition-colors select-none',
								isReportingInSelected
									? 'border-primary/50 bg-primary/10 text-primary shadow-2xs ring-1 ring-primary/30'
									: 'border-dashed border-border bg-muted/50 text-muted-foreground'
							)}
						>
							<Checkbox
								checked={isReportingInSelected}
								disabled={fieldsDisabled}
								onCheckedChange={(checked) => {
									member.reporting_in = checked === true;
									onReportingInChange?.(checked === true);
								}}
							/>
							{#if isReportingInSelected}
								<Check class="size-4 shrink-0 text-primary" aria-hidden="true" />
								<span>{tm.selectedReporting}</span>
							{:else}
								<span>{tm.notSelected}</span>
							{/if}
						</label>
						{#if wasPulled}
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={fieldsDisabled}
								onclick={handleUnlinkQueue}
								class="h-11 gap-1 text-xs text-muted-foreground hover:text-destructive"
							>
								<RotateCcw class="size-3.5" />
								<span>{tm.unlinkPull}</span>
							</Button>
						{/if}
					{/if}
				{/if}

				{#if !isPrimary && onScanThaiD && !isAlreadyReported}
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={fieldsDisabled}
						onclick={onScanThaiD}
						class="h-9 gap-1.5 border-primary/30 text-xs text-primary hover:bg-primary/10"
					>
						<img src="/thaid-logo.png" alt="" class="size-4 rounded object-contain" />
						<span>{t.memberScanThaid}</span>
					</Button>
				{/if}

				{#if channel !== 'public' && !isAlreadyReported}
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={fieldsDisabled}
						onclick={applyAnonymous}
						class="h-9 gap-1.5 text-xs"
					>
						<IdCard class="size-3.5" />
						{t.anonymousBtn}
					</Button>
				{/if}
				{#if canRemove && !isAlreadyReported}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={fieldsDisabled}
						onclick={() => onRemove?.()}
						class="h-9 gap-1.5 text-xs text-destructive hover:text-destructive"
						aria-label={t.removeMemberAria}
					>
						<Trash2 class="size-3.5" />
						{t.removeBtn}
					</Button>
				{/if}
			</div>
		</div>
	{/if}

	{#if showPhotoUpload && isAnonymousCard}
		<p
			class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900"
			data-testid="anonymous-photo-hint"
		>
			<Camera class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
			{tw.anonymousPhotoHint}
		</p>
	{/if}
	{#if showPhotoUpload && (layout === 'accordion' || layout === 'chips')}
		<!-- Collapsed by default on mobile (max-sm); open on sm+ so desktop keeps the full block -->
		<Accordion.Root type="multiple" bind:value={photoSectionOpen} class="w-full">
			<Accordion.Item
				value="photo"
				class="rounded-xl border border-border/50 bg-muted/10 px-3 sm:px-3.5"
			>
				<Accordion.Trigger class="hover:no-underline">
					<span class="flex min-w-0 flex-1 items-center gap-2">
						<Camera class="size-4 shrink-0 text-muted-foreground" />
						<span class="text-sm font-semibold text-foreground">{t.facePhotoTitle}</span>
						{#if photoPreviewUrl || member.photo}
							<span class="size-2 shrink-0 rounded-full bg-primary" aria-label={t.facePhotoTitle}
							></span>
						{/if}
					</span>
				</Accordion.Trigger>
				<Accordion.Content>
					{@render photoBody()}
				</Accordion.Content>
			</Accordion.Item>
		</Accordion.Root>
	{/if}

	<div class="space-y-4">
		{#if layout !== 'details'}
			<div class="flex items-center gap-2">
				<IdCard class="size-4 text-primary" />
				<h4 class="text-sm font-semibold text-foreground">{t.identitySection}</h4>
			</div>
		{/if}
		<PersonalInfoFields
			bind:first_name={member.first_name}
			bind:last_name={member.last_name}
			bind:nickname={member.nickname}
			bind:person_id={member.person_id}
			bind:phone={member.phone}
			bind:no_phone={noPhone}
			bind:birth_year={birthYear}
			bind:age
			bind:gender={member.gender}
			bind:religion={member.religion}
			bind:religion_other={member.religion_other}
			bind:country={member.country}
			disabled={fieldsDisabled}
			{hideNoPhone}
			showNickname={channel !== 'public'}
			phoneOptional={isJoiningExistingHousehold}
			phoneHelperText={isJoiningExistingHousehold
				? primaryContactPhone
					? `${t.joinPhoneOptionalHelper} (${primaryContactPhone})`
					: t.joinPhoneOptionalHelper
				: ''}
			idPrefix="member-{index}"
			{phoneAfterName}
			{hideIdentityDetails}
			section={layout === 'details' && part === 'all' ? 'basic' : 'all'}
			errors={fieldErrors}
			checkingCardNumber={isCheckingCard}
			onCardNumberBlur={handleCardNumberBlur}
		/>
	</div>

	{#if part === 'all' && layout === 'details'}
		<div class="space-y-2">
			<p class="text-sm font-semibold text-slate-700">
				{tw.vulnerableTitle}
				<span class="font-normal text-slate-500">{tw.vulnerableHint}</span>
			</p>
			{@render vulnerableBody()}
		</div>
		{@render foldCard(
			'special-needs',
			t.specialNeedsSection,
			tw.specialNeedsHint,
			specialNeedsOpen,
			specialNeedsFold
		)}
		{@render foldCard(
			'more',
			tw.moreDetailsTitle,
			tw.moreDetailsHint,
			moreDetailsOpen,
			moreDetailsFold
		)}
	{:else if part === 'all' && layout === 'chips'}
		<div class="space-y-2">
			<p class="text-sm font-semibold text-slate-700">
				{tw.vulnerableTitle}
				<span class="font-normal text-slate-500">{tw.vulnerableHint}</span>
			</p>
			{@render vulnerableBody()}
		</div>
		<!-- Section toggles, not answers: dashed "+" chips so they never read as vulnerable-group picks -->
		<div class="space-y-2 border-t border-slate-200/80 pt-4">
			<p class="text-sm font-semibold text-slate-700">{tw.morePartsTitle}</p>
			<div class="flex flex-wrap gap-2" role="group" aria-label={tw.memberPartsAria}>
				{#each memberPartChips as chip (chip.id)}
					{@const open = isPartOpen(chip.id)}
					{@const locked = filledParts.has(chip.id)}
					<button
						type="button"
						aria-pressed={open}
						disabled={fieldsDisabled || locked}
						onclick={() => togglePart(chip.id)}
						class="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-default {fieldsDisabled
							? 'opacity-60'
							: ''} {open
							? 'border-domain-registration-strong bg-domain-registration-subtle text-domain-registration-text'
							: 'border-dashed border-slate-300 bg-white text-domain-registration-text hover:border-domain-registration-border'}"
					>
						{#if open}
							<Check class="size-4" aria-hidden="true" />
						{:else}
							<Plus class="size-4" aria-hidden="true" />
						{/if}
						{chip.label}
					</button>
				{/each}
			</div>
		</div>
		{#if isPartOpen('special-needs')}
			<div class="space-y-2 rounded-xl border border-slate-200/80 p-3">
				<p class="text-sm font-semibold text-slate-700">{t.specialNeedsSection}</p>
				{@render specialNeedsBody()}
			</div>
		{/if}
		{#if isPartOpen('emergency')}
			<div class="space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-3">
				<p class="text-sm font-semibold text-amber-950">{t.emergencySection}</p>
				{@render emergencyBody()}
			</div>
		{/if}
		{#if showPreferredZone && isPartOpen('preferred-zone')}
			<div class="space-y-2 rounded-xl border border-slate-200/80 p-3">
				<p class="text-sm font-semibold text-slate-700">{tm.preferredZoneTitle}</p>
				<p class="text-sm text-slate-500">{tm.preferredZoneHint}</p>
				{@render zoneBody()}
			</div>
		{/if}
	{:else if part === 'all'}
		<Accordion.Root type="multiple" bind:value={openSections} class="w-full">
			<Accordion.Item
				value="emergency"
				class="rounded-xl border border-amber-200 bg-amber-50/40 px-3 shadow-2xs"
			>
				<Accordion.Trigger class="hover:no-underline">
					<span class="flex min-w-0 items-start gap-2 text-left">
						<PhoneCall class="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
						<span class="flex min-w-0 flex-col gap-0.5">
							<span class="text-sm font-semibold text-amber-950">{t.emergencySection}</span>
							<span class="text-xs leading-snug font-normal text-amber-900/75">
								{t.emergencySectionHint}
							</span>
						</span>
					</span>
				</Accordion.Trigger>
				<Accordion.Content>
					<div class="space-y-4 border-t border-amber-200/80 pt-4 pb-2">
						{@render emergencyBody()}
					</div>
				</Accordion.Content>
			</Accordion.Item>

			<Accordion.Item value="vulnerable">
				<Accordion.Trigger class="hover:no-underline">
					<span class="flex items-center gap-2">
						<ShieldAlert class="size-4 text-primary" />
						<span class="text-sm font-semibold text-foreground">{t.vulnerableSection}</span>
					</span>
				</Accordion.Trigger>
				<Accordion.Content>
					<div class="space-y-2.5 pt-1">
						<span class="text-2xs text-muted-foreground">{t.vulnerableMultiHint}</span>
						{@render vulnerableBody()}
					</div>
				</Accordion.Content>
			</Accordion.Item>

			<Accordion.Item value="special-needs">
				<Accordion.Trigger class="hover:no-underline">
					<span class="flex items-center gap-2">
						<HeartPulse class="size-4 text-primary" />
						<span class="text-sm font-semibold text-foreground">{t.specialNeedsSection}</span>
					</span>
				</Accordion.Trigger>
				<Accordion.Content>
					<div class="space-y-3 pt-1">
						{@render specialNeedsBody()}
					</div>
				</Accordion.Content>
			</Accordion.Item>

			{#if showPreferredZone}
				<Accordion.Item value="preferred-zone">
					<Accordion.Trigger class="hover:no-underline">
						<span class="flex min-w-0 items-start gap-2 text-left">
							<MapPin class="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
							<span class="flex min-w-0 flex-col gap-0.5">
								<span class="text-sm font-semibold text-foreground">{tm.preferredZoneTitle}</span>
								<span class="text-xs leading-snug font-normal text-muted-foreground">
									{tm.preferredZoneHint}
								</span>
							</span>
						</span>
					</Accordion.Trigger>
					<Accordion.Content>
						<div class="pt-1 pb-2">
							{@render zoneBody()}
						</div>
					</Accordion.Content>
				</Accordion.Item>
			{/if}
		</Accordion.Root>
	{/if}
</section>

{#if channel === 'onsite' && isReportIn}
	<PullPreRegisteredDialog
		bind:open={pullDialogOpen}
		{excludeIds}
		onselect={handlePopulateFromQueue}
	/>
{/if}

{#if channel === 'onsite' || channel === 'public'}
	<InstantDuplicateDialog
		bind:open={duplicateModalOpen}
		matches={duplicateMatches}
		queryValue={duplicateQueryValue}
		fieldType={duplicateFieldType}
		isPublic={channel === 'public'}
		ondismiss={handleDismissDuplicate}
	/>
{/if}
