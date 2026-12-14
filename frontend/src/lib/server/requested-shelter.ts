/**
 * The `?shelter_code=` a user-management request works in (#477, CR-276 FR-9), for
 * `authorizeUserWrite`. Absent or blank = `null` (the request named none).
 */
export function requestedShelterParam(request: Request): string | null {
	return new URL(request.url).searchParams.get('shelter_code')?.trim() || null;
}
