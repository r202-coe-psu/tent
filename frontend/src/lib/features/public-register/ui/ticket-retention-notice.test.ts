import { describe, it, expect } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import TicketRetentionNotice from './ticket-retention-notice.svelte';

function renderIn(language: 'th' | 'en') {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(TicketRetentionNotice).body;
	} finally {
		langState.current = previous;
	}
}

describe('TicketRetentionNotice (#1516)', () => {
	it('is a note with an icon, a heading and the 30-day rule in plain words', () => {
		const body = renderIn('th');
		expect(body).toContain('role="note"');
		expect(body).toContain('data-testid="ticket-retention-notice"');
		expect(body).toContain('<svg');
		expect(body).toContain('ใบจองเก็บไว้ในเครื่องนี้ได้ 30 วัน');
		expect(body).toContain('เมื่อครบ 30 วันนับจากวันที่จอง ระบบจะนำใบจองออกจากเครื่องนี้เอง');
		expect(body).toContain('ดาวน์โหลดหรือบันทึกรูปใบจองเก็บไว้');
	});

	it('uses readable body-size text, not the small helper size', () => {
		const body = renderIn('th');
		expect(body).toContain('text-base');
		expect(body).not.toMatch(/text-2xs|text-\[1[01]px\]/);
	});

	it('has an English version with no Thai script', () => {
		const body = renderIn('en');
		expect(body).toContain('30 days');
		expect(body).not.toMatch(/[฀-๿]/);
	});
});
