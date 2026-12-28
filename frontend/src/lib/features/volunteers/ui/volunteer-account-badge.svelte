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
	// A badge of several lines is a card, not a pill: the pill's round ends crowd the text.
	const stacked = `${wrap} flex-col items-start gap-0.5 rounded-lg px-2.5 py-1.5 leading-snug`;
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
				{ended?.how ?? 'สิทธิ์สิ้นสุดแล้ว'}
			</Badge>
			{#if ended && status.lastEnded}
				<!-- Red: the role here ended, so staff do not take this person for someone with access. -->
				<p class="w-full text-xs font-normal text-red-700" data-testid="volunteer-account-ended">
					{ended.role ? `${ended.role} · ` : ''}เมื่อ {formatThaiShortDate(status.lastEnded.at)}
				</p>
			{/if}
		{:else}
			<Badge variant="outline" class="{wrap} border-emerald-300 bg-emerald-50 text-emerald-700">
				<KeyRound class="h-3 w-3 shrink-0" />
				มีบัญชี
			</Badge>
			{#if (status.roles ?? []).length > 0}
				<p class="w-full text-xs font-normal text-muted-foreground">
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
		<!-- One badge: how it ended, which role it was and when. It breaks between those parts when
		     the column is narrow, never inside one. -->
		<Badge
			variant="outline"
			class="{wrap} flex-wrap items-center gap-x-1.5 gap-y-0 border-red-300 bg-red-50 text-red-700"
		>
			<span class="inline-flex items-center gap-1 whitespace-nowrap">
				<KeyRound class="h-3 w-3 shrink-0" />
				{ended?.how ?? 'สิทธิ์ในศูนย์นี้สิ้นสุดแล้ว'}
			</span>
			{#if ended && status.lastEnded}
				{#if ended.role}
					<span class="font-normal whitespace-nowrap">· {ended.role}</span>
				{/if}
				<span class="font-normal whitespace-nowrap">
					· เมื่อ {formatThaiShortDate(status.lastEnded.at)}
				</span>
			{/if}
		</Badge>
	{:else}
		<Badge variant="outline" class="{wrap} border-emerald-300 bg-emerald-50 text-emerald-700">
			<KeyRound class="h-3 w-3 shrink-0" />
			มีบัญชีแล้ว
		</Badge>
		{#each status.roles ?? [] as access (access.role)}
			<!-- Role, then until when, each on its own line rather than wrapping mid-phrase. -->
			<Badge variant="outline" class="{stacked} border-emerald-300 bg-background text-emerald-800">
				<span>{access.label}</span>
				<span class="font-normal whitespace-nowrap text-muted-foreground">
					{access.expiresAt ? `ถึง ${formatThaiShortDate(access.expiresAt)}` : 'ถาวร'}
				</span>
			</Badge>
		{/each}
	{/if}
</div>
{#if showLogin && !compact && status.kind !== 'none'}
	<p class="text-xs break-all text-muted-foreground">{status.loginName}</p>
{/if}
