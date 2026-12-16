/** Copy for the "family and contacts" and "consent" tabs of the evacuee profile (#1646). */
const th = {
	householdHead: {
		title: (code: string) => `สมาชิกครัวเรือน ${code}`,
		subtitle: (count: number, role: string) => `สมาชิก ${count} คน · บทบาทของคนนี้: ${role}`,
		roleHead: 'หัวหน้าครัวเรือน (head)',
		roleMember: 'สมาชิก (member)',
		headLabel: 'หัวหน้าครัวเรือน',
		noHead: 'ยังไม่ได้ระบุหัวหน้าครัวเรือน',
		thisPerson: 'คนนี้คือหัวหน้าครัวเรือน',
		thisPersonChip: 'ผู้พักพิงคนนี้',
		memberChip: 'สมาชิก',
		manageAria: 'จัดการครัวเรือน',
		age: (years: number) => `${years} ปี`,
		zone: (zone: string) => `โซน ${zone}`
	},
	emergencyContactOf: {
		title: 'ผู้ที่ระบุคนนี้เป็นผู้ติดต่อฉุกเฉิน',
		subtitle: (phone: string, count: number) => `จับคู่จากเบอร์ ${phone} · ${count} คน`,
		relation: (relation: string) => `ระบุว่าเป็น “${relation}”`,
		empty: 'ยังไม่มีใครระบุคนนี้เป็นผู้ติดต่อฉุกเฉิน',
		noPhone: 'ไม่มีเบอร์โทรของคนนี้ จึงจับคู่ไม่ได้'
	},
	consentGiver: {
		title: 'ผู้ให้ความยินยอม',
		subtitle: 'ค้นจากสมาชิกในครัวเรือนเดียวกัน',
		givenByHeading: 'ใครให้ความยินยอมแทนคนนี้',
		self: 'ให้ความยินยอมด้วยตนเอง',
		backfill: 'บันทึกย้อนหลัง (backfill)',
		none: 'ไม่มีบันทึกความยินยอม',
		givesForHeading: (count: number) => `คนนี้ให้ความยินยอมแทน · ${count} คน`,
		givesForEmpty: 'ไม่ได้ให้ความยินยอมแทนใคร',
		role: { guardian: 'ผู้ปกครอง', household_member: 'สมาชิกครัวเรือน' } as Record<string, string>
	}
};

const en: typeof th = {
	householdHead: {
		title: (code: string) => `Household members ${code}`,
		subtitle: (count: number, role: string) => `${count} members · This person's role: ${role}`,
		roleHead: 'Head',
		roleMember: 'Member',
		headLabel: 'Household head',
		noHead: 'No household head recorded',
		thisPerson: 'This person is the household head',
		thisPersonChip: 'This person',
		memberChip: 'Member',
		manageAria: 'Manage household',
		age: (years: number) => `${years} yrs`,
		zone: (zone: string) => `Zone ${zone}`
	},
	emergencyContactOf: {
		title: 'People who named this person as emergency contact',
		subtitle: (phone: string, count: number) =>
			`Matched on phone ${phone} · ${count} ${count === 1 ? 'person' : 'people'}`,
		relation: (relation: string) => `Listed as “${relation}”`,
		empty: 'Nobody has named this person as an emergency contact',
		noPhone: 'This person has no phone number, so nobody can be matched'
	},
	consentGiver: {
		title: 'Consent giver',
		subtitle: 'Looked up among members of the same household',
		givenByHeading: 'Who gave consent for this person',
		self: 'Gave consent in person',
		backfill: 'Recorded retroactively (backfill)',
		none: 'No consent record',
		givesForHeading: (count: number) =>
			`Gave consent for · ${count} ${count === 1 ? 'person' : 'people'}`,
		givesForEmpty: 'Has not given consent for anyone',
		role: { guardian: 'Guardian', household_member: 'Household member' }
	}
};

export const RELATIONS_I18N = { th, en };
