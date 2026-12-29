/** Copy for the "family and contacts" tab of the evacuee profile (#1646). */
const th = {
	householdHead: {
		title: (code: string) => `สมาชิกครัวเรือน ${code}`,
		subtitle: (count: number, role: string) => `สมาชิก ${count} คน · บทบาทของคนนี้: ${role}`,
		subtitleFailed: (role: string) => `บทบาทของคนนี้: ${role}`,
		errorTitle: 'เกิดข้อผิดพลาด',
		retry: 'ลองใหม่',
		membersFailed: 'โหลดรายชื่อสมาชิกไม่ได้ กรุณาลองใหม่อีกครั้ง',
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
	}
};

const en: typeof th = {
	householdHead: {
		title: (code: string) => `Household members ${code}`,
		subtitle: (count: number, role: string) => `${count} members · This person's role: ${role}`,
		subtitleFailed: (role: string) => `This person's role: ${role}`,
		errorTitle: 'Something went wrong',
		retry: 'Retry',
		membersFailed: 'Could not load the member list. Please try again.',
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
	}
};

export const RELATIONS_I18N = { th, en };
