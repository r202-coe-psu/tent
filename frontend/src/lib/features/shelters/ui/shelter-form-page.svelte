<script lang="ts">
	import { tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { superForm, defaults } from 'sveltekit-superforms';
	import { zod4 } from 'sveltekit-superforms/adapters';
	import {
		useShelter,
		useShelterActors,
		usePrepareSoftDelete,
		sheltersKeys,
		useCreateShelter,
		useUpdateShelter,
		useShelterActiveCloseJob,
		useShelterCloseJob,
		announceShelterCloseJob,
		isShelterCloseJobActive,
		needsShelterCloseModal,
		ShelterCloseDialog,
		type Shelter,
		type ShelterCloseJobView,
		type SiteKind,
		BasicInfoSection,
		ZonesSection,
		SiteFacilitiesSection,
		FoodDistributionSection,
		StoragePointsSection,
		UtilitiesSection,
		RiskSection,
		AdmissionPolicySection,
		LuggagePolicySection,
		ParkingPolicySection,
		ParkingPointsSection,
		EMPTY_ADMISSION_POLICY,
		EMPTY_LUGGAGE_POLICY,
		EMPTY_PARKING_POLICY,
		DEFAULT_SHELTER_FEATURE_FLAGS
	} from '$lib/features/shelters';
	import type { SubStorageItem } from '../domain/schema';
	import { sameSubStorage } from '../domain/storage-points';
	import {
		editsSubStorage,
		shelterFormSchema,
		withoutFormMeta,
		type ShelterForm
	} from '../domain/shelter-form';
	import { sectionProgress, type SectionId } from '../domain/section-progress';
	import {
		SHELTER_TAB_LABELS,
		SHELTER_TAB_SAVE_LABELS,
		applySavedTab,
		dirtyTabs,
		parseShelterTab,
		resetTab,
		shelterTabFields,
		tabPatchInput,
		tabsSavedTogether,
		type ShelterTabId
	} from '../domain/shelter-tabs';
	import { sumOpenZoneCapacity, withDefaultZone, makeDefaultZone } from '../domain/zone-capacity';
	import { ServiceRequestError } from '$lib/api/service';
	import type { ZoneTransitionResponse } from '../data/shelters.api';
	import {
		collectErrorMessagesForFields,
		findInvalidSectionIds,
		topLevelErrorKeys
	} from './shelter-form-validation';
	import ShelterActorsLine from './shelter-actors-line.svelte';
	import { auditLogKeys, EntityHistory } from '$lib/features/audit-log';
	import { authStore } from '$lib/stores/auth.svelte';
	import { isShelterManager, isSystemAdmin } from '$lib/auth/roles';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Building2 from '@lucide/svelte/icons/building-2';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import BookText from '@lucide/svelte/icons/book-text';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import UtensilsCrossed from '@lucide/svelte/icons/utensils-crossed';
	import Warehouse from '@lucide/svelte/icons/warehouse';
	import Zap from '@lucide/svelte/icons/zap';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import Car from '@lucide/svelte/icons/car';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import BackLink from '$lib/components/back-link.svelte';
	import { usePageHeader } from '$lib/components/page-header-context.svelte';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Save from '@lucide/svelte/icons/save';
	import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import { useMasterData, formatMasterLabelByCode } from '$lib/features/master-data';
	import { langState } from '$lib/states/i18n.svelte';
	import { isTabIncomplete, tabSummary } from '../domain/tab-summary';
	import { Button } from '$lib/components/ui/button/index.js';
	import { formatThaiDateTime } from '$lib/utils/date';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArchiveRestore from '@lucide/svelte/icons/archive-restore';
	import ShelterSoftDeleteDialog from './shelter-soft-delete-dialog.svelte';
	import ShelterRestoreDialog from './shelter-restore-dialog.svelte';
	import ShelterHardDeleteDialog from './shelter-hard-delete-dialog.svelte';
	import * as Alert from '$lib/components/ui/alert/index.js';

	let {
		id = '',
		isEdit,
		basePath,
		editBasePath,
		siteKind,
		stockedLotCount,
		stockReady,
		backLabel = 'กลับไปหน้าหลัก',
		deletedView = false,
		allowSoftDelete = false
	}: {
		id?: string;
		isEdit: boolean;
		basePath?: string;
		backLabel?: string;
		editBasePath?: string;
		siteKind?: SiteKind;
		stockedLotCount?: (pointId: string) => number;
		stockReady?: boolean;
		/**
		 * CR-277 FR-21: the SA's read-only view of a soft-deleted shelter — the form is disabled,
		 * nothing saves, and the header offers restore. Pass with `isEdit`.
		 */
		deletedView?: boolean;
		/** CR-277 FR-22: show "ลบศูนย์" to a system admin (only the system-management edit page). */
		allowSoftDelete?: boolean;
	} = $props();

	const resolvedBasePath = $derived(basePath ?? resolve('/portal'));
	const resolvedEditBasePath = $derived(editBasePath ?? resolvedBasePath);

	function handleCancelOrBack(e?: MouseEvent) {
		if (e) e.preventDefault();
		if (typeof window !== 'undefined' && window.history.length > 1) {
			window.history.back();
		} else {
			goto(resolvedBasePath);
		}
	}

	const shelterQuery = useShelter(
		() => id,
		() => true,
		() => deletedView
	);
	// A deleted shelter is not found on the regular reads, so its side panels stay off.
	const liveEdit = $derived(isEdit && !deletedView);
	const actorsQuery = useShelterActors(() => (liveEdit ? id : ''));
	const isSA = $derived(isSystemAdmin(authStore.user?.roles ?? []));
	let softDeleteOpen = $state(false);
	const prepareSoftDelete = usePrepareSoftDelete();

	/**
	 * CR-277 FR-23 (lead review on #1719): a shelter with people still in it cannot be deleted, so
	 * "ลบศูนย์" opens the close dialog right away (it lists who is left) instead of a delete dialog
	 * that can only point there. An empty shelter gets the delete confirmation.
	 */
	async function requestSoftDelete() {
		if (prepareSoftDelete.isPending) return;
		try {
			const preview = await prepareSoftDelete.mutateAsync(id);
			if (preview.total > 0) {
				toast.info(`ศูนย์นี้ยังมีผู้พักพิงอยู่ ${preview.total} คน ต้องปิดศูนย์ก่อนจึงจะลบได้`);
				closeDialogOpen = true;
				return;
			}
			softDeleteOpen = true;
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'ตรวจสอบผู้พักพิงในศูนย์ไม่สำเร็จ');
		}
	}
	let restoreOpen = $state(false);
	let hardDeleteOpen = $state(false);
	// `include_deleted=1` also answers a live shelter: the deleted badge, banner and restore follow
	// the doc, not the route, and a live shelter (restored elsewhere, or a hand-typed URL) goes to edit.
	const isDeleted = $derived(deletedView && !!shelterQuery.data?.deleted_at);
	$effect(() => {
		if (deletedView && shelterQuery.data && !shelterQuery.data.deleted_at) {
			goto(resolve(`/system-management/shelters/edit/${encodeURIComponent(id)}`), {
				replaceState: true
			});
		}
	});
	const createMutation = useCreateShelter();
	const updateMutation = useUpdateShelter();
	const queryClient = useQueryClient();

	// CR-219 FR-15: saving a not-yet-closed shelter as `closed` goes through the confirm modal
	// first; the form data waits here until the close request has finished.
	let closeDialogOpen = $state(false);
	// Measured heights of the pinned title and tab bars: they set the tab bar's sticky offset
	// and the scroll margin that keeps a scrolled-to section clear of both bars.
	let titleBarHeight = $state(0);
	let tabBarHeight = $state(0);

	// Which site-detail accordions are open. `open` follows this set rather than a constant: a
	// section re-renders whenever its progress badge changes (on every keystroke), and a constant
	// `open` then snapped a section the user had opened shut while they typed in it.
	const openSections = new SvelteSet<SectionId>(['area']);

	// The tab bar is pinned from `sm` up. Once it is stuck (the zero-height marker placed right
	// before it has scrolled above it), its tabs turn into whole cards with a rule under the bar,
	// so the content scrolling beneath does not run into tabs that were drawn to join the panel.
	let tabBarMarker = $state<HTMLElement | null>(null);
	let tabBarEl = $state<HTMLElement | null>(null);
	let tabBarStuck = $state(false);
	function measureTabBarStuck() {
		if (!tabBarMarker || !tabBarEl) return;
		tabBarStuck =
			tabBarMarker.getBoundingClientRect().top < tabBarEl.getBoundingClientRect().top - 1;
	}

	// See the page header effect below `superForm`.
	const pageHeader = usePageHeader();
	let pendingClose = $state.raw<{ tab: ShelterTabId; data: ShelterForm } | null>(null);
	const storedStatus = $derived(shelterQuery.data?.operation_status);

	// CR-219 FR-23: only SA / this shelter's manager may pick "closed" (create mode is unchanged).
	const canCloseShelter = $derived.by(() => {
		if (!isEdit) return true;
		const roles = authStore.user?.roles ?? [];
		return isSystemAdmin(roles) || isShelterManager(roles, id);
	});

	// CR-243 FR-28: a close job queued / running for this shelter (also one started before this
	// page was opened) — banner + the status select is locked. The job is polled so the page
	// notices when it ends (toast, FR-29) even when the dialog is closed.
	const activeCloseJobQuery = useShelterActiveCloseJob(
		() => id,
		() => liveEdit
	);
	const activeCloseJobId = $derived(activeCloseJobQuery.data?.job_id ?? null);
	const watchedCloseJob = useShelterCloseJob(
		() => id,
		() => activeCloseJobId,
		() => liveEdit && !!activeCloseJobId
	);
	const closeJobRunning = $derived(
		!!activeCloseJobId && (!watchedCloseJob.data || isShelterCloseJobActive(watchedCloseJob.data))
	);

	$effect(() => {
		const view = watchedCloseJob.data;
		if (!view || isShelterCloseJobActive(view)) return;
		// Job ended: toast once (the dialog may have done it already), refresh shelter + job state.
		announceShelterCloseJob(view);
		queryClient.invalidateQueries({ queryKey: sheltersKeys.detail(id) });
		queryClient.invalidateQueries({ queryKey: sheltersKeys.closeActive(id) });
		queryClient.invalidateQueries({ queryKey: auditLogKeys.all });
	});

	function revertOperationStatus() {
		if (storedStatus) $formData.operation_status = storedStatus;
	}

	function handleCloseCancel() {
		// FR-18: nothing was sent; put the select back to the stored value.
		pendingClose = null;
		revertOperationStatus();
	}

	type ShelterDoc = NonNullable<typeof shelterQuery.data>;

	function formValuesFromDoc(d: ShelterDoc): ShelterForm {
		const external = d.is_external === true;
		const zones = external ? (d.zones ?? []) : withDefaultZone(d.zones);
		return {
			name: d.name,
			site_kind: d.site_kind,
			operation_status: d.operation_status,
			is_external: external,
			external_url: d.external_url ?? null,
			name_short: d.name_short ?? null,
			operating_org: d.operating_org ?? null,
			delivery_note: d.delivery_note ?? null,
			shelter_type: d.shelter_type ?? null,
			floor_count: d.floor_count ?? null,
			project_level: d.project_level ?? null,
			location: d.location ?? {},
			contact: d.contact ?? {},
			municipality_zone: d.municipality_zone ?? null,
			community: d.community ?? null,
			address_no: d.address_no ?? null,
			village_no: d.village_no ?? null,
			subdistrict: d.subdistrict ?? null,
			district: d.district ?? null,
			province: d.province ?? null,
			postal_code: d.postal_code ?? null,
			key_personnel: d.key_personnel ?? { eoc_liaison: {}, medical_lead: {}, kitchen_lead: {} },
			capacity: external ? d.capacity || undefined : sumOpenZoneCapacity(zones),
			area_m2: d.area_m2 ?? null,
			area_type: (d.area_type ?? null) as Shelter['area_type'],
			facilities: withSplitShowers(d.facilities ?? {}),
			common_areas: d.common_areas ?? { sub_storage: [] },
			utilities: d.utilities ?? { communications: [] },
			risk: d.risk ?? {},
			zones,
			food_distribution_points: d.food_distribution_points ?? [],
			parking_points: d.parking_points ?? [],
			admission_policy: d.admission_policy ?? { ...EMPTY_ADMISSION_POLICY },
			luggage_policy: d.luggage_policy ?? { ...EMPTY_LUGGAGE_POLICY },
			parking_policy: d.parking_policy ?? { ...EMPTY_PARKING_POLICY },
			feature_flags: {
				...DEFAULT_SHELTER_FEATURE_FLAGS,
				...(d.feature_flags ?? {})
			},
			_rev: d._rev,
			_loaded_sub_storage: $state.snapshot(d.common_areas?.sub_storage ?? [])
		} as ShelterForm;
	}

	function withSplitShowers(facilities: NonNullable<ShelterDoc['facilities']>) {
		const showers = Number(facilities.showers) || 0;
		const split =
			facilities.showers_male != null ||
			facilities.showers_female != null ||
			facilities.showers_unisex != null;
		return showers > 0 && !split ? { ...facilities, showers_unisex: showers } : facilities;
	}

	const SHELTER_CONFLICT_MESSAGE =
		'ข้อมูลศูนย์ถูกแก้ไขโดยผู้อื่น โหลดข้อมูลล่าสุดให้แล้ว กรุณาแก้ไขซ้ำอีกครั้ง';

	let baseline = $state.raw<ShelterForm | null>(null);

	async function captureBaseline() {
		await tick();
		baseline = structuredClone($state.snapshot($formData)) as ShelterForm;
	}

	function seedForm(doc: ShelterDoc) {
		const values = formValuesFromDoc(doc);
		baseline = structuredClone(values);
		formData.set(values, { taint: 'untaint-all' });
		captureBaseline();
	}

	function reloadFromLatest() {
		const latest = queryClient.getQueryData<ShelterDoc>(sheltersKeys.detail(id));
		if (latest) seedForm(latest);
	}

	let savingTab = $state<ShelterTabId | null>(null);

	function saveEdit(tab: ShelterTabId, data: ShelterForm, rev = data._rev) {
		if (!baseline) return;
		const input = tabPatchInput(data, tab, {
			loadedSubStorage: data._loaded_sub_storage as SubStorageItem[] | undefined,
			baseline
		});
		savingTab = tab;
		updateMutation.mutate(
			{ code: id, input, rev },
			{
				onSuccess: (result) => {
					if ($formData._rev !== data._rev || !baseline) return;
					baseline = {
						...applySavedTab(baseline, data, tab),
						_rev: result.rev,
						_loaded_sub_storage:
							tab === 'service-points' && editsSubStorage(data)
								? structuredClone(data.common_areas?.sub_storage ?? [])
								: baseline._loaded_sub_storage
					};
					formData.update(
						(d) => ({
							...d,
							_rev: result.rev,
							_loaded_sub_storage:
								tab === 'service-points' && editsSubStorage(data)
									? structuredClone(data.common_areas?.sub_storage ?? [])
									: d._loaded_sub_storage
						}),
						{ taint: false }
					);
				},
				onError: (err) => {
					if (err instanceof ServiceRequestError && err.status === 409) reloadFromLatest();
				},
				onSettled: () => {
					savingTab = null;
				}
			}
		);
	}

	function handleZoneTransitioned(result: ZoneTransitionResponse) {
		const z = result.zone;
		const syncRev = !docIsNewer;
		const applyTo = (zones: ShelterForm['zones']) =>
			zones.map((zone) =>
				zone.code === z.code
					? {
							...zone,
							status: z.status,
							closed_at: z.closed_at,
							closed_by: z.closed_by,
							reopened_at: z.reopened_at,
							reopened_by: z.reopened_by,
							reason: z.reason
						}
					: zone
			);
		formData.update(
			(d) => {
				const zones = applyTo(d.zones);
				return {
					...d,
					zones,
					capacity: sumOpenZoneCapacity(zones),
					...(syncRev ? { _rev: result.rev } : {})
				};
			},
			{ taint: false }
		);
		if (baseline) {
			baseline = {
				...baseline,
				zones: applyTo(baseline.zones),
				capacity: result.capacity,
				...(syncRev ? { _rev: result.rev } : {})
			};
		}
	}

	async function handleCloseFinish(view: ShelterCloseJobView) {
		const pending = pendingClose;
		pendingClose = null;
		queryClient.invalidateQueries({ queryKey: sheltersKeys.closeActive(id) });
		if (view.status !== 'completed' || !view.closed || !pending) {
			revertOperationStatus();
			return;
		}
		const { tab, data } = pending;
		const fresh = await shelterQuery.refetch();
		if (
			tab === 'service-points' &&
			editsSubStorage(data) &&
			fresh.data &&
			!sameSubStorage(
				fresh.data.common_areas?.sub_storage,
				data._loaded_sub_storage as SubStorageItem[] | undefined
			)
		) {
			toast.error(SHELTER_CONFLICT_MESSAGE);
			reloadFromLatest();
			return;
		}
		saveEdit(tab, data, fresh.data?._rev ?? data._rev);
	}

	const TAB_META: Record<
		ShelterTabId,
		{
			icon: typeof MapPin;
			subtitle: string;
			active: string;
			iconActive: string;
			iconIdle: string;
			panel: string;
		}
	> = {
		general: {
			icon: Building2,
			subtitle: 'ศูนย์นี้คืออะไร อยู่ไหน ติดต่อใคร สถานะตอนนี้ และโซนที่พักกับความจุ',
			active: 'border-t-2 border-t-[#0A5C99] bg-sky-50',
			iconActive: 'bg-[#0A5C99] text-white',
			iconIdle: 'bg-sky-100 text-sky-700',
			panel: 'border-sky-200 bg-sky-50/70'
		},
		features: {
			icon: SlidersHorizontal,
			subtitle:
				'เปิด/ปิดฟีเจอร์ที่ศูนย์นี้ใช้ — หน้าสาธารณะ การส่งต่อ ตู้ Kiosk และขั้นตอนที่บันทึกตอนลงทะเบียน',
			active: 'border-t-2 border-t-violet-600 bg-violet-50',
			iconActive: 'bg-violet-600 text-white',
			iconIdle: 'bg-violet-100 text-violet-700',
			panel: 'border-violet-200 bg-violet-50/70'
		},
		'service-points': {
			icon: MapPin,
			subtitle: 'จุดแจกอาหาร จุดเก็บของ และจุดจอดรถภายในศูนย์',
			active: 'border-t-2 border-t-teal-600 bg-teal-50',
			iconActive: 'bg-teal-700 text-white',
			iconIdle: 'bg-teal-100 text-teal-700',
			panel: 'border-teal-200 bg-teal-50/70'
		},
		site: {
			icon: BookText,
			subtitle:
				'กรอกครั้งเดียว แก้น้อย — พื้นที่ใช้สอย ที่อยู่ บุคลากร ห้องน้ำและพื้นที่ส่วนกลาง สาธารณูปโภค ความเสี่ยง',
			active: 'border-t-2 border-t-amber-700 bg-amber-50',
			iconActive: 'bg-amber-700 text-white',
			iconIdle: 'bg-amber-100 text-amber-700',
			panel: 'border-amber-200 bg-amber-50/70'
		},
		policy: {
			icon: ShieldCheck,
			subtitle:
				'กติกาที่ศูนย์ใช้กับผู้เข้าพัก — การรับผู้พักพิงและกลุ่มเปราะบาง สัตว์เลี้ยง สัมภาระ และการจอดรถ',
			active: 'border-t-2 border-t-rose-700 bg-rose-50',
			iconActive: 'bg-rose-700 text-white',
			iconIdle: 'bg-rose-100 text-rose-700',
			panel: 'border-rose-200 bg-rose-50/70'
		},
		history: {
			icon: HistoryIcon,
			subtitle: 'การเปลี่ยนแปลงข้อมูลศูนย์ทุกแท็บ — ใคร แก้อะไร เมื่อไร',
			active: 'border-t-2 border-t-slate-600 bg-slate-50',
			iconActive: 'bg-slate-600 text-white',
			iconIdle: 'bg-slate-100 text-slate-600',
			panel: 'border-slate-200 bg-slate-50/70'
		}
	};

	let pendingTabParam = $state<string | null | undefined>(undefined);
	const tabParam = $derived(
		pendingTabParam === undefined ? page.url.searchParams.get('tab') : pendingTabParam
	);
	const activeTab = $derived.by(() => {
		const tab = parseShelterTab(tabParam);
		return visibleTabs.includes(tab) ? tab : 'general';
	});

	function navigateTab(value: string | null, replaceState: boolean) {
		pendingTabParam = value;
		const url = new URL(page.url);
		if (value === null) url.searchParams.delete('tab');
		else url.searchParams.set('tab', value);
		goto(url, { replaceState, keepFocus: true, noScroll: true }).finally(() => {
			if (pendingTabParam === value) pendingTabParam = undefined;
		});
	}

	const TAB_KEYS = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];

	async function onTabKeydown(event: KeyboardEvent, tab: ShelterTabId) {
		if (!TAB_KEYS.includes(event.key)) return;
		event.preventDefault();
		const count = visibleTabs.length;
		const index = visibleTabs.indexOf(tab);
		const nextIndex =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? count - 1
					: event.key === 'ArrowRight'
						? (index + 1) % count
						: (index - 1 + count) % count;
		const next = visibleTabs[nextIndex];
		selectTab(next);
		await tick();
		document.getElementById(`tab-${next}`)?.focus();
	}

	function selectTab(tab: ShelterTabId) {
		if (tab === activeTab && tabParam !== null) return;
		navigateTab(tab, true);
	}

	let showValidationSummary = $state(false);

	const form = superForm(defaults(zod4(shelterFormSchema)), {
		SPA: true,
		dataType: 'json',
		validators: zod4(shelterFormSchema),
		resetForm: false,
		invalidateAll: false,
		onSubmit: () => {
			syncDerivedFields();
		},
		onUpdate: async ({ form: validated, cancel }) => {
			if (isEdit) {
				cancel();
				return;
			}
			if (!validated.valid) {
				showValidationSummary = true;
				await revealValidationIssues(validated.errors);
				return;
			}

			showValidationSummary = false;
			createMutation.mutate(withoutFormMeta(validated.data), {
				onSuccess: (result) => {
					if (result?.code) {
						goto(`${resolvedEditBasePath}/edit/${encodeURIComponent(result.code)}`);
					}
				}
			});
		}
	});

	const { form: formData, submitting, enhance, errors, isTainted, tainted } = form;

	// Under the back-office layout the header shows "จัดการศูนย์พักพิง / <name>" and this page drops
	// its own back link (back-office has no shelter list to return to); elsewhere it keeps it.
	$effect(() => {
		if (!pageHeader) return;
		pageHeader.crumb = isEdit ? $formData.name || id || null : 'สร้างศูนย์พักพิงใหม่';
		return () => {
			pageHeader.crumb = null;
		};
	});

	const isExternal = $derived($formData.is_external === true);

	const showHistoryTab = $derived(liveEdit && !!id && canCloseShelter);
	const visibleTabs = $derived<ShelterTabId[]>([
		...((isExternal
			? ['general']
			: ['general', 'features', 'service-points', 'site', 'policy']) as ShelterTabId[]),
		...(showHistoryTab ? (['history'] as ShelterTabId[]) : [])
	]);

	const mobileMenuMode = $derived(isEdit && visibleTabs.length > 1);
	const showMobileMenu = $derived(mobileMenuMode && tabParam === null);

	function openSection(tab: ShelterTabId) {
		navigateTab(tab, false);
		window.scrollTo({ top: 0 });
	}

	function backToMenu() {
		navigateTab(null, true);
		window.scrollTo({ top: 0 });
	}

	const siteKindQuery = useMasterData(() => 'site_kind');
	const siteKindLabel = $derived.by(() => {
		const items = siteKindQuery.data?.items ?? [];
		const code = $formData.site_kind;
		return items.some((item) => item.code === code)
			? formatMasterLabelByCode(code, items, langState.current)
			: '';
	});

	const zoneTotals = $derived(sumOpenZoneCapacity($formData.zones));
	const zonesIncomplete = $derived(
		!isExternal &&
			($formData.zones.length === 0 || $formData.zones.some((z) => !(Number(z.capacity) > 0)))
	);

	function syncDerivedFields() {
		if (isExternal) {
			$formData.zones = [];
		} else {
			$formData.capacity = zoneTotals;
		}
	}

	const tabFields = $derived(shelterTabFields(isExternal));

	const invalidTabIds = $derived.by(() =>
		showValidationSummary ? findInvalidSectionIds($errors, tabFields) : []
	);

	const dirtyTabIds = $derived(isEdit ? dirtyTabs($formData, baseline) : []);

	if (!$formData.location) $formData.location = {};
	if (!$formData.contact) $formData.contact = {};
	if (!$formData.key_personnel)
		$formData.key_personnel = { eoc_liaison: {}, medical_lead: {}, kitchen_lead: {} };
	if (!$formData.admission_policy) $formData.admission_policy = { ...EMPTY_ADMISSION_POLICY };
	if (!$formData.luggage_policy) $formData.luggage_policy = { ...EMPTY_LUGGAGE_POLICY };
	if (!$formData.parking_policy) $formData.parking_policy = { ...EMPTY_PARKING_POLICY };
	if (!$formData.feature_flags) $formData.feature_flags = { ...DEFAULT_SHELTER_FEATURE_FLAGS };
	if (!$formData.food_distribution_points) $formData.food_distribution_points = [];
	if (!$formData.parking_points) $formData.parking_points = [];

	$effect.pre(() => {
		if (!isEdit && siteKind && !$formData.site_kind) $formData.site_kind = siteKind;
		if (!isEdit && !isExternal && $formData.zones.length === 0) {
			$formData.zones = [makeDefaultZone()];
		}
	});

	const docIsNewer = $derived(!!shelterQuery.data && shelterQuery.data._rev !== $formData._rev);
	const hasUnsavedEdits = $derived(
		$formData._rev !== undefined && (isEdit ? dirtyTabIds.length > 0 : isTainted($tainted))
	);
	const showNewerDocNotice = $derived(docIsNewer && hasUnsavedEdits);

	$effect(() => {
		if (shelterQuery.data && docIsNewer && !hasUnsavedEdits) seedForm(shelterQuery.data);
	});

	const isPending = $derived(isEdit ? updateMutation.isPending : createMutation.isPending);
	const isLoading = $derived(isEdit ? shelterQuery.isLoading : false);
	const isError = $derived(isEdit ? shelterQuery.isError : false);
	const errorMessage = $derived(isEdit ? (shelterQuery.error?.message ?? '') : '');

	async function revealValidationIssues(
		formErrors: unknown,
		onlyTabs: readonly ShelterTabId[] | null = null
	) {
		const invalidIds = findInvalidSectionIds(formErrors, tabFields).filter(
			(tab) => !onlyTabs || onlyTabs.includes(tab as ShelterTabId)
		);
		const first = invalidIds[0] as ShelterTabId | undefined;
		if (first && first !== activeTab) {
			selectTab(first);
			await tick();
		}
		await tick();

		document.querySelectorAll<HTMLDetailsElement>('#shelter-form details').forEach((el) => {
			if (el.querySelector('[aria-invalid="true"]')) el.open = true;
		});

		const firstInvalid = document.querySelector<HTMLElement>(
			'#shelter-form [role="tabpanel"]:not([hidden]) [aria-invalid="true"]'
		);
		firstInvalid?.focus();
		firstInvalid?.scrollIntoView({ behavior: 'smooth', block: 'center' });

		const labels = invalidIds.map((tab) => SHELTER_TAB_LABELS[tab as ShelterTabId]);
		const messages = invalidIds.flatMap((tab) =>
			collectErrorMessagesForFields(formErrors, tab, tabFields)
		);
		const description: string[] = [];
		if (labels.length > 0) description.push(`แท็บที่ต้องแก้: ${labels.join(', ')}`);
		if (messages.length > 0) {
			description.push(messages.slice(0, 4).join('\n'));
			if (messages.length > 4) description.push(`และอีก ${messages.length - 4} รายการ`);
		}
		toast.error('กรุณากรอกข้อมูลให้ครบถ้วนและถูกต้อง', {
			description: description.length > 0 ? description.join('\n') : undefined,
			duration: 8000
		});
	}

	async function saveTab(tab: ShelterTabId) {
		if (!isEdit || !baseline || isPending) return;
		syncDerivedFields();
		const result = await form.validateForm({ update: false });
		const invalidHere = findInvalidSectionIds(result.errors, tabFields).some((id) =>
			tabsSavedTogether(tab).includes(id as ShelterTabId)
		);
		if (invalidHere) {
			showValidationSummary = true;
			await form.validateForm({ update: true });
			await revealValidationIssues({ ...(result.errors as object) }, tabsSavedTogether(tab));
			return;
		}
		showValidationSummary = false;
		const data = (
			result.valid ? result.data : structuredClone($state.snapshot($formData))
		) as ShelterForm;

		if (tab === 'general' && needsShelterCloseModal(storedStatus, data.operation_status)) {
			pendingClose = { tab, data };
			closeDialogOpen = true;
			return;
		}
		saveEdit(tab, data);
	}

	function cancelTabEdits(tab: ShelterTabId) {
		if (!baseline) return;
		formData.update((d) => resetTab(d, baseline!, tab), { taint: false });
		showValidationSummary = false;
	}

	function lastSavedLabel(iso: string | undefined) {
		if (!iso) return '';
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return '';
		return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(
			date
		);
	}

	const lastSaved = $derived(lastSavedLabel(shelterQuery.data?.updated_at));

	const addressLine = $derived(
		[
			$formData.subdistrict && `ต.${$formData.subdistrict}`,
			$formData.district && `อ.${$formData.district}`,
			$formData.province && `จ.${$formData.province}`
		]
			.filter(Boolean)
			.join(' ')
	);

	const statusBadgeConfig = $derived.by(() => {
		const status = $formData.operation_status;
		switch (status) {
			case 'active':
				return {
					label: 'เปิดรับผู้พักพิง (Active)',
					classes: 'border border-emerald-200 bg-emerald-50 text-emerald-900',
					dot: 'bg-emerald-500'
				};
			case 'full_capacity':
				return {
					label: 'เต็มความจุ (Full)',
					classes: 'border border-amber-200 bg-amber-50 text-amber-900',
					dot: 'bg-amber-500'
				};
			case 'cancelled':
				return {
					label: 'ยกเลิกศูนย์ (Cancelled)',
					classes: 'border border-red-200 bg-red-50 text-red-900',
					dot: 'bg-red-500'
				};
			case 'closed':
				return {
					label: 'ปิดศูนย์ (Closed)',
					classes: 'border border-slate-200 bg-slate-100 text-slate-700',
					dot: 'bg-slate-400'
				};
			case 'unknown':
				return {
					label: 'ไม่ทราบสถานะ (Unknown)',
					classes: 'border border-slate-300 bg-slate-100 text-slate-700',
					dot: 'bg-slate-400'
				};
			case 'standby':
			default:
				return {
					label: 'กำลังเตรียมการ (Standby)',
					classes: 'border border-sky-200 bg-sky-50 text-sky-900',
					dot: 'bg-sky-500'
				};
		}
	});

	function onFormKeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		if (event.key === 'Enter' && target?.tagName !== 'TEXTAREA') {
			event.preventDefault();
		}
	}

	type ServiceSub = 'food' | 'storage' | 'parking';
	let serviceSub = $state<ServiceSub>('food');
	const SERVICE_SUBS: { id: ServiceSub; label: string; icon: typeof MapPin }[] = [
		{ id: 'food', label: 'จุดแจกอาหาร', icon: UtensilsCrossed },
		{ id: 'storage', label: 'จุดเก็บของ / คลัง', icon: Warehouse },
		{ id: 'parking', label: 'จุดจอดรถ', icon: Car }
	];
</script>

{#snippet tabHeader(tab: ShelterTabId)}
	{@const dirty = dirtyTabIds.includes(tab)}
	{@const linkedDirty = tabsSavedTogether(tab).filter(
		(other) => other !== tab && dirtyTabIds.includes(other)
	)}
	{@const saving = savingTab === tab && isPending}
	<div
		class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4"
	>
		<div class="min-w-0">
			<h2 class="text-lg font-bold text-[#0A2647]">{SHELTER_TAB_LABELS[tab]}</h2>
			<p class="text-xs text-slate-500">{TAB_META[tab].subtitle}</p>
		</div>
		{#if liveEdit && tab !== 'history'}
			<div class="flex flex-wrap items-center gap-2.5">
				<span class="inline-flex items-center gap-1.5 text-xs text-slate-500">
					<span
						class="h-2 w-2 rounded-full {dirty ? 'bg-amber-500' : 'bg-slate-300'}"
						aria-hidden="true"
					></span>
					{dirty
						? 'มีการแก้ไขที่ยังไม่บันทึก'
						: lastSaved
							? `บันทึกล่าสุด ${lastSaved}`
							: 'ยังไม่มีการแก้ไข'}
				</span>
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={!dirty || isPending}
					onclick={() => cancelTabEdits(tab)}
				>
					ยกเลิกการแก้ไข
				</Button>
				<Button
					type="button"
					size="sm"
					class="gap-2 bg-[#0A2647] text-white hover:bg-[#051930]"
					disabled={!dirty || isPending || (tab === 'general' && zonesIncomplete)}
					onclick={() => saveTab(tab)}
					data-testid="save-{tab}"
				>
					{#if saving}
						<Loader2 class="h-4 w-4 animate-spin" />
						<span>กำลังบันทึก...</span>
					{:else}
						<Save class="h-4 w-4" />
						<span>{SHELTER_TAB_SAVE_LABELS[tab]}</span>
					{/if}
				</Button>
			</div>
			{#if linkedDirty.length > 0}
				<p class="w-full text-xs text-amber-700" data-testid="linked-tab-note-{tab}">
					บันทึกหรือยกเลิกที่แท็บนี้มีผลกับแท็บ「{linkedDirty
						.map((other) => SHELTER_TAB_LABELS[other])
						.join('、')}」ด้วย เพราะสวิตช์ฟีเจอร์กับนโยบายต้องตรงกัน
				</p>
			{/if}
		{/if}
	</div>
{/snippet}

{#snippet accordion(
	accId: SectionId,
	title: string,
	Icon: typeof MapPin,
	content: import('svelte').Snippet
)}
	{@const progress = sectionProgress($formData, accId)}
	<details
		class="group border-b border-slate-100 last:border-b-0"
		open={openSections.has(accId)}
		ontoggle={(event) => {
			if (event.currentTarget.open) openSections.add(accId);
			else openSections.delete(accId);
		}}
		data-testid="site-accordion-{accId}"
	>
		<summary
			class="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 hover:bg-slate-50/70 sm:px-5 [&::-webkit-details-marker]:hidden"
		>
			<ChevronDown
				class="h-4 w-4 shrink-0 text-slate-500 transition-transform group-not-open:-rotate-90"
			/>
			<span
				class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"
			>
				<Icon class="h-4 w-4" />
			</span>
			<span class="min-w-0 flex-1 text-sm font-bold text-[#0A2647]">{title}</span>
			<span
				class="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums {progress.filled ===
				progress.total
					? 'bg-emerald-50 text-emerald-700'
					: 'bg-amber-50 text-amber-700'}"
				data-testid="site-accordion-progress-{accId}"
				title="กรอกแล้ว {progress.filled} จาก {progress.total} ช่อง"
			>
				{progress.filled}/{progress.total}
			</span>
		</summary>
		<fieldset disabled={deletedView} class="min-w-0 space-y-4 px-4 pt-1 pb-5 sm:px-5">
			{@render content()}
		</fieldset>
	</details>
{/snippet}

<svelte:window onscroll={measureTabBarStuck} onresize={measureTabBarStuck} />

<main
	class="min-h-screen max-w-full overflow-x-clip bg-white text-slate-800 antialiased"
	style:--shelter-title-h="{titleBarHeight}px"
	style:--shelter-form-sticky-top="calc(var(--bo-sticky-top) + {titleBarHeight + tabBarHeight}px)"
	style:--shelter-form-scroll-mt="calc(var(--bo-sticky-top) + {titleBarHeight + tabBarHeight}px +
	0.5rem)"
>
	<!-- The back link and the description lines scroll away; the title bar and (below) the
	     tab bar stay pinned under the back-office header from `sm` up. -->
	<div class="bg-white">
		<!-- The phone section menu has its own back link (#1690): one is enough. -->
		<div
			class={[
				'mx-auto max-w-7xl px-4 pt-3 sm:px-6 sm:pt-3.5 lg:px-8',
				showMobileMenu && 'hidden md:block'
			]}
			data-testid="shelter-page-back"
		>
			{#if !pageHeader}
				<BackLink href={resolvedBasePath} label={backLabel} class="-ml-3" />
			{/if}
		</div>
	</div>
	<header
		bind:clientHeight={titleBarHeight}
		class={[
			'z-20 bg-white sm:sticky sm:top-[var(--bo-sticky-top)]',
			mobileMenuMode && 'hidden md:block'
		]}
	>
		<div class="mx-auto max-w-7xl px-4 py-1.5 sm:px-6 lg:px-8">
			<div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
				<div class="min-w-0 flex-1">
					<div class="flex flex-wrap items-center gap-2">
						<h1 class="text-lg leading-snug font-bold tracking-tight text-[#0A2647] sm:text-2xl">
							{isEdit ? $formData.name || 'แก้ไขข้อมูลศูนย์พักพิง' : 'สร้างศูนย์พักพิงใหม่'}
						</h1>
						{#if isEdit}
							<span
								class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold {statusBadgeConfig.classes}"
							>
								<span class="h-1.5 w-1.5 rounded-full {statusBadgeConfig.dot}"></span>
								<span>{statusBadgeConfig.label}</span>
							</span>
						{/if}
						{#if isDeleted}
							<span
								class="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-900"
								data-testid="deleted-badge"
							>
								<Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
								<span>ถูกลบแล้ว</span>
							</span>
						{/if}
					</div>
				</div>
				<div
					class="flex flex-wrap items-center gap-2.5 pt-0.5 sm:shrink-0 sm:flex-nowrap sm:justify-end sm:pt-0"
				>
					{#if isDeleted && isSA}
						<Button
							type="button"
							class="btn-primary-brand min-h-11 gap-1.5 sm:min-h-9"
							onclick={() => (restoreOpen = true)}
							data-testid="restore-shelter"
						>
							<ArchiveRestore class="h-4 w-4" aria-hidden="true" />
							<span>กู้คืนศูนย์</span>
						</Button>
						<Button
							type="button"
							class="btn-destructive-brand min-h-11 gap-1.5 sm:min-h-9"
							onclick={() => (hardDeleteOpen = true)}
							data-testid="hard-delete-shelter"
						>
							<Trash2 class="h-4 w-4" aria-hidden="true" />
							<span>ลบถาวร</span>
						</Button>
					{/if}
					{#if liveEdit && allowSoftDelete && isSA && shelterQuery.data}
						<Button
							type="button"
							class="btn-destructive-brand min-h-11 gap-1.5 sm:min-h-9"
							onclick={requestSoftDelete}
							disabled={prepareSoftDelete.isPending}
							data-testid="soft-delete-shelter"
						>
							{#if prepareSoftDelete.isPending}<Loader2
									class="h-4 w-4 animate-spin"
									aria-hidden="true"
								/>{:else}<Trash2 class="h-4 w-4" aria-hidden="true" />{/if}
							<span>ลบศูนย์</span>
						</Button>
					{/if}
					{#if liveEdit && id}
						<a
							href={resolve(
								`/back-office/shelters/readiness/${encodeURIComponent(id)}` as '/back-office/shelters'
							)}
							class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-center text-sm font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50 sm:flex-none"
						>
							<ClipboardCheck class="h-4 w-4 text-slate-600" />
							<span>แบบประเมินความพร้อม</span>
						</a>
					{/if}
					{#if !isEdit}
						<a
							href={resolvedBasePath}
							onclick={handleCancelOrBack}
							class="flex-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-center text-sm font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 sm:flex-none"
						>
							ยกเลิก
						</a>
						<Button
							type="submit"
							form="shelter-form"
							disabled={$submitting || isPending}
							class="flex-1 gap-2 rounded-lg bg-[#0A2647] px-4 py-2 text-sm font-semibold text-white shadow-2xs transition hover:bg-[#051930] sm:flex-none"
						>
							{#if isPending}
								<Loader2 class="h-4 w-4 animate-spin" />
								<span>กำลังบันทึก...</span>
							{:else}
								<Save class="h-4 w-4" />
								<span>บันทึกข้อมูล</span>
							{/if}
						</Button>
					{/if}
				</div>
			</div>
		</div>
	</header>
	<div class={['bg-white', mobileMenuMode && 'hidden md:block']}>
		<div class="mx-auto max-w-7xl space-y-0.5 px-4 pb-3 sm:px-6 sm:pb-3.5 lg:px-8">
			<p class="text-xs leading-relaxed text-slate-500">
				{#if isEdit}
					{id}{addressLine ? ` · ${addressLine}` : ''}{!isExternal
						? ` · ความจุรวม ${zoneTotals} คน (${$formData.zones.length} โซน)`
						: ''}
				{:else}
					กรอกข้อมูลศูนย์พักพิงและกำหนดนโยบายเพื่อขึ้นทะเบียนในระบบ
				{/if}
			</p>
			{#if isEdit && actorsQuery.data}
				<ShelterActorsLine actors={actorsQuery.data} />
			{/if}
		</div>
	</div>

	{#if isLoading}
		<div class="flex items-center justify-center py-24 text-slate-500">
			<Loader2 class="mr-2 h-5 w-5 animate-spin text-[#0284C7]" />
			<span>กำลังโหลดข้อมูลศูนย์พักพิง...</span>
		</div>
	{:else if isError}
		<div
			class="mx-auto my-16 max-w-md space-y-3 rounded-2xl border border-red-200 bg-white p-8 text-center shadow-xs"
		>
			<AlertCircle class="mx-auto h-8 w-8 text-red-600" />
			<h2 class="text-base font-bold text-slate-900">เกิดข้อผิดพลาดในการดึงข้อมูล</h2>
			<p class="text-xs text-slate-500">{errorMessage}</p>
			<a
				href={resolvedBasePath}
				class="inline-block rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
			>
				{backLabel}
			</a>
		</div>
	{:else}
		<div class="mx-auto max-w-7xl px-4 pt-2 pb-6 sm:px-6 lg:px-8">
			{#if showNewerDocNotice}
				<Alert.Root class="mb-4 border-sky-200 bg-sky-50 text-sky-900" role="status">
					<RefreshCw />
					<Alert.Title>มีข้อมูลใหม่</Alert.Title>
					<Alert.Description class="text-sky-900/80">
						ข้อมูลศูนย์นี้ถูกแก้ไขโดยผู้อื่น ข้อมูลที่คุณแก้ยังไม่ถูกแทนที่
						โหลดข้อมูลล่าสุดจะทำให้การแก้ไขที่ยังไม่ได้บันทึกหายไป
					</Alert.Description>
					<Alert.Action>
						<Button type="button" size="sm" variant="outline" onclick={reloadFromLatest}>
							โหลดข้อมูลล่าสุด
						</Button>
					</Alert.Action>
				</Alert.Root>
			{/if}
			{#if isDeleted}
				<Alert.Root class="mb-4 border-red-200 bg-red-50 text-red-900" role="status">
					<Trash2 />
					<Alert.Title>ศูนย์นี้ถูกลบแล้ว · ดูได้อย่างเดียว</Alert.Title>
					<Alert.Description class="text-red-900/80">
						ลบเมื่อ {formatThaiDateTime(shelterQuery.data?.deleted_at)}.
						กู้คืนศูนย์เพื่อแก้ไขข้อมูลหรือใช้งานต่อ
					</Alert.Description>
				</Alert.Root>
			{/if}
			{#if isEdit && closeJobRunning}
				<Alert.Root
					class="mb-4 border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 has-data-[slot=alert-action]:pr-4 sm:has-data-[slot=alert-action]:pr-40"
					role="status"
				>
					<Loader2 class="animate-spin" />
					<Alert.Title>กำลังปิดศูนย์…</Alert.Title>
					<Alert.Description class="text-amber-900/80">
						ระบบกำลังเช็คเอาต์ผู้พักพิงในศูนย์นี้ ระหว่างนี้เปลี่ยนสถานะศูนย์ไม่ได้
						งานจะทำต่อจนเสร็จแม้ปิดหน้านี้
					</Alert.Description>
					<!-- Centred on the card's height like the tab header actions, not pinned to its corner;
					     on a phone it sits under the text instead of squeezing it. -->
					<Alert.Action
						class="static col-start-2 mt-2 sm:absolute sm:top-1/2 sm:right-4 sm:mt-0 sm:-translate-y-1/2"
					>
						<Button
							type="button"
							size="sm"
							variant="outline"
							class="border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
							onclick={() => (closeDialogOpen = true)}
							data-testid="close-job-progress"
						>
							ดูความคืบหน้า
						</Button>
					</Alert.Action>
				</Alert.Root>
			{/if}

			{#if showMobileMenu}
				<div class="space-y-5 md:hidden" data-testid="shelter-mobile-menu">
					<div>
						<BackLink href={resolvedBasePath} label={backLabel} class="-ml-3" />
						<h1 class="mt-1 text-3xl font-bold tracking-tight text-[#0A2647]">ศูนย์พักพิง</h1>
					</div>
					<div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
						<div class="flex items-start gap-3">
							<span
								class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sky-50 text-[#0A5C99]"
							>
								<Building2 class="h-6 w-6" />
							</span>
							<div class="min-w-0 flex-1 space-y-1.5">
								<p class="text-base leading-snug font-bold text-[#0A2647]">
									{$formData.name || 'ศูนย์พักพิง'}
								</p>
								<p class="text-xs text-slate-500">
									{[id, siteKindLabel, !isExternal ? `${zoneTotals} คน` : null]
										.filter(Boolean)
										.join(' · ')}
								</p>
								<span
									class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold {statusBadgeConfig.classes}"
								>
									<span class="h-1.5 w-1.5 rounded-full {statusBadgeConfig.dot}"></span>
									<span>{statusBadgeConfig.label}</span>
								</span>
							</div>
						</div>
						{#if isDeleted && isSA}
							<div class="mt-3 space-y-2 border-t border-slate-100 pt-3">
								<p class="text-sm font-semibold text-red-900">
									ศูนย์นี้ถูกลบแล้ว · ดูได้อย่างเดียว
								</p>
								<Button
									type="button"
									class="btn-primary-brand min-h-11 w-full gap-1.5"
									onclick={() => (restoreOpen = true)}
								>
									<ArchiveRestore class="h-4 w-4" aria-hidden="true" />
									<span>กู้คืนศูนย์</span>
								</Button>
								<Button
									type="button"
									class="btn-destructive-brand min-h-11 w-full gap-1.5"
									onclick={() => (hardDeleteOpen = true)}
								>
									<Trash2 class="h-4 w-4" aria-hidden="true" />
									<span>ลบถาวร</span>
								</Button>
							</div>
						{:else if id}
							<div class="mt-3 border-t border-slate-100 pt-3">
								<a
									href={resolve(
										`/back-office/shelters/readiness/${encodeURIComponent(id)}` as '/back-office/shelters'
									)}
									class="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
								>
									<ClipboardCheck class="h-4 w-4 text-slate-600" />
									<span>แบบประเมินความพร้อม</span>
								</a>
								<!-- CR-277 FR-22: the header (and its delete button) is desktop-only here. -->
								{#if liveEdit && allowSoftDelete && isSA && shelterQuery.data}
									<Button
										type="button"
										class="btn-destructive-brand mt-2 min-h-11 w-full gap-1.5"
										onclick={requestSoftDelete}
										disabled={prepareSoftDelete.isPending}
										data-testid="soft-delete-shelter-mobile"
									>
										{#if prepareSoftDelete.isPending}<Loader2
												class="h-4 w-4 animate-spin"
												aria-hidden="true"
											/>{:else}<Trash2 class="h-4 w-4" aria-hidden="true" />{/if}
										<span>ลบศูนย์</span>
									</Button>
								{/if}
							</div>
						{/if}
					</div>
					<ul
						class="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
					>
						{#each visibleTabs as tab (tab)}
							{@const meta = TAB_META[tab]}
							{@const Icon = meta.icon}
							{@const dirty = dirtyTabIds.includes(tab)}
							{@const invalid = invalidTabIds.includes(tab)}
							<li>
								<button
									type="button"
									onclick={() => openSection(tab)}
									class="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
									data-testid="mobile-section-{tab}"
								>
									<span
										class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg {meta.iconActive}"
									>
										<Icon class="h-5 w-5" />
									</span>
									<span class="min-w-0 flex-1">
										<span class="block text-sm font-bold text-[#0A2647]">
											{SHELTER_TAB_LABELS[tab]}
										</span>
										<span class="block text-xs leading-snug text-slate-500">
											{tabSummary($formData, tab)}
										</span>
									</span>
									{#if invalid}
										<AlertCircle class="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
										<span class="sr-only">มีข้อมูลที่ต้องแก้ไข</span>
									{:else if dirty}
										<span class="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true"
										></span>
										<span class="sr-only">มีการแก้ไขที่ยังไม่บันทึก</span>
									{/if}
									{#if isTabIncomplete($formData, tab)}
										<span
											class="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-200"
											data-testid="mobile-section-incomplete-{tab}"
										>
											ยังไม่ครบ
										</span>
									{/if}
									<ChevronRight class="h-4 w-4 shrink-0 text-slate-400" />
								</button>
							</li>
						{/each}
					</ul>
				</div>
			{:else if mobileMenuMode}
				<button
					type="button"
					onclick={backToMenu}
					class="mb-3 -ml-1 inline-flex max-w-full cursor-pointer items-center gap-1 text-sm font-semibold text-[#0A2647] md:hidden"
					data-testid="mobile-back-to-menu"
				>
					<ChevronLeft class="h-4 w-4 shrink-0" />
					<span class="truncate">{$formData.name || 'ศูนย์พักพิง'}</span>
				</button>
			{/if}

			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<form id="shelter-form" method="POST" novalidate use:enhance onkeydown={onFormKeydown}>
				{#if visibleTabs.length > 1}
					<div bind:this={tabBarMarker} aria-hidden="true"></div>
					<div
						bind:this={tabBarEl}
						bind:clientHeight={tabBarHeight}
						class={[
							'z-10 bg-white pt-2 transition-shadow sm:sticky sm:top-[calc(var(--bo-sticky-top)+var(--shelter-title-h))]',
							tabBarStuck && '-mb-2 border-b border-slate-200 pb-2 shadow-sm',
							mobileMenuMode && 'hidden md:block'
						]}
					>
						<div
							role="tablist"
							aria-label="หมวดข้อมูลศูนย์พักพิง"
							class={[
								'grid grid-cols-2 gap-2 sm:grid-cols-3',
								visibleTabs.length > 5 ? 'xl:grid-cols-6' : 'xl:grid-cols-5'
							]}
						>
							{#each visibleTabs as tab (tab)}
								{@const meta = TAB_META[tab]}
								{@const Icon = meta.icon}
								{@const isActive = activeTab === tab}
								{@const dirty = dirtyTabIds.includes(tab)}
								{@const invalid = invalidTabIds.includes(tab)}
								<button
									type="button"
									role="tab"
									id="tab-{tab}"
									aria-selected={isActive}
									aria-controls="panel-{tab}"
									tabindex={isActive ? 0 : -1}
									onclick={() => selectTab(tab)}
									onkeydown={(event) => onTabKeydown(event, tab)}
									class={[
										'relative flex cursor-pointer items-center gap-3 border px-4 py-3 text-left text-sm font-semibold transition',
										tabBarStuck ? 'rounded-xl' : 'rounded-xl xl:rounded-b-none xl:border-b-0',
										isActive
											? `${meta.active} border-slate-200 text-[#0A2647]`
											: 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
									]}
								>
									<span
										class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg {isActive
											? meta.iconActive
											: meta.iconIdle}"
									>
										<Icon class="h-5 w-5" />
									</span>
									<span class="min-w-0 flex-1 leading-snug">{SHELTER_TAB_LABELS[tab]}</span>
									{#if invalid}
										<AlertCircle class="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
										<span class="sr-only">มีข้อมูลที่ต้องแก้ไข</span>
									{:else if dirty}
										<span
											class="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500"
											data-testid="tab-dirty-{tab}"
											aria-hidden="true"
										></span>
										<span class="sr-only">มีการแก้ไขที่ยังไม่บันทึก</span>
									{/if}
								</button>
							{/each}
						</div>
					</div>
				{/if}

				<div
					class={[
						'border p-2.5 sm:p-5',
						TAB_META[activeTab].panel,
						visibleTabs.length > 1 ? 'mt-3 rounded-xl xl:mt-0 xl:rounded-t-none' : 'rounded-xl',
						showMobileMenu && 'hidden md:block'
					]}
				>
					{#if showValidationSummary && invalidTabIds.length > 0}
						<div
							class="mb-4 rounded-xl border border-destructive/25 bg-destructive/5 p-4 text-sm text-destructive"
							role="alert"
						>
							<div class="flex items-start gap-2">
								<AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
								<div class="min-w-0 flex-1 space-y-2">
									<p class="font-semibold">ยังมีข้อมูลที่ต้องกรอกหรือแก้ไข</p>
									<ul class="flex flex-wrap gap-2">
										{#each invalidTabIds as tabId (tabId)}
											<li>
												<button
													type="button"
													onclick={() => selectTab(tabId as ShelterTabId)}
													class={[
														'cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition',
														activeTab === tabId
															? 'border-destructive bg-destructive text-white'
															: 'border-destructive/30 bg-background text-destructive hover:bg-destructive/10'
													]}
												>
													{SHELTER_TAB_LABELS[tabId as ShelterTabId]}
												</button>
											</li>
										{/each}
									</ul>
									{#if topLevelErrorKeys($errors).length > 0}
										<ul class="list-disc space-y-1 pl-5 text-destructive/90">
											{#each collectErrorMessagesForFields($errors, activeTab, tabFields) as msg (msg)}
												<li>{msg}</li>
											{/each}
										</ul>
									{/if}
								</div>
							</div>
						</div>
					{/if}

					<div
						role="tabpanel"
						id="panel-general"
						aria-labelledby="tab-general"
						hidden={activeTab !== 'general'}
						class="space-y-4"
					>
						{@render tabHeader('general')}
						<fieldset
							disabled={deletedView}
							class="min-w-0 space-y-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
						>
							<BasicInfoSection
								{form}
								{formData}
								part="general"
								canClose={canCloseShelter}
								storedStatus={isEdit ? storedStatus : undefined}
								isSystemAdmin={isSystemAdmin(authStore.user?.roles ?? [])}
								{isEdit}
								statusLocked={closeJobRunning}
								disabled={deletedView}
							/>
						</fieldset>
						{#if isExternal}
							<fieldset
								disabled={deletedView}
								class="min-w-0 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
								data-testid="external-address"
							>
								<BasicInfoSection
									{form}
									{formData}
									part="address"
									{isEdit}
									disabled={deletedView}
								/>
							</fieldset>
						{/if}
						{#if !isExternal}
							<fieldset
								disabled={deletedView}
								class="min-w-0 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
							>
								<ZonesSection
									{form}
									{formData}
									shelterCode={isEdit ? id : ''}
									savedZoneCodes={(shelterQuery.data?.zones ?? []).map((zone) => zone.code)}
									onZoneTransitioned={handleZoneTransitioned}
								/>
							</fieldset>
						{/if}
					</div>

					{#if !isExternal}
						<div
							role="tabpanel"
							id="panel-features"
							aria-labelledby="tab-features"
							hidden={activeTab !== 'features'}
							class="space-y-4"
						>
							{@render tabHeader('features')}
							<fieldset
								disabled={deletedView}
								class="min-w-0 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
							>
								<BasicInfoSection {form} {formData} part="features" {isEdit} />
							</fieldset>
						</div>

						<div
							role="tabpanel"
							id="panel-service-points"
							aria-labelledby="tab-service-points"
							hidden={activeTab !== 'service-points'}
							class="space-y-4"
						>
							{@render tabHeader('service-points')}
							<div class="flex flex-wrap gap-2" role="group" aria-label="ประเภทจุดบริการ">
								{#each SERVICE_SUBS as sub (sub.id)}
									{@const SubIcon = sub.icon}
									<button
										type="button"
										aria-pressed={serviceSub === sub.id}
										onclick={() => (serviceSub = sub.id)}
										class={[
											'inline-flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition',
											serviceSub === sub.id
												? 'border-[#0A2647] bg-[#0A2647] text-white'
												: 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
										]}
									>
										<SubIcon class="h-4 w-4" />
										{sub.label}
									</button>
								{/each}
							</div>
							<fieldset
								disabled={deletedView}
								class="min-w-0 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
							>
								<div hidden={serviceSub !== 'food'}>
									<FoodDistributionSection {form} {formData} embedded disabled={deletedView} />
								</div>
								<div hidden={serviceSub !== 'storage'}>
									<StoragePointsSection
										{form}
										{formData}
										{stockedLotCount}
										{stockReady}
										embedded
										disabled={deletedView}
									/>
								</div>
								<div hidden={serviceSub !== 'parking'}>
									<ParkingPointsSection {form} {formData} embedded disabled={deletedView} />
								</div>
							</fieldset>
						</div>

						<div
							role="tabpanel"
							id="panel-site"
							aria-labelledby="tab-site"
							hidden={activeTab !== 'site'}
							class="space-y-4"
						>
							{@render tabHeader('site')}
							<div class="overflow-hidden rounded-xl border border-slate-200 bg-white">
								{#snippet areaBody()}
									<SiteFacilitiesSection {form} {formData} part="area" />
								{/snippet}
								{#snippet addressBody()}
									<BasicInfoSection
										{form}
										{formData}
										part="address"
										{isEdit}
										disabled={deletedView}
									/>
								{/snippet}
								{#snippet personnelBody()}
									<BasicInfoSection {form} {formData} part="personnel" {isEdit} />
								{/snippet}
								{#snippet washBody()}
									<SiteFacilitiesSection {form} {formData} part="wash" />
								{/snippet}
								{#snippet utilitiesBody()}
									<UtilitiesSection {form} {formData} embedded />
								{/snippet}
								{#snippet riskBody()}
									<RiskSection {form} {formData} embedded />
								{/snippet}
								{@render accordion('area', 'พื้นที่ใช้สอย', Building2, areaBody)}
								{@render accordion('address', 'ที่อยู่ละเอียดและพิกัด', MapPin, addressBody)}
								{@render accordion('personnel', 'ข้อมูลบุคลากรหลัก', BookText, personnelBody)}
								{@render accordion(
									'wash',
									'ห้องน้ำ ห้องอาบน้ำและพื้นที่ส่วนกลาง',
									Warehouse,
									washBody
								)}
								{@render accordion('utilities', 'สถานะสาธารณูปโภคพื้นฐาน', Zap, utilitiesBody)}
								{@render accordion('risk', 'ประเมินความเสี่ยงและโครงสร้าง', ShieldAlert, riskBody)}
							</div>
						</div>

						<div
							role="tabpanel"
							id="panel-policy"
							aria-labelledby="tab-policy"
							hidden={activeTab !== 'policy'}
							class="space-y-4"
						>
							{@render tabHeader('policy')}
							<div class="overflow-hidden rounded-xl border border-slate-200 bg-white">
								{#snippet admissionBody()}
									<AdmissionPolicySection {formData} embedded />
								{/snippet}
								{#snippet luggageBody()}
									<LuggagePolicySection {formData} embedded />
								{/snippet}
								{#snippet parkingPolicyBody()}
									<ParkingPolicySection {formData} embedded />
								{/snippet}
								{@render accordion(
									'admission',
									'นโยบายการรับผู้พักพิงและกลุ่มเปราะบาง',
									ShieldCheck,
									admissionBody
								)}
								{@render accordion(
									'luggage',
									'นโยบายทรัพย์สินมีค่า / สัมภาระ',
									Warehouse,
									luggageBody
								)}
								{@render accordion(
									'parking-policy',
									'นโยบายยานพาหนะและการจอดรถ',
									Car,
									parkingPolicyBody
								)}
							</div>
						</div>
					{/if}

					{#if showHistoryTab}
						<div
							role="tabpanel"
							id="panel-history"
							aria-labelledby="tab-history"
							hidden={activeTab !== 'history'}
							class="space-y-4"
						>
							{#if activeTab === 'history'}
								<EntityHistory entityType="shelter" entityId={id} shelterCode={id} />
							{/if}
						</div>
					{/if}
				</div>
			</form>
		</div>

		{#if isDeleted && shelterQuery.data}
			<ShelterRestoreDialog
				bind:open={restoreOpen}
				code={id}
				name={shelterQuery.data.name}
				operationStatus={shelterQuery.data.operation_status}
				onrestored={() =>
					goto(resolve(`/system-management/shelters/edit/${encodeURIComponent(id)}`))}
			/>
			<ShelterHardDeleteDialog
				bind:open={hardDeleteOpen}
				code={id}
				name={shelterQuery.data.name}
				ondeleted={() => goto(resolve('/system-management/shelters/deleted'))}
			/>
		{/if}
		{#if liveEdit && allowSoftDelete && shelterQuery.data}
			<ShelterSoftDeleteDialog
				bind:open={softDeleteOpen}
				code={id}
				name={shelterQuery.data.name}
				ondeleted={() => goto(resolve('/system-management/shelters'))}
				onrequestclose={() => (closeDialogOpen = true)}
			/>
		{/if}
		{#if liveEdit && shelterQuery.data}
			<ShelterCloseDialog
				bind:open={closeDialogOpen}
				code={id}
				name={shelterQuery.data.name}
				resumeJobId={activeCloseJobId}
				oncancel={handleCloseCancel}
				onfinish={handleCloseFinish}
			/>
		{/if}
	{/if}
</main>
