<script lang="ts">
	/**
	 * What a volunteer's system account may do in this shelter (#1044): no account, its roles here
	 * (a coordinator grant shows its last day, a manager's role shows as permanent), an account
	 * whose role here ended, or a closed account. Shared by the people tab and a job's applicants.
	 */
	import KeyRound from '@lucide/svelte/icons/key-round';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { formatThaiShortDate } from '$lib/utils/date';
	import { accessEndingParts, type VolunteerAccessStatus } from '../domain/volunteer-access-status';

	let {
		status,
		showLogin = true,
		compact = false,
		testId = 'volunteer-account-status'
	}: {
		status: VolunteerAccessStatus;
		/** Print the login username under the badges. */
		showLogin?: boolean;
		/**
		 * One badge and a plain line of roles, no username (#1520: the people tab's column was
		 * crowded). The account dialog still shows everything.
		 */
		compact?: boolean;
		/** One page may show several lists of these (people tab, shift roster): each keeps its own. */
		testId?: string;
	} = $props();

	const ended = $derived(status.kind === 'lapsed' ? accessEndingParts(status.lastEnded) : null);

	// Badge is a fixed-height, overflow-hidden pill: these may wrap, so they take h-auto.
	const wrap = 'h-auto max-w-full justify-start gap-1 text-left whitespace-normal';
</script>

<div class="flex flex-wrap items-center gap-1.5" data-testid={testId}>
	{#if compact}
		{#if status.kind === 'none'}
			<Badge variant="outline" class="{wrap} text-muted-foreground">
				<KeyRound class="h-3 w-3 shrink-0" />
				ยังไม่มีบัญชีระบบ
			</Badge>
		{:else if status.kind === 'deactivated'}
			<Badge variant="outline" class="{wrap} border-rose-200 bg-rose-50 text-rose-700">
				<KeyRound class="h-3 w-3 shrink-0" />
				บัญชีถูกปิดใช้งาน
			</Badge>
		{:else if status.kind === 'lapsed'}
			<Badge variant="outline" class="{wrap} border-red-300 bg-red-50 text-red-700">
				<KeyRound class="h-3 w-3 shrink-0" />
				สิทธิ์สิ้นสุดแล้ว
			</Badge>
			{#if ended && status.lastEnded}
				<!-- Red: the role here ended, so staff do not take this person for someone with access. -->
				<p
					class="w-full text-overline font-normal text-red-700"
					data-testid="volunteer-account-ended"
				>
					{ended.role ? `${ended.role} · ` : ''}{ended.how} · {formatThaiShortDate(
						status.lastEnded.at
					)}
				</p>
			{/if}
		{:else}
			<Badge variant="outline" class="{wrap} border-emerald-300 bg-emerald-50 text-emerald-700">
				<KeyRound class="h-3 w-3 shrink-0" />
				มีบัญชี
			</Badge>
			{#if (status.roles ?? []).length > 0}
				<p class="w-full text-overline font-normal text-muted-foreground">
					{(status.roles ?? [])
						.map(
							(access) =>
								`${access.label} ${access.expiresAt ? `ถึง ${formatThaiShortDate(access.expiresAt)}` : '(ถาวร)'}`
						)
						.join(' · ')}
				</p>
			{/if}
		{/if}
	{:else if status.kind === 'none'}
		<Badge variant="outline" class="{wrap} text-muted-foreground">
			<KeyRound class="h-3 w-3 shrink-0" />
			ยังไม่มีบัญชีระบบ
		</Badge>
	{:else if status.kind === 'deactivated'}
		<Badge variant="outline" class="{wrap} border-rose-200 bg-rose-50 text-rose-700">
			<KeyRound class="h-3 w-3 shrink-0" />
			บัญชีถูกปิดใช้งาน
		</Badge>
	{:else if status.kind === 'lapsed'}
		<Badge variant="outline" class="{wrap} border-red-300 bg-red-50 text-red-700">
			<KeyRound class="h-3 w-3 shrink-0" />
			มีบัญชี · สิทธิ์ในศูนย์นี้สิ้นสุดแล้ว
		</Badge>
		{#if ended && status.lastEnded}
			<!-- One line where it fits; when it does not, it breaks between the role and the ending,
			     never inside a phrase. -->
			<Badge
				variant="outline"
				class="{wrap} flex-wrap items-center gap-x-1.5 gap-y-0 border-red-200 bg-background text-red-800"
			>
				{#if ended.role}
					<span class="whitespace-nowrap">{ended.role} ·</span>
				{/if}
				<span class="whitespace-nowrap">
					{ended.how}
					<span class="font-normal text-muted-foreground">
						เมื่อ {formatThaiShortDate(status.lastEnded.at)}
					</span>
				</span>
			</Badge>
		{/if}
	{:else}
		<Badge variant="outline" class="{wrap} border-emerald-300 bg-emerald-50 text-emerald-700">
			<KeyRound class="h-3 w-3 shrink-0" />
			มีบัญชีแล้ว
		</Badge>
		{#each status.roles ?? [] as access (access.role)}
			<Badge variant="outline" class="{wrap} border-emerald-300 bg-background text-emerald-800">
				{access.label}
				<span class="font-normal text-muted-foreground">
					{access.expiresAt ? `· ถึง ${formatThaiShortDate(access.expiresAt)}` : '· ถาวร'}
				</span>
			</Badge>
		{/each}
	{/if}
</div>
{#if showLogin && !compact && status.kind !== 'none'}
	<p class="text-caption break-all text-muted-foreground">{status.loginName}</p>
{/if}
