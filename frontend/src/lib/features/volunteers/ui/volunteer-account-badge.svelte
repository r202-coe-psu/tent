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
		testId = 'volunteer-account-status'
	}: {
		status: VolunteerAccessStatus;
		/** Print the login username under the badges. */
		showLogin?: boolean;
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
		<!-- Too long for one line in the table column: it wraps, so it takes the card shape too. -->
		<Badge
			variant="outline"
			class="{wrap} rounded-lg border-amber-300 bg-amber-50 px-2.5 py-1.5 leading-snug text-amber-800"
		>
			<KeyRound class="h-3 w-3 shrink-0" />
			มีบัญชี · สิทธิ์ในศูนย์นี้สิ้นสุดแล้ว
		</Badge>
		{#if ended && status.lastEnded}
			<!-- Deliberate lines (role, how, when) rather than wrapping mid-phrase. -->
			<Badge variant="outline" class="{stacked} border-amber-200 bg-background text-amber-900">
				{#if ended.role}
					<span>{ended.role}</span>
				{/if}
				<span>{ended.how}</span>
				<span class="font-normal whitespace-nowrap text-muted-foreground">
					เมื่อ {formatThaiShortDate(status.lastEnded.at)}
				</span>
			</Badge>
		{/if}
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
{#if showLogin && status.kind !== 'none'}
	<p class="text-xs break-all text-muted-foreground">{status.loginName}</p>
{/if}
