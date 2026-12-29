<script lang="ts">
	import type { Snippet } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Clock from '@lucide/svelte/icons/clock';
	import Circle from '@lucide/svelte/icons/circle';
	import FilePenLine from '@lucide/svelte/icons/file-pen-line';
	import UserPlus from '@lucide/svelte/icons/user-plus';

	import {
		useEvacuee,
		useHousehold,
		useHouseholdMembers,
		useHouseholds,
		useMedicalByEvacuee,
		useScreeningsByEvacuee,
		useEvacueeQrPrints,
		vulnerabilityMarker,
		useMovementsByEvacuee,
		useCreateMedical,
		usePatchMedical,
		useDeleteMedical,
		useCreateScreening,
		usePatchEvacuee,
		usePatchHousehold,
		useChangeEvacueeZone,
		useCheckInEvacuee,
		useCheckOutEvacuee,
		useConfirmRoom,
		useRevertEvacueeStatus,
		useRecordMovement,
		resolveStatusChangeAction,
		revertNeedsZone,
		normalizeCheckoutRemark,
		statusChangeHandlerKind,
		canChangeEvacueeZone,
		formatPersonName,
		movementReasonLabel,
		zoneLabel
	} from '$lib/features/people';
	import {
		canAccessIncidents,
		canAccessManagerPages,
		hasShelterScope,
		hasStaffCapability,
		isShelterManager,
		isSystemAdmin
	} from '$lib/auth/roles';
	import { canOverrideStayStatus } from '../../domain/stay-status-override';
	import { getShelterCode, resolveContextShelterCode } from '$lib/db/shelter';
	import { authStore } from '$lib/stores/auth.svelte';
	import { EntityHistory } from '$lib/features/audit-log';
	import { shelterStore } from '$lib/stores/shelter.svelte';
	import { formatDisplayDateTime } from '$lib/utils/date';
	import type {
		Evacuee,
		StayStatus,
		PetGroup,
		HouseholdVehicle,
		MovementAction
	} from '$lib/features/people';
	import { useShelter } from '$lib/features/shelters';
	import { imageRepository, useSaveImage } from '$lib/features/images';
	import { now } from '$lib/db/model';
	import type { CropRect } from '$lib/utils/image-compress';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import LoadingScreen from '$lib/components/loading-screen.svelte';

	import EvacueeProfileHeader from './evacuee-profile-header.svelte';
	import EvacueeProfileActionsModal from './evacuee-profile-actions-modal.svelte';
	import EvacueePhotoModal from './evacuee-photo-modal.svelte';
	import EvacueeProfileHealthCard from './evacuee-profile-health-card.svelte';
	import EvacueeProfileHouseholdCard from './evacuee-profile-household-card.svelte';
	import EvacueeProfileHouseholdMembers from './evacuee-profile-household-members.svelte';
	import EvacueeProfilePersonalCard from './evacuee-profile-personal-card.svelte';
	import EvacueeProfileZoneCard from './evacuee-profile-zone-card.svelte';
	import EvacueeProfileEmergencyCard from './evacuee-profile-emergency-card.svelte';
	import EvacueeProfileAssetsCard from './evacuee-profile-assets-card.svelte';
	import EvacueeProfilePrivacyCard from './evacuee-profile-privacy-card.svelte';
	import EvacueeZoneModal from './evacuee-zone-modal.svelte';
	import EvacueeStatusModal from './evacuee-status-modal.svelte';
	import EvacueeQrModal from './evacuee-qr-modal.svelte';
	import EvacueeQrStaleAlert from './evacuee-qr-stale-alert.svelte';
	import EvacueeAddressModal from './evacuee-address-modal.svelte';
	import EvacueeAssetsModal from './evacuee-assets-modal.svelte';
	import { personalAgeToSave, personalPersonIdToSave } from './evacuee-personal-patch';
	import EvacueePersonalModal, {
		type EvacueePersonalEditData
	} from './evacuee-personal-modal.svelte';
	import EvacueeEmergencyModal, {
		type EvacueeEmergencyEditData
	} from './evacuee-emergency-modal.svelte';
	import EvacueeHealthModal, { type EvacueeHealthEditData } from './evacuee-health-modal.svelte';
	import EvacueeHouseholdModal, {
		type EvacueeHouseholdEditData
	} from './evacuee-household-modal.svelte';
	import EvacueeProfileTabNav from './tabs/evacuee-profile-tab-nav.svelte';
	import EvacueeProfileTabPanel from './tabs/evacuee-profile-tab-panel.svelte';
	import { formatProfileDateTime } from './tabs/evacuee-profile-format';
	import { evacueeProfileHomePath, evacueeProfilePath } from './evacuee-profile-href';
	import { profileErrorDetail } from './evacuee-profile-error';
	import { replaceProfilePhoto } from './evacuee-profile-photo';
	import { canAccessInShelter, profileShelterCode } from './evacuee-profile-scope';
	import { profileMenuMeta } from './tabs/evacuee-profile-menu-meta';
	import {
		PROFILE_TAB_QUERY_PARAM,
		isVisibleProfileTab,
		parseProfileTab,
		serializeProfileTab,
		visibleProfileTabs,
		type ProfileTabId
	} from './tabs/evacuee-profile-tabs';

	/** What a feature panel injected into a tab receives. */
	type ProfilePanelSlot = Snippet<[{ evacuee: Evacuee }]>;

	let {
		evacueeId,
		readonly = false,
		generalExtra,
		familyExtra,
		foodPanel,
		incidentsPanel,
		backLink
	}: {
		evacueeId: string;
		readonly?: boolean;
		/** Extra content at the end of the "general" tab, above the change history (e.g. referrals). */
		generalExtra?: ProfilePanelSlot;
		/** Extra content at the end of the "family" tab (e.g. who lists this person as a contact). */
		familyExtra?: ProfilePanelSlot;
		/** Whole content of the "food" tab; empty state when absent. */
		foodPanel?: ProfilePanelSlot;
		/** Whole content of the "incidents" tab (the tab itself needs `canAccessIncidents`). */
		incidentsPanel?: ProfilePanelSlot;
		/** Rendered inside the white header band, above the avatar row (route's "back to list" link). */
		backLink?: Snippet;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).view);
	const tabsT = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).tabs);

	const canEditProfile = $derived.by(() => {
		if (readonly || !authStore.user) return false;
		const roles = authStore.user.roles;
		if (isSystemAdmin(roles)) return true;

		const currentShelter = (shelterStore.selectedShelterCode ?? getShelterCode()).toUpperCase();
		return (
			hasShelterScope(roles, currentShelter) &&
			(isShelterManager(roles, currentShelter) ||
				hasStaffCapability(roles, 'registration_staff', currentShelter))
		);
	});
	const profileReadonly = $derived(readonly || !canEditProfile);

	/** Overriding a stay status (any → any, CR-262 A1): see `canOverrideStayStatus`. */
	const canRevertStatus = $derived(
		!profileReadonly &&
			!!authStore.user &&
			canOverrideStayStatus(
				authStore.user.roles,
				shelterStore.selectedShelterCode ?? getShelterCode()
			)
	);

	const STATUS_STYLE: Record<StayStatus, { colorClass: string; dotClass: string }> = {
		active: {
			colorClass: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#064E3B]',
			dotClass: 'bg-green-500'
		},
		room_confirmed: {
			colorClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
			dotClass: 'bg-emerald-600'
		},
		pre_registered: {
			colorClass: 'bg-blue-100 text-blue-700 border-blue-200',
			dotClass: 'bg-blue-500'
		},
		kiosk_registered: {
			colorClass: 'bg-amber-50 text-amber-900 border-amber-200',
			dotClass: 'bg-amber-500'
		},
		arriving: {
			colorClass: 'bg-amber-100 text-amber-700 border-amber-200',
			dotClass: 'bg-amber-500'
		},
		temporary_leave: {
			colorClass: 'bg-amber-100 text-amber-700 border-amber-200',
			dotClass: 'bg-amber-500'
		},
		transferred: {
			colorClass: 'bg-purple-100 text-purple-700 border-purple-200',
			dotClass: 'bg-purple-500'
		},
		checked_out: {
			colorClass: 'bg-slate-100 text-slate-700 border-slate-200',
			dotClass: 'bg-slate-400'
		},
		deceased: {
			colorClass: 'bg-slate-200 text-slate-900 border-slate-300',
			dotClass: 'bg-black'
		},
		cancelled: {
			colorClass: 'bg-slate-100 text-slate-500 border-slate-200',
			dotClass: 'bg-slate-400'
		}
	};

	/** Style (language-neutral) + label (staff language) for one stay status. */
	function statusEntry(status: StayStatus) {
		return { ...t.status[status], ...STATUS_STYLE[status] };
	}

	const statusConfig = $derived.by(() => {
		const config: Partial<
			Record<
				StayStatus,
				{ label: string; shortLabel: string; colorClass: string; dotClass: string }
			>
		> = {};
		for (const status of Object.keys(STATUS_STYLE) as StayStatus[]) {
			config[status] = statusEntry(status);
		}
		return config;
	});

	const evacueeQuery = useEvacuee(() => evacueeId);
	// Declared before any hook below that reads it in a getter — those hooks'
	// createQuery() options run eagerly at call time, not lazily on first access,
	// so referencing `evacuee` before this line throws a TDZ ReferenceError.
	const evacuee = $derived(evacueeQuery.data ?? null);
	// No 'SH001' fallback: a system admin with no shelter selected reads the evacuee's history
	// across shelters instead of one guessed shelter. The evacuee's own shelter wins over the
	// browsing context, and every scoped check below fails closed (non-admin) when it is unknown.
	const historyShelterCode = $derived(
		profileShelterCode(evacuee?.shelter_code, resolveContextShelterCode())
	);
	const canSeeHistory = $derived(
		canAccessInShelter(authStore.user?.roles ?? [], historyShelterCode, canAccessManagerPages)
	);

	// Folder tabs (#1646). The incidents tab is hidden entirely without the incidents capability.
	const hasIncidentAccess = () =>
		canAccessInShelter(authStore.user?.roles ?? [], historyShelterCode, canAccessIncidents);
	const canSeeIncidents = $derived(hasIncidentAccess());
	const tabVisibility = $derived({ canSeeIncidents });
	const profileTabs = $derived(visibleProfileTabs(tabVisibility));
	// `?tab=` drives the tab: it re-derives on navigation (another evacuee on this route, Back /
	// Forward); clicks override it locally and mirror it back into the URL.
	let tabParam = $derived(page.url.searchParams.get(PROFILE_TAB_QUERY_PARAM));
	const activeTab = $derived(parseProfileTab(tabParam, tabVisibility));
	// Below md the tabs are a menu: a `?tab=` deep link opens its section, otherwise show the menu.
	// Re-derived per evacuee so opening a relation never lands on the previous person's section.
	let mobileMenuOpen = $derived.by(() => {
		void evacueeId;
		return !isVisibleProfileTab(page.url.searchParams.get(PROFILE_TAB_QUERY_PARAM), {
			canSeeIncidents: hasIncidentAccess()
		});
	});

	/** Mirror the tab into `?tab=` on the current page (no navigation, no reload). */
	function writeTabToUrl(tab: ProfileTabId | null) {
		const search = serializeProfileTab(page.url.searchParams, tab);
		void goto(resolve(`${page.url.pathname}${search}` as '/'), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}

	function selectTab(id: ProfileTabId) {
		tabParam = id;
		mobileMenuOpen = false;
		writeTabToUrl(id);
	}

	function backToTabMenu() {
		tabParam = null;
		mobileMenuOpen = true;
		writeTabToUrl(null);
	}

	const householdQuery = useHousehold(
		() => evacuee?.household_id ?? '',
		() => !!evacuee?.household_id
	);
	// Full household list is only needed by the "change household" picker modal,
	// but EvacueeHouseholdModal reads it synchronously on mount (its initial
	// `setAsHead` computation), so it must already be loaded by then — keep this
	// eager rather than gating it on the modal being open.
	const householdsQuery = useHouseholds();
	const householdMembersQuery = useHouseholdMembers(
		() => evacuee?.household_id ?? undefined,
		() => !!evacuee?.household_id
	);
	const medicalQuery = useMedicalByEvacuee(() => evacueeId);
	const screeningsQuery = useScreeningsByEvacuee(() => evacueeId);
	// Silent on error: the warning is advisory, the profile works without it (#1301).
	const qrPrintsQuery = useEvacueeQrPrints(() => evacueeId);
	const shelterQuery = useShelter(() => shelterStore.selectedShelterCode ?? getShelterCode());
	const movementsQuery = useMovementsByEvacuee(() => evacueeId);
	const patchEvacueeMutation = usePatchEvacuee();
	const changeZoneMutation = useChangeEvacueeZone();
	const patchHouseholdMutation = usePatchHousehold();
	const checkInMutation = useCheckInEvacuee();
	const checkOutMutation = useCheckOutEvacuee();
	const confirmRoomMutation = useConfirmRoom();
	const revertStatusMutation = useRevertEvacueeStatus();
	const recordMovementMutation = useRecordMovement();
	const createMedicalMutation = useCreateMedical();
	const patchMedicalMutation = usePatchMedical();
	const deleteMedicalMutation = useDeleteMedical();
	const createScreeningMutation = useCreateScreening();
	const saveImageMutation = useSaveImage();

	const household = $derived(householdQuery.data ?? null);
	const medical = $derived(medicalQuery.data ?? null);
	const screening = $derived(
		screeningsQuery.data
			? (screeningsQuery.data
					.slice()
					.sort((a, b) =>
						(b.screened_at ?? b.created_at).localeCompare(a.screened_at ?? a.created_at)
					)[0] ?? null)
			: null
	);
	const shelterName = $derived(shelterQuery.data?.name ?? t.defaultShelterName);
	const shelterZones = $derived(shelterQuery.data?.zones ?? []);
	const statusInfo = $derived(
		evacuee ? (statusConfig[evacuee.current_stay.status] ?? statusEntry('pre_registered')) : null
	);
	// Same rule the old identity rail used for its "health watch" tag.
	const hasHealthAlert = $derived(
		(medical !== null && (medical.conditions.length > 0 || !!medical.notes)) ||
			(screening !== null && screening.symptoms.length > 0) ||
			medical?.track === 'fast_track'
	);
	// Retrying a failed first load puts the query back to pending, so isError alone would drop the failure.
	const householdMembersFailed = $derived(
		!householdMembersQuery.data &&
			(householdMembersQuery.isError ||
				(householdMembersQuery.isPending && householdMembersQuery.isFetched))
	);
	const householdMembers = $derived.by(() => {
		if (!evacuee?.household_id || !householdMembersQuery.data) return [];
		const headId = household?.head_evacuee_id ?? null;
		return householdMembersQuery.data.slice().sort((a, b) => {
			if (headId) {
				if (a._id === headId) return -1;
				if (b._id === headId) return 1;
			}
			return formatPersonName(a).localeCompare(formatPersonName(b), 'th');
		});
	});

	// Right-hand hint of the panel header card (design: last edited / member count / scope).
	const panelMeta = $derived.by(() => {
		if (!evacuee) return '';
		switch (activeTab) {
			case 'general':
				return evacuee.updated_at
					? tabsT.metaLastEdited(formatProfileDateTime(evacuee.updated_at, langState.current))
					: '';
			case 'health':
				return medical?.updated_at
					? tabsT.metaLastEdited(formatProfileDateTime(medical.updated_at, langState.current))
					: '';
			case 'family':
				return householdMembers.length > 0 ? tabsT.metaMembers(householdMembers.length) : '';
			case 'food':
			case 'incidents':
				return tabsT.metaCurrentShelterOnly;
			default:
				return '';
		}
	});

	// Mobile section menu extras (design MobileMenu): allergy badge + household size.
	const menuMeta = $derived(
		profileMenuMeta(
			{ allergyCount: medical?.allergies.length ?? 0, memberCount: householdMembers.length },
			langState.current
		)
	);

	/** Full (editable) profile of this evacuee — `null` when already on it. */
	const fullProfileHref = $derived.by(() => {
		const path = `/back-office/evacuee-management/edit/evacuee/${evacueeId}`;
		return page.url.pathname === resolve(path as '/') ? null : path;
	});

	/** Profile URL of a household member, on the same route family as the profile being viewed. */
	function memberProfileHref(id: string): string {
		const fallbackShelter =
			page.params.shelter ?? shelterStore.selectedShelterCode ?? getShelterCode();
		return resolve(evacueeProfilePath(id, page.url, fallbackShelter) as '/');
	}

	// Append-only movement stream for this evacuee, newest first (schema.md §1.1).
	const movements = $derived(
		movementsQuery.data
			? movementsQuery.data.slice().sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
			: []
	);

	const MOVEMENT_DOT_CLASS: Record<MovementAction, string> = {
		check_in: 'fill-emerald-500 text-emerald-500',
		check_out: 'fill-slate-400 text-slate-400',
		confirm_room: 'fill-emerald-600 text-emerald-600',
		transfer_in: 'fill-blue-500 text-blue-500',
		transfer_out: 'fill-violet-500 text-violet-500',
		leave_temporary: 'fill-amber-500 text-amber-500',
		return_from_leave: 'fill-emerald-500 text-emerald-500',
		mark_deceased: 'fill-slate-950 text-slate-950',
		zone_change: 'fill-amber-600 text-amber-600',
		revert_status: 'fill-rose-500 text-rose-500'
	};

	const isLoading = $derived(
		evacueeQuery.isLoading ||
			householdQuery.isLoading ||
			(householdMembersQuery.isLoading && !householdMembersFailed) ||
			medicalQuery.isLoading ||
			screeningsQuery.isLoading ||
			movementsQuery.isLoading ||
			shelterQuery.isLoading
	);

	// Audit log — show a limited page of movements at a time, expand on demand
	const MOVEMENTS_PAGE_SIZE = 5;
	let visibleCountByEvacueeId = $state<Record<string, number>>({});

	const visibleMovementsCount = $derived(visibleCountByEvacueeId[evacueeId] ?? MOVEMENTS_PAGE_SIZE);
	const visibleMovements = $derived(movements.slice(0, visibleMovementsCount));
	const hasMoreMovements = $derived(movements.length > visibleMovementsCount);

	function loadMoreMovements() {
		visibleCountByEvacueeId = {
			...visibleCountByEvacueeId,
			[evacueeId]: visibleMovementsCount + MOVEMENTS_PAGE_SIZE
		};
	}

	function getAuthorContext() {
		const createdBy = authStore.user?.name?.trim();
		if (!createdBy) {
			throw new Error(t.noCurrentUser);
		}
		return { shelterCode: getShelterCode(), createdBy };
	}

	// Modal / sheet visibility state
	let showActionsSheet = $state(false);
	let showPhotoModal = $state(false);
	let savingPhoto = $state(false);
	let showZoneModal = $state(false);
	/**
	 * A status change (check-in or manual override, CR-262 A1) parked while the zone modal collects
	 * the zone it needs. Picking a zone completes it in one write — a zone-only patch of a
	 * zoneless stay is rejected by the validator (rule 2b). Cleared when the zone modal closes.
	 */
	let pendingZoneStatus = $state<{
		kind: 'check_in' | 'revert_status';
		status: StayStatus;
		reason?: string;
	} | null>(null);

	function closeZoneModal() {
		showZoneModal = false;
		pendingZoneStatus = null;
	}
	let showStatusModal = $state(false);
	let showQrModal = $state(false);
	let showAddressModal = $state(false);
	let showAssetModal = $state(false);
	let showPersonalModal = $state(false);
	let showEmergencyModal = $state(false);
	let showHealthModal = $state(false);
	let showHouseholdModal = $state(false);

	async function completePendingZoneStatus(zoneCode: string) {
		const pending = pendingZoneStatus;
		if (!evacuee || !pending) return;
		try {
			const ctx = getAuthorContext();
			if (pending.kind === 'check_in') {
				await checkInMutation.mutateAsync({ evacuee, ctx, zone: zoneCode });
			} else {
				await revertStatusMutation.mutateAsync({
					evacuee,
					ctx,
					toStatus: pending.status,
					reason: pending.reason ?? '',
					zone: zoneCode
				});
			}
			toast.success(t.statusUpdated);
			closeZoneModal();
		} catch (err: unknown) {
			toast.error(t.statusUpdateFailed(errorDetail(err)));
		}
	}

	async function updateZone(zoneCode: string) {
		if (!evacuee) return;
		if (pendingZoneStatus) {
			await completePendingZoneStatus(zoneCode);
			return;
		}
		try {
			if (canChangeEvacueeZone(evacuee)) {
				await changeZoneMutation.mutateAsync({
					evacuee,
					ctx: getAuthorContext(),
					zone: zoneCode
				});
			} else {
				await patchEvacueeMutation.mutateAsync({
					id: evacuee._id,
					patch: { current_stay: { ...evacuee.current_stay, zone: zoneCode, since: now() } }
				});
			}
			toast.success(t.zoneMoved(zoneLabel(zoneCode, shelterZones)));
			showZoneModal = false;
		} catch (err: unknown) {
			toast.error(t.zoneMoveFailed(errorDetail(err)));
		}
	}

	// Status changes go through the movement stream — current_stay is only a
	// snapshot of it (schema.md §1.1) — so every transition here records a
	// movement doc instead of patching current_stay directly.
	async function updateStatus(status: StayStatus, reason?: string) {
		if (!evacuee) return;
		try {
			const action = resolveStatusChangeAction(evacuee.current_stay.status, status);
			if (!action) {
				showStatusModal = false;
				return;
			}
			const ctx = getAuthorContext();
			const kind = statusChangeHandlerKind(action);
			if (kind === 'revert_status') {
				if (!canRevertStatus) {
					toast.error(t.statusUpdateFailed(t.revertNotAllowed));
					return;
				}
				const trimmed = (reason ?? '').trim();
				if (!trimmed) {
					toast.error(t.revertNeedsReason);
					return;
				}
				if (revertNeedsZone(evacuee.current_stay, status)) {
					// An in-shelter stay never has no zone — pick one first (same flow as check-in).
					toast.error(t.revertNeedsZone);
					pendingZoneStatus = { kind: 'revert_status', status, reason: trimmed };
					showStatusModal = false;
					showZoneModal = true;
					return;
				}
				await revertStatusMutation.mutateAsync({ evacuee, ctx, toStatus: status, reason: trimmed });
			} else if (kind === 'check_in') {
				const zone = evacuee.current_stay.zone?.trim();
				if (!zone) {
					toast.error(t.checkInNeedsZone);
					pendingZoneStatus = { kind: 'check_in', status };
					showStatusModal = false;
					showZoneModal = true;
					return;
				}
				await checkInMutation.mutateAsync({ evacuee, ctx, zone });
			} else if (kind === 'check_out') {
				const normalized = normalizeCheckoutRemark(reason);
				await checkOutMutation.mutateAsync({ evacuee, ctx, reason: normalized });
			} else if (kind === 'confirm_room') {
				await confirmRoomMutation.mutateAsync({ evacuee, ctx });
			} else if (
				action !== 'check_in' &&
				action !== 'check_out' &&
				action !== 'confirm_room' &&
				action !== 'revert_status'
			) {
				if (action === 'leave_temporary') {
					const trimmed = (reason ?? '').trim();
					if (!trimmed) {
						toast.error(t.leaveNeedsReason);
						return;
					}
					await recordMovementMutation.mutateAsync({
						evacuee,
						action,
						ctx,
						reason: trimmed
					});
				} else {
					await recordMovementMutation.mutateAsync({ evacuee, action, ctx });
				}
			}
			toast.success(t.statusUpdated);
			showStatusModal = false;
		} catch (err: unknown) {
			toast.error(t.statusUpdateFailed(errorDetail(err)));
		}
	}

	async function saveAddress(data: {
		addressNo: string;
		villageNo: string;
		subdistrict: string;
		district: string;
		province: string;
		postalCode: string;
		municipalityZone: string;
		community: string;
	}) {
		if (!household) {
			toast.error(t.noHouseholdForAddress);
			return;
		}
		try {
			await patchHouseholdMutation.mutateAsync({
				id: household._id,
				patch: {
					address_no: data.addressNo || null,
					village_no: data.villageNo || null,
					subdistrict: data.subdistrict || null,
					district: data.district || null,
					province: data.province || null,
					postal_code: data.postalCode || null,
					municipality_zone: data.municipalityZone || null,
					community: data.community || null
				}
			});
			toast.success(t.addressSaved);
			showAddressModal = false;
		} catch (err: unknown) {
			toast.error(t.addressSaveFailed(errorDetail(err)));
		}
	}

	async function saveAssets(data: {
		vehicles: HouseholdVehicle[];
		valuables: string;
		pets: PetGroup[];
	}) {
		if (!household) {
			toast.error(t.noHouseholdForAssets);
			return;
		}
		try {
			await patchHouseholdMutation.mutateAsync({
				id: household._id,
				patch: {
					vehicles: data.vehicles,
					assets: data.valuables ? { description: data.valuables, image_url: null } : null,
					pets: data.pets.filter((p) => p.count > 0)
				}
			});
			toast.success(t.assetsSaved);
			showAssetModal = false;
		} catch (err: unknown) {
			toast.error(t.assetsSaveFailed(errorDetail(err)));
		}
	}

	async function savePersonal(data: EvacueePersonalEditData) {
		if (!evacuee) return;
		try {
			await authStore.ensureInitialized();
			await patchEvacueeMutation.mutateAsync({
				id: evacuee._id,
				patch: {
					first_name: data.firstName,
					last_name: data.lastName,
					nickname: data.nickname || undefined,
					birth_year: data.birthYear,
					age: personalAgeToSave(evacuee, data.birthYear, data.age, new Date().getFullYear() + 543),
					gender: data.gender,
					phone: data.phone,
					person_id: personalPersonIdToSave(evacuee, data.cardType, data.cardNumber),
					country: data.country,
					religion: data.religion,
					religion_other: data.religion === 'other' ? data.religionOther || null : null
				}
			});
			toast.success(t.personalSaved);
			showPersonalModal = false;
		} catch (err: unknown) {
			toast.error(t.personalSaveFailed(errorDetail(err)));
		}
	}

	/** Header camera button: replace (`file`) or remove (`null`) the profile photo only. */
	async function savePhoto(file: File | null, crop?: CropRect): Promise<boolean> {
		if (!evacuee || savingPhoto) return false;
		savingPhoto = true;
		try {
			await authStore.ensureInitialized();
			if (file) {
				const target = evacuee;
				await replaceProfilePhoto({
					upload: () =>
						saveImageMutation.mutateAsync({
							file,
							ctx: getAuthorContext(),
							caption: formatPersonName(target),
							opts: { crop }
						}),
					patch: (photo) => patchEvacueeMutation.mutateAsync({ id: target._id, patch: { photo } }),
					// The new image doc is orphaned when the profile patch fails (e.g. a 409).
					discard: (image) => imageRepository().deleteImage(image._id, image._rev)
				});
			} else {
				await patchEvacueeMutation.mutateAsync({ id: evacuee._id, patch: { photo: null } });
			}
			toast.success(file ? t.photoSaved : t.photoRemoved);
			// Stays open to show the new photo; close when it cannot be reloaded.
			if (!(await evacueeQuery.refetch()).isSuccess) showPhotoModal = false;
			return true;
		} catch (err: unknown) {
			toast.error(t.photoSaveFailed(errorDetail(err)));
			return false;
		} finally {
			savingPhoto = false;
		}
	}

	async function saveEmergency(data: EvacueeEmergencyEditData) {
		if (!evacuee) return;
		try {
			await patchEvacueeMutation.mutateAsync({
				id: evacuee._id,
				patch: { emergency_contact: data.emergencyContact }
			});
			toast.success(t.emergencySaved);
			showEmergencyModal = false;
		} catch (err: unknown) {
			toast.error(t.emergencySaveFailed(errorDetail(err)));
		}
	}

	async function saveHealth(data: EvacueeHealthEditData) {
		if (!evacuee) return;
		const medicalPatch = {
			conditions: data.conditions,
			medications: data.medications,
			allergies: data.allergies,
			track: data.careTrack
		};
		const medicalHasValues =
			data.conditions.length > 0 ||
			data.medications.length > 0 ||
			data.allergies.length > 0 ||
			data.careTrack === 'fast_track';
		const medicalChanged =
			!medical ||
			JSON.stringify(medical.conditions) !== JSON.stringify(data.conditions) ||
			JSON.stringify(medical.medications) !== JSON.stringify(data.medications) ||
			JSON.stringify(medical.allergies) !== JSON.stringify(data.allergies) ||
			medical.track !== data.careTrack;

		const currentVulnerableGroups = evacuee.vulnerable_groups ?? [];
		const currentSpecialNeeds = evacuee.special_needs ?? [];
		const vulnerableGroupsChanged =
			JSON.stringify([...currentVulnerableGroups].sort()) !==
			JSON.stringify([...data.vulnerableGroups].sort());
		const specialNeedsChanged =
			JSON.stringify([...currentSpecialNeeds].sort()) !==
			JSON.stringify([...data.specialNeeds].sort());
		const evacueeNeedsPatch = vulnerableGroupsChanged || specialNeedsChanged;

		const nextSymptoms = data.ewarSymptoms;
		const nextNotes = (data.generalSymptoms || data.screeningNotes || '').trim();
		const currentNotes = (screening?.notes || '').trim();
		const screeningChanged =
			!screening ||
			JSON.stringify([...(screening.symptoms ?? [])].sort()) !==
				JSON.stringify([...nextSymptoms].sort()) ||
			screening.track !== data.careTrack ||
			currentNotes !== nextNotes;
		const screeningHasValues =
			nextSymptoms.length > 0 || nextNotes.length > 0 || data.careTrack === 'fast_track';

		let patchedEvacuee = false;
		let patchedMedical = false;
		let createdMedicalId: string | null = null;
		let actor: ReturnType<typeof getAuthorContext> | null = null;
		const getActor = () => (actor ??= getAuthorContext());
		try {
			await authStore.ensureInitialized();
			if ((medical || medicalHasValues) && medicalChanged) {
				if (medical) {
					await patchMedicalMutation.mutateAsync({
						id: medical._id,
						patch: medicalPatch
					});
					patchedMedical = true;
				} else {
					const created = await createMedicalMutation.mutateAsync({
						input: { evacuee_id: evacuee._id, ...medicalPatch },
						ctx: getActor()
					});
					createdMedicalId = created._id;
				}
			}

			if (evacueeNeedsPatch) {
				const evacueePatch: Partial<Evacuee> = {};
				if (vulnerableGroupsChanged) evacueePatch.vulnerable_groups = data.vulnerableGroups;
				if (specialNeedsChanged) evacueePatch.special_needs = data.specialNeeds;
				await patchEvacueeMutation.mutateAsync({
					id: evacuee._id,
					patch: evacueePatch
				});
				patchedEvacuee = true;
			}

			if (screeningChanged && (screening || screeningHasValues)) {
				await createScreeningMutation.mutateAsync({
					input: {
						evacuee_id: evacuee._id,
						symptoms: nextSymptoms,
						track: data.careTrack,
						notes: nextNotes || undefined
					},
					ctx: getActor()
				});
			}
			toast.success(t.healthSaved);
			showHealthModal = false;
		} catch (err: unknown) {
			const rollbacks: Promise<unknown>[] = [];
			if (patchedEvacuee) {
				rollbacks.push(
					patchEvacueeMutation.mutateAsync({
						id: evacuee._id,
						patch: {
							vulnerable_groups: evacuee.vulnerable_groups,
							special_needs: evacuee.special_needs
						}
					})
				);
			}
			if (patchedMedical && medical) {
				rollbacks.push(
					patchMedicalMutation.mutateAsync({
						id: medical._id,
						patch: {
							conditions: medical.conditions,
							medications: medical.medications,
							allergies: medical.allergies,
							track: medical.track,
							notes: medical.notes
						}
					})
				);
			}
			if (createdMedicalId) rollbacks.push(deleteMedicalMutation.mutateAsync(createdMedicalId));
			const rollbackResults = await Promise.allSettled(rollbacks);
			const rollbackFailed = rollbackResults.some((result) => result.status === 'rejected');
			toast.error(
				rollbackFailed
					? t.healthPartiallySaved(errorDetail(err))
					: t.healthRolledBack(errorDetail(err))
			);
		}
	}

	async function saveHousehold(data: EvacueeHouseholdEditData) {
		if (!evacuee) return;
		try {
			await patchEvacueeMutation.mutateAsync({
				id: evacuee._id,
				patch: { household_id: data.householdId }
			});
			const targetHousehold = data.householdId
				? householdsQuery.data?.find((item) => item._id === data.householdId)
				: null;
			if (targetHousehold && data.setAsHead && targetHousehold.head_evacuee_id !== evacuee._id) {
				await patchHouseholdMutation.mutateAsync({
					id: targetHousehold._id,
					patch: { head_evacuee_id: evacuee._id }
				});
			}

			toast.success(t.householdSaved);
			showHouseholdModal = false;
		} catch (err: unknown) {
			toast.error(t.householdSaveFailed(errorDetail(err)));
		}
	}

	function errorDetail(err: unknown): string {
		return profileErrorDetail(err, t.conflictReload);
	}

	function formatDateTime(ts: string | number | undefined): string {
		if (!ts) return t.unspecified;
		const formatted = formatDisplayDateTime(String(ts), langState.current);
		return formatted || String(ts);
	}
</script>

{#snippet emptyPanel()}
	<p
		class="rounded-lg border border-dashed border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground"
	>
		{tabsT.emptyPanel}
	</p>
{/snippet}

{#if isLoading}
	<LoadingScreen message={t.loading} />
{:else if !evacuee}
	<div class="space-y-4 rounded-lg border border-border bg-card py-16 text-center">
		<p class="text-base font-semibold text-destructive">{t.notFound}</p>
		<button
			class="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-semibold transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
			onclick={() => goto(resolve(evacueeProfileHomePath(page.url) as '/'))}
		>
			{t.backHome}
		</button>
	</div>
{:else}
	<div class="min-h-screen min-w-0 bg-[#F8FAFC]">
		<EvacueeProfileHeader
			{evacuee}
			{household}
			{statusInfo}
			zoneText={zoneLabel(evacuee.current_stay.zone, shelterZones)}
			readonly={profileReadonly}
			{fullProfileHref}
			{backLink}
			onOpenPhoto={() => (showPhotoModal = true)}
			onOpenQr={() => (showQrModal = true)}
			onOpenActions={() => (showActionsSheet = true)}
		/>

		<div
			class="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-5 px-4 pt-5 pb-16 max-[640px]:pt-3 max-[640px]:pb-12 sm:px-6 lg:px-8"
		>
			{#if qrPrintsQuery.data && screeningsQuery.data}
				<EvacueeQrStaleAlert
					current={vulnerabilityMarker(evacuee, screeningsQuery.data)}
					prints={qrPrintsQuery.data}
					onReprint={() => (showQrModal = true)}
				/>
			{/if}

			<!-- Tabs + panel share the header's width and edges (one max-w-7xl column, as on the shelter settings page).
			     A size container: tab compaction and panel grids follow the space left beside the
			     back-office sidebar, not the viewport (iPad landscape with the sidebar open). -->
			<div class="@container min-w-0">
				<!-- Folder tabs: General / Health / Family / Food / Incidents / Consent -->
				<div class="min-w-0">
					<EvacueeProfileTabNav
						tabs={profileTabs}
						active={activeTab}
						{mobileMenuOpen}
						{menuMeta}
						onSelect={selectTab}
					/>
					<EvacueeProfileTabPanel
						tab={activeTab}
						{mobileMenuOpen}
						meta={panelMeta}
						onBackToMenu={backToTabMenu}
					>
						{#if activeTab === 'general'}
							<div class="grid min-w-0 grid-cols-1 gap-4 @min-[960px]:grid-cols-2">
								<EvacueeProfilePersonalCard
									{evacuee}
									readonly={profileReadonly}
									onOpenEdit={() => (showPersonalModal = true)}
								/>
								<div class="min-w-0 space-y-4">
									<EvacueeProfileZoneCard
										{evacuee}
										{shelterName}
										{shelterZones}
										readonly={profileReadonly}
										onOpenEdit={() => (showZoneModal = true)}
									/>
									<EvacueeProfileAssetsCard
										{household}
										readonly={profileReadonly}
										onOpenAssetModal={() => (showAssetModal = true)}
									/>
								</div>
							</div>
							{@render generalExtra?.({ evacuee })}

							<!-- Audit log — record metadata + movement events combined -->
							<section class="min-w-0 space-y-3 rounded-lg border border-border bg-card p-5">
								<div class="flex items-center gap-2.5 border-b border-border pb-2">
									<Clock class="size-4.5 shrink-0 text-primary" />
									<h3 class="min-w-0 text-sm font-bold break-words text-slate-900">
										{t.auditLog}
									</h3>
								</div>
								<ol class="min-w-0 space-y-2.5">
									{#if evacuee.updated_at && evacuee.updated_at !== evacuee.created_at}
										<li class="flex items-start gap-3 text-xs">
											<FilePenLine class="mt-0.5 size-4 shrink-0 text-blue-600" />
											<div class="min-w-0 flex-1 space-y-0.5">
												<div class="font-semibold break-words text-foreground">
													{t.updated}
												</div>
												<div class="text-muted-foreground tabular-nums">
													{formatDateTime(evacuee.updated_at)}
												</div>
											</div>
										</li>
									{/if}
									{#each visibleMovements as m (m._id)}
										<li class="flex items-start gap-3 text-xs">
											<Circle class="mt-1 size-3 shrink-0 {MOVEMENT_DOT_CLASS[m.action]}" />
											<div class="min-w-0 flex-1 space-y-0.5">
												<div class="font-semibold break-words text-foreground">
													{t.movement[m.action]}
													{#if m.action === 'revert_status' && m.from_status && m.to_status}
														<span class="font-normal text-muted-foreground">
															· {t.status[m.from_status]?.shortLabel ?? m.from_status} → {t.status[
																m.to_status
															]?.shortLabel ?? m.to_status}
														</span>
													{/if}
													{#if m.zone}
														<span class="font-normal text-muted-foreground">
															· {t.movementZone(zoneLabel(m.zone, shelterZones))}
														</span>
													{/if}
												</div>
												<div class="break-words text-muted-foreground tabular-nums">
													{formatDateTime(m.occurred_at)}
													{#if m.reason}
														· {movementReasonLabel(m.reason, langState.current)}
													{/if}
													{#if m.action === 'revert_status' && m.created_by}
														· {t.registeredBy(m.created_by)}
													{/if}
												</div>
											</div>
										</li>
									{/each}
									{#if hasMoreMovements}
										<li>
											<button
												type="button"
												onclick={loadMoreMovements}
												class="cursor-pointer rounded-sm text-xs font-semibold text-primary transition-colors hover:text-primary/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
											>
												{t.loadMore(movements.length - visibleMovementsCount)}
											</button>
										</li>
									{/if}
									<li class="flex items-start gap-3 text-xs">
										<UserPlus class="mt-0.5 size-4 shrink-0 text-emerald-600" />
										<div class="min-w-0 flex-1 space-y-0.5">
											<div class="font-semibold break-words text-foreground">
												{t.registered}
											</div>
											<div class="break-words text-muted-foreground tabular-nums">
												{formatDateTime(evacuee.created_at)} · {t.registeredBy(
													evacuee.created_by || 'system'
												)}
											</div>
										</div>
									</li>
								</ol>
							</section>
							{#if canSeeHistory}
								<EntityHistory
									entityType="evacuee"
									entityId={evacuee._id}
									shelterCode={historyShelterCode}
								/>
							{/if}
						{:else if activeTab === 'health'}
							<EvacueeProfileHealthCard
								{evacuee}
								{medical}
								{screening}
								readonly={profileReadonly}
								onOpenEdit={() => (showHealthModal = true)}
							/>
						{:else if activeTab === 'family'}
							<!-- Household info (left) beside its member list (right); one column below 860px of container -->
							<div
								class="grid min-w-0 grid-cols-1 items-start gap-5 {household
									? '@min-[860px]:grid-cols-2'
									: ''}"
							>
								<EvacueeProfileHouseholdCard
									{evacuee}
									{household}
									readonly={profileReadonly}
									onOpenHouseholdModal={() => (showHouseholdModal = true)}
									onOpenAddressModal={() => (showAddressModal = true)}
								/>
								<EvacueeProfileHouseholdMembers
									{evacuee}
									{household}
									members={householdMembersFailed ? undefined : householdMembers}
									retrying={householdMembersQuery.isFetching}
									onRetry={() => householdMembersQuery.refetch()}
									zones={shelterZones}
									readonly={profileReadonly}
									memberHref={memberProfileHref}
									onOpenEdit={() => (showHouseholdModal = true)}
								/>
							</div>
							<EvacueeProfileEmergencyCard
								{evacuee}
								readonly={profileReadonly}
								onOpenEdit={() => (showEmergencyModal = true)}
							/>
							{@render familyExtra?.({ evacuee })}
						{:else if activeTab === 'food'}
							{#if foodPanel}
								{#key evacuee._id}
									{@render foodPanel({ evacuee })}
								{/key}
							{:else}
								{@render emptyPanel()}
							{/if}
						{:else if activeTab === 'incidents'}
							{#if incidentsPanel}
								{@render incidentsPanel({ evacuee })}
							{:else}
								{@render emptyPanel()}
							{/if}
						{:else}
							<EvacueeProfilePrivacyCard
								{evacuee}
								{householdMembers}
								profileHref={memberProfileHref}
								readonly={profileReadonly}
								{getAuthorContext}
							/>
						{/if}
					</EvacueeProfileTabPanel>
				</div>
			</div>
		</div>
	</div>

	{#if !profileReadonly}
		<EvacueeProfileActionsModal
			bind:open={showActionsSheet}
			{evacuee}
			{statusInfo}
			zoneText={zoneLabel(evacuee.current_stay.zone, shelterZones)}
			{hasHealthAlert}
			onOpenZoneModal={() => (showZoneModal = true)}
			onOpenStatusModal={() => (showStatusModal = true)}
		/>

		<EvacueePhotoModal
			show={showPhotoModal}
			name={formatPersonName(evacuee)}
			photoId={evacuee.photo}
			saving={savingPhoto}
			onClose={() => (showPhotoModal = false)}
			onPick={savePhoto}
			onRemove={() => savePhoto(null)}
		/>
	{/if}

	<!-- Modals (edit mode only) -->
	{#if !profileReadonly}
		<EvacueeZoneModal
			show={showZoneModal}
			{evacuee}
			{screening}
			{shelterZones}
			onClose={closeZoneModal}
			onUpdateZone={updateZone}
		/>

		{#if showStatusModal}
			{#key evacuee._id}
				<EvacueeStatusModal
					show={true}
					{evacuee}
					{statusConfig}
					canRevert={canRevertStatus}
					onClose={() => (showStatusModal = false)}
					onUpdateStatus={updateStatus}
				/>
			{/key}
		{/if}

		<EvacueeQrModal show={showQrModal} {evacuee} onClose={() => (showQrModal = false)} />

		{#if showAddressModal && household}
			<EvacueeAddressModal
				show={showAddressModal}
				{household}
				onClose={() => (showAddressModal = false)}
				onSave={saveAddress}
			/>
		{/if}

		{#if showAssetModal && household}
			<EvacueeAssetsModal
				show={showAssetModal}
				{household}
				onClose={() => (showAssetModal = false)}
				onSave={saveAssets}
			/>
		{/if}

		{#if showPersonalModal}
			<EvacueePersonalModal
				show={showPersonalModal}
				{evacuee}
				onClose={() => (showPersonalModal = false)}
				onSave={savePersonal}
			/>
		{/if}

		{#if showEmergencyModal}
			<EvacueeEmergencyModal
				show={showEmergencyModal}
				{evacuee}
				onClose={() => (showEmergencyModal = false)}
				onSave={saveEmergency}
			/>
		{/if}

		{#if showHealthModal}
			<EvacueeHealthModal
				show={showHealthModal}
				{evacuee}
				{medical}
				{screening}
				onClose={() => (showHealthModal = false)}
				onSave={saveHealth}
			/>
		{/if}

		{#if showHouseholdModal}
			<EvacueeHouseholdModal
				show={showHouseholdModal}
				{evacuee}
				households={householdsQuery.data ?? []}
				memberCount={householdMembersFailed ? undefined : householdMembers.length}
				onClose={() => (showHouseholdModal = false)}
				onSave={saveHousehold}
			/>
		{/if}
	{/if}
{/if}
