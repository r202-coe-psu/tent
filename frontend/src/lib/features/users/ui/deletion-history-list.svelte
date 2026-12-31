<script lang="ts">
	import { formatThaiDateTime } from '$lib/utils/date';
	import type { DeletionRecordView } from '../data/users.api';

	/** Every earlier close and restore of an account, newest first (#1681 FR-23). */
	let { history }: { history: readonly DeletionRecordView[] } = $props();

	const NO_REASON = 'ไม่ได้บันทึกเหตุผล';
	const who = (name: string | null, displayName: string | null) => displayName || name || '—';
</script>

<ol class="space-y-2" data-testid="deletion-history">
	{#each history as record (record.deleted_at + record.restored_at)}
		<li class="rounded-lg border border-border p-3 text-sm">
			<dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
				<dt class="text-muted-foreground">ปิดเมื่อ</dt>
				<dd>{formatThaiDateTime(record.deleted_at)}</dd>
				<dt class="text-muted-foreground">ปิดโดย</dt>
				<dd>{who(record.deleted_by, record.deleted_by_display_name)}</dd>
				<dt class="text-muted-foreground">เหตุผล</dt>
				<dd class="break-words whitespace-pre-line">{record.deleted_reason ?? NO_REASON}</dd>
				<dt class="text-muted-foreground">กู้คืนเมื่อ</dt>
				<dd>{formatThaiDateTime(record.restored_at)}</dd>
				<dt class="text-muted-foreground">กู้คืนโดย</dt>
				<dd>{who(record.restored_by, record.restored_by_display_name)}</dd>
			</dl>
		</li>
	{/each}
</ol>
