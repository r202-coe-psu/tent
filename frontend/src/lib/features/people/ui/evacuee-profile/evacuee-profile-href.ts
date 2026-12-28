/**
 * Profile path of another evacuee on the same route family as `url` (back-office edit, onsite
 * profile or pre-registration), so relation links never leave the page's surface. Not yet
 * passed through `resolve()`.
 */
export function evacueeProfilePath(id: string, url: URL, fallbackShelter: string | null): string {
	const pathname = url.pathname;
	if (pathname.includes('/onsite/')) {
		const parentPath = pathname.replace(/\/evacuee-profile-view\/[^/]+$/, '');
		const from = url.searchParams.get('from') || parentPath || '/onsite/people';
		return `/onsite/people/evacuee-profile-view/${id}?from=${encodeURIComponent(from)}`;
	}
	const preReg = pathname.match(/\/system-management\/pre-registrations\/evacuee\/([^/]+)\//);
	if (preReg) {
		const shelterCode = preReg[1] ?? fallbackShelter ?? '';
		return `/system-management/pre-registrations/evacuee/${shelterCode}/${id}`;
	}
	return `/back-office/evacuee-management/edit/evacuee/${id}`;
}

/** Where the not-found fallback button returns to, per route family. */
export function evacueeProfileHomePath(url: URL): string {
	const pathname = url.pathname;
	if (pathname.includes('/system-management/pre-registrations')) {
		return '/system-management/pre-registrations';
	}
	if (pathname.includes('/onsite/')) return url.searchParams.get('from') || '/onsite/people';
	return '/back-office/evacuee-management';
}
