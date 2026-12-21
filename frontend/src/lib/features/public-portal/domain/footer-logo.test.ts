import { describe, it, expect } from 'vitest';
import {
	FOOTER_LOGO_IMAGE_MAX_BYTES,
	FOOTER_LOGO_PRIMARY_MAX,
	appendFooterLogo,
	canBePrimary,
	homeFooterLogos,
	matchesFooterLogoQuery,
	footerLogoImageUrl,
	footerLogoInputSchema,
	moveFooterLogo,
	parseFooterLogos,
	publishedFooterLogos,
	removeFooterLogo,
	replaceFooterLogo,
	validateFooterLogoFile,
	type FooterLogo,
	type FooterLogoTier
} from './footer-logo';

const logo = (
	id: string,
	order: number,
	is_published = true,
	tier: FooterLogoTier = 'primary'
): FooterLogo => ({
	id,
	order,
	is_published,
	tier,
	alt_th: `โลโก้ ${id}`,
	alt_en: '',
	link_url: ''
});

describe('footerLogoInputSchema', () => {
	it('trims and defaults optional fields', () => {
		const parsed = footerLogoInputSchema.parse({ alt_th: '  มอ.  ' });
		expect(parsed).toEqual({
			alt_th: 'มอ.',
			alt_en: '',
			link_url: '',
			is_published: true,
			tier: 'primary'
		});
	});

	it('requires alt_th and caps it at 120 characters', () => {
		expect(footerLogoInputSchema.safeParse({ alt_th: '   ' }).success).toBe(false);
		expect(footerLogoInputSchema.safeParse({ alt_th: 'ก'.repeat(121) }).success).toBe(false);
		expect(footerLogoInputSchema.safeParse({ alt_th: 'ก'.repeat(120) }).success).toBe(true);
	});

	it('accepts only https links or empty', () => {
		const withLink = (link_url: string) =>
			footerLogoInputSchema.safeParse({ alt_th: 'วช', link_url }).success;
		expect(withLink('https://www.nrct.go.th')).toBe(true);
		expect(withLink('')).toBe(true);
		expect(withLink('http://www.nrct.go.th')).toBe(false);
		expect(withLink('javascript:alert(1)')).toBe(false);
	});
});

describe('parseFooterLogos', () => {
	it('drops entries that fail the schema and non-arrays', () => {
		expect(parseFooterLogos(undefined)).toEqual([]);
		expect(parseFooterLogos([logo('a', 1), { id: 'b' }])).toEqual([logo('a', 1)]);
	});

	it('reads a logo stored before #1730 (no tier) as primary, rejects an unknown tier', () => {
		const legacy: Partial<FooterLogo> = logo('a', 1);
		delete legacy.tier;
		expect(parseFooterLogos([legacy])).toEqual([logo('a', 1)]);
		expect(parseFooterLogos([{ ...legacy, tier: 'gold' }])).toEqual([]);
	});
});

const primaries = (count: number) =>
	Array.from({ length: count }, (_, i) => logo(`p${String(i).padStart(2, '0')}`, i + 1));

describe('canBePrimary (#1730)', () => {
	it(`allows a new primary below ${FOOTER_LOGO_PRIMARY_MAX}, not at it`, () => {
		expect(canBePrimary(primaries(FOOTER_LOGO_PRIMARY_MAX - 1))).toBe(true);
		expect(canBePrimary(primaries(FOOTER_LOGO_PRIMARY_MAX))).toBe(false);
	});

	it('counts hidden primary logos and ignores secondary ones', () => {
		const list = [...primaries(11), logo('h', 12, false), logo('s', 13, true, 'secondary')];
		expect(canBePrimary(list)).toBe(false);
		expect(canBePrimary(list, 's')).toBe(false);
		expect(
			canBePrimary(
				list.filter((l) => l.id !== 'h'),
				's'
			)
		).toBe(true);
	});

	it('lets a logo already in the primary tier stay there, even over the cap', () => {
		const over = primaries(FOOTER_LOGO_PRIMARY_MAX + 1);
		expect(canBePrimary(over, 'p00')).toBe(true);
	});
});

describe('homeFooterLogos (#1730)', () => {
	it('keeps the first 12 published primary, then every published secondary', () => {
		const list = [
			...primaries(14),
			logo('s1', 15, true, 'secondary'),
			logo('s2', 16, false, 'secondary'),
			logo('s3', 17, true, 'secondary')
		];
		const ids = homeFooterLogos(list).map((l) => l.id);
		expect(ids).toHaveLength(FOOTER_LOGO_PRIMARY_MAX + 2);
		expect(ids.slice(-2)).toEqual(['s1', 's3']);
		expect(ids).not.toContain('p12');
	});
});

describe('publishedFooterLogos', () => {
	it('keeps published entries sorted by order then id', () => {
		const result = publishedFooterLogos([logo('c', 2), logo('b', 1, false), logo('a', 2)]);
		expect(result.map((l) => l.id)).toEqual(['a', 'c']);
	});
});

describe('appendFooterLogo', () => {
	it('appends after the last order and renumbers gaps', () => {
		const result = appendFooterLogo([logo('a', 3), logo('b', 7)], 'c', {
			alt_th: 'ใหม่',
			alt_en: '',
			link_url: '',
			is_published: true,
			tier: 'primary'
		});
		expect(result.map((l) => [l.id, l.order])).toEqual([
			['a', 1],
			['b', 2],
			['c', 3]
		]);
	});
});

describe('replaceFooterLogo', () => {
	it('keeps id and order, returns null for an unknown id', () => {
		const input = {
			alt_th: 'แก้',
			alt_en: 'Edited',
			link_url: '',
			is_published: false,
			tier: 'secondary' as const
		};
		expect(replaceFooterLogo([logo('a', 1)], 'a', input)).toEqual([
			{ ...input, id: 'a', order: 1 }
		]);
		expect(replaceFooterLogo([logo('a', 1)], 'x', input)).toBeNull();
	});
});

describe('removeFooterLogo', () => {
	it('removes and renumbers 1..n', () => {
		const result = removeFooterLogo([logo('a', 1), logo('b', 2), logo('c', 3)], 'b');
		expect(result?.map((l) => [l.id, l.order])).toEqual([
			['a', 1],
			['c', 2]
		]);
		expect(removeFooterLogo([logo('a', 1)], 'x')).toBeNull();
	});
});

describe('moveFooterLogo', () => {
	const list = [logo('a', 1), logo('b', 2), logo('c', 3)];

	it('swaps with the neighbour', () => {
		expect(moveFooterLogo(list, 'b', 'up')?.map((l) => l.id)).toEqual(['b', 'a', 'c']);
		expect(moveFooterLogo(list, 'b', 'down')?.map((l) => l.id)).toEqual(['a', 'c', 'b']);
	});

	it('leaves the order unchanged at either end', () => {
		expect(moveFooterLogo(list, 'a', 'up')?.map((l) => l.id)).toEqual(['a', 'b', 'c']);
		expect(moveFooterLogo(list, 'c', 'down')?.map((l) => l.id)).toEqual(['a', 'b', 'c']);
	});

	it('returns null for an unknown id', () => {
		expect(moveFooterLogo(list, 'x', 'up')).toBeNull();
	});

	it('swaps only within the same tier (#1730)', () => {
		const mixed = [logo('a', 1), logo('s', 2, true, 'secondary'), logo('b', 3)];
		expect(moveFooterLogo(mixed, 'b', 'up')?.map((l) => l.id)).toEqual(['b', 's', 'a']);
		expect(moveFooterLogo(mixed, 's', 'up')?.map((l) => l.id)).toEqual(['a', 's', 'b']);
	});
});

describe('footerLogoImageUrl', () => {
	it('adds the digest as a cache-busting query', () => {
		expect(footerLogoImageUrl('01J', 'md5-abc=')).toBe(
			'/api/public/v1/config/footer-logos/01J/image?v=md5-abc%3D'
		);
		expect(footerLogoImageUrl('01J')).toBe('/api/public/v1/config/footer-logos/01J/image');
	});
});

describe('validateFooterLogoFile', () => {
	it('accepts png / jpeg / webp up to 512 KB', () => {
		expect(FOOTER_LOGO_IMAGE_MAX_BYTES).toBe(512 * 1024);
		for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
			expect(validateFooterLogoFile({ type, size: 512 * 1024 })).toBeNull();
		}
	});

	it('rejects files over 512 KB, empty files and other types', () => {
		expect(validateFooterLogoFile({ type: 'image/png', size: 512 * 1024 + 1 })).toBe(
			'รูปภาพต้องมีขนาดไม่เกิน 512 KB'
		);
		expect(validateFooterLogoFile({ type: 'image/png', size: 0 })).toBe('ไม่พบข้อมูลรูปภาพ');
		expect(validateFooterLogoFile({ type: 'image/svg+xml', size: 10 })).toBe(
			'รองรับเฉพาะรูป png / jpeg / webp'
		);
	});
});

describe('matchesFooterLogoQuery (#1730)', () => {
	const psu = { alt_th: 'มหาวิทยาลัยสงขลานครินทร์', alt_en: 'Prince of Songkla University' };

	it('matches the Thai or English name, ignoring case and surrounding spaces', () => {
		expect(matchesFooterLogoQuery(psu, 'สงขลา')).toBe(true);
		expect(matchesFooterLogoQuery(psu, '  SONGKLA ')).toBe(true);
		expect(matchesFooterLogoQuery(psu, 'วช')).toBe(false);
	});

	it('matches everything for a blank query', () => {
		expect(matchesFooterLogoQuery(psu, '')).toBe(true);
		expect(matchesFooterLogoQuery(psu, '   ')).toBe(true);
	});
});
