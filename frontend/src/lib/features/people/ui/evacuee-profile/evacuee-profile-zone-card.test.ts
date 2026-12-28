import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { langState } from '$lib/states/i18n.svelte';
import type { Evacuee } from '../../domain/people';
import EvacueeProfileZoneCard from './evacuee-profile-zone-card.svelte';

// The shelter zones come from CouchDB; serve a fixed answer instead.
vi.mock('$lib/features/shelters', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/features/shelters')>()),
	useShelter: () => ({ data: { zones: [] }, isPending: false })
}));

const evacuee: Evacuee = {
	_id: 'evacuee:test-123',
	_rev: '1-abc',
	type: 'evacuee',
	schema_v: 9,
	first_name: 'Anna',
	last_name: 'Schmidt',
	phone: null,
	country: 'GERMANY',
	gender: 'female',
	age: 40,
	vulnerable_groups: [],
	special_needs: [],
	current_stay: { status: 'active', zone: 'A', since: '2026-09-02T10:00:00.000Z' },
	privacy: { search_excluded: false },
	registered_via: 'staff',
	household_id: null,
	shelter_code: 'SH001',
	created_at: '2026-09-02T10:00:00.000Z',
	created_by: 'staff-1',
	updated_at: '2026-09-02T10:00:00.000Z'
};

function renderCard(
	language: 'th' | 'en',
	extra: { shelterZones?: { code: string; name: string }[] } = {}
) {
	const previous = langState.current;
	langState.current = language;
	try {
		return render(EvacueeProfileZoneCard, {
			props: {
				evacuee,
				shelterName: 'Riverside shelter',
				readonly: false,
				onOpenEdit: () => {},
				...extra
			}
		}).body;
	} finally {
		langState.current = previous;
	}
}

describe('EvacueeProfileZoneCard', () => {
	it('shows English labels and no Thai text when the staff language is EN', () => {
		const body = renderCard('en');
		expect(body).toContain('Zone and shelter location');
		expect(body).toContain('Edit living zone');
		expect(body).toContain('Shelter');
		expect(body).toContain('Zone A');
		expect(body).toContain('Staying since');
		expect(body).toContain('2 Sep 2026 · 17:00');
		expect(body).not.toMatch(/[฀-๿]/);
	});

	it('keeps the Thai labels when the staff language is TH', () => {
		const body = renderCard('th');
		expect(body).toContain('พิกัดโซนและศูนย์พักพิง');
		expect(body).toContain('แก้ไขโซนพักอาศัย');
		expect(body).toContain('ศูนย์พักพิง');
		expect(body).toContain('โซน A');
		expect(body).toContain('เข้าพักเมื่อ');
		expect(body).toContain('2 ก.ย. 69 · 17:00');
	});

	it('names the zone from the shelterZones the host passes in', () => {
		const body = renderCard('th', { shelterZones: [{ code: 'A', name: 'อาคารเอ' }] });
		expect(body).toContain('โซน อาคารเอ');
	});

	it('stacks the fields on narrow cards and splits them with a container query', () => {
		const body = renderCard('th');
		expect(body).toContain('grid-cols-1');
		expect(body).toContain('@min-[420px]:grid-cols-2');
	});
});
