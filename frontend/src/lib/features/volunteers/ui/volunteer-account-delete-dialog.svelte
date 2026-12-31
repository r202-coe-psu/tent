<script lang="ts">
	/** Confirms deleting the account behind a volunteer profile; the profile stays open. */
	import { toast } from 'svelte-sonner';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { deleteReasonError } from '$lib/features/users';
	import { errorMessage } from '$lib/utils/errors';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import AccountDeleteReasonField from './account-delete-reason-field.svelte';
	import { accountRemovalLabel } from '../application/volunteer-access';
	import { useDeleteVolunteerAccount } from '../application/queries';
	import type { Volunteer } from '../domain/volunteer.schema';

	let {
		open = $bindable(false),
		volunteer,
		loginName
	}: {
		open?: boolean;
		volunteer: Volunteer;
		loginName: string;
	} = $props();

	const mutation = useDeleteVolunteerAccount(useQueryClient());
	let reason = $state('');
	const reasonInvalid = $derived(deleteReasonError(reason) !== null);

	function confirm(event: MouseEvent) {
		event.preventDefault();
		if (reasonInvalid || mutation.isPending) return;
		mutation.mutate(
			{ volunteer, reason },
			{
				onSuccess: (outcome) => {
					toast.success(`${loginName}: ${accountRemovalLabel(outcome) ?? 'ไม่มีบัญชีให้ลบแล้ว'}`);
					reason = '';
					open = false;
				},
				onError: (error) => toast.error(errorMessage(error))
			}
		);
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>ลบสิทธิ์ของอาสาสมัคร?</AlertDialog.Title>
			<AlertDialog.Description>
				<span class="font-semibold break-all text-foreground">{loginName}</span>
				จะเข้าระบบไม่ได้จนกว่าจะกู้คืนบัญชี ถ้ายังมีสิทธิ์ที่ศูนย์อื่น จะถอนเฉพาะสิทธิ์ของศูนย์นี้ โปรไฟล์อาสาสมัคร
				กะ และใบสมัครไม่เปลี่ยน
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AccountDeleteReasonField bind:value={reason} disabled={mutation.isPending} />
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={mutation.isPending}>ยกเลิก</AlertDialog.Cancel>
			<AlertDialog.Action
				class="bg-destructive text-destructive-foreground hover:bg-destructive/90"
				onclick={confirm}
				disabled={mutation.isPending || reasonInvalid}
			>
				{mutation.isPending ? 'กำลังลบ...' : 'ลบสิทธิ์'}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
