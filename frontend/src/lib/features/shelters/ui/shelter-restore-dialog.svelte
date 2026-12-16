<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { useRestoreShelter } from '../application/queries';
	import { operationStatusLabel } from '../domain/shelter-delete';

	let {
		open = $bindable(false),
		code,
		name,
		operationStatus,
		onrestored
	}: {
		open?: boolean;
		code: string;
		name: string;
		/** The status the shelter had when it was deleted — it comes back with it (FR-9). */
		operationStatus: string | null | undefined;
		onrestored?: () => void;
	} = $props();

	const mutation = useRestoreShelter();
	const restoring = $derived(mutation.isPending);

	function setOpen(next: boolean) {
		if (!restoring) open = next;
	}

	async function confirm() {
		try {
			await mutation.mutateAsync(code);
			toast.success(`กู้คืนศูนย์ ${name} แล้ว`);
			open = false;
			onrestored?.();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : 'กู้คืนศูนย์ไม่สำเร็จ');
		}
	}
</script>

<AlertDialog.Root bind:open={() => open, setOpen}>
	<AlertDialog.Content
		class="gap-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-md sm:max-w-md"
		escapeKeydownBehavior={restoring ? 'ignore' : 'close'}
	>
		<AlertDialog.Header class="space-y-2 text-left">
			<AlertDialog.Title class="text-lg font-bold text-slate-900"
				>กู้คืนศูนย์ {name}</AlertDialog.Title
			>
			<AlertDialog.Description class="text-sm text-slate-600">
				ศูนย์จะกลับมาด้วยสถานะ
				<strong class="text-slate-900">{operationStatusLabel(operationStatus)}</strong>
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer class="rounded-b-2xl">
			<Button
				type="button"
				variant="outline"
				class="min-h-11 sm:min-h-9"
				disabled={restoring}
				onclick={() => setOpen(false)}
			>
				ยกเลิก
			</Button>
			<Button
				type="button"
				class="btn-primary-brand min-h-11 sm:min-h-9"
				disabled={restoring}
				onclick={confirm}
				data-testid="confirm-restore"
			>
				{#if restoring}
					<Loader2 class="h-4 w-4 animate-spin" />
					<span>กำลังกู้คืน...</span>
				{:else}
					<span>กู้คืนศูนย์</span>
				{/if}
			</Button>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
