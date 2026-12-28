<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { useHardDeleteShelter, useShelterHardDeletePreview } from '../application/queries';
	import { isHardDeleteConfirmed } from '../domain/shelter-delete';

	let {
		open = $bindable(false),
		code,
		name,
		ondeleted
	}: {
		open?: boolean;
		code: string;
		name: string;
		/** After a successful hard delete (FR-24): the view page goes back to the deleted list. */
		ondeleted?: () => void;
	} = $props();

	const mutation = useHardDeleteShelter();
	const deleting = $derived(mutation.isPending);
	const preview = useShelterHardDeletePreview(
		() => code,
		() => open
	);

	let typed = $state('');
	const confirmed = $derived(isHardDeleteConfirmed(code, typed));
	const inputId = $derived(`hard-delete-confirm-${code}`);

	function setOpen(next: boolean) {
		if (deleting) return;
		open = next;
		if (!next) typed = '';
	}

	async function confirm() {
		if (!confirmed) return;
		try {
			await mutation.mutateAsync({ code, confirmCode: typed });
			toast.success(`ลบศูนย์ ${name} ถาวรแล้ว`);
			typed = '';
			open = false;
			ondeleted?.();
		} catch (err) {
			// FR-14: a failed step leaves the shelter on the deleted page; pressing again resumes.
			toast.error(err instanceof Error ? err.message : 'ลบถาวรไม่สำเร็จ กรุณาลองอีกครั้ง');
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
				>ลบศูนย์ {name} ถาวร</AlertDialog.Title
			>
			<AlertDialog.Description class="text-sm text-slate-600">
				รหัสศูนย์ <span class="font-semibold text-slate-900 tabular-nums">{code}</span> ·
				<strong class="text-red-700">กู้คืนไม่ได้</strong>
			</AlertDialog.Description>
		</AlertDialog.Header>

		<div class="space-y-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
			<p class="font-semibold">สิ่งที่จะถูกลบ</p>
			<ul class="list-disc space-y-1 pl-5">
				<li>ข้อมูลผู้พักพิงและข้อมูลปฏิบัติการทั้งหมดของศูนย์</li>
				<li data-testid="hard-delete-user-count">
					สิทธิ์ของผู้ใช้
					{#if preview.isPending}
						<Loader2 class="inline h-3.5 w-3.5 animate-spin" aria-label="กำลังนับ" />
					{:else if preview.data}
						<strong class="tabular-nums">{preview.data.user_count}</strong>
					{:else}
						—
					{/if}
					คน (บัญชียังอยู่)
				</li>
				<li>kiosk banner ของศูนย์</li>
			</ul>
			<p class="text-xs text-red-800">
				เหลือไว้เฉพาะรหัสกับชื่อศูนย์ เพื่อให้ใบส่งต่อและการโอนย้ายเดิมแสดงชื่อได้
			</p>
		</div>

		<p class="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
			<TriangleAlert class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
			<span
				>ถ้าศูนย์นี้มี edge server ให้ถอด edge ก่อน มิฉะนั้น edge จะส่งข้อมูลขึ้น central ไม่ได้</span
			>
		</p>

		<div class="space-y-1.5">
			<Label for={inputId} class="text-sm text-slate-700">
				พิมพ์รหัสศูนย์ <span class="font-semibold tabular-nums">{code}</span> เพื่อยืนยัน
			</Label>
			<Input
				id={inputId}
				bind:value={typed}
				autocomplete="off"
				disabled={deleting}
				placeholder={code}
				data-testid="hard-delete-confirm-input"
			/>
		</div>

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
				disabled={deleting || !confirmed}
				onclick={confirm}
				data-testid="confirm-hard-delete"
			>
				{#if deleting}
					<Loader2 class="h-4 w-4 animate-spin" />
					<span>กำลังลบถาวร...</span>
				{:else}
					<span>ลบถาวร</span>
				{/if}
			</Button>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
