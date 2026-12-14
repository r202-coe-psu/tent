<script lang="ts">
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	// Pure client-safe entry, not the people barrel: people UI imports the shelters barrel (cycle).
	import { STATUS_LABELS } from '$lib/features/people/pure';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { useSoftDeleteShelter } from '../application/queries';
	import { ShelterDeleteBlockedError } from '../data/shelters.api';
	import { shelterCloseCountRows } from '../domain/shelter-close-flow';

	let {
		open = $bindable(false),
		code,
		name,
		ondeleted,
		onrequestclose
	}: {
		open?: boolean;
		code: string;
		name: string;
		/** After a successful soft delete (FR-24: the page goes back to the list). */
		ondeleted?: () => void;
		/**
		 * FR-23 "ไปปิดศูนย์": the edit page opens its close-shelter dialog right here. Without it the
		 * button navigates to the edit page (from anywhere else).
		 */
		onrequestclose?: () => void;
	} = $props();

	const mutation = useSoftDeleteShelter();
	/** FR-23: the 409 of FR-7 — who is still in the shelter. Cleared when the dialog reopens. */
	let blocked = $state.raw<{ total: number; by_status: Record<string, number> } | null>(null);

	const deleting = $derived(mutation.isPending);
	const rows = $derived(blocked ? shelterCloseCountRows(blocked.by_status, STATUS_LABELS) : []);

	function setOpen(next: boolean) {
		if (deleting) return;
		open = next;
		if (next) blocked = null;
	}

	async function goToClose() {
		open = false;
		if (onrequestclose) {
			// Let this dialog unmount its focus trap before the close dialog takes over.
			await tick();
			onrequestclose();
			return;
		}
		goto(resolve(`/system-management/shelters/edit/${encodeURIComponent(code)}`));
	}

	async function confirm() {
		try {
			await mutation.mutateAsync(code);
			toast.success(`ลบศูนย์ ${name} แล้ว กู้คืนได้จากหน้าจัดการศูนย์พักพิงที่ถูกลบ`);
			open = false;
			ondeleted?.();
		} catch (err) {
			if (err instanceof ShelterDeleteBlockedError) {
				blocked = { total: err.total, by_status: err.by_status };
				return;
			}
			toast.error(err instanceof Error ? err.message : 'ลบศูนย์ไม่สำเร็จ');
		}
	}
</script>

<AlertDialog.Root bind:open={() => open, setOpen}>
	<AlertDialog.Content
		class="gap-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-md sm:max-w-lg"
		escapeKeydownBehavior={deleting ? 'ignore' : 'close'}
		interactOutsideBehavior="ignore"
	>
		<AlertDialog.Header class="space-y-2 text-left">
			<AlertDialog.Title class="text-lg font-bold text-slate-900"
				>ยืนยันลบศูนย์ {name}</AlertDialog.Title
			>
			<AlertDialog.Description class="text-sm text-slate-600">
				รหัสศูนย์ <span class="font-semibold text-slate-900 tabular-nums">{code}</span> · กู้คืนได้จากหน้าจัดการศูนย์พักพิงที่ถูกลบ
			</AlertDialog.Description>
		</AlertDialog.Header>

		{#if blocked}
			<div class="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4" role="alert">
				<div class="flex items-start gap-2">
					<TriangleAlert class="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
					<p class="text-sm font-semibold text-amber-900">
						ศูนย์นี้ยังมีผู้พักพิงอยู่ <span class="tabular-nums">{blocked.total}</span> คน กรุณาปิดศูนย์ก่อนลบ
					</p>
				</div>
				<ul class="space-y-1 text-sm text-slate-800">
					{#each rows as row (row.status)}
						<li class="flex items-center justify-between gap-3">
							<span>{row.label}</span>
							<span class="font-semibold tabular-nums">{row.count} คน</span>
						</li>
					{/each}
				</ul>
				<Button type="button" variant="outline" class="min-h-11 sm:min-h-9" onclick={goToClose}>
					ปิดศูนย์
				</Button>
			</div>
		{:else}
			<p class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
				ศูนย์จะหายจากรายการศูนย์ ตัวเลือกศูนย์ และหน้าสาธารณะทั้งหมด
				ข้อมูลในศูนย์ยังอยู่ครบจนกว่าจะลบถาวร
			</p>
		{/if}

		<AlertDialog.Footer class="rounded-b-2xl">
			<Button
				type="button"
				variant="outline"
				class="min-h-11 sm:min-h-9"
				disabled={deleting}
				onclick={() => setOpen(false)}
			>
				{blocked ? 'ปิดหน้าต่าง' : 'ยกเลิก'}
			</Button>
			{#if !blocked}
				<Button
					type="button"
					class="btn-destructive-brand min-h-11 sm:min-h-9"
					disabled={deleting}
					onclick={confirm}
					data-testid="confirm-soft-delete"
				>
					{#if deleting}
						<Loader2 class="h-4 w-4 animate-spin" />
						<span>กำลังลบศูนย์...</span>
					{:else}
						<span>ลบศูนย์</span>
					{/if}
				</Button>
			{/if}
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
