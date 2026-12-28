import { describe, expect, it } from 'vitest';
import { SECTION_IDS, sectionProgress } from './section-progress';

describe('sectionProgress', () => {
	it('counts nothing as filled for an empty document', () => {
		for (const id of SECTION_IDS) {
			const { filled, total } = sectionProgress({}, id);
			expect(filled).toBe(0);
			expect(total).toBeGreaterThan(0);
		}
	});

	it('treats zero and false as answers, but blank strings, null and empty lists as not', () => {
		const data = {
			area_m2: 0,
			area_type: ''
		};
		expect(sectionProgress(data, 'area')).toEqual({ filled: 1, total: 2 });
		expect(
			sectionProgress({ common_areas: { central_kitchen: false, helipad: null } }, 'wash').filled
		).toBe(1);
		expect(sectionProgress({ utilities: { communications: [] } }, 'utilities').filled).toBe(0);
	});

	it('reaches full when every slot of a section is answered', () => {
		const data = {
			risk: {
				elevation_m: 3,
				entrance_description: 'x',
				constraints: 'y',
				secondary_muster_point: 'z'
			},
			delivery_note: 'note'
		};
		expect(sectionProgress(data, 'risk')).toEqual({ filled: 5, total: 5 });
	});

	it('counts each of the three key people once, filled by a name or a phone', () => {
		const data = {
			key_personnel: {
				eoc_liaison: { name: 'a', phone: '1' },
				medical_lead: { phone: '2' },
				kitchen_lead: { name: ' ', phone: null }
			}
		};
		expect(sectionProgress(data, 'personnel')).toEqual({ filled: 2, total: 3 });
	});

	it('only counts a gated field while its gate is open', () => {
		expect(sectionProgress({}, 'utilities').total).toBe(3);
		expect(
			sectionProgress(
				{ utilities: { communications: ['vhf_radio'], vhf_channel: '5' } },
				'utilities'
			)
		).toEqual({ filled: 2, total: 4 });
		expect(sectionProgress({}, 'luggage').total).toBe(2);
		expect(sectionProgress({ luggage_policy: { limitation: 'limited' } }, 'luggage').total).toBe(3);
		expect(sectionProgress({}, 'parking-policy').total).toBe(1);
		expect(
			sectionProgress({ parking_policy: { availability: 'available' } }, 'parking-policy').total
		).toBe(3);
		expect(sectionProgress({ parking_policy: { availability: 'none' } }, 'parking-policy')).toEqual(
			{ filled: 1, total: 1 }
		);
		expect(
			sectionProgress(
				{ luggage_policy: { limitation: 'no_limit', rules: ['no_hazardous_items'] } },
				'luggage'
			)
		).toEqual({ filled: 2, total: 2 });
		expect(sectionProgress({}, 'wash').total).toBe(14);
		expect(sectionProgress({ facilities: { car_toilet_accessible: true } }, 'wash').total).toBe(15);
	});
});
