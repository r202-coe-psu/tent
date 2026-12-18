/**
 * The area of the system an `audit` entry belongs to. Absent on entries written before it
 * existed. No imports, so the plain-`tsx` deploy scripts can reach it through `audit-design`.
 */
export const AUDIT_MODULES = [
	'registration',
	'donation',
	'volunteer',
	'kitchen',
	'facility',
	'security',
	'admin',
	'pr',
	'system'
] as const;
export type AuditModule = (typeof AUDIT_MODULES)[number];
