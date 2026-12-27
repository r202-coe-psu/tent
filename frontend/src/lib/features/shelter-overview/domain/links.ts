import type { PathnameWithSearchOrHash } from '$app/types';

/** Compile error when a path below is no page of the app. */
type Page<Path extends PathnameWithSearchOrHash> = Path;

/**
 * Pages the overview links to. A short list instead of every route of the app: `resolve()` cannot
 * take that whole union, so the popups cast there and the check happens here.
 */
export type OverviewHref =
	| Page<'/back-office/supply'>
	| Page<'/back-office/volunteers'>
	| Page<'/back-office/stock-donations'>
	| Page<`/back-office/stock-donations?${string}`>
	| Page<'/back-office/tickets/kitchen'>
	| Page<`/back-office/tickets/${string}`>
	| Page<'/back-office/referrals'>
	| Page<`/back-office/referrals/${string}`>
	| Page<`/back-office/volunteers/jobs/${string}/assign?${string}`>
	| Page<'/back-office/kitchen/production-board'>
	| Page<`/back-office/kitchen/production-board/${string}`>;
