import type { Zone } from './schema';

export const DEFAULT_ZONE_NAME = 'โซนปกติ';
export const DEFAULT_ZONE_SHORT_NAME = 'ปกติ';

type ZoneCapacityInput = Pick<Zone, 'capacity'> & { status?: Zone['status'] | null };
type ZoneInput = ZoneCapacityInput & { is_default?: boolean | null; code?: string };

export function isOpenZone(zone: { status?: string | null }): boolean {
	return zone.status !== 'closed';
}

export function sumOpenZoneCapacity(
	zones: readonly ZoneCapacityInput[] | null | undefined
): number {
	return (zones ?? []).reduce(
		(sum, z) => (isOpenZone(z) ? sum + (Number(z.capacity) || 0) : sum),
		0
	);
}

export function sumClosedZoneCapacity(
	zones: readonly ZoneCapacityInput[] | null | undefined
): number {
	return (zones ?? []).reduce(
		(sum, z) => (isOpenZone(z) ? sum : sum + (Number(z.capacity) || 0)),
		0
	);
}

export function hasDefaultZone(zones: readonly ZoneInput[] | null | undefined): boolean {
	return (zones ?? []).some((z) => z.is_default === true);
}

export function makeDefaultZone(existing: readonly { code: string }[] = []): Zone {
	let code = 'Z1';
	for (let n = 2; existing.some((z) => z.code === code); n += 1) code = `Z${n}`;
	return {
		code,
		name: DEFAULT_ZONE_NAME,
		short_name: DEFAULT_ZONE_SHORT_NAME,
		capacity: 0,
		type: 'general',
		status: 'active',
		closed_at: null,
		closed_by: null,
		reopened_at: null,
		reopened_by: null,
		reason: null,
		is_default: true
	};
}

export function withDefaultZone(zones: readonly Zone[] | null | undefined): Zone[] {
	const list = [...(zones ?? [])];
	return list.length === 0 ? [makeDefaultZone()] : list;
}

export function canDeleteZone(zone: { is_default?: boolean | null }): boolean {
	return zone.is_default !== true;
}

export type ZoneRuleIssue = { path: 'zones'; message: string };

export function zoneRuleIssues(input: {
	is_external?: boolean | null;
	zones?: readonly unknown[] | null;
}): ZoneRuleIssue[] {
	if (input.is_external === true || input.zones === undefined) return [];
	if ((input.zones ?? []).length === 0) {
		return [{ path: 'zones', message: 'ศูนย์ต้องมีโซนที่พักอย่างน้อย 1 โซน' }];
	}
	return [];
}
