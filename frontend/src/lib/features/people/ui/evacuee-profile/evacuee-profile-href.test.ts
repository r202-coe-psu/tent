import { describe, expect, it } from 'vitest';
import { evacueeProfileHomePath, evacueeProfilePath } from './evacuee-profile-href';

const at = (path: string) => new URL(`http://x${path}`);

describe('evacueeProfilePath', () => {
	it('keeps back-office links on the back-office edit route', () => {
		expect(
			evacueeProfilePath('p2', at('/back-office/evacuee-management/edit/evacuee/p1'), null)
		).toBe('/back-office/evacuee-management/edit/evacuee/p2');
	});

	it('keeps onsite links onsite and carries the existing from', () => {
		expect(
			evacueeProfilePath(
				'p2',
				at('/onsite/people/evacuee-profile-view/p1?from=/onsite/zones'),
				null
			)
		).toBe('/onsite/people/evacuee-profile-view/p2?from=%2Fonsite%2Fzones');
	});

	it('defaults onsite from to the parent list', () => {
		expect(evacueeProfilePath('p2', at('/onsite/people/evacuee-profile-view/p1'), null)).toBe(
			'/onsite/people/evacuee-profile-view/p2?from=%2Fonsite%2Fpeople'
		);
	});

	it('keeps pre-registration links on the same shelter', () => {
		expect(
			evacueeProfilePath('p2', at('/system-management/pre-registrations/evacuee/SH001/p1'), 'SH9')
		).toBe('/system-management/pre-registrations/evacuee/SH001/p2');
	});
});

describe('evacueeProfileHomePath', () => {
	it.each([
		['/back-office/evacuee-management/edit/evacuee/p1', '/back-office/evacuee-management'],
		['/onsite/people/evacuee-profile-view/p1', '/onsite/people'],
		['/onsite/people/evacuee-profile-view/p1?from=/onsite/zones', '/onsite/zones'],
		[
			'/system-management/pre-registrations/evacuee/SH001/p1',
			'/system-management/pre-registrations'
		]
	])('%s → %s', (path, home) => {
		expect(evacueeProfileHomePath(at(path))).toBe(home);
	});
});
