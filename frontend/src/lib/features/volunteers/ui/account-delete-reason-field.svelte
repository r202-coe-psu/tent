<script lang="ts">
	/** The reason an account delete (#1681 FR-17) or a profile close must give, shared by both dialogs. */
	import { DELETE_REASON_MAX, DELETE_REASON_MIN } from '$lib/features/users';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';

	let {
		value = $bindable(''),
		disabled = false,
		label = 'เหตุผลที่ลบสิทธิ์'
	}: {
		value?: string;
		disabled?: boolean;
		label?: string;
	} = $props();

	const uid = $props.id();
</script>

<div class="space-y-1.5">
	<Label for="{uid}-reason" class="text-sm font-semibold">
		{label} <span class="text-destructive">*</span>
	</Label>
	<Textarea
		id="{uid}-reason"
		data-testid="account-delete-reason"
		bind:value
		{disabled}
		rows={3}
		maxlength={DELETE_REASON_MAX}
		aria-describedby="{uid}-hint"
		placeholder="เช่น จบภารกิจแล้ว"
	/>
	<p id="{uid}-hint" class="text-xs text-muted-foreground">
		อย่างน้อย {DELETE_REASON_MIN} ตัวอักษร ไม่ต้องใส่ข้อมูลส่วนบุคคลหรือข้อมูลสุขภาพ
	</p>
</div>
