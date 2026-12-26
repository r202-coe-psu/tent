import { getMaster } from '$lib/features/master-data';
import { controlledSkillsFromMaster, type ControlledSkill } from '../domain/skill-review';

/** The skills one shelter's effective catalog makes controlled, read fresh for a write. */
export async function readControlledSkills(shelterCode: string): Promise<ControlledSkill[]> {
	try {
		const catalog = await getMaster('volunteer_skills', { scope: 'effective', shelterCode });
		return controlledSkillsFromMaster(catalog.items);
	} catch (err) {
		throw new Error('อ่านรายการทักษะของศูนย์ไม่สำเร็จ จึงยังไม่ได้บันทึก กรุณาลองอีกครั้ง', {
			cause: err
		});
	}
}
