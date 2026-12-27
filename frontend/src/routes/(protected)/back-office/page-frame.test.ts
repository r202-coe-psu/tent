import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('./**/*.svelte', {
	query: '?raw',
	import: 'default',
	eager: true
});
// Never called. Vitest does not follow `?raw` imports, so these put each file in this test's import
// graph and the pre-push `test:changed` runs it when a back-office page changes.
import.meta.glob('./**/*.svelte');

/** Pages that still frame themselves. Move one to StaffPageShell, then delete its line. */
const ALLOWLIST = [
	'./catalog/+page.svelte',
	'./households/edit/[id]/+page.svelte',
	'./location-config/+page.svelte',
	'./onedata/+layout.svelte',
	'./referrals/+layout.svelte',
	'./referrals/[id]/+page.svelte',
	'./referrals/new/+page.svelte',
	'./sop-parameters/+page.svelte',
	'./sop-simulation/+page.svelte',
	'./users/+page.svelte',
	'./users/[name]/+page.svelte',
	'./users/new/+page.svelte',
	'./volunteers/accounts/[name]/+page.svelte',
	'./volunteers/jobs/[id]/+page.svelte',
	'./volunteers/jobs/[id]/assign/+page.svelte'
];
/** Open PR #1799 deletes these, so being gone is not a failure for them. */
const BEING_DELETED = ['./sop-parameters/+page.svelte'];

/** A class string that centres a page-wide box: `mx-auto` with `container` or a wide max-width. */
function framesItself(source: string): boolean {
	const strings = source.replace(/<!--[\s\S]*?-->/g, '').match(/"[^"]*"|'[^'\n]*'|`[^`]*`/g);
	return (strings ?? []).some((text) => {
		const classes = text
			.slice(1, -1)
			.split(/\s+/)
			.map((name) => name.slice(name.lastIndexOf(':') + 1));
		return (
			classes.includes('mx-auto') &&
			classes.some((name) => name === 'container' || /^max-w-([4-7]xl$|\[)/.test(name))
		);
	});
}

const offenders = Object.keys(sources).filter((path) => framesItself(sources[path]));

describe('back-office page frame (#1628)', () => {
	it('leaves the frame to StaffPageShell', () => {
		expect(
			offenders.filter((path) => !ALLOWLIST.includes(path)),
			'Do not centre or cap the page here; wrap it in StaffPageShell (maxWidth for forms/detail).'
		).toEqual([]);
	});

	it('keeps the allowlist no longer than it needs to be', () => {
		expect(
			ALLOWLIST.filter(
				(path) => !offenders.includes(path) && !(BEING_DELETED.includes(path) && !(path in sources))
			),
			'These files are clean or gone: remove them from ALLOWLIST in page-frame.test.ts.'
		).toEqual([]);
	});
});
