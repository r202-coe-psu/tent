/** Public API of the `me` feature. */
export type { User } from './domain/user';
export type { MyCard, MyCardNoneReason } from './domain/my-card';
export { useMe, useMyCard, useMyAccessNotice, meKeys } from './application/queries';
export { holdsNoShelterRole } from './domain/access-notice';
export { ownProfileSchema, type OwnProfileInput } from './domain/profile-schema';
export { default as StaffProfilePage } from './ui/staff-profile-page.svelte';
export { default as MyCardDialog } from './ui/my-card-dialog.svelte';
export { default as MyAccessNotice } from './ui/my-access-notice.svelte';
