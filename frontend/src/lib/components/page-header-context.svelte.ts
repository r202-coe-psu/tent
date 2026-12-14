import { getContext, hasContext, setContext } from 'svelte';

const PAGE_HEADER_KEY = Symbol('page-header');

/**
 * Shared page-header state of a shell layout: a page inside it can name the record it shows,
 * and the layout renders "<section title> / <crumb>" as plain text.
 */
export class PageHeaderState {
	/** The record shown below the section, e.g. a shelter's name; `null` = section title only. */
	crumb = $state<string | null>(null);
}

/** Called by a shell layout (e.g. the back-office one) during its setup. */
export function providePageHeader(): PageHeaderState {
	const state = new PageHeaderState();
	setContext(PAGE_HEADER_KEY, state);
	return state;
}

/**
 * The surrounding layout's page header, or `undefined` outside a layout that provides one, so a
 * component shared between layouts can tell which layout it is in.
 */
export function usePageHeader(): PageHeaderState | undefined {
	return hasContext(PAGE_HEADER_KEY) ? getContext<PageHeaderState>(PAGE_HEADER_KEY) : undefined;
}
