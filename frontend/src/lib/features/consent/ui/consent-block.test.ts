import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { ConsentBlockState } from '../application/consent-block.svelte';
import type { BlockChannel } from '../domain/consent';
import { CONSENT_COPY } from '../domain/consent-notice.i18n';
import ConsentBlock from './consent-block.svelte';

/** The label texts that end with the red required mark. */
function markedAsRequired(channel: BlockChannel): string[] {
	const { body } = render(ConsentBlock, {
		props: { block: new ConsentBlockState({ channel }) }
	});
	const labels = [...body.matchAll(/<label[\s\S]*?<\/label>/g)].map(([html]) =>
		html.replace(/<!--[\s\S]*?-->|<[^>]+>/g, '').trim()
	);
	return labels.filter((text) => text.includes('*')).map((text) => text.split('*')[0].trim());
}

describe('ConsentBlock required mark', () => {
	it.each(['staff', 'web'] as const)('marks terms and health, not search, on %s', (channel) => {
		expect(markedAsRequired(channel)).toEqual([CONSENT_COPY.main.short, CONSENT_COPY.health.short]);
	});

	it('marks only terms on the kiosk, where health is optional', () => {
		expect(markedAsRequired('kiosk')).toEqual([CONSENT_COPY.main.short]);
	});
});
