<script lang="ts">
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { useSoftDeleteShelter } from '../application/queries';
	import { ShelterDeleteBlockedError } from '../data/shelters.api';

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
		 * Someone moved in after the page checked (the server's 409, FR-7): the edit page opens its
		 * close-shelter dialog instead (lead review on #1719). Without it, go to the edit page.
		 */
		onrequestclose?: () => void;
	} = $props();

	const mutation = useSoftDeleteShelter();
	const deleting = $derived(mutation.isPending);

	function setOpen(next: boolean) {
		if (deleting) return;
		open = next;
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
				// The page found it empty, but someone is in it now: close it first, like the page does.
				toast.info(`ศูนย์นี้ยังมีผู้พักพิงอยู่ ${err.total} คน ต้องปิดศูนย์ก่อนจึงจะลบได้`);
				await goToClose();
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

		<p class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
			ศูนย์จะหายจากรายการศูนย์ ตัวเลือกศูนย์ และหน้าสาธารณะทั้งหมด
			ข้อมูลในศูนย์ยังอยู่ครบจนกว่าจะลบถาวร
		</p>

		<AlertDialog.Footer class="rounded-b-2xl">
			<Button
				type="button"
				variant="outline"
				class="min-h-11 sm:min-h-9"
				disabled={deleting}
				onclick={() => setOpen(false)}
			>
				ยกเลิก
			</Button>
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
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
