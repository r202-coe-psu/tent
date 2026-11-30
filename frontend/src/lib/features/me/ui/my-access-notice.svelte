<script lang="ts">
	/**
	 * What `/portal` shows instead of an empty menu when the account holds no role in any
	 * shelter (#1077): whether its access expired or was revoked (where and when), or that it
	 * never had any, and whom to ask.
	 */
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import { roleDisplayLabel } from '$lib/auth/roles';
	import { formatThaiShortDate } from '$lib/utils/date';
	import { useMyAccessNotice } from '../application/queries';
	import { accessNoticeText } from '../domain/access-notice';

	const noticeQuery = useMyAccessNotice(() => true);
	// Until the answer arrives (or if it fails) the plain "no access yet" text still says whom to ask.
	const text = $derived(
		accessNoticeText(noticeQuery.data ?? { kind: 'none' }, roleDisplayLabel, formatThaiShortDate)
	);
</script>

<div
	role="status"
	class="flex flex-col items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-6 text-center shadow-2xs"
	data-notice={noticeQuery.data?.kind ?? 'loading'}
>
	<ShieldAlert class="size-6 text-amber-600" aria-hidden="true" />
	<p class="text-base font-semibold text-amber-900">{text.title}</p>
	<p class="text-sm text-amber-800">{text.body}</p>
</div>
