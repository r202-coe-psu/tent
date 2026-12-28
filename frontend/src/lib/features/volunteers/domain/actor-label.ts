import { AUTO_CHECK_OUT_ACTOR } from './stale-check-in';

/**
 * Thai wording for the system markers stored as an actor (`*_by`), so staff never read
 * `system:auto-close` or `volunteer_portal` on screen (#1520). A person's name is shown as is.
 */
const SYSTEM_ACTORS: Readonly<Record<string, string>> = {
	[AUTO_CHECK_OUT_ACTOR]: 'ระบบ (ปิดกะอัตโนมัติ)',
	volunteer_portal: 'อาสาสมัคร (ผ่านพอร์ทัล)',
	public: 'อาสาสมัคร (สมัครออนไลน์)',
	worker: 'ระบบ',
	system: 'ระบบ'
};

export function actorLabel(by: string | null | undefined): string | null {
	const actor = by?.trim();
	if (!actor) return null;
	return SYSTEM_ACTORS[actor] ?? actor;
}

export function isSystemActor(by: string | null | undefined): boolean {
	const actor = by?.trim();
	return !!actor && actor in SYSTEM_ACTORS;
}
