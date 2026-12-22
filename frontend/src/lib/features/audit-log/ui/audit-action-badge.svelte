<script lang="ts">
	import CircleDot from '@lucide/svelte/icons/circle-dot';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import type { AuditAction } from '../domain/audit-event';

	let { action, label }: { action: AuditAction; label: string } = $props();

	const STYLES = {
		create: { icon: Plus, class: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
		update: { icon: Pencil, class: 'border-sky-200 bg-sky-50 text-sky-900' },
		delete: { icon: Trash2, class: 'border-red-200 bg-red-50 text-red-900' },
		status_change: { icon: RefreshCw, class: 'border-amber-200 bg-amber-50 text-amber-900' },
		other: { icon: CircleDot, class: 'border-slate-200 bg-slate-50 text-slate-700' }
	} satisfies Record<AuditAction, { icon: typeof Plus; class: string }>;

	const style = $derived(STYLES[action] ?? STYLES.other);
	const Icon = $derived(style.icon);
</script>

<Badge
	variant="outline"
	class="h-auto max-w-full gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-normal {style.class}"
>
	<Icon class="size-3.5 shrink-0" aria-hidden="true" />
	{label}
</Badge>
