<script lang="ts">
	/**
	 * On-Site Check-In — scan result panel. Three states: nothing scanned yet
	 * (placeholder), a scanned code that matched no volunteer (`notFoundCode`),
	 * or a matched `volunteer` + their resolved today `assignment` (or none).
	 *
	 * Action gating mirrors `roster-row.svelte`'s identity-verification gate
	 * verbatim (`blockedByIdentity`) so this screen and the SM-facing roster
	 * tab never disagree about when a fresh check-in is allowed. `isEarly` is
	 * this screen's own advisory on top of that — not a new access gate, see
	 * `volunteer-check-in.svelte`'s header comment.
	 */
	import ScanLine from '@lucide/svelte/icons/scan-line';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import Loader from '@lucide/svelte/icons/loader';
	import LogIn from '@lucide/svelte/icons/log-in';
	import LogOut from '@lucide/svelte/icons/log-out';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Clock from '@lucide/svelte/icons/clock';
	import Lock from '@lucide/svelte/icons/lock';
	import Zap from '@lucide/svelte/icons/zap';
	import * as Card from '$lib/components/ui/card/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { resolve } from '$app/paths';
	import { useSkillOptions } from '../application/queries';
	import { resolveSkillOption, type SkillOption } from '../domain/skill-catalog';
	import { describeCheckEvent } from '../domain/check-event-source';
	import type { Volunteer } from '../domain/volunteer.schema';
	import type { ShiftAssignment, ShiftAssignmentStatus } from '../domain/shift-assignment.schema';
	import type { Job } from '../domain/job.schema';

	let {
		volunteer,
		notFoundCode,
		assignment,
		job,
		blockedByIdentity,
		blockedByDispatch,
		blockedByLateness,
		notYetOnShift,
		isEarly,
		earlyByLabel,
		checkInPending,
		checkOutPending,
		oncheckin,
		oncheckout,
		onclear
	}: {
		volunteer: Volunteer | null;
		notFoundCode: string | null;
		assignment: ShiftAssignment | undefined;
		job: Job | undefined;
		blockedByIdentity: boolean;
		/** The volunteer hasn't accepted this dispatched offer yet — not a real
		 * commitment, so it must block check-in the same way an unverified identity
		 * does (see `volunteer-check-in.svelte`'s `isPendingDispatch`). */
		blockedByDispatch: boolean;
		/** The shift's duty window (+ grace) is already over — check-IN only, never
		 * check-out (see `volunteer-check-in.svelte`'s `blockedByLateness`). */
		blockedByLateness: boolean;
		notYetOnShift: boolean;
		isEarly: boolean;
		earlyByLabel: string;
		checkInPending: boolean;
		checkOutPending: boolean;
		oncheckin: () => void;
		oncheckout: () => void;
		onclear: () => void;
	} = $props();

	const STATUS_LABELS: Record<ShiftAssignmentStatus, string> = {
		assigned: 'รับกะแล้ว',
		standby: 'รอเข้ากะ',
		checked_in: 'กำลังปฏิบัติหน้าที่',
		completed: 'เสร็จสิ้นงานอาสาสมัคร',
		no_show: 'ขาดปฏิบัติงาน',
		cancelled: 'ยกเลิก'
	};

	function fullName(v: Volunteer): string {
		return `${v.first_name} ${v.last_name}`.trim();
	}

	/** Cosmetic only — not a persisted field. Gives the screen something ticket-shaped to show. */
	function ticketCode(v: Volunteer): string {
		const suffix = v._id.slice(-6).toUpperCase();
		return `TKT-VOL-${suffix || v.volunteer_code.replace(/\D/g, '')}`;
	}

	function formatTime(ts: string): string {
		return new Date(ts).toLocaleTimeString('th-TH', {
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'Asia/Bangkok'
		});
	}

	function formatDate(ts: string): string {
		return new Date(ts).toLocaleDateString('th-TH', {
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			timeZone: 'Asia/Bangkok'
		});
	}

	const skillCatalog = useSkillOptions();
	const skills = $derived.by<SkillOption[]>(() => {
		if (!volunteer) return [];
		// This map is a local deduplication buffer and is not exposed to the template.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const map = new Map<string, SkillOption>();
		for (const value of volunteer.skills) {
			const option = resolveSkillOption(value, skillCatalog.options);
			if (option && !map.has(option.code)) {
				map.set(option.code, option);
			}
		}
		return Array.from(map.values());
	});
</script>

{#if volunteer}
	<Card.Root
		class="overflow-hidden border-2 shadow-lg {assignment?.status === 'checked_in'
			? 'border-emerald-300'
			: isEarly
				? 'border-amber-300'
				: 'border-border'}"
	>
		<div
			class="h-1.5 w-full {assignment?.status === 'checked_in'
				? 'bg-emerald-500'
				: isEarly
					? 'bg-amber-500'
					: 'bg-primary/60'}"
		></div>
		<Card.Content class="space-y-4">
			<div class="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
				<div class="flex min-w-0 items-start gap-3">
					<div
						class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-heading font-bold text-primary"
					>
						{volunteer.first_name.charAt(0)}
					</div>
					<div class="min-w-0">
						<h4 class="text-heading font-bold wrap-break-word text-foreground">
							{fullName(volunteer)}
							{#if volunteer.nickname}<span class="font-normal text-muted-foreground"
									>({volunteer.nickname})</span
								>{/if}
						</h4>
						<p
							class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground"
						>
							{#if volunteer.phone}<span class="whitespace-nowrap">{volunteer.phone}</span>
							{/if}
							<span class="whitespace-nowrap">ID: {volunteer.volunteer_code}</span>
							<span class="font-mono text-overline font-normal whitespace-nowrap"
								>{ticketCode(volunteer)}</span
							>
						</p>
					</div>
				</div>
				{#if assignment?.status === 'checked_in'}
					<Badge
						class="shrink-0 gap-1 border-emerald-300 bg-emerald-50 text-emerald-700"
						variant="outline"
					>
						<span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
						ปฏิบัติงานอยู่ในศูนย์
					</Badge>
				{:else if !assignment}
					<Badge variant="outline" class="shrink-0 gap-1 text-muted-foreground">ไม่มีกะวันนี้</Badge
					>
				{:else if blockedByDispatch}
					<Badge
						class="shrink-0 gap-1 border-amber-300 bg-amber-50 text-amber-700"
						variant="outline"
					>
						<Lock class="size-3" />
						รอยืนยันการมอบหมาย
					</Badge>
				{:else if blockedByIdentity}
					<Badge
						class="shrink-0 gap-1 border-amber-300 bg-amber-50 text-amber-700"
						variant="outline"
					>
						<Lock class="size-3" />
						รอยืนยันตัวตน
					</Badge>
				{:else if blockedByLateness}
					<Badge class="shrink-0 gap-1 border-rose-300 bg-rose-50 text-rose-700" variant="outline">
						<AlertCircle class="size-3" />
						เลยเวลาปฏิบัติงานแล้ว
					</Badge>
				{:else if isEarly}
					<Badge
						class="shrink-0 gap-1 border-amber-300 bg-amber-50 text-amber-700"
						variant="outline"
					>
						<Clock class="size-3" />
						ยังไม่ได้เช็คอิน
					</Badge>
				{:else}
					<Badge variant="outline" class="shrink-0 gap-1 text-muted-foreground">
						{STATUS_LABELS[assignment.status]}
					</Badge>
				{/if}
			</div>

			{#if assignment}
				<div class="grid grid-cols-1 gap-3 rounded-xl bg-muted/40 p-3 sm:grid-cols-2">
					<div>
						<p class="text-overline font-semibold text-muted-foreground">
							ชื่องานและฝ่ายที่ได้รับมอบหมาย
						</p>
						<p class="mt-1 text-body font-bold text-foreground">
							{job?.title ?? assignment.station}
						</p>
						{#if job?.description}
							<p class="mt-0.5 text-caption text-muted-foreground">{job.description}</p>
						{/if}
					</div>
					<div>
						<p class="flex items-center gap-1 text-overline font-semibold text-muted-foreground">
							<Clock class="size-3" />
							กะเวลาปฏิบัติหน้าที่
						</p>
						<p class="mt-1 text-body font-bold text-foreground">
							{formatTime(assignment.duty_window.start_ts)}–{formatTime(
								assignment.duty_window.end_ts
							)} น.
						</p>
						<p class="mt-0.5 text-caption text-muted-foreground">
							วันที่: {formatDate(assignment.duty_window.start_ts)}
						</p>
					</div>
				</div>

				{#if skills.length > 0}
					<div>
						<p class="mb-1.5 text-overline font-semibold text-muted-foreground">
							ทักษะความชำนาญที่ผ่านการรับรอง
						</p>
						<div class="flex flex-wrap gap-1.5">
							{#each skills as skill, idx (`${skill.code}-${idx}`)}
								<Badge variant="outline" class="text-overline font-normal">
									{skill.label}
								</Badge>
							{/each}
						</div>
					</div>
				{/if}

				{#if assignment.status === 'checked_in' && assignment.check_in_at}
					<div
						class="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3"
					>
						<LogIn class="mt-0.5 size-4 shrink-0 text-emerald-700" />
						<p class="text-caption text-emerald-900">
							<span class="font-bold"
								>เช็คอินเข้างานแล้วเมื่อ: {formatTime(assignment.check_in_at)} น.</span
							><br />
							{describeCheckEvent({
								kind: 'check_in',
								method: assignment.check_in_method,
								by: assignment.check_in_by,
								volunteerName: volunteer ? fullName(volunteer) : ''
							}).actorLine}
						</p>
					</div>
				{:else if assignment.status === 'completed' && assignment.check_out_at}
					<div class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
						<LogOut class="mt-0.5 size-4 shrink-0 text-amber-700" />
						<p class="text-caption text-amber-900">
							<span class="font-bold"
								>เช็คเอาต์ออกงานแล้วเมื่อ: {formatTime(assignment.check_out_at)} น.</span
							><br />
							{describeCheckEvent({
								kind: 'check_out',
								method: assignment.check_out_method,
								by: assignment.check_out_by,
								volunteerName: volunteer ? fullName(volunteer) : ''
							}).actorLine}
						</p>
					</div>
				{:else if blockedByDispatch}
					<div class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
						<Lock class="mt-0.5 size-4 shrink-0 text-amber-700" />
						<p class="text-caption text-amber-900">
							อาสาสมัครยังไม่ได้ตอบรับการมอบหมายกะนี้ — รอยืนยันการมอบหมายก่อน จึงจะเช็คอินได้
						</p>
					</div>
				{:else if blockedByIdentity}
					<div class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
						<Lock class="mt-0.5 size-4 shrink-0 text-amber-700" />
						<p class="text-caption text-amber-900">
							ต้องให้เจ้าหน้าที่ตรวจบัตรประชาชนและยืนยันตัวตนก่อน จึงจะเช็คอินเข้ากะได้
						</p>
					</div>
				{:else if blockedByLateness}
					<div class="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/60 p-3">
						<AlertCircle class="mt-0.5 size-4 shrink-0 text-rose-700" />
						<p class="text-caption text-rose-900">
							กะนี้สิ้นสุดไปแล้ว (สิ้นสุด {formatTime(assignment.duty_window.end_ts)} น.) — เช็คอินไม่ได้อีกต่อไป
							กรุณาตรวจสอบว่าเลือกกะถูกต้อง หรือติดต่อเจ้าหน้าที่หากต้องบันทึกย้อนหลัง
						</p>
					</div>
				{:else if isEarly}
					<div class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
						<AlertCircle class="mt-0.5 size-4 shrink-0 text-amber-700" />
						<p class="text-caption text-amber-900">
							ยังไม่ถึงเวลาเข้างาน (กะเริ่ม {formatTime(assignment.duty_window.start_ts)} น.)<br />
							มาก่อนเวลา {earlyByLabel} (กะของท่านคือ {formatTime(
								assignment.duty_window.start_ts
							)}–{formatTime(assignment.duty_window.end_ts)} น.)
						</p>
					</div>
				{/if}
			{:else}
				<div class="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3">
					<AlertCircle class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
					<p class="text-caption text-muted-foreground">
						ไม่พบกะปฏิบัติงานของอาสาสมัครท่านนี้ในวันนี้ — โปรดตรวจสอบตารางกะ
						หรือมอบหมายกะก่อนเช็คอิน
					</p>
				</div>
			{/if}

			<div class="flex items-center gap-2 border-t border-border pt-3">
				<button
					type="button"
					onclick={onclear}
					class="flex h-11 shrink-0 items-center gap-0.5 rounded-xl px-2.5 text-caption font-bold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
				>
					ล้างหน้าจอ
				</button>

				{#if assignment?.status === 'checked_in'}
					<Button
						variant="outline"
						class="h-auto min-h-11 flex-1 gap-1.5 rounded-xl border border-rose-200 bg-rose-50 py-2 text-body font-bold whitespace-normal text-rose-700 hover:bg-rose-100 hover:text-rose-800"
						onclick={oncheckout}
						disabled={checkOutPending}
					>
						{#if checkOutPending}
							<Loader class="size-4 animate-spin" />
						{:else}
							<LogOut class="size-4" />
						{/if}
						กดยืนยันเช็คเอาต์ออกงาน
					</Button>
				{:else if blockedByDispatch}
					<Button
						disabled
						class="h-auto min-h-11 flex-1 rounded-xl py-2 text-body font-bold whitespace-normal"
					>
						<Lock class="mr-1.5 size-4" />
						รอยืนยันการมอบหมายก่อนเช็คอิน
					</Button>
				{:else if blockedByIdentity}
					<Button
						disabled
						class="h-auto min-h-11 flex-1 rounded-xl py-2 text-body font-bold whitespace-normal"
					>
						<Lock class="mr-1.5 size-4" />
						รอยืนยันตัวตนก่อนเช็คอิน
					</Button>
				{:else if blockedByLateness}
					<Button
						disabled
						class="h-auto min-h-11 flex-1 rounded-xl bg-rose-100 py-2 text-body font-bold whitespace-normal text-rose-700"
					>
						<AlertCircle class="mr-1.5 size-4" />
						เลยเวลากะแล้ว เช็คอินไม่ได้
					</Button>
				{:else if notYetOnShift && isEarly}
					<Button
						class="h-auto min-h-11 flex-1 gap-1.5 rounded-xl bg-amber-500 py-2 text-body font-bold whitespace-normal text-white shadow-sm hover:bg-amber-600"
						onclick={oncheckin}
						disabled={checkInPending}
					>
						{#if checkInPending}
							<Loader class="size-4 animate-spin" />
						{:else}
							<Zap class="size-4" />
						{/if}
						ยืนยันเช็คอินล่วงหน้า/หน้างาน
					</Button>
				{:else if notYetOnShift}
					<Button
						class="h-auto min-h-11 flex-1 gap-1.5 rounded-xl bg-emerald-500 py-2 text-body font-bold whitespace-normal text-white shadow-sm hover:bg-emerald-600"
						onclick={oncheckin}
						disabled={checkInPending}
					>
						{#if checkInPending}
							<Loader class="size-4 animate-spin" />
						{:else}
							<LogIn class="size-4" />
						{/if}
						เช็คอิน
					</Button>
				{:else}
					<Button
						href={resolve('/back-office/volunteers?tab=people')}
						variant="outline"
						class="h-auto min-h-11 flex-1 gap-1 rounded-xl py-2 text-body font-bold whitespace-normal"
					>
						ดูโปรไฟล์เต็ม
						<ChevronRight class="size-3.5" />
					</Button>
				{/if}
			</div>
		</Card.Content>
	</Card.Root>
{:else if notFoundCode}
	<Card.Root class="border-destructive/30 bg-destructive/5">
		<Card.Content class="flex items-start gap-3">
			<AlertCircle class="mt-0.5 size-5 shrink-0 text-destructive" />
			<div class="min-w-0">
				<p class="text-body font-bold text-foreground">
					ไม่พบข้อมูลอาสาสมัครจากรหัส "{notFoundCode}"
				</p>
				<p class="mt-1 text-caption text-muted-foreground">
					โปรดตรวจสอบรหัส QR อีกครั้ง หรือค้นหาด้วยชื่อ/เบอร์โทรในช่อง "ค้นหาด่วน" ด้านซ้าย
				</p>
				<Button variant="outline" size="sm" class="mt-3" onclick={onclear}>ล้างหน้าจอ</Button>
			</div>
		</Card.Content>
	</Card.Root>
{:else}
	<Card.Root class="border-dashed border-border bg-card">
		<Card.Content class="flex flex-col items-center gap-2 py-14 text-center">
			<div
				class="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary"
			>
				<ScanLine class="size-8" />
			</div>
			<h3 class="text-heading font-bold text-foreground">พร้อมสำหรับการสแกนรายงานตัว</h3>
			<p class="max-w-sm text-caption text-muted-foreground">
				สแกนตั๋ว QR จากมือถือของอาสาสมัคร หรือพิมพ์ค้นหาด้วยชื่อ/รหัส/เบอร์โทร
				เพื่อแสดงการ์ดยืนยันตัวตน
			</p>
		</Card.Content>
	</Card.Root>
{/if}
