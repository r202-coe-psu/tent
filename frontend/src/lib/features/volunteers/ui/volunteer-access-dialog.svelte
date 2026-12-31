<script lang="ts">
	import { actorLabel, isSystemActor } from '../domain/actor-label';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Mail from '@lucide/svelte/icons/mail';
	import Lock from '@lucide/svelte/icons/lock';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Save from '@lucide/svelte/icons/save';
	import UserX from '@lucide/svelte/icons/user-x';
	import UserMinus from '@lucide/svelte/icons/user-minus';
	import Info from '@lucide/svelte/icons/info';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import DatePicker from '$lib/components/date-picker.svelte';
	import PasswordRuleChecklist from '$lib/components/password-rule-checklist.svelte';
	import {
		COORDINATOR_GRANTABLE_CAPABILITIES,
		STAFF_CAPABILITIES,
		STAFF_CAPABILITY_DESCRIPTIONS,
		isShelterManager,
		isSystemAdmin,
		roleOptionLabel,
		type StaffCapability
	} from '$lib/auth/roles';
	import {
		MAX_GRANT_DAYS,
		grantExpiryLabel,
		grantExpiryRange,
		isCoordinatorGrantableRole
	} from '$lib/auth/role-grants';
	import { authStore } from '$lib/stores/auth.svelte';
	import { formatThaiDateTime, formatThaiShortDate } from '$lib/utils/date';
	import { DeletionHistoryList } from '$lib/features/users';
	import { generateTemporaryPassphrase } from '$lib/auth/passphrase-generator';
	import {
		useDeletedVolunteerAccount,
		useVolunteerGrants,
		volunteerKeys
	} from '../application/queries';
	import { errorMessage } from '$lib/utils/errors';
	import {
		ROLE_REQUIRED_MESSAGE,
		accessState,
		VOLUNTEER_ACCESS_PHONE_MESSAGE,
		accountPhone,
		coordinatorAccessSchema,
		grantVolunteerAccess,
		grantVolunteerAccessAsCoordinator,
		hasInvalidAccessPhone,
		isRestorableVolunteerAccount,
		restoreVolunteerAccess,
		revokeVolunteerGrants,
		volunteerAccessSchema,
		volunteerPasswordError
	} from '../application/volunteer-access';
	import { accessEndingParts } from '../domain/volunteer-access-status';
	import { identityVerificationStatus } from '../domain/verification';
	import type { Volunteer } from '../domain/volunteer.schema';

	let {
		open = $bindable(false),
		volunteer,
		shelterLine,
		ondelete
	}: {
		open?: boolean;
		volunteer: Volunteer;
		shelterLine: string;
		/** Set where the account may be deleted from here; the host asks for the reason. */
		ondelete?: () => void;
	} = $props();

	/** FR-21 / FR-9: a closed profile is reopened first (card button "เปิดใช้งานอีกครั้ง"). */
	const INACTIVE_PROFILE_MESSAGE = 'เปิดใช้งานอาสาสมัครก่อนจึงจะออกสิทธิ์ได้';
	/** FR-16: a role a shelter manager gave cannot be changed by a coordinator. */
	const MANAGER_GIVEN_NOTE = 'ผู้จัดการศูนย์เป็นผู้ให้ แก้ไขได้ที่หน้าผู้ใช้งาน';
	const NO_EXPIRY_NOTE = 'บทบาทนี้กำหนดวันหมดอายุไม่ได้';

	const queryClient = useQueryClient();
	let pending = $state(false);

	const loginPhone = $derived(accountPhone(volunteer.phone));
	const phoneBlocksAccess = $derived(hasInvalidAccessPhone(volunteer.phone));
	const fullName = $derived(`${volunteer.first_name} ${volunteer.last_name}`.trim());

	/** SA and the shelter's manager may give a role for good; a coordinator may not (#955). */
	const givesPermanent = $derived.by(() => {
		const roles = authStore.user?.roles ?? [];
		return isSystemAdmin(roles) || isShelterManager(roles, volunteer.shelter_code);
	});
	/** SA / SM end the access on a chosen day instead of giving the role for good. */
	let hasExpiry = $state(false);
	/**
	 * Roles with a required expiry: always for a coordinator, by the checkbox for SA / SM. The form
	 * and the rules are then the same whoever grants; the BFF enforces them.
	 */
	const timed = $derived(!givesPermanent || hasExpiry);
	const roleChoices = $derived<readonly StaffCapability[]>(
		givesPermanent ? STAFF_CAPABILITIES : COORDINATOR_GRANTABLE_CAPABILITIES
	);
	/** Only the roles a coordinator may grant can carry an expiry. */
	const noExpiryRole = (capability: StaffCapability) =>
		timed && !isCoordinatorGrantableRole(capability);
	const expiryRange = $derived(grantExpiryRange());
	// Access is first given, or given again, only once the identity is verified in this shelter
	// (#1044), whoever grants. Editing or revoking a grant the account already holds stays open
	// (CR-221 FR-3), so `blockedReason` below checks it only while the account holds no grant here:
	// a grant beside a manager's permanent role is a new one (A1-2).
	const unverifiedHere = $derived(identityVerificationStatus(volunteer) !== 'verified');
	// Any grant in this shelter can be taken back here, whoever issued it (FR-17); a role a manager
	// gave has no grant and is changed on the users page (FR-16).
	const grantsQuery = useVolunteerGrants(
		() => volunteer,
		() => open && timed
	);
	const grantedAccount = $derived(grantsQuery.data?.email ?? null);
	// SM / SA giving a permanent role do not read the grants view, so their only sign of an existing account is the
	// profile's `user_name`; they treat it as existing only while the phone default stands in:
	// should the account turn out to be gone, it is recreated with that phone password and a
	// forced change, never an unknown one.
	const linkedAccountKnown = $derived(Boolean(volunteer.user_name) && loginPhone !== null);
	// #1681 FR-14 — the profile may still name an account that was deleted since: SA / SM may
	// restore it under its own name instead of being sent to create a reserved one.
	const deletedQuery = useDeletedVolunteerAccount(
		() => volunteer,
		() => open && givesPermanent
	);
	const deletedAccount = $derived(givesPermanent ? (deletedQuery.data ?? null) : null);
	// A coordinator restores it too (CR-221 decision log 2026-12-23), with a grant that expires; they
	// are told its name and date, not who closed it or why (CR-273 FR-24).
	const coordinatorDeleted = $derived(
		givesPermanent ? null : (grantsQuery.data?.deleted_account ?? null)
	);
	const restoring = $derived(
		coordinatorDeleted !== null || isRestorableVolunteerAccount(deletedAccount, volunteer)
	);
	const restoringName = $derived(coordinatorDeleted?.name ?? deletedAccount?.name ?? '');
	const grants = $derived(timed ? (grantsQuery.data?.grants ?? []) : []);
	// Where the volunteer stands here (#1044): drives the title, the save label and the note.
	const standing = $derived(timed ? accessState(grantsQuery.data ?? null) : accessState(null));
	// Roles a manager gave here: shown but not selectable, and the server refuses a grant of one
	// (CR-221 A1-2). Any other role may be granted beside them; revoking a grant stays open.
	const permanentRoles = $derived(standing.kind === 'active' ? standing.permanentRoles : []);
	// CR-221 FR-10: an account that already exists (standing `active` / `lapsed`; for SM / SA, the
	// profile's link) shows its username read-only and asks for no password. Until the grants view
	// has answered (loading or failed) a coordinator falls back to the profile's own link, as SM / SA
	// do, so a linked profile never flashes an editable email and a password; the save path reads
	// the same value, so it asks for no password then either (the server keeps an existing one).
	const accountExists = $derived(
		timed && grantsQuery.data ? standing.kind !== 'none' : linkedAccountKnown && !deletedAccount
	);
	/**
	 * The ticked roles; none is preselected (#1072). With an expiry it is every role the volunteer is
	 * to hold here after the save (#1755): a new tick issues a grant, clearing one takes it back, and
	 * it starts on the roles already granted. Without one (SA / SM) it is the roles given for good.
	 */
	let ticked = $state<StaffCapability[]>([]);
	/** The volunteer whose current grants `ticked` started from (#1044). */
	let ticksSeededFor = $state<string | null>(null);
	// Saving replaces the whole set, so a linked account's grants must be read first: a save made
	// before that would take back roles this form never showed.
	const grantsUnread = $derived(
		timed && Boolean(volunteer.user_name) && ticksSeededFor !== volunteer._id
	);
	const added = $derived(ticked.filter((r) => !grants.some((g) => g.role === r)));
	const removed = $derived(grants.filter((g) => !(ticked as string[]).includes(g.role)));
	// A closed profile is reopened before it can be given access (CR-221 FR-21, FR-9).
	const profileClosed = $derived(volunteer.status === 'inactive');
	const blockedReason = $derived(
		profileClosed
			? INACTIVE_PROFILE_MESSAGE
			: phoneBlocksAccess
				? VOLUNTEER_ACCESS_PHONE_MESSAGE
				: unverifiedHere && grants.length === 0
					? 'อาสาสมัครยังไม่ยืนยันตัวตนในศูนย์นี้ กรุณายืนยันตัวตนก่อนจึงจะออกสิทธิ์ได้'
					: grantsUnread
						? grantsQuery.isError
							? 'อ่านสิทธิ์ปัจจุบันของบัญชีไม่สำเร็จ กรุณาปิดแล้วเปิดหน้าต่างนี้ใหม่'
							: 'กำลังอ่านสิทธิ์ปัจจุบันของบัญชี กรุณารอสักครู่'
						: null
	);
	// Copy per FR-14.
	const title = $derived(
		standing.kind === 'active'
			? 'แก้ไขสิทธิ์'
			: standing.kind === 'lapsed'
				? 'ออกสิทธิ์อีกครั้ง'
				: 'ออกสิทธิ์ใช้งานระบบ'
	);
	const saveLabel = $derived(
		restoring
			? 'กู้คืนบัญชีและออกสิทธิ์'
			: standing.kind === 'active'
				? 'บันทึกการแก้ไข'
				: standing.kind === 'lapsed'
					? 'ออกสิทธิ์อีกครั้ง'
					: 'บันทึกและออกสิทธิ์ใหม่'
	);
	const lastEndedParts = $derived(
		standing.kind === 'lapsed' ? accessEndingParts(standing.lastEnded) : null
	);
	/** The roles whose revoke waits for its second click. */
	let confirmRevoke = $state<readonly string[] | null>(null);

	let expiresOn = $state('');
	let submitError = $state<string | null>(null);

	let email = $state('');
	let showPassword = $state(false);
	let roleError = $state<string | null>(null);
	let password = $state('');
	let passwordError = $state<string | null>(null);

	let lastOpenedId = $state<string | null>(null);
	$effect(() => {
		if (!open) {
			lastOpenedId = null;
			return;
		}
		if (lastOpenedId === volunteer._id) return;
		email = volunteer.user_name ?? volunteer.email ?? '';
		hasExpiry = false;
		roleError = null;
		ticked = [];
		ticksSeededFor = null;
		password = loginPhone ?? '';
		expiresOn = '';
		confirmRevoke = null;
		submitError = null;
		passwordError = null;
		showPassword = false;
		lastOpenedId = volunteer._id;
	});
	$effect(() => {
		// A cached answer may be old: wait for the one being fetched.
		if (!open || !timed || ticksSeededFor === volunteer._id) return;
		if (!grantsQuery.data || grantsQuery.isFetching) {
			return;
		}
		ticksSeededFor = volunteer._id;
		ticked = roleChoices.filter(
			(r) => !permanentRoles.includes(r) && (ticked.includes(r) || grants.some((g) => g.role === r))
		);
	});

	/** The ticked roles with an expiry are carried over; the rest of the form stays. */
	function setHasExpiry(next: boolean) {
		// Turning it on keeps the roles that can end; off drops the ones read from current grants.
		ticked = next
			? ticked.filter(isCoordinatorGrantableRole)
			: ticked.filter((r) => !grantsQuery.data?.grants.some((g) => g.role === r));
		hasExpiry = next;
		ticksSeededFor = null;
		expiresOn = '';
		confirmRevoke = null;
		roleError = null;
		submitError = null;
	}

	function tick(capability: StaffCapability, checked: boolean) {
		roleError = null;
		ticked = roleChoices.filter((r) => (r === capability ? checked : ticked.includes(r)));
	}

	async function submit() {
		if (pending) return;
		submitError = null;
		if (blockedReason) {
			toast.error(blockedReason);
			return;
		}
		if (ticked.length === 0) {
			// Every refusal is a toast (it fades) and stays written next to its field until fixed.
			roleError = ROLE_REQUIRED_MESSAGE;
			toast.error(ROLE_REQUIRED_MESSAGE);
			return;
		}
		if (timed) {
			await submitTimed();
			return;
		}
		if (restoring && deletedAccount) {
			await submitRestore(deletedAccount);
			return;
		}
		const parsed = volunteerAccessSchema.safeParse({ email, password, roles: ticked });
		if (!parsed.success) {
			toast.error(parsed.error.issues[0]?.message ?? 'กรุณาตรวจสอบข้อมูล');
			return;
		}
		passwordError = volunteerPasswordError(parsed.data.password, loginPhone);
		if (passwordError) {
			toast.error(passwordError);
			return;
		}
		pending = true;
		try {
			const result = await grantVolunteerAccess(
				volunteer,
				parsed.data,
				authStore.user?.roles ?? []
			);
			toast.success(
				result.created
					? `สร้างบัญชี (${parsed.data.email}) และออกสิทธิ์แล้ว`
					: result.roleAdded
						? `ออกสิทธิ์ให้บัญชี (${parsed.data.email}) แล้ว รหัสผ่านเดิมไม่เปลี่ยนแปลง`
						: `ผูกบัญชี (${parsed.data.email}) แล้ว รหัสผ่านเดิมไม่เปลี่ยนแปลง`
			);
			password = '';
			open = false;
		} catch (err) {
			toast.error(errorMessage(err));
		} finally {
			await refresh();
		}
	}

	async function submitRestore(deleted: NonNullable<typeof deletedAccount>) {
		passwordError = volunteerPasswordError(password, loginPhone);
		if (passwordError) {
			toast.error(passwordError);
			return;
		}
		pending = true;
		try {
			await restoreVolunteerAccess(volunteer, deleted, { password, roles: ticked });
			toast.success(`กู้คืนบัญชี (${deleted.name}) และออกสิทธิ์แล้ว`);
			password = '';
			open = false;
		} catch (err) {
			// FR-16 — stays open with the reason under the button (e.g. the phone is taken now).
			submitError = errorMessage(err);
			toast.error(submitError);
		} finally {
			await refresh();
		}
	}

	async function submitTimed() {
		// SA / SM only know the profile's link, so they still send the phone password: should the
		// account be gone, it is recreated with it (see `linkedAccountKnown`).
		const keepsPassword = !givesPermanent && accountExists;
		const parsed = coordinatorAccessSchema.safeParse({
			email,
			password: keepsPassword ? '' : password,
			roles: ticked,
			expires_on: expiresOn,
			account_exists: keepsPassword,
			restore: restoring
		});
		if (!parsed.success) {
			submitError = parsed.error.issues[0]?.message ?? 'กรุณาตรวจสอบข้อมูล';
			toast.error(submitError);
			return;
		}
		passwordError = keepsPassword ? null : volunteerPasswordError(parsed.data.password, loginPhone);
		if (passwordError) {
			toast.error(passwordError);
			return;
		}
		pending = true;
		try {
			const result = await grantVolunteerAccessAsCoordinator(volunteer, parsed.data);
			const until = formatThaiShortDate(parsed.data.expires_on);
			toast.success(
				result.unchanged
					? `บัญชี (${parsed.data.email}) มีสิทธิ์และวันหมดอายุนี้อยู่แล้ว ไม่เปลี่ยนแปลง`
					: result.created
						? `สร้างบัญชี (${parsed.data.email}) และออกสิทธิ์ถึงสิ้นวันที่ ${until} แล้ว`
						: parsed.data.restore
							? `กู้คืนบัญชี (${parsed.data.email}) และออกสิทธิ์ถึงสิ้นวันที่ ${until} แล้ว`
							: `ออกสิทธิ์ให้บัญชี (${parsed.data.email}) ถึงสิ้นวันที่ ${until} แล้ว รหัสผ่านเดิมไม่เปลี่ยนแปลง`
			);
			password = '';
			open = false;
		} catch (err) {
			submitError = errorMessage(err);
			toast.error(submitError);
		} finally {
			await refresh();
		}
	}

	async function revoke(grantedRoles: readonly string[]) {
		if (pending || !grantedAccount) return;
		submitError = null;
		pending = true;
		try {
			await revokeVolunteerGrants(volunteer, { email: grantedAccount, roles: grantedRoles });
			// Else the next save would issue the role again.
			ticked = ticked.filter((r) => !grantedRoles.includes(r));
			toast.success(
				`ถอนสิทธิ์ ${grantedRoles.map(roleOptionLabel).join(', ')} จากบัญชี (${grantedAccount}) แล้ว บัญชียังอยู่`
			);
			confirmRevoke = null;
		} catch (err) {
			submitError = errorMessage(err);
			toast.error(submitError);
		} finally {
			await refresh();
		}
	}

	async function refresh() {
		await Promise.allSettled([
			queryClient.invalidateQueries({ queryKey: ['users'] }),
			queryClient.invalidateQueries({ queryKey: volunteerKeys.all })
		]);
		pending = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[92vh] gap-0 overflow-hidden p-0 sm:max-w-2xl">
		<div class="flex items-center gap-2 border-b border-border px-6 py-4 pr-12">
			<div
				class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-domain-volunteer-subtle text-domain-volunteer-strong"
			>
				<KeyRound class="h-4.5 w-4.5" />
			</div>
			<div class="min-w-0">
				<Dialog.Title class="text-base font-bold">{title}</Dialog.Title>
				<p class="text-xs text-muted-foreground">{fullName} ({volunteer.volunteer_code})</p>
			</div>
		</div>

		<div class="max-h-[70vh] space-y-5 overflow-y-auto px-6 py-5">
			{#if standing.kind === 'active'}
				<div
					role="status"
					class="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800"
				>
					<p class="font-semibold">บัญชี ({grantedAccount}) มีสิทธิ์ในศูนย์นี้อยู่แล้ว</p>
					<p class="mt-0.5 text-xs">
						{#if grants.length > 0}
							ติ๊กเพิ่มเพื่อออกสิทธิ์ใหม่ เอาติ๊กออกเพื่อถอนสิทธิ์
							วันหมดอายุที่เลือกจะใช้กับทุกบทบาทที่ติ๊กไว้
						{:else}
							เลือกบทบาทและวันหมดอายุเพื่อออกสิทธิ์ชั่วคราวเพิ่มจากสิทธิ์ถาวร
						{/if}
					</p>
					{#if standing.permanentRoles.length > 0}
						<p class="mt-1 text-xs">
							สิทธิ์ถาวรจากผู้จัดการศูนย์: {standing.permanentRoles.map(roleOptionLabel).join(', ')}
							(แก้ได้ที่หน้าผู้ใช้งาน)
						</p>
					{/if}
				</div>
			{:else if standing.kind === 'lapsed'}
				<div
					role="status"
					class="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
				>
					<p class="font-semibold">
						บัญชี ({grantedAccount}) มีอยู่แล้ว แต่ยังไม่มีสิทธิ์ในศูนย์นี้
					</p>
					{#if standing.lastEnded && lastEndedParts}
						<p class="mt-0.5 text-xs">
							สิทธิ์ล่าสุด{standing.lastEnded.role
								? ` (${roleOptionLabel(standing.lastEnded.role)})`
								: ''}
							{lastEndedParts.how}เมื่อ {formatThaiShortDate(standing.lastEnded.at)}
							{#if standing.lastEnded.reason === 'revoked' && standing.lastEnded.by}
								<!-- The sweep revokes as `worker`; staff read that as the system. -->
								โดย{isSystemActor(standing.lastEnded.by)
									? actorLabel(standing.lastEnded.by)
									: ` ${standing.lastEnded.by}`}
							{/if}
						</p>
					{/if}
					<p class="mt-0.5 text-xs">ออกสิทธิ์อีกครั้งได้เลย รหัสผ่านเดิมของบัญชีไม่เปลี่ยน</p>
				</div>
			{/if}
			{#if coordinatorDeleted}
				<div
					role="status"
					data-testid="deleted-account-banner"
					class="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
				>
					<p class="font-semibold">
						บัญชี {coordinatorDeleted.name} ถูกปิดเมื่อ {formatThaiDateTime(
							coordinatorDeleted.deleted_at
						)}
					</p>
					<p class="mt-1 text-xs">
						กู้คืนบัญชีเดิมแล้วออกสิทธิ์แบบมีวันหมดอายุ ใช้ชื่อผู้ใช้เดิม ตั้งรหัสผ่านใหม่
						และต้องเปลี่ยนรหัสผ่านตอนเข้าสู่ระบบครั้งแรก
					</p>
				</div>
			{:else if restoring && deletedAccount}
				<div
					role="status"
					data-testid="deleted-account-banner"
					class="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
				>
					<p class="font-semibold">
						บัญชี {deletedAccount.name} ถูกปิดเมื่อ {formatThaiDateTime(deletedAccount.deleted_at)}
						โดย {deletedAccount.deleted_by_display_name ?? deletedAccount.deleted_by ?? '—'}
					</p>
					<p class="mt-0.5 text-xs break-words whitespace-pre-line">
						เหตุผล: {deletedAccount.deleted_reason ?? 'ไม่ได้บันทึกเหตุผล'}
					</p>
					<p class="mt-1 text-xs">
						กู้คืนบัญชีเดิมแล้วออกสิทธิ์ ใช้ชื่อผู้ใช้เดิม ตั้งรหัสผ่านใหม่
						และต้องเปลี่ยนรหัสผ่านตอนเข้าสู่ระบบครั้งแรก
					</p>
					{#if deletedAccount.deletion_history.length > 0}
						<details class="mt-2 text-xs">
							<summary class="cursor-pointer font-medium">
								เคยถูกปิดและกู้คืนมาแล้ว {deletedAccount.deletion_history.length} ครั้ง
							</summary>
							<div class="mt-2 text-foreground">
								<DeletionHistoryList history={deletedAccount.deletion_history} />
							</div>
						</details>
					{/if}
				</div>
			{/if}
			<div
				class="space-y-3 rounded-xl border border-domain-volunteer-border bg-domain-volunteer-subtle p-3"
			>
				<p class="text-xs font-bold text-domain-volunteer-text">ข้อมูลผู้ใช้งานใหม่</p>
				<div class="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
					<div>
						<p class="text-domain-volunteer-text">ชนิดคน:</p>
						<p class="font-semibold text-foreground">อาสาสมัคร</p>
					</div>
					<div>
						<p class="text-domain-volunteer-text">ชื่อ-นามสกุล:</p>
						<p class="font-semibold text-foreground">{fullName}</p>
					</div>
					<div>
						<p class="text-domain-volunteer-text">เบอร์โทรศัพท์:</p>
						<p class="font-semibold text-foreground">{volunteer.phone ?? '—'}</p>
					</div>
					<div>
						<p class="text-domain-volunteer-text">สังกัดศูนย์พักพิง:</p>
						<p class="font-semibold text-foreground">{shelterLine}</p>
					</div>
				</div>
			</div>

			{#if givesPermanent}
				<div class="space-y-1">
					<Label
						for={`volunteer-access-has-expiry-${volunteer._id}`}
						class="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-foreground"
					>
						<Checkbox
							id={`volunteer-access-has-expiry-${volunteer._id}`}
							bind:checked={() => hasExpiry, setHasExpiry}
							disabled={pending}
							aria-describedby={`volunteer-access-has-expiry-hint-${volunteer._id}`}
						/>
						กำหนดวันหมดอายุ
					</Label>
					<p
						id={`volunteer-access-has-expiry-hint-${volunteer._id}`}
						class="text-sm font-normal text-muted-foreground"
					>
						{hasExpiry
							? 'ระบบจะถอนสิทธิ์โดยอัตโนมัติเมื่อครบกำหนด โดยบัญชีผู้ใช้ยังคงอยู่'
							: 'หากไม่เลือก สิทธิ์จะมีผลถาวรจนกว่าจะมีการถอนสิทธิ์'}
					</p>
				</div>
			{/if}

			{#if timed}
				<div class="space-y-1.5">
					<label
						for={`volunteer-access-expiry-${volunteer._id}`}
						class="block text-xs font-bold text-foreground"
					>
						วันหมดอายุของสิทธิ์ <span class="text-destructive">*</span>
					</label>
					<div class="sm:max-w-xs">
						<DatePicker
							id={`volunteer-access-expiry-${volunteer._id}`}
							bind:value={expiresOn}
							min={expiryRange.min}
							max={expiryRange.max}
							disabled={pending}
							placeholder="เลือกวันหมดอายุ"
							format={formatThaiShortDate}
						/>
					</div>
					<!-- CR-221 FR-13: the grants being edited. The picker itself starts empty, so the expiry
					     is chosen again on every edit. -->
					{#if standing.kind === 'active' && grants.length > 0}
						<div class="text-xs font-medium text-foreground" data-testid="previous-expiry">
							{#each grants as grant (grant.role)}
								<p>
									เดิม: {grants.length > 1
										? `${roleOptionLabel(grant.role)} `
										: ''}{grantExpiryLabel(grant)}{grant.granted_by
										? ` · ออกโดย ${grant.granted_by}`
										: ''}
								</p>
							{/each}
						</div>
					{/if}
					<p class="text-xs font-normal text-muted-foreground">
						เลือกได้ตั้งแต่วันนี้ถึง {MAX_GRANT_DAYS} วันข้างหน้า สิทธิ์หมดอายุตอนสิ้นวันที่เลือก
						{givesPermanent
							? 'ผู้ประสานงานอาสาสมัครต่ออายุให้ได้'
							: 'ต่ออายุได้ด้วยการออกสิทธิ์ซ้ำ'}
					</p>
				</div>
			{/if}

			<div class="space-y-1.5">
				<p
					id={`volunteer-access-role-label-${volunteer._id}`}
					class="text-xs font-bold text-foreground"
				>
					บทบาท/สิทธิ์ใช้งานระบบ <span class="text-destructive">*</span>
					<span class="font-normal text-muted-foreground">(เลือกได้หลายบทบาท)</span>
				</p>
				<div
					role="group"
					aria-labelledby={`volunteer-access-role-label-${volunteer._id}`}
					aria-describedby={roleError ? `volunteer-access-role-error-${volunteer._id}` : undefined}
					class="grid grid-cols-1 gap-2 sm:grid-cols-2"
				>
					{@render roleOptions()}
				</div>
				{#snippet roleOptions()}
					{#each roleChoices as capability (capability)}
						<div
							class="flex min-h-11 items-center gap-1 rounded-xl border border-border bg-background pr-1"
						>
							<Label
								for={`volunteer-access-role-${volunteer._id}-${capability}`}
								class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-3 py-2 text-sm font-medium text-foreground"
							>
								<Checkbox
									id={`volunteer-access-role-${volunteer._id}-${capability}`}
									bind:checked={
										() => permanentRoles.includes(capability) || ticked.includes(capability),
										(checked) => tick(capability, checked)
									}
									disabled={pending ||
										grantsUnread ||
										permanentRoles.includes(capability) ||
										noExpiryRole(capability)}
									aria-invalid={roleError ? true : undefined}
								/>
								<span class="flex min-w-0 flex-col">
									<span>{roleOptionLabel(capability)}</span>
									{#if permanentRoles.includes(capability)}
										<span class="text-xs font-normal text-muted-foreground"
											>{MANAGER_GIVEN_NOTE}</span
										>
									{:else if noExpiryRole(capability)}
										<span class="text-xs font-normal text-muted-foreground">{NO_EXPIRY_NOTE}</span>
									{/if}
								</span>
							</Label>
							<!-- Same wording as the users page role picker (STAFF_CAPABILITY_DESCRIPTIONS). -->
							<Popover.Root>
								<Popover.Trigger
									type="button"
									class="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
									aria-label={`รายละเอียด${roleOptionLabel(capability)}`}
								>
									<Info class="size-4" />
								</Popover.Trigger>
								<Popover.Content class="max-w-[280px] p-3 text-sm" align="end" side="top">
									{STAFF_CAPABILITY_DESCRIPTIONS[capability]}
								</Popover.Content>
							</Popover.Root>
						</div>
					{/each}
				{/snippet}
				{#if roleError}
					<p
						id={`volunteer-access-role-error-${volunteer._id}`}
						class="text-sm font-medium text-destructive"
					>
						{roleError}
					</p>
				{/if}
				{#if grants.length > 0 && !grantsUnread && (added.length > 0 || removed.length > 0)}
					<div
						class="rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground"
						data-testid="role-changes"
					>
						<p class="font-semibold">เมื่อบันทึก</p>
						{#if added.length > 0}
							<p>ออกสิทธิ์เพิ่ม: {added.map(roleOptionLabel).join(', ')}</p>
						{/if}
						{#if removed.length > 0}
							<p class="text-destructive">
								ถอนสิทธิ์: {removed.map((g) => roleOptionLabel(g.role)).join(', ')}
							</p>
						{/if}
					</div>
				{/if}
				<p class="text-xs font-normal text-muted-foreground">
					{#if !givesPermanent}
						* ผู้ประสานงานออกสิทธิ์ได้เฉพาะบทบาทเหล่านี้ ในศูนย์พักพิงนี้ แก้ไข ต่ออายุ ย่นอายุ
						หรือถอนสิทธิ์ที่ออกให้ในศูนย์นี้ได้ ไม่ว่าใครเป็นผู้ออก (สิทธิ์ที่ผู้จัดการศูนย์ให้
						ให้ผู้จัดการศูนย์แก้ไข)
					{:else}
						* บัญชีใช้สิทธิ์ที่เลือกในศูนย์พักพิงนี้ จัดการสิทธิ์เพิ่มเติมได้ผ่านหน้าผู้ใช้งาน
					{/if}
				</p>
			</div>

			{#if timed && grantedAccount && grants.length > 0}
				<div class="space-y-2 rounded-xl border border-border p-4">
					<p class="text-xs font-bold text-foreground">
						สิทธิ์ที่ออกให้บัญชี ({grantedAccount}) แล้ว
					</p>
					<ul class="divide-y divide-border">
						{#each grants as grant (grant.role)}
							<li class="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
								<div class="min-w-0">
									<p class="font-semibold text-foreground">{roleOptionLabel(grant.role)}</p>
									<p class="text-muted-foreground">
										{grantExpiryLabel(grant)}{grant.mine ? ' · ออกโดยคุณ' : ''}
									</p>
								</div>
								{@render revokeButtons([grant.role], 'ถอนสิทธิ์')}
							</li>
						{/each}
					</ul>
					{#if grants.length > 1}
						<div class="flex justify-end border-t border-border pt-2">
							{@render revokeButtons(
								grants.map((g) => g.role),
								'ถอนทั้งหมด'
							)}
						</div>
					{/if}
					{#snippet revokeButtons(roles: readonly string[], label: string)}
						{#if confirmRevoke?.join() === roles.join()}
							<div class="flex gap-2">
								<Button
									type="button"
									variant="ghost"
									size="sm"
									disabled={pending}
									onclick={() => (confirmRevoke = null)}>ไม่ถอน</Button
								>
								<Button
									type="button"
									variant="destructive"
									size="sm"
									disabled={pending}
									onclick={() => revoke(roles)}>ยืนยัน{label}</Button
								>
							</div>
						{:else}
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="gap-1.5 text-destructive"
								disabled={pending}
								onclick={() => (confirmRevoke = roles)}
							>
								<UserMinus class="size-4" />
								{label}
							</Button>
						{/if}
					{/snippet}
				</div>
			{/if}

			{#if submitError && (timed || restoring)}
				<p role="alert" class="text-sm font-medium text-destructive">{submitError}</p>
			{/if}
			{#if blockedReason}
				<p role="alert" class="text-sm font-medium text-destructive">{blockedReason}</p>
			{/if}

			<div class="space-y-3 rounded-xl border border-border p-4">
				<p class="flex items-center gap-1.5 text-xs font-bold text-foreground">
					<Lock class="h-3.5 w-3.5" />
					กำหนดบัญชีผู้ใช้งานระบบ
				</p>

				{#if accountExists || restoring}
					<div class="space-y-1.5">
						<span
							id={`volunteer-access-username-label-${volunteer._id}`}
							class="flex items-center gap-1.5 text-xs font-semibold text-foreground"
						>
							<Mail class="h-3.5 w-3.5" />
							Username เข้าสู่ระบบ
						</span>
						<p
							id={`volunteer-access-username-${volunteer._id}`}
							aria-labelledby={`volunteer-access-username-label-${volunteer._id}`}
							data-testid="existing-username"
							class="min-h-11 rounded-lg border border-border bg-muted px-3 py-2.5 text-sm font-medium break-all text-foreground"
						>
							{restoring ? restoringName : email}
						</p>
					</div>
				{/if}
				{#if accountExists}
					<p
						class="flex items-center gap-1.5 rounded-lg border border-border p-3 text-xs text-muted-foreground"
					>
						<KeyRound class="h-3.5 w-3.5 shrink-0" />
						บัญชีนี้มีอยู่แล้ว การออกสิทธิ์ไม่เปลี่ยนรหัสผ่านเดิม
					</p>
				{:else}
					{#if !restoring}
						<div class="space-y-1.5">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<span class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
									<Mail class="h-3.5 w-3.5" />
									อีเมลสำหรับใช้เป็น Username เข้าสู่ระบบ <span class="text-destructive">*</span>
								</span>
								<Badge
									variant="outline"
									class="border-amber-300 text-xs font-normal text-amber-700"
								>
									กรอกอีเมลเพื่ออัปเดตลงโปรไฟล์อัตโนมัติ
								</Badge>
							</div>
							<Input
								type="email"
								bind:value={email}
								disabled={pending}
								autocomplete="off"
								aria-label="อีเมลสำหรับเข้าสู่ระบบ"
								class="h-11"
								placeholder="เช่น volunteer@example.com หรือ volunteer@gmail.com"
							/>
							<p class="text-xs font-normal text-muted-foreground">
								* เมื่อบันทึก ระบบจะใช้อีเมลนี้เป็น Username เข้าสู่ระบบ
								และบันทึกอัปเดตลงในโปรไฟล์อาสาสมัครให้อัตโนมัติ
							</p>
						</div>
					{/if}

					<div class="space-y-1.5 rounded-lg border border-border p-3">
						<label
							for={`volunteer-access-password-${volunteer._id}`}
							class="flex items-center gap-1.5 text-xs font-semibold text-foreground"
						>
							<KeyRound class="h-3.5 w-3.5" />
							{restoring ? 'รหัสผ่านใหม่ของบัญชีที่กู้คืน' : 'รหัสผ่านสำหรับบัญชีใหม่'}
							<span class="text-destructive">*</span>
						</label>
						<div class="flex flex-col gap-2 sm:flex-row sm:items-stretch">
							<div class="relative min-w-0 flex-1">
								<Input
									id={`volunteer-access-password-${volunteer._id}`}
									type={showPassword ? 'text' : 'password'}
									bind:value={password}
									oninput={() => (passwordError = null)}
									disabled={pending}
									autocomplete="new-password"
									aria-invalid={passwordError ? true : undefined}
									aria-describedby={passwordError
										? `volunteer-access-password-error-${volunteer._id}`
										: undefined}
									class="h-11 pr-10"
									placeholder="กำหนดรหัสผ่านสำหรับเข้าสู่ระบบ"
								/>
								<Button
									type="button"
									variant="ghost"
									size="icon"
									class="absolute top-0 right-0 h-full px-3 hover:bg-transparent"
									aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
									aria-pressed={showPassword}
									onclick={() => (showPassword = !showPassword)}
								>
									{#if showPassword}
										<EyeOff class="size-4 text-muted-foreground" />
									{:else}
										<Eye class="size-4 text-muted-foreground" />
									{/if}
								</Button>
							</div>
							<Button
								type="button"
								variant="outline"
								class="h-11 shrink-0 gap-1.5 sm:px-3"
								disabled={pending}
								onclick={() => {
									password = generateTemporaryPassphrase();
									passwordError = null;
									showPassword = true;
								}}
							>
								<RefreshCw class="size-4" />
								สร้างรหัส
							</Button>
						</div>
						<!-- The volunteer's own mobile is accepted as a one-time default; any other password
						     must meet the policy, so only then show the checklist (#1045). -->
						{#if password.trim() && password.trim() !== loginPhone}
							<PasswordRuleChecklist {password} />
						{/if}
						{#if passwordError}
							<p
								id={`volunteer-access-password-error-${volunteer._id}`}
								class="text-sm font-medium text-destructive"
							>
								{passwordError}
							</p>
						{/if}
						{#if loginPhone}
							<p class="text-xs font-normal text-muted-foreground">
								ค่าเริ่มต้นคือเบอร์โทรศัพท์ของอาสาสมัคร
								และจะบังคับเปลี่ยนรหัสผ่านในการเข้าสู่ระบบครั้งแรก หากเปลี่ยนเป็นรหัสอื่น
								ต้องมีอย่างน้อย 10 ตัวอักษร พร้อมตัวพิมพ์ใหญ่ ตัวพิมพ์เล็ก ตัวเลข และอักขระพิเศษ
							</p>
						{:else}
							<p class="text-xs font-normal text-muted-foreground">
								อาสาสมัครไม่มีเบอร์มือถือ 10 หลัก จึงใช้เบอร์เป็นรหัสผ่านเริ่มต้นไม่ได้
								และบัญชีจะไม่มีเบอร์ กรุณาตั้งรหัสผ่านเองหรือกด "สร้างรหัส" (อย่างน้อย 10 ตัวอักษร
								พร้อมตัวพิมพ์ใหญ่ ตัวพิมพ์เล็ก ตัวเลข และอักขระพิเศษ)
								บัญชีนี้ใช้อีเมลเข้าสู่ระบบเท่านั้น
								และเมื่อเข้าสู่ระบบครั้งแรกจะต้องตั้งรหัสผ่านใหม่และคำถามความปลอดภัยเหมือนบัญชีอื่น
							</p>
						{/if}
						{#if !restoring}
							<p class="text-xs font-normal text-muted-foreground">
								หากสร้างบัญชีแล้วแต่บันทึกโปรไฟล์ไม่สำเร็จ ให้ลองอีกครั้งด้วยอีเมลและบทบาทเดิม
								ระบบจะผูกบัญชีที่สร้างไว้โดยไม่เปลี่ยนรหัสผ่านเดิม
							</p>
						{/if}
					</div>
				{/if}
			</div>
		</div>

		<div class="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
			{#if ondelete}
				<!-- Far from "บันทึก", so a save is never one slip from a delete. -->
				<Button
					type="button"
					variant="outline"
					class="mr-auto gap-1.5 border-rose-200 text-rose-600 hover:bg-rose-50"
					disabled={pending}
					onclick={ondelete}
				>
					<UserX class="h-4 w-4" />
					ลบสิทธิ์
				</Button>
			{/if}
			<Button type="button" variant="ghost" disabled={pending} onclick={() => (open = false)}
				>ยกเลิก</Button
			>
			<Button
				type="button"
				class="gap-1.5 bg-domain-volunteer-strong text-white hover:bg-domain-volunteer-text"
				disabled={pending || blockedReason !== null}
				onclick={submit}
			>
				{#if pending}
					กำลังบันทึก...
				{:else}
					<Save class="h-4 w-4" />
					{saveLabel}
				{/if}
			</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>
