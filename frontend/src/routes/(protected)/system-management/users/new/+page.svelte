<script lang="ts">
	import { UserCreatePage } from '$lib/features/users';
	import { VolunteerAccountPicker } from '$lib/features/volunteers';
</script>

<UserCreatePage allowSystemAdminRole backHref="/system-management/users">
	{#snippet volunteerPicker(shelter)}
		<VolunteerAccountPicker {...shelter} usersBase="/system-management/users" />
	{/snippet}
</UserCreatePage>
