<script lang="ts">
	/**
	 * "การดำเนินการ" of the mobile volunteer profile: the actions that change the account or the
	 * profile's open/closed state, as a vertical list of full-width buttons (#1743). The access
	 * and close buttons keep their own permission checks (`volunteer-access-actions`,
	 * `volunteer-close-controls`) — nothing here decides who may do what.
	 */
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import type { VolunteerAccessStatus } from '../domain/volunteer-access-status';
	import type { Volunteer } from '../domain/volunteer.schema';
	import VolunteerAccessActions from './volunteer-access-actions.svelte';
	import VolunteerCloseControls from './volunteer-close-controls.svelte';

	let {
		open = $bindable(false),
		volunteer,
		shelterLine,
		accessStatus
	}: {
		open?: boolean;
		volunteer: Volunteer;
		shelterLine: string;
		accessStatus: VolunteerAccessStatus;
	} = $props();

	const fullName = $derived(`${volunteer.first_name} ${volunteer.last_name}`.trim());
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		<Dialog.Header>
			<Dialog.Title>การดำเนินการ</Dialog.Title>
			<Dialog.Description>{fullName} · {volunteer.volunteer_code}</Dialog.Description>
		</Dialog.Header>
		<div class="space-y-2">
			<p class="text-xs font-semibold text-muted-foreground">ปฏิบัติการ</p>
			<VolunteerAccessActions
				{volunteer}
				status={accessStatus}
				{shelterLine}
				class="[&_:is(a,button)]:min-h-11 [&_:is(a,button)]:w-full [&_:is(a,button)]:text-sm"
			/>
			<VolunteerCloseControls
				{volunteer}
				{accessStatus}
				layout="list"
				onChanged={() => (open = false)}
			/>
			<Button variant="ghost" class="min-h-11 w-full" onclick={() => (open = false)}>ปิด</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>
