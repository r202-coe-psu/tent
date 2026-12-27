import { cn } from '$lib/utils/shadcn.js';

/** The underline tab of /design-system section 14, for staff pages whose tabs are plain buttons. */
export function staffTabClass(active: boolean): string {
	return cn(
		'inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none focus-visible:ring-inset',
		active
			? 'border-primary font-bold text-foreground'
			: 'border-transparent font-medium text-muted-foreground hover:text-foreground'
	);
}
