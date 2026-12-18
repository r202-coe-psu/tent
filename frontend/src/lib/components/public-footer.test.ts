import { describe, it, expect, vi } from 'vitest';
import { render } from 'svelte/server';
import PublicFooter from './public-footer.svelte';

vi.mock('$app/paths', () => ({
	resolve: (path: string) => path
}));

vi.mock('$app/state', () => ({
	page: {
		data: {}
	}
}));

describe('PublicFooter (#398 Verification)', () => {
	it('does NOT render online channels column when configData is empty', () => {
		const result = render(PublicFooter, {
			props: {
				configData: {}
			}
		});

		// Check that online channels header is NOT rendered
		expect(result.body).not.toContain('ช่องทางออนไลน์ด่วน');
		expect(result.body).not.toContain('LINE Official');
		expect(result.body).not.toContain('Facebook');

		// Check that branding and emergency numbers are rendered
		expect(result.body).toContain('Smart Shelter Platform');
		expect(result.body).toContain('1784');
		expect(result.body).toContain('1669');

		// Check grid layout classes: Column 1 is 7 cols and Column 2 is 5 cols
		expect(result.body).toContain('md:col-span-7');
		expect(result.body).toContain('md:col-span-5');
	});

	it('does NOT render online channels column when configData is omitted / undefined', () => {
		const result = render(PublicFooter);

		expect(result.body).not.toContain('ช่องทางออนไลน์ด่วน');
		expect(result.body).toContain('Smart Shelter Platform');
		expect(result.body).toContain('md:col-span-7');
		expect(result.body).toContain('md:col-span-5');
	});

	it('renders online channels column when line_oa_url or facebook_url is provided', () => {
		const result = render(PublicFooter, {
			props: {
				configData: {
					line_oa_url: 'https://line.me/R/ti/p/@smartshelter',
					facebook_url: 'https://facebook.com/smartshelter'
				}
			}
		});

		// Should show online channels column
		expect(result.body).toContain('ช่องทางออนไลน์ด่วน');
		expect(result.body).toContain('https://line.me/R/ti/p/@smartshelter');
		expect(result.body).toContain('https://facebook.com/smartshelter');

		// Grid layout adjusts to 3 columns (5 : 4 : 3)
		expect(result.body).toContain('md:col-span-5');
		expect(result.body).toContain('md:col-span-4');
		expect(result.body).toContain('md:col-span-3');
	});

	it('renders online channels column if only LINE OA is provided', () => {
		const result = render(PublicFooter, {
			props: {
				configData: {
					line_oa_url: 'https://line.me/R/ti/p/@smartshelter'
				}
			}
		});

		expect(result.body).toContain('ช่องทางออนไลน์ด่วน');
		expect(result.body).toContain('https://line.me/R/ti/p/@smartshelter');
		expect(result.body).not.toContain('facebook.com');
	});

	it('renders online channels column if only Facebook is provided', () => {
		const result = render(PublicFooter, {
			props: {
				configData: {
					facebook_url: 'https://facebook.com/smartshelter'
				}
			}
		});

		expect(result.body).toContain('ช่องทางออนไลน์ด่วน');
		expect(result.body).toContain('https://facebook.com/smartshelter');
		expect(result.body).not.toContain('line.me');
	});

	describe('partner logos (#1730)', () => {
		const footer_logos = [
			{
				id: 'psu',
				alt_th: 'มหาวิทยาลัยสงขลานครินทร์',
				alt_en: 'PSU',
				link_url: '',
				image_url: '/api/public/v1/config/footer-logos/psu/image',
				tier: 'primary' as const
			}
		];

		it('renders the partner band when showPartners is set', () => {
			const result = render(PublicFooter, {
				props: { configData: { footer_logos }, showPartners: true }
			});
			expect(result.body).toContain('footer-partners-heading');
			expect(result.body).toContain('/api/public/v1/config/footer-logos/psu/image');
		});

		it('puts primary logos in the grid and secondary logos in the strip', () => {
			const result = render(PublicFooter, {
				props: {
					configData: {
						footer_logos: [
							...footer_logos,
							{
								id: 'ext',
								alt_th: 'ภาคี',
								alt_en: '',
								link_url: '',
								image_url: '/api/public/v1/config/footer-logos/ext/image',
								tier: 'secondary' as const
							}
						]
					},
					showPartners: true
				}
			});
			const strip = result.body.slice(result.body.indexOf('footer-partners-strip'));
			expect(result.body).toContain('lg:grid-cols-6');
			expect(result.body).toContain('ผู้ร่วมโครงการ');
			expect(strip).toContain('footer-logos/ext/image');
			expect(strip).not.toContain('footer-logos/psu/image');
		});

		it('renders no strip when every logo is primary', () => {
			const result = render(PublicFooter, {
				props: { configData: { footer_logos }, showPartners: true }
			});
			expect(result.body).not.toContain('footer-partners-strip');
			expect(result.body).not.toContain('ผู้ร่วมโครงการ');
		});

		it('hides the partner band off the home page (default)', () => {
			const result = render(PublicFooter, { props: { configData: { footer_logos } } });
			expect(result.body).not.toContain('footer-partners-heading');
			expect(result.body).not.toContain('footer-logos/psu/image');
		});
	});
});
