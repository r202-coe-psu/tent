import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee } from '../../../domain/people';

let namers: Evacuee[] = [];

// The reverse lookup is a CouchDB Mango query; serve fixed answers instead.
vi.mock('../../../application/queries', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../../application/queries')>()),
	useEvacueesNamingAsEmergencyContact: () => ({ data: namers, isPending: false })
}));

import EmergencyContactOfList from './emergency-contact-of-list.svelte';

function namer(id: string, first: string, relation: string): Evacuee {
	return {
		_id: id,
		type: 'evacuee',
		first_name: first,
		last_name: 'ใจดี',
		emergency_contact: { name: 'x', phone: '0891112233', relation }
	} as Evacuee;
}

const me = { _id: 'evacuee:me', phone: '0891112233' } as Evacuee;

function renderList(evacuee: Evacuee, language: 'th' | 'en' = 'th') {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(EmergencyContactOfList, {
			props: { evacuee, profileHref: (id: string) => `/people/${encodeURIComponent(id)}` }
		}).body;
	} finally {
		langState.current = previous;
	}
}

describe('EmergencyContactOfList', () => {
	it('lists who named this person with the stated relation and a profile link', () => {
		namers = [namer('evacuee:a', 'สมศรี', 'หลาน'), namer('evacuee:b', 'สมชาย', 'เพื่อนบ้าน')];
		const html = renderList(me);
		expect(html).toContain('ผู้ที่ระบุคนนี้เป็นผู้ติดต่อฉุกเฉิน');
		expect(html).toContain('จับคู่จากเบอร์ 089-111-2233 · 2 คน');
		expect(html).toContain('สมศรี ใจดี');
		expect(html).toContain('ระบุว่าเป็น “หลาน”');
		expect(html).toContain('href="/people/evacuee%3Aa"');
		expect(html).toContain('href="/people/evacuee%3Ab"');
	});

	it('shows an empty state when nobody named this person', () => {
		namers = [];
		const html = renderList(me);
		expect(html).toContain('จับคู่จากเบอร์ 089-111-2233 · 0 คน');
		expect(html).toContain('ยังไม่มีใครระบุคนนี้เป็นผู้ติดต่อฉุกเฉิน');
	});

	it('explains why nothing can be matched when the person has no phone', () => {
		namers = [];
		const html = renderList({ _id: 'evacuee:me', phone: null } as Evacuee);
		expect(html).toContain('ไม่มีเบอร์โทรของคนนี้');
	});

	it('shows English copy when the staff language is EN', () => {
		namers = [namer('evacuee:a', 'Somsri', 'niece')];
		const html = renderList(me, 'en');
		expect(html).toContain('People who named this person as emergency contact');
		expect(html).toContain('Matched on phone 089-111-2233 · 1 person');
		expect(html).toContain('Listed as “niece”');
	});
});
