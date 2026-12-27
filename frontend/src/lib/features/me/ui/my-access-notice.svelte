<script lang="ts">
	/**
	 * What `/portal` shows instead of an empty menu when the account holds no role in any
	 * shelter (#1077): whether its access expired or was revoked (where and when), or that it
	 * never had any, and whom to ask.
	 */
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import { Button } from '$lib/components/ui/button/index.js';
	import { roleDisplayLabel } from '$lib/auth/roles';
	import { langState } from '$lib/states/i18n.svelte';
	import { formatThaiShortDate } from '$lib/utils/date';
	import { useMyAccessNotice } from '../application/queries';
	import { ACCESS_NOTICE_COPY, accessNoticeText, roleNameEn } from '../domain/access-notice';

	const noticeQuery = useMyAccessNotice(() => true);
	// Never show "no access yet" before the answer arrives: an expired account would read it too.
	const notice = $derived(noticeQuery.data?.kind ?? (noticeQuery.isError ? 'error' : 'loading'));
	const language = $derived(langState.current === 'en' ? 'en' : 'th');
	const copy = $derived(ACCESS_NOTICE_COPY[language]);
	// The date stays in the Thai calendar in both languages, like every date in the app.
	const text = $derived(
		noticeQuery.data
			? accessNoticeText(
					noticeQuery.data,
					language === 'en' ? roleNameEn : roleDisplayLabel,
					formatThaiShortDate,
					language
				)
			: notice === 'error'
				? copy.failed
				: copy.pending
	);
</script>

<div
	role="status"
	aria-busy={notice === 'loading'}
	class="flex flex-col items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-6 text-center shadow-2xs"
	data-notice={notice}
>
	<ShieldAlert class="size-6 text-amber-600" aria-hidden="true" />
	<p class="text-base font-semibold text-amber-900">{text.title}</p>
	{#if text.body}
		<p class="text-sm text-amber-800">{text.body}</p>
	{/if}
	{#if notice === 'error'}
		<Button
			variant="outline"
			size="sm"
			class="mt-1"
			disabled={noticeQuery.isFetching}
			onclick={() => noticeQuery.refetch()}
		>
			{copy.retry}
		</Button>
	{/if}
</div>
