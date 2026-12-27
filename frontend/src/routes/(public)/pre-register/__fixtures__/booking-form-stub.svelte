<script lang="ts">
	import type { BookingTicketModel } from '$lib/features/public-register';

	/** Stands in for `BookingForm`: one button that reports a finished booking. */
	const { onbooked }: { onbooked: (ticket: BookingTicketModel) => void } = $props();

	const booked: BookingTicketModel = {
		code: 'T-NEW',
		shelter_code: 'SH001',
		shelter_name: 'ศูนย์พักพิงทดสอบ',
		first_name: 'สมชาย',
		last_name: 'ใจดี',
		status: 'pre_registered',
		booked_at: new Date().toISOString(),
		member_count: 1
	};
</script>

<button type="button" onclick={() => onbooked(booked)}>stub-book</button>
