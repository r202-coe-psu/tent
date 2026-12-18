<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import type { AuditModule } from '$lib/features/shared/domain/audit-module';
	import { colors } from '$lib/tokens';
	import { auditModuleLabel } from '../domain/labels';

	let { module }: { module: AuditModule } = $props();

	/** `system` is no work domain: it takes the muted slate badge. */
	const SYSTEM_CLASS = 'border border-slate-200 bg-slate-100 text-slate-700 font-semibold';
	const style = $derived(module === 'system' ? SYSTEM_CLASS : colors.domain[module].badge);
</script>

<Badge
	variant="outline"
	class="h-auto max-w-full rounded-lg px-2.5 py-1 text-xs whitespace-normal {style}"
>
	{auditModuleLabel(module)}
</Badge>
