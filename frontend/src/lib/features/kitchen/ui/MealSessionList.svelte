<script lang="ts">
	import {
		useMealSessions,
		useMealPlans,
		useMealServices,
		useMealServiceReceipts,
		useKitchenRequisitions,
		useShelterMealHeadcount,
		useCreateMealSession,
		useDeleteMealSession,
		computeSessionGroupProgress,
		computeMealVariance,
		mealServiceReceiptOutcome,
		mealServiceRef,
		MEAL_PERIOD_LABELS,
		MEAL_VARIANCE_STATUS_LABELS,
		TARGET_GROUP_LABELS,
		TARGET_GROUP_SHORT_LABELS,
		type MealSession,
		type MealPlan,
		type MealPeriod,
		type MealSessionStatus,
		type TargetGroupTag,
		type MealVarianceStatus
	} from '$lib/features/kitchen';
	import {
		useTickets,
		TICKET_STATUS_LABELS,
		type TicketStatus,
		type RequisitionTicket
	} from '$lib/features/tickets';
	import DatePicker from '$lib/components/date-picker.svelte';
	import { COUNT_ERROR, isCount } from '../domain/count-input';
	import { CountInputGuard } from './count-input-guard.svelte';
	import CountFieldError from './count-field-error.svelte';
	import ShelterHeadcountCard from './shelter-headcount-card.svelte';
	import { authStore } from '$lib/stores/auth.svelte';
	import { formatThaiShortDate } from '$lib/utils/date';
	import { getShelterCode } from '$lib/db/shelter';
	import { formatThaiDateTime } from '$lib/utils/date';
	import { resolve } from '$app/paths';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import * as Accordion from '$lib/components/ui/accordion';
	import * as Card from '$lib/components/ui/card';
	import * as Sheet from '$lib/components/ui/sheet/index.js';
	import * as Table from '$lib/components/ui/table';
	import * as Select from '$lib/components/ui/select';
	import * as Tabs from '$lib/components/ui/tabs';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import { toast } from 'svelte-sonner';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import Clock from '@lucide/svelte/icons/clock';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import XCircle from '@lucide/svelte/icons/x-circle';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Check from '@lucide/svelte/icons/check';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Utensils from '@lucide/svelte/icons/utensils';
	import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';

	let {
		embedded = false
	}: {
		embedded?: boolean;
	} = $props();

	const sessions = useMealSessions();
	const plans = useMealPlans();
	const services = useMealServices();
	const serviceReceipts = useMealServiceReceipts();
	const requisitions = useKitchenRequisitions();
	const mealHeadcount = useShelterMealHeadcount();
	const tickets = useTickets();

	// Per meal_plan_id: the most relevant requisition_ticket (CR-141 write path — the legacy
	// kitchen_requisition above is frozen/read-only, so plans created after cutover only ever
	// get a ticket, never a new kitchen_requisition row).
	const ticketByPlanId = $derived.by(() => {
		const sorted = [...(tickets.data ?? [])].sort((a, b) =>
			b.created_at.localeCompare(a.created_at)
		);
		const map: Record<string, (typeof sorted)[number]> = {};
		for (const t of sorted) {
			const existing = map[t.meal_plan_id];
			if (!existing || existing.status === 'CANCELLED') {
				map[t.meal_plan_id] = t;
			}
		}
		return map;
	});

	// A session is effectively complete once every one of its plans has a
	// completed ticket AND a warehouse-confirmed delivery receipt — the same
	// check the per-plan badge uses. Drives both the status badge and the
	// status filter so the two never disagree (a session shown under
	// "เสร็จสิ้นแล้ว" must also be filterable by it, and vice versa).
	function isSessionEffectivelyComplete(session: MealSession): boolean {
		const sessionPlans = (plans.data ?? []).filter((p) => p.meal_session_id === session._id);
		if (sessionPlans.length === 0) return false;
		return sessionPlans.every((p) => {
			const ticket = ticketByPlanId[p._id];
			if (!ticket || ticket.status !== 'COMPLETED') return false;
			const svc = (services.data ?? []).find((s) => s.meal_plan_id === p._id);
			if (!svc) return false;
			const receipt = (serviceReceipts.data ?? []).find((r) => r.meal_service_id === svc._id);
			return receipt ? mealServiceReceiptOutcome(receipt) === 'confirmed' : false;
		});
	}

	function effectiveSessionStatus(session: MealSession): MealSessionStatus {
		if (session.status === 'completed' || session.status === 'cancelled') return session.status;
		return isSessionEffectivelyComplete(session) ? 'completed' : session.status;
	}

	const TICKET_STATUS_CLASS: Record<TicketStatus, string> = {
		PENDING_PICK: 'bg-amber-100 text-amber-800',
		READY_FOR_DISPATCH: 'bg-blue-100 text-blue-800',
		IN_TRANSIT: 'bg-indigo-100 text-indigo-800',
		COMPLETED: 'bg-green-100 text-green-800',
		CANCELLED: 'bg-muted text-muted-foreground'
	};

	// This card's own wording for the ticket badge — kept local, not a rename of
	// the shared TICKET_STATUS_LABELS constant used elsewhere (tickets feature).
	const PRODUCTION_CARD_TICKET_LABEL: Partial<Record<TicketStatus, string>> = {
		PENDING_PICK: 'รอคลังอนุมัติ'
	};

	// Once the ticket is COMPLETED (materials received), split the single
	// "เสร็จสิ้น" badge into the 3 cooking sub-phases Stage C actually tracks —
	// each with its own color, same palette as the Stage C header badge.
	function productionCardStatus(
		ticket: RequisitionTicket,
		plan: MealPlan,
		hasService: boolean,
		receiptConfirmed: boolean
	): { label: string; className: string } {
		if (ticket.status !== 'COMPLETED') {
			return {
				label: PRODUCTION_CARD_TICKET_LABEL[ticket.status] ?? TICKET_STATUS_LABELS[ticket.status],
				className: TICKET_STATUS_CLASS[ticket.status]
			};
		}
		if (hasService) {
			if (receiptConfirmed) {
				return { label: 'รับเข้าคลังแล้ว', className: 'bg-emerald-100 text-emerald-800' };
			}
			return { label: 'รอคลังตรวจรับ', className: 'bg-amber-100 text-amber-800' };
		}
		if (plan.cooking_started_at) {
			return { label: 'กำลังปรุงอาหาร', className: 'bg-orange-100 text-orange-800' };
		}
		return { label: 'วัตถุดิบพร้อมปรุง', className: 'bg-sky-100 text-sky-800' };
	}

	// "จัดการ / สูตร" jumps to whichever wizard stage this batch last reached.
	function latestStageFor(
		ticket: RequisitionTicket | undefined,
		hasService: boolean
	): 'A' | 'B' | 'C' {
		if (hasService) return 'C';
		if (!ticket) return 'A';
		// IN_TRANSIT stays on B — the kitchen's "ยืนยันรับวัตถุดิบ" lives there.
		if (ticket.status === 'COMPLETED') return 'C';
		return 'B';
	}

	const createSessionMutation = useCreateMealSession();
	const deleteSessionMutation = useDeleteMealSession();

	let createDialogOpen = $state(false);

	// Create Form state
	let formName = $state('');
	let formDate = $state(new Date().toISOString().slice(0, 10));
	let formMeal = $state<MealPeriod>('lunch');
	let formNotes = $state('');

	let countHalal = $state(0);
	let countInfant = $state(0);
	let countSoftFood = $state(0);
	let countRegular = $state(0);
	let countVolunteer = $state(0);

	const shelterPeople = $derived(mealHeadcount.data?.people);
	const shelterPeopleCards = $derived([
		{ key: 'evacuees', label: 'ผู้พักพิง', count: shelterPeople?.evacuees },
		{ key: 'staff', label: 'เจ้าหน้าที่', count: shelterPeople?.staff },
		{ key: 'volunteers', label: 'อาสาสมัคร', count: shelterPeople?.volunteers }
	]);

	const formTotal = $derived(
		Number(countHalal || 0) +
			Number(countInfant || 0) +
			Number(countSoftFood || 0) +
			Number(countRegular || 0) +
			Number(countVolunteer || 0)
	);

	const guard = new CountInputGuard();
	// An empty box counts as 0 (see formTotal); a negative, decimal or non-numeric value is an error.
	const errorFor = (id: string, n: number | null) =>
		!guard.unparsed[id] && isCount(n ?? 0, 0) ? null : COUNT_ERROR;
	const countErrors = $derived({
		regular: errorFor('count-regular', countRegular),
		volunteer: errorFor('count-volunteer', countVolunteer),
		halal: errorFor('count-halal', countHalal),
		softFood: errorFor('count-soft-food', countSoftFood),
		infant: errorFor('count-infant', countInfant)
	});
	const countsValid = $derived(Object.values(countErrors).every((e) => e === null));

	function openCreateDialog() {
		const counts = mealHeadcount.data?.headcount;
		if (counts) {
			countHalal = counts.halal;
			countInfant = counts.infant;
			countSoftFood = counts.soft_food;
			countRegular = counts.regular;
			countVolunteer = counts.volunteer;
		}
		const mealThai =
			formMeal === 'breakfast'
				? 'มื้อเช้า'
				: formMeal === 'lunch'
					? 'มื้อกลางวัน'
					: formMeal === 'dinner'
						? 'มื้อเย็น'
						: 'ของว่าง';
		formName = `${mealThai} วันที่ ${formDate}`;
		formNotes = '';
		createDialogOpen = true;
	}

	function handleMealChange(value: string) {
		formMeal = value as MealPeriod;
		const mealThai =
			formMeal === 'breakfast'
				? 'มื้อเช้า'
				: formMeal === 'lunch'
					? 'มื้อกลางวัน'
					: formMeal === 'dinner'
						? 'มื้อเย็น'
						: 'ของว่าง';
		formName = `${mealThai} วันที่ ${formDate}`;
	}

	async function handleCreateSession() {
		if (!countsValid) {
			toast.error(COUNT_ERROR);
			return;
		}
		if (!formName.trim()) {
			toast.error('กรุณาระบุชื่อรอบมื้ออาหาร');
			return;
		}
		if (formTotal <= 0) {
			toast.error('กรุณาระบุจำนวนเป้าหมายอย่างน้อย 1 คน');
			return;
		}

		try {
			await createSessionMutation.mutateAsync({
				input: {
					name: formName.trim(),
					date: formDate,
					meal: formMeal,
					target_headcount: {
						halal: Number(countHalal || 0),
						infant: Number(countInfant || 0),
						soft_food: Number(countSoftFood || 0),
						regular: Number(countRegular || 0),
						volunteer: Number(countVolunteer || 0),
						total: formTotal
					},
					notes: formNotes.trim() || undefined
				},
				ctx: {
					shelterCode: getShelterCode(),
					createdBy: authStore.user?.name ?? 'staff'
				}
			});
			toast.success('สร้างรอบมื้ออาหารสำเร็จ');
			createDialogOpen = false;
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการสร้างรอบมื้ออาหาร';
			toast.error(msg);
		}
	}

	let pendingDeleteSession = $state<MealSession | null>(null);

	function askDeleteSession(session: MealSession) {
		pendingDeleteSession = session;
	}

	async function confirmDeleteSession() {
		if (!pendingDeleteSession) return;
		const session = pendingDeleteSession;
		try {
			await deleteSessionMutation.mutateAsync(session);
			toast.success('ลบรอบมื้ออาหารแล้ว');
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'ไม่สามารถลบได้';
			toast.error(msg);
		}
		pendingDeleteSession = null;
	}

	const sortedSessions = $derived.by(() => {
		const list = [...(sessions.data ?? [])];
		return list.sort(
			(a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)
		);
	});

	// Client-side search/status/date-range filter row (matches the AI Studio prototype's
	// Meal Sessions filter bar) — no new field/query needed.
	let search = $state('');
	let statusFilter = $state<'ALL' | MealSessionStatus>('ALL');
	type DateRangePreset = 'ALL' | 'today' | 'last7' | 'last30';
	let dateRange = $state<DateRangePreset>('ALL');

	const STATUS_FILTER_LABELS: Record<'ALL' | MealSessionStatus, string> = {
		ALL: 'ทั้งหมด',
		active: 'กำลังดำเนินการ',
		completed: 'เสร็จสิ้นแล้ว',
		cancelled: 'ยกเลิก'
	};
	const DATE_RANGE_LABELS: Record<DateRangePreset, string> = {
		ALL: 'ทั้งหมด',
		today: 'วันนี้',
		last7: '7 วันล่าสุด',
		last30: '30 วันล่าสุด'
	};

	function isWithinDateRange(date: string, preset: DateRangePreset): boolean {
		if (preset === 'ALL') return true;
		const todayMs = Date.now();
		const today = new Date(todayMs).toISOString().slice(0, 10);
		if (preset === 'today') return date === today;
		const days = preset === 'last7' ? 7 : 30;
		const from = new Date(todayMs - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
		return date >= from && date <= today;
	}

	const filteredSessions = $derived.by(() => {
		const q = search.trim().toLowerCase();
		return sortedSessions.filter((s) => {
			if (statusFilter !== 'ALL' && effectiveSessionStatus(s) !== statusFilter) return false;
			if (!isWithinDateRange(s.date, dateRange)) return false;
			if (!q) return true;
			return s.name.toLowerCase().includes(q) || s.date.includes(q);
		});
	});

	let expandedSessionIds = $state<string[]>([]);
	let initializedSessions = $state(false);

	$effect(() => {
		if (!initializedSessions && sortedSessions.length > 0) {
			expandedSessionIds = sortedSessions.map((s) => s._id);
			initializedSessions = true;
		}
	});

	let activeTabPerSession = $state<Record<string, 'plans' | 'services'>>({});

	function getActiveTab(sessionId: string): 'plans' | 'services' {
		return activeTabPerSession[sessionId] ?? 'plans';
	}

	function setActiveTab(sessionId: string, tab: 'plans' | 'services') {
		activeTabPerSession[sessionId] = tab;
	}

	const STATUS_CLASS: Record<MealVarianceStatus, string> = {
		on_target: 'border-emerald-200 bg-emerald-50 text-emerald-700',
		over: 'border-orange-200 bg-orange-50 text-orange-700',
		under: 'border-amber-200 bg-amber-50 text-amber-700',
		no_plan: 'border-border bg-muted text-muted-foreground'
	};
</script>

<div class={embedded ? 'space-y-6' : 'min-h-full bg-[#F8FAFC]'}>
	<div
		class={embedded ? 'space-y-6' : 'mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8'}
	>
		<!-- Top Bar -->
		{#if !embedded}
			<div class="border-b border-border/80 pb-6">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h1
							class="text-3xl font-extrabold tracking-tight text-[var(--brand-primary)] sm:text-4xl"
						>
							รายการมื้ออาหาร
						</h1>
						<p class="mt-2 text-base leading-relaxed text-muted-foreground">
							บริหารจัดการเป้าหมายและสั่งผลิตเมนูแต่ละมื้อ (เชื่อมต่อทะเบียนผู้พักพิง)
						</p>
					</div>
					<div class="flex flex-wrap items-center gap-2 pt-1">
						<Button
							variant="outline"
							href={resolve('/back-office/catalog') + '?tab=recipe'}
							class="min-h-11 gap-1.5"
						>
							<Calendar class="h-3.5 w-3.5" />
							ฐานสูตรอาหาร
						</Button>
						<Button onclick={openCreateDialog} class="min-h-11 gap-1.5">
							<Plus class="h-4 w-4" />
							สร้างมื้อใหม่
						</Button>
					</div>
				</div>
			</div>
		{:else}
			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<h2 class="text-lg font-bold text-foreground">รายการมื้ออาหาร</h2>
					<p class="text-sm text-muted-foreground">
						บริหารจัดการเป้าหมายและสั่งผลิตเมนูแต่ละมื้อ (เชื่อมต่อทะเบียนผู้พักพิง)
					</p>
				</div>
				<Button
					onclick={openCreateDialog}
					class="min-h-11 gap-1.5 bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
				>
					<Plus class="h-4 w-4" />
					สร้างมื้อใหม่
				</Button>
			</div>
		{/if}

		<ShelterHeadcountCard
			people={mealHeadcount.data?.people}
			headcount={mealHeadcount.data?.headcount}
		/>

		<!-- Filter row (search + status + date range) — matches the AI Studio prototype's
	     Meal Sessions filter bar; client-side only, no new field/query. -->
		<div class="space-y-3 rounded-xl border border-border/80 bg-card p-3 shadow-2xs">
			<div class="relative w-full">
				<Search
					class="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground"
					aria-hidden="true"
				/>
				<Input
					bind:value={search}
					placeholder="ค้นหาชื่อมื้อ หรือวันที่..."
					aria-label="ค้นหาชื่อมื้อ หรือวันที่"
					class="h-11 w-full rounded-lg pl-9 text-sm shadow-2xs sm:h-10"
				/>
			</div>
			<div class="flex flex-wrap items-end gap-3">
				<div class="flex flex-col gap-1.5">
					<label for="session-status-filter" class="text-xs font-semibold text-slate-600">
						สถานะ
					</label>
					<Select.Root type="single" bind:value={statusFilter}>
						<Select.Trigger
							id="session-status-filter"
							class="h-11 w-full rounded-lg bg-white px-2.5 text-sm shadow-2xs data-[size=default]:h-11 sm:h-10 sm:w-52 sm:data-[size=default]:h-10"
							><Select.Value placeholder="ทั้งหมด"
								>{STATUS_FILTER_LABELS[statusFilter]}</Select.Value
							></Select.Trigger
						>
						<Select.Content>
							<Select.Item value="ALL" label="ทั้งหมด">ทั้งหมด</Select.Item>
							<Select.Item value="active" label="กำลังดำเนินการ">กำลังดำเนินการ</Select.Item>
							<Select.Item value="completed" label="เสร็จสิ้นแล้ว">เสร็จสิ้นแล้ว</Select.Item>
							<Select.Item value="cancelled" label="ยกเลิก">ยกเลิก</Select.Item>
						</Select.Content>
					</Select.Root>
				</div>
				<div class="flex flex-col gap-1.5">
					<label for="session-date-range-filter" class="text-xs font-semibold text-slate-600">
						ช่วงวันที่
					</label>
					<Select.Root type="single" bind:value={dateRange}>
						<Select.Trigger
							id="session-date-range-filter"
							class="h-11 w-full rounded-lg bg-white px-2.5 text-sm shadow-2xs data-[size=default]:h-11 sm:h-10 sm:w-52 sm:data-[size=default]:h-10"
							><Select.Value placeholder="ทั้งหมด">{DATE_RANGE_LABELS[dateRange]}</Select.Value
							></Select.Trigger
						>
						<Select.Content>
							<Select.Item value="ALL" label="ทั้งหมด">ทั้งหมด</Select.Item>
							<Select.Item value="today" label="วันนี้">วันนี้</Select.Item>
							<Select.Item value="last7" label="7 วันล่าสุด">7 วันล่าสุด</Select.Item>
							<Select.Item value="last30" label="30 วันล่าสุด">30 วันล่าสุด</Select.Item>
						</Select.Content>
					</Select.Root>
				</div>
				{#if search || statusFilter !== 'ALL' || dateRange !== 'ALL'}
					<Button
						variant="outline"
						type="button"
						class="ml-auto h-10 px-2.5 text-xs font-medium"
						onclick={() => {
							search = '';
							statusFilter = 'ALL';
							dateRange = 'ALL';
						}}
					>
						ล้างตัวกรอง
					</Button>
				{/if}
			</div>
		</div>

		<!-- Sessions List -->
		{#if sessions.isLoading}
			<div class="flex items-center justify-center p-12 text-muted-foreground">
				<Clock class="mr-2 h-5 w-5 animate-spin" /> กำลังโหลดรอบมื้ออาหาร...
			</div>
		{:else if filteredSessions.length === 0}
			<Card.Root class="border-dashed py-12 text-center">
				<Card.Content class="flex flex-col items-center justify-center">
					<ChefHat class="h-12 w-12 text-muted-foreground/50" />
					<h4 class="mt-4 text-base font-semibold">
						{sortedSessions.length === 0 ? 'ยังไม่มีรอบมื้ออาหาร' : 'ไม่พบรอบมื้อที่ตรงกับเงื่อนไข'}
					</h4>
					{#if sortedSessions.length === 0}
						<p class="mt-1 max-w-sm text-xs text-muted-foreground">
							เริ่มต้นวางแผนอาหารและคำนวณสูตรโดยการสร้างรอบมื้ออาหารใหม่
						</p>
						<Button onclick={openCreateDialog} variant="outline" class="mt-4 gap-1.5">
							<Plus class="h-4 w-4" /> สร้างรอบมื้อแรก
						</Button>
					{/if}
				</Card.Content>
			</Card.Root>
		{:else}
			<Accordion.Root type="multiple" bind:value={expandedSessionIds} class="space-y-4">
				{#each filteredSessions as session (session._id)}
					{@const sessionPlans = (plans.data ?? []).filter(
						(p) => p.meal_session_id === session._id
					)}
					{@const sessionServices = (services.data ?? []).filter(
						(s) => s.meal_session_id === session._id
					)}
					{@const effStatus = effectiveSessionStatus(session)}
					{@const progress = computeSessionGroupProgress(session, sessionPlans, sessionServices)}
					{@const isExpanded = expandedSessionIds.includes(session._id)}

					<Accordion.Item
						value={session._id}
						class="overflow-hidden rounded-xl border border-border/70 bg-card shadow-sm transition-all duration-200 hover:border-primary/40"
					>
						<!-- Card Header (Accordion Trigger) -->
						<div class="flex items-stretch">
							<Accordion.Trigger
								class="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2.5 rounded-none bg-muted/30 px-3.5 py-2.5 text-left hover:bg-muted/60 hover:no-underline **:data-[slot=accordion-trigger-icon]:hidden sm:px-5 sm:py-3 {isExpanded
									? 'border-b'
									: ''}"
							>
								<div class="flex min-w-0 flex-wrap items-center gap-2.5 sm:gap-3">
									<div
										class="shrink-0 rounded-lg border border-border/60 bg-background/80 p-1 text-muted-foreground shadow-sm"
									>
										{#if isExpanded}
											<ChevronDown class="h-4 w-4 text-primary" />
										{:else}
											<ChevronRight class="h-4 w-4" />
										{/if}
									</div>

									<div class="flex flex-wrap items-center gap-2">
										<span
											class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold {session.meal ===
											'breakfast'
												? 'bg-amber-100 text-amber-800'
												: session.meal === 'lunch'
													? 'bg-orange-100 text-orange-800'
													: session.meal === 'dinner'
														? 'bg-indigo-100 text-indigo-800'
														: 'bg-emerald-100 text-emerald-800'}"
										>
											{session.meal === 'breakfast'
												? 'มื้อเช้า'
												: session.meal === 'lunch'
													? 'มื้อกลางวัน'
													: session.meal === 'dinner'
														? 'มื้อเย็น'
														: 'ของว่าง'}
										</span>
										<h4 class="text-base font-bold text-foreground">{session.name}</h4>
										<span class="inline-flex items-center gap-1 text-xs text-muted-foreground">
											<Calendar class="h-3.5 w-3.5" />
											{formatThaiShortDate(session.date)}
										</span>
									</div>
								</div>

								<div class="flex flex-wrap items-center gap-2 sm:gap-3">
									<span class="text-xs font-semibold text-muted-foreground">
										เป้าหมายรวม: {session.target_headcount.total} คน
									</span>

									<!-- Group Completion Badge -->
									<span
										class="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold {progress.totalCount ===
										0
											? 'bg-muted text-muted-foreground'
											: progress.isAllCompleted
												? 'bg-green-100 text-green-800'
												: 'bg-amber-100 text-amber-800'}"
									>
										{#if progress.totalCount > 0 && !progress.isAllCompleted}
											<AlertTriangle class="h-3.5 w-3.5" />
										{/if}
										{progress.summaryText}
									</span>

									<!-- Status Badge -->
									{#if effStatus === 'completed'}
										<span
											class="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground"
										>
											เสร็จสิ้นแล้ว
										</span>
									{:else if effStatus === 'cancelled'}
										<span
											class="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-medium text-rose-700"
										>
											ยกเลิก
										</span>
									{:else}
										<span
											class="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-800"
										>
											กำลังดำเนินการ
										</span>
									{/if}
								</div>
							</Accordion.Trigger>
							<Button
								variant="ghost"
								size="icon"
								class="m-1 h-9 w-9 shrink-0 self-center text-muted-foreground hover:bg-rose-50 hover:text-rose-700"
								onclick={(event) => {
									event.stopPropagation();
									askDeleteSession(session);
								}}
								aria-label={`ลบ${session.name}`}
								title="ลบรอบมื้ออาหาร"
							>
								<Trash2 class="h-4 w-4" />
							</Button>
						</div>

						<Accordion.Content>
							{#if isExpanded}
								{@const currentTab = getActiveTab(session._id)}
								<div class="space-y-4 p-4 sm:p-5">
									<!-- 5-Group Target vs Actual Cards -->
									<div>
										<div class="mb-2 flex items-center justify-between">
											<span class="text-xs font-semibold text-muted-foreground">
												เป้าหมายตามกลุ่มความต้องการ (รวม {progress.totalTarget} จาน)
											</span>
										</div>

										<div class="overflow-hidden rounded-lg border">
											<Table.Root>
												<Table.Header>
													<Table.Row class="bg-muted/30 text-sm">
														<Table.Head class="px-4 py-2 font-semibold">กลุ่มเป้าหมาย</Table.Head>
														<Table.Head class="px-3 py-2 text-right font-semibold">
															เป้าหมาย (จาน)
														</Table.Head>
														<Table.Head class="px-3 py-2 text-right font-semibold">
															ได้รับ (จาน)
														</Table.Head>
														<Table.Head class="px-3 py-2 text-center font-semibold"
															>สถานะ</Table.Head
														>
													</Table.Row>
												</Table.Header>
												<Table.Body>
													{#each progress.activeTags as tag (tag)}
														{@const item = progress.groups[tag]}
														<Table.Row class="text-xs">
															<Table.Cell class="px-4 py-2 font-semibold">
																{TARGET_GROUP_LABELS[tag]}
															</Table.Cell>
															<Table.Cell class="px-3 py-2 text-right tabular-nums"
																>{item.target}</Table.Cell
															>
															<Table.Cell class="px-3 py-2 text-right font-semibold tabular-nums">
																{item.received}
															</Table.Cell>
															<Table.Cell class="px-3 py-2 text-center">
																<span
																	class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold {item.isCompleted
																		? 'bg-green-100 text-green-800'
																		: 'bg-amber-100 text-amber-800'}"
																>
																	{#if item.isCompleted}
																		<CheckCircle2 class="h-3 w-3" />
																		ครบ
																	{:else}
																		<Clock class="h-3 w-3" />
																		ขาด <span class="tabular-nums">{item.shortfall}</span>
																	{/if}
																</span>
															</Table.Cell>
														</Table.Row>
													{/each}
													{#if progress.noTargetTags.length > 0}
														<Table.Row class="text-xs text-muted-foreground">
															<Table.Cell class="px-4 py-2 font-semibold">
																{progress.noTargetTags
																	.map((tag) => TARGET_GROUP_SHORT_LABELS[tag])
																	.join(' / ')}
															</Table.Cell>
															<Table.Cell class="px-3 py-2 text-right tabular-nums">0</Table.Cell>
															<Table.Cell class="px-3 py-2 text-right">—</Table.Cell>
															<Table.Cell class="px-3 py-2 text-center">
																<span
																	class="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground"
																>
																	ไม่มีเป้าหมาย
																</span>
															</Table.Cell>
														</Table.Row>
													{/if}
													<Table.Row class="bg-muted/20 text-xs font-bold">
														<Table.Cell class="px-4 py-2">รวม</Table.Cell>
														<Table.Cell class="px-3 py-2 text-right tabular-nums">
															{progress.totalTarget}
														</Table.Cell>
														<Table.Cell class="px-3 py-2 text-right tabular-nums">
															{progress.totalProduced}
															{#if progress.surplus > 0}
																<span class="font-semibold text-muted-foreground">
																	· เกิน {progress.surplus}</span
																>
															{/if}
														</Table.Cell>
														<Table.Cell class="px-3 py-2 text-center">
															{progress.summaryText}
														</Table.Cell>
													</Table.Row>
												</Table.Body>
											</Table.Root>
										</div>
									</div>

									<!-- Session Tabs: Plans & Batches vs Service Summary -->
									<div class="rounded-lg border bg-muted/10">
										<!-- Tab Header Pill Switches -->
										<Tabs.Root
											value={currentTab}
											onValueChange={(v) => setActiveTab(session._id, v as 'plans' | 'services')}
											class="gap-0 border-b bg-muted/30"
										>
											<div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
												<Tabs.List class="h-auto w-full gap-1.5 bg-transparent p-0 sm:w-auto">
													<Tabs.Trigger
														value="plans"
														class="min-w-0 flex-1 gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-muted-foreground data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm sm:flex-none"
													>
														<Utensils class="h-3.5 w-3.5" />
														<span class="sm:hidden">ชุดการผลิต</span><span class="hidden sm:inline"
															>ชุดการผลิต & แผนอาหาร</span
														>
														({sessionPlans.length})
													</Tabs.Trigger>
													<Tabs.Trigger
														value="services"
														class="min-w-0 flex-1 gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-muted-foreground data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm sm:flex-none"
													>
														<ClipboardCheck class="h-3.5 w-3.5" />
														<span class="sm:hidden">สรุปบริการ</span><span class="hidden sm:inline"
															>สรุปบริการของมื้อนี้</span
														>
														({sessionServices.length})
													</Tabs.Trigger>
												</Tabs.List>

												{#if currentTab === 'plans'}
													<a
														href={resolve(`/back-office/kitchen/production-board/${session._id}`)}
														class="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
													>
														<Plus class="h-3.5 w-3.5" /> เพิ่มเมนูผลิต
													</a>
												{/if}
											</div>
										</Tabs.Root>

										{#if currentTab === 'plans'}
											<!-- TAB 1: Batches / Plans List -->
											<div class="p-3">
												{#if sessionPlans.length === 0}
													<p class="py-4 text-center text-xs text-muted-foreground">
														ยังไม่มีเมนูผลิตในมื้อนี้ กด "+ เพิ่มเมนูผลิต" เพื่อเลือกสูตรอาหาร
														และขอเบิกวัตถุดิบ
													</p>
												{:else}
													<div class="space-y-2">
														{#each sessionPlans as plan (plan._id)}
															{@const ticket = ticketByPlanId[plan._id]}
															{@const planReq = (requisitions.data ?? []).find(
																(r) => r.meal_plan_id === plan._id
															)}
															{@const planSvc = sessionServices.find(
																(s) => s.meal_plan_id === plan._id
															)}
															{@const planReceipt = planSvc
																? (serviceReceipts.data ?? []).find(
																		(r) => r.meal_service_id === planSvc._id
																	)
																: undefined}
															{@const latestPlanSvc = sessionServices
																.filter((s) => s.meal_plan_id === plan._id)
																.at(-1)}
															{@const planReceiptConfirmed = planReceipt
																? mealServiceReceiptOutcome(planReceipt) === 'confirmed'
																: false}

															<div
																class="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2.5 text-xs"
															>
																<div class="flex flex-wrap items-center gap-2">
																	<span class="font-bold text-foreground">
																		{plan.label ?? 'เมนูมาตรฐาน'}
																	</span>

																	<!-- Target group chips -->
																	{#if plan.target_tags && plan.target_tags.length > 0}
																		<div class="flex flex-wrap gap-1">
																			{#each plan.target_tags as tag (tag)}
																				<span
																					class="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground"
																				>
																					{TARGET_GROUP_LABELS[tag as TargetGroupTag] ?? tag}
																				</span>
																			{/each}
																		</div>
																	{/if}

																	<span class="text-muted-foreground">
																		(เป้า {plan.allocated_target ?? plan.headcount.total} จาน)
																	</span>

																	<!-- Linked documents: requisition out (TKT) → cooked food in (RCV) -->
																	{#if ticket || latestPlanSvc}
																		<span
																			class="inline-flex basis-full flex-wrap items-center gap-1.5 text-xs sm:basis-auto"
																		>
																			{#if ticket}
																				<span class="text-muted-foreground">เบิก</span>
																				<a
																					href={resolve(
																						`/back-office/tickets/${encodeURIComponent(ticket._id)}`
																					)}
																					class="font-semibold text-primary tabular-nums hover:underline"
																					title="เปิดตั๋วเบิกวัตถุดิบ"
																				>
																					{ticket.ticket_no}
																				</a>
																			{/if}
																			{#if ticket && latestPlanSvc}
																				<ArrowRight class="h-3.5 w-3.5 text-muted-foreground" />
																			{/if}
																			{#if latestPlanSvc}
																				<span class="text-muted-foreground">รับเข้า</span>
																				<a
																					href={resolve(
																						`/back-office/kitchen/receive-stock/${session._id}?plan_id=${plan._id}`
																					)}
																					class="font-semibold text-primary tabular-nums hover:underline"
																					title="เปิดรายการรับอาหารปรุงเสร็จเข้าคลัง"
																				>
																					{mealServiceRef(latestPlanSvc)}
																				</a>
																			{/if}
																		</span>
																	{/if}
																</div>

																<!-- Requisition/Ticket, Service Badges & Actions -->
																<div class="flex flex-wrap items-center gap-2">
																	{#if ticket}
																		{@const status = productionCardStatus(
																			ticket,
																			plan,
																			!!planSvc,
																			planReceiptConfirmed
																		)}
																		<span
																			class="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold {status.className}"
																			title="ตั๋วเบิกวัตถุดิบ"
																		>
																			{status.label}
																		</span>
																	{:else if planReq}
																		<span
																			class="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold {planReq.status ===
																			'approved'
																				? 'bg-green-100 text-green-800'
																				: planReq.status === 'rejected'
																					? 'bg-rose-100 text-rose-800'
																					: 'bg-amber-100 text-amber-800'}"
																			title="ใบเบิกวัตถุดิบ (ใบเบิกเดิม)"
																		>
																			{#if planReq.status === 'approved'}
																				<Check class="h-3 w-3" />
																				เบิกวัตถุดิบแล้ว
																			{:else if planReq.status === 'rejected'}
																				<XCircle class="h-3 w-3" />
																				ปฏิเสธคำขอ
																			{:else}
																				<Clock class="h-3 w-3" />
																				รออนุมัติวัตถุดิบ
																			{/if}
																		</span>
																	{/if}

																	<!-- Action Buttons -->
																	<Button
																		variant="outline"
																		size="sm"
																		href={resolve(
																			`/back-office/kitchen/production-board/${session._id}?plan_id=${plan._id}&stage=${latestStageFor(ticket, !!planSvc)}`
																		)}
																		title="แก้ไขชุดการผลิตนี้"
																	>
																		<Pencil class="h-3 w-3" />
																		จัดการ / สูตร
																	</Button>

																	<Button
																		variant="ghost"
																		size="icon-xs"
																		href={resolve(
																			`/back-office/kitchen/production-board/${session._id}?plan_id=${plan._id}`
																		)}
																		title="เปิดกระดานการผลิตของชุดนี้"
																	>
																		<ChevronRight class="h-4 w-4" />
																	</Button>
																</div>
															</div>
														{/each}
													</div>
												{/if}
											</div>
										{:else}
											<!-- TAB 2: Service Summary of this session -->
											<div class="p-3">
												{#if sessionServices.length === 0}
													<div class="py-6 text-center text-xs text-muted-foreground">
														<ClipboardCheck class="mx-auto mb-2 h-7 w-7 text-muted-foreground/40" />
														<p class="font-medium text-foreground">
															ยังไม่มีการบันทึกผลบริการในมื้อนี้
														</p>
														<p class="mt-1 text-xs">
															เมื่อคลังอนุมัติวัตถุดิบและปรุงอาหารเสร็จสิ้น สามารถกดปุ่ม
															"บันทึกผลผลิต (Stage 3)" เพื่อบันทึกยอดแจกจ่ายจริงได้
														</p>
													</div>
												{:else}
													<div class="overflow-x-auto rounded-md border bg-background">
														<Table.Root>
															<Table.Header>
																<Table.Row class="bg-muted/30 text-sm">
																	<Table.Head class="px-4 py-2 font-semibold">แผนต้นทาง</Table.Head>
																	<Table.Head class="px-3 py-2 text-right font-semibold"
																		>วางแผน</Table.Head
																	>
																	<Table.Head class="px-3 py-2 text-right font-semibold"
																		>ทำได้จริง</Table.Head
																	>
																	<Table.Head class="px-3 py-2 text-right font-semibold"
																		>เสิร์ฟในศูนย์</Table.Head
																	>
																	<Table.Head class="px-3 py-2 text-right font-semibold"
																		>เสิร์ฟภายนอก</Table.Head
																	>
																	<Table.Head class="px-3 py-2 text-right font-semibold"
																		>เหลือทิ้ง</Table.Head
																	>
																	<Table.Head class="px-3 py-2 font-semibold">สถานะ</Table.Head>
																	<Table.Head class="px-4 py-2 font-semibold"
																		>ผู้บันทึก / เวลา</Table.Head
																	>
																</Table.Row>
															</Table.Header>
															<Table.Body class="text-xs">
																{#each sessionServices as svc (svc._id)}
																	{@const plan =
																		sessionPlans.find((p) => p._id === svc.meal_plan_id) ?? null}
																	{@const v = computeMealVariance(svc, plan)}
																	<Table.Row>
																		<Table.Cell class="px-4 py-2 font-medium">
																			{plan?.label ?? 'เมนูอาหาร'}
																		</Table.Cell>
																		<Table.Cell class="px-3 py-2 text-right tabular-nums">
																			{v.planned !== null ? `${v.planned} จาน` : '—'}
																		</Table.Cell>
																		<Table.Cell
																			class="px-3 py-2 text-right font-bold text-foreground tabular-nums"
																		>
																			{v.actual_yield} จาน
																		</Table.Cell>
																		<Table.Cell
																			class="px-3 py-2 text-right text-emerald-700 tabular-nums"
																		>
																			{v.served}
																		</Table.Cell>
																		<Table.Cell
																			class="px-3 py-2 text-right text-muted-foreground tabular-nums"
																		>
																			{v.external}
																		</Table.Cell>
																		<Table.Cell
																			class="px-3 py-2 text-right text-amber-700 tabular-nums"
																		>
																			{v.waste}
																		</Table.Cell>
																		<Table.Cell class="px-3 py-2">
																			<span
																				class="inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold {STATUS_CLASS[
																					v.status
																				]}"
																			>
																				{MEAL_VARIANCE_STATUS_LABELS[v.status]}
																			</span>
																		</Table.Cell>
																		<Table.Cell class="px-4 py-2 text-xs text-muted-foreground">
																			<div>{svc.created_by}</div>
																			<div>{formatThaiDateTime(svc.created_at)}</div>
																		</Table.Cell>
																	</Table.Row>
																{/each}
															</Table.Body>
														</Table.Root>
													</div>
												{/if}
											</div>
										{/if}
									</div>
								</div>
							{/if}
						</Accordion.Content>
					</Accordion.Item>
				{/each}
			</Accordion.Root>
		{/if}
	</div>
</div>

<!-- Create Meal Session Sheet -->
<Sheet.Root bind:open={createDialogOpen}>
	<Sheet.Content
		side="right"
		class="flex h-[100dvh] w-full flex-col gap-0 overflow-hidden border-0 p-0 pb-[env(safe-area-inset-bottom)] sm:max-w-none md:w-[42rem] md:border-l lg:w-[48rem]"
	>
		<Sheet.Header class="shrink-0 border-b border-border/80 p-4 pr-12 text-left sm:px-6">
			<Sheet.Title class="text-xl font-bold text-foreground">สร้างรอบมื้ออาหารใหม่</Sheet.Title>
			<Sheet.Description class="text-sm text-muted-foreground">
				ระบุช่วงเวลาและเป้าหมายจำนวนจานสำหรับกลุ่มความต้องการพิเศษ 5 กลุ่ม
			</Sheet.Description>
		</Sheet.Header>

		<div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
			<div>
				<Label for="session-name" class="text-xs font-medium text-foreground"
					>ชื่อรอบมื้ออาหาร</Label
				>
				<Input
					id="session-name"
					bind:value={formName}
					class="mt-1.5 h-10 rounded-lg text-sm shadow-2xs"
				/>
			</div>

			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
				<div>
					<Label for="session-date" class="text-xs font-medium text-foreground">วันที่</Label>
					<DatePicker
						id="session-date"
						bind:value={formDate}
						class="mt-1.5 !h-10 border-input bg-white shadow-2xs"
					/>
				</div>
				<div>
					<Label for="session-meal" class="text-xs font-medium text-foreground">ช่วงมื้อ</Label>
					<Select.Root type="single" value={formMeal} onValueChange={handleMealChange}>
						<Select.Trigger id="session-meal" class="mt-1.5 !h-10 w-full text-sm shadow-2xs">
							<Select.Value placeholder="เลือกช่วงมื้อ">{MEAL_PERIOD_LABELS[formMeal]}</Select.Value
							>
						</Select.Trigger>
						<Select.Content>
							<Select.Item value="breakfast" label="มื้อเช้า">มื้อเช้า</Select.Item>
							<Select.Item value="lunch" label="มื้อกลางวัน">มื้อกลางวัน</Select.Item>
							<Select.Item value="dinner" label="มื้อเย็น">มื้อเย็น</Select.Item>
							<Select.Item value="snack" label="ของว่าง">ของว่าง</Select.Item>
						</Select.Content>
					</Select.Root>
				</div>
			</div>

			<div class="flex gap-2.5 overflow-x-auto pb-1" data-testid="shelter-people-counts">
				{#each shelterPeopleCards as card (card.key)}
					<div
						class="min-w-32 shrink-0 grow rounded-lg border border-border bg-muted/50 p-2.5 shadow-2xs"
						data-testid="shelter-people-{card.key}"
					>
						<div class="text-xs font-medium text-muted-foreground">{card.label}</div>
						<div class="mt-0.5 text-base font-bold text-foreground tabular-nums">
							{card.count ?? '–'}
							<span class="text-xs font-medium text-muted-foreground">คน</span>
						</div>
					</div>
				{/each}
			</div>

			<!-- 5-Group Target Headcount Inputs -->
			<div class="rounded-xl border border-border bg-muted/60 p-4">
				<div class="mb-3 flex items-center justify-between">
					<div>
						<span class="text-sm font-semibold text-foreground"
							>เป้าหมายจำนวนจานแยกกลุ่ม (5 กลุ่ม)</span
						>
						<p class="text-xs text-muted-foreground">
							จัดสรรตามกลุ่มผู้พักพิง และเจ้าหน้าที่และอาสาสมัคร
						</p>
					</div>
					<span
						class="rounded-full bg-[var(--brand-primary)]/10 px-3 py-1 text-xs font-bold text-[var(--brand-primary)]"
					>
						รวม {formTotal} จาน
					</span>
				</div>

				<div class="space-y-3">
					<!-- Standard & Staff Groups -->
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div class="rounded-lg border border-border bg-card p-3 shadow-2xs">
							<Label for="count-regular" class="text-xs font-medium text-foreground"
								>อาหารทั่วไป</Label
							>
							<Input
								id="count-regular"
								type="number"
								min="0"
								bind:value={countRegular}
								aria-invalid={!!countErrors.regular}
								{@attach guard.attach('count-regular')}
								aria-describedby={countErrors.regular ? 'count-regular-error' : undefined}
								class="mt-1.5 h-10 rounded-lg text-sm shadow-2xs"
							/>
							<CountFieldError {guard} id="count-regular" message={countErrors.regular} />
						</div>
						<div class="rounded-lg border border-border bg-card p-3 shadow-2xs">
							<Label for="count-volunteer" class="text-xs font-medium text-foreground"
								>เจ้าหน้าที่/อาสา</Label
							>
							<Input
								id="count-volunteer"
								type="number"
								min="0"
								bind:value={countVolunteer}
								aria-invalid={!!countErrors.volunteer}
								{@attach guard.attach('count-volunteer')}
								aria-describedby={countErrors.volunteer ? 'count-volunteer-error' : undefined}
								class="mt-1.5 h-10 rounded-lg text-sm shadow-2xs"
							/>
							<CountFieldError {guard} id="count-volunteer" message={countErrors.volunteer} />
						</div>
					</div>

					<!-- Dietary / Vulnerable Groups -->
					<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
						<div class="rounded-lg border border-border bg-card p-3 shadow-2xs">
							<Label for="count-halal" class="text-xs font-medium text-foreground">อาหารฮาลาล</Label
							>
							<Input
								id="count-halal"
								type="number"
								min="0"
								bind:value={countHalal}
								aria-invalid={!!countErrors.halal}
								{@attach guard.attach('count-halal')}
								aria-describedby={countErrors.halal ? 'count-halal-error' : undefined}
								class="mt-1.5 h-10 rounded-lg text-sm shadow-2xs"
							/>
							<CountFieldError {guard} id="count-halal" message={countErrors.halal} />
						</div>
						<div class="rounded-lg border border-border bg-card p-3 shadow-2xs">
							<Label for="count-soft-food" class="text-xs font-medium text-foreground"
								>อาหารอ่อน/ผู้สูงอายุ</Label
							>
							<Input
								id="count-soft-food"
								type="number"
								min="0"
								bind:value={countSoftFood}
								aria-invalid={!!countErrors.softFood}
								{@attach guard.attach('count-soft-food')}
								aria-describedby={countErrors.softFood ? 'count-soft-food-error' : undefined}
								class="mt-1.5 h-10 rounded-lg text-sm shadow-2xs"
							/>
							<CountFieldError {guard} id="count-soft-food" message={countErrors.softFood} />
						</div>
						<div class="rounded-lg border border-border bg-card p-3 shadow-2xs">
							<Label for="count-infant" class="text-xs font-medium text-foreground"
								>อาหารทารก/เด็กเล็ก</Label
							>
							<Input
								id="count-infant"
								type="number"
								min="0"
								bind:value={countInfant}
								aria-invalid={!!countErrors.infant}
								{@attach guard.attach('count-infant')}
								aria-describedby={countErrors.infant ? 'count-infant-error' : undefined}
								class="mt-1.5 h-10 rounded-lg text-sm shadow-2xs"
							/>
							<CountFieldError {guard} id="count-infant" message={countErrors.infant} />
						</div>
					</div>
				</div>
			</div>

			<div>
				<Label for="session-notes" class="text-xs font-medium text-foreground"
					>หมายเหตุเพิ่มเติม</Label
				>
				<Textarea
					id="session-notes"
					bind:value={formNotes}
					placeholder="เช่น วัตถุดิบบริจาคพิเศษ, มื้อพิเศษ..."
					rows={3}
					class="mt-1.5 rounded-lg text-sm shadow-2xs"
				/>
			</div>
		</div>

		<Sheet.Footer class="shrink-0 border-t border-border bg-background p-0 px-6 py-4">
			<div
				class="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end sm:gap-3"
			>
				<Button
					variant="outline"
					type="button"
					onclick={() => (createDialogOpen = false)}
					class="rounded-xl sm:w-auto"
				>
					ยกเลิก
				</Button>
				<Button
					type="button"
					onclick={handleCreateSession}
					disabled={createSessionMutation.isPending || !countsValid}
					class="gap-2 sm:w-auto"
				>
					{#if createSessionMutation.isPending}
						<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
						<span>กำลังสร้าง...</span>
					{:else}
						<Check class="h-4 w-4" aria-hidden="true" />
						<span>สร้างรอบมื้ออาหาร</span>
					{/if}
				</Button>
			</div>
		</Sheet.Footer>
	</Sheet.Content>
</Sheet.Root>

<AlertDialog.Root
	open={pendingDeleteSession !== null}
	onOpenChange={(open) => !open && (pendingDeleteSession = null)}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>ลบรอบมื้ออาหารนี้?</AlertDialog.Title>
			<AlertDialog.Description>
				{#if pendingDeleteSession}
					คุณต้องการลบรอบมื้ออาหาร "{pendingDeleteSession.name}" หรือไม่? กู้คืนไม่ได้
				{/if}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel onclick={() => (pendingDeleteSession = null)}>ยกเลิก</AlertDialog.Cancel>
			<AlertDialog.Action
				class="bg-destructive text-white hover:bg-destructive/90"
				onclick={confirmDeleteSession}
			>
				ลบรอบมื้ออาหาร
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
