import { ID_DOCUMENT_LABELS_TH } from '../../domain/people-value-labels';

const th = {
	personalCard: {
		title: 'ข้อมูลส่วนบุคคล',
		editAria: 'แก้ไขข้อมูลส่วนบุคคล',
		fullName: 'ชื่อ - นามสกุล',
		nickname: 'ชื่อเล่น',
		idDocument: 'เอกสารยืนยันตัวตน',
		documentNumber: 'เลขบัตร',
		nationalIdNumber: 'เลขบัตรประชาชน',
		gender: 'เพศ',
		age: 'อายุ',
		birthDate: 'วันเกิด',
		nationality: 'สัญชาติ',
		religion: 'ศาสนา',
		phone: 'เบอร์โทร',
		cardAddress: 'ที่อยู่ตามบัตร',
		unspecified: 'ไม่ระบุ',
		noPhone: 'ไม่มีเบอร์ติดต่อ',
		ageYears: (years: number) => `${years} ปี`,
		beYear: (year: number) => `พ.ศ. ${year}`,
		documents: ID_DOCUMENT_LABELS_TH as Record<string, string>,
		religions: {
			buddhist: 'พุทธ',
			muslim: 'อิสลาม',
			christian: 'คริสต์',
			other: 'อื่นๆ'
		} as Record<string, string>
	},
	assetsCard: {
		title: 'สิ่งที่นำมาด้วย',
		editAria: 'แก้ไขทรัพย์สิน ยานพาหนะ และสัตว์เลี้ยง',
		noHousehold: 'ยังไม่มีข้อมูลครอบครัวสำหรับแสดงทรัพย์สิน',
		noItems: 'ไม่มี',
		vehicles: 'ยานพาหนะ',
		licensePlate: (plate: string) => `ทะเบียน: ${plate}`,
		pets: 'สัตว์เลี้ยง',
		hasCage: 'มีกรง',
		valuables: 'สัมภาระ / สิ่งของมีค่า',
		vehicleTypes: {
			car: 'รถยนต์',
			motorcycle: 'จักรยานยนต์',
			other: 'อื่นๆ'
		} as Record<string, string>
	},
	healthCard: {
		title: 'ข้อมูลสุขภาพ',
		vulnerableTitle: 'ความเปราะบางและความต้องการพิเศษ',
		editAria: 'แก้ไขข้อมูลสุขภาพ',
		careTrack: 'แนวทางดูแล (Care Track)',
		fastTrack: 'Fast track (เร่งด่วน / ติดตามใกล้ชิด)',
		normalTrack: 'ดูแลตามปกติ (Normal)',
		infectionRisk: 'ความเสี่ยงแพร่เชื้อ',
		shouldIsolate: 'ควรแยกกักโรค (มีอาการเฝ้าระวัง)',
		noInfectionRisk: 'ไม่มีความเสี่ยงแพร่เชื้อ',
		generalSymptoms: 'อาการและข้อสังเกตทั่วไป',
		noSymptomsNoted: 'ไม่มีอาการระบุ',
		ewar: 'อาการเฝ้าระวังทางระบาดวิทยา (EWAR)',
		noEwar: 'ไม่มีอาการเฝ้าระวัง',
		conditions: 'โรคประจำตัว',
		noConditions: 'ไม่มี',
		bloodGroup: 'หมู่เลือด',
		medications: 'ยาที่ใช้ประจำ',
		allergies: 'การแพ้อาหารและยา',
		unspecified: 'ไม่ระบุ',
		careNotes: 'บันทึกการดูแลต่อเนื่อง',
		vulnerableGroups: 'กลุ่มเปราะบาง',
		noVulnerableGroups: 'ทั่วไป (ไม่มีกลุ่มเปราะบาง)',
		specialNeeds: 'ความต้องการพิเศษ',
		noSpecialNeeds: 'ไม่มีความต้องการพิเศษ'
	},
	householdCard: {
		title: 'ข้อมูลครัวเรือน',
		editAffiliationAria: 'แก้ไขสังกัดครอบครัว',
		noHouseholdTitle: 'ยังไม่สังกัดครอบครัว',
		noHouseholdBody: 'ผู้พักพิงคนนี้ยังไม่ได้เชื่อมกับเอกสารครอบครัวในระบบ',
		linkHousehold: 'เลือก / เชื่อมครอบครัว',
		householdName: 'ชื่อครัวเรือน',
		roleHead: 'บทบาท: หัวหน้า',
		roleMember: 'บทบาท: สมาชิก',
		housingType: 'ประเภทที่อยู่อาศัย',
		landmark: 'จุดสังเกตใกล้เคียง',
		zoneCommunity: 'เขต / ชุมชน',
		zone: (zone: string) => `เขต ${zone}`,
		community: (community: string) => `ชุมชน ${community}`,
		address: 'ที่อยู่ครัวเรือน',
		editAddress: 'แก้ไขที่อยู่',
		noAddress: 'ไม่มีที่อยู่จัดเก็บ',
		subdistrict: (value: string) => `ต.${value}`,
		district: (value: string) => `อ.${value}`,
		province: (value: string) => `จ.${value}`,
		notes: 'หมายเหตุครัวเรือน',
		householdStatus: {
			pre_registered: 'ลงทะเบียนล่วงหน้า',
			arriving: 'รายงานตัวแล้ว · รอจัดโซน',
			checked_in: 'เช็คอินแล้ว',
			checked_out: 'ออกจากศูนย์แล้ว',
			cancelled: 'ยกเลิก',
			merged: 'รวมแล้ว'
		} as Record<string, string>
	},
	emergencyCard: {
		title: 'ข้อมูลติดต่อฉุกเฉิน',
		editAria: 'แก้ไขข้อมูลติดต่อฉุกเฉิน',
		contactName: 'ชื่อ',
		contactPhone: 'เบอร์โทร',
		relation: 'ความสัมพันธ์',
		noContactName: 'ไม่ระบุบุคคล',
		noPhone: 'ไม่ระบุ'
	},
	zoneCard: {
		title: 'พิกัดโซนและศูนย์พักพิง',
		editAria: 'แก้ไขโซนพักอาศัย',
		shelter: 'ศูนย์พักพิง',
		livingZone: 'โซน',
		zone: (zone: string) => `โซน ${zone}`,
		since: 'เข้าพักเมื่อ'
	},
	header: {
		editPhotoAria: 'แก้ไขรูปโปรไฟล์',
		roleHead: 'หัวหน้าครัวเรือน',
		roleMember: 'สมาชิกครัวเรือน',
		gender: 'เพศ',
		age: 'อายุ',
		phone: 'โทร',
		zone: 'โซน',
		household: 'ครัวเรือน',
		ageYears: (years: number) => `${years} ปี`,
		noPhone: 'ไม่มีเบอร์',
		unspecified: 'ไม่ระบุ',
		qr: 'QR ผู้พักพิง',
		actions: 'การดำเนินการ',
		viewFull: 'ดูข้อมูลเต็ม'
	},
	editShell: {
		close: 'ปิด',
		desc: {
			zone: 'ย้ายภายในศูนย์ปัจจุบัน',
			status: 'เลือกสถานะการพักพิงใหม่',
			assets: 'สัตว์เลี้ยง สัมภาระ และยานพาหนะ',
			address: 'ที่อยู่ของครัวเรือน',
			health: 'โรคประจำตัว ยา การแพ้ และความต้องการพิเศษ',
			household: 'สมาชิกและหัวหน้าครัวเรือน',
			emergency: 'คนที่ติดต่อได้เมื่อมีเหตุจำเป็น'
		}
	},
	photoModal: {
		title: 'รูปโปรไฟล์',
		description: (name: string) => `เปลี่ยนหรือลบรูปโปรไฟล์ของ ${name}`,
		upload: 'อัปโหลดจากเครื่อง',
		remove: 'ลบรูป',
		hint: 'ใช้รูปหน้าตรง เห็นใบหน้าชัด ใช้ยืนยันตัวตนตอนรับของและเช็กอิน',
		badType: 'ไฟล์นี้ไม่ใช่รูปที่รองรับ — ใช้ JPG, PNG, WebP หรือ HEIC',
		tooLarge: 'ไฟล์รูปใหญ่เกิน 10 MB — เลือกรูปที่เล็กกว่านี้',
		saving: 'กำลังบันทึกรูป…',
		removeConfirm: 'ลบรูปโปรไฟล์นี้หรือไม่?',
		removeConfirmYes: 'ยืนยันลบรูป',
		removeCancel: 'ไม่ลบ',
		cropFrame: 'จัดตำแหน่งรูป ลากหรือใช้ปุ่มลูกศรเพื่อเลื่อน',
		cropHint: 'ลากรูปให้ใบหน้าอยู่กลางกรอบ แล้วเลื่อนแถบเพื่อซูม',
		cropZoom: 'ซูมรูป',
		cropSave: 'ใช้รูปนี้',
		cropBack: 'ย้อนกลับ',
		unreadable: 'เปิดไฟล์รูปนี้ไม่ได้ — ลองใช้ไฟล์ JPG หรือ PNG'
	},
	actionsSheet: {
		title: 'การดำเนินการ',
		description: (name: string) => `เมนูการดำเนินการสำหรับโปรไฟล์ผู้พักพิง ${name}`,
		zone: (zone: string) => `โซน ${zone}`,
		healthWatch: 'เฝ้าระวังสุขภาพ',
		close: 'ปิด',
		operations: 'ปฏิบัติการ',
		changeZone: 'ย้ายโซน',
		changeStatus: 'เปลี่ยนสถานะ',
		viewFull: 'ดูข้อมูลเต็ม'
	},
	headerCard: {
		illness: 'มีอาการป่วย/เฝ้าระวัง',
		vulnerable: 'กลุ่มเปราะบาง',
		personalInfo: 'ข้อมูลส่วนบุคคล',
		changeZone: 'ย้ายโซน (Change Zone)',
		printQr: 'พิมพ์ QR',
		viewFullEdit: 'ดูข้อมูลเต็ม / แก้ไข',
		noPhoto: 'ไม่มีรูปภาพ'
	},
	privacyCard: {
		title: 'ความยินยอมเรื่องข้อมูล (PDPA)',
		closedShowBlocked: 'ศูนย์ปิดแล้ว จึงเปิดแสดงในระบบค้นหาญาติไม่ได้',
		shelterLoadFailed:
			'โหลดข้อมูลศูนย์ไม่สำเร็จ จึงยังเปิดแสดงในระบบค้นหาญาติไม่ได้ กรุณารีเฟรชหน้านี้',
		closedHideWarning: 'ศูนย์ปิดแล้ว ถ้าซ่อนแล้วจะเปิดแสดงกลับไม่ได้จนกว่าจะเปิดศูนย์อีกครั้ง',
		noCurrentUser: 'ไม่พบผู้ใช้งานปัจจุบัน',
		shownToast: 'เปิดการแสดงในระบบค้นหาญาติแล้ว',
		hiddenToast: 'ซ่อนจากระบบค้นหาญาติแล้ว',
		saveFailed: 'บันทึกไม่สำเร็จ',
		showTitle: 'แสดงในระบบค้นหาญาติ?',
		hideTitle: 'ซ่อนจากระบบค้นหาญาติ?',
		confirmDescription: 'ยืนยันว่าเจ้าตัวเป็นผู้ขอเปลี่ยนการตั้งค่านี้ด้วยตนเอง',
		consentChange: (mode: string) =>
			`เมื่อยืนยัน การลงทะเบียนของผู้นี้จะเปลี่ยนเป็น「${mode}」 โดยยังไม่เก็บข้อมูลสุขภาพ`,
		cancel: 'ยกเลิก',
		saving: 'กำลังบันทึก…',
		acknowledgeAndConfirm: 'เจ้าตัวรับทราบและยืนยัน',
		confirm: 'ยืนยัน'
	},
	tabs: {
		navAria: 'หมวดข้อมูลผู้พักพิง',
		menuAria: 'เมนูข้อมูลผู้พักพิง',
		backToMenu: 'กลับไปเมนู',
		emptyPanel: 'ยังไม่มีข้อมูล',
		metaLastEdited: (when: string) => `แก้ไขล่าสุด ${when}`,
		metaMembers: (count: number) => `สมาชิก ${count} คน`,
		menuAllergyBadge: (count: number) => `แพ้ ${count}`,
		menuFamilySub: (count: number) => `สมาชิก ${count} คน · ผู้ติดต่อฉุกเฉิน`,
		metaCurrentShelterOnly: 'ศูนย์ปัจจุบันเท่านั้น',
		general: {
			label: 'ข้อมูลทั่วไป',
			short: 'ทั่วไป',
			menuSub: 'ส่วนบุคคล · โซน · การส่งต่อ',
			title: 'ข้อมูลทั่วไป',
			desc: 'ข้อมูลส่วนบุคคล โซนที่พัก การส่งต่อ สิ่งที่นำมาด้วย และบันทึกการเปลี่ยนแปลง'
		},
		health: {
			label: 'ข้อมูลสุขภาพ',
			short: 'สุขภาพ',
			menuSub: 'โรคประจำตัว · ยา · การแพ้',
			title: 'ข้อมูลสุขภาพ',
			desc: 'โรคประจำตัว ยา การแพ้ และความต้องการพิเศษ'
		},
		family: {
			label: 'ข้อมูลครัวเรือน',
			short: 'ครัวเรือน',
			menuSub: 'สมาชิกครัวเรือน · ผู้ติดต่อฉุกเฉิน',
			title: 'ข้อมูลครัวเรือน',
			desc: 'สมาชิกครัวเรือน หัวหน้าครัวเรือน ผู้ติดต่อฉุกเฉิน และใครระบุคนนี้เป็นผู้ติดต่อ'
		},
		food: {
			label: 'การรับอาหาร',
			short: 'การรับอาหาร',
			menuSub: 'ประวัติการรับอาหาร',
			title: 'การรับอาหาร',
			desc: 'ประวัติการรับอาหารทั้งหมดของคนนี้ รวมครั้งที่มีคนรับแทน'
		},
		incidents: {
			label: 'บันทึกเหตุการณ์',
			short: 'เหตุการณ์',
			menuSub: 'เหตุที่เกี่ยวข้องกับคนนี้',
			title: 'บันทึกเหตุการณ์',
			desc: 'เหตุที่แจ้งผ่านระบบแจ้งเหตุซึ่งคนนี้เป็นผู้แจ้ง ผู้เสียหาย หรือคู่กรณี'
		},
		consent: {
			label: 'ความยินยอม',
			short: 'ความยินยอม',
			menuSub: 'ความยินยอมและความเป็นส่วนตัว',
			title: 'ความยินยอมและความเป็นส่วนตัว',
			desc: 'ความยินยอมในการใช้ข้อมูล และการแสดงในระบบค้นหาญาติ'
		}
	},
	view: {
		loading: 'กำลังโหลดข้อมูลผู้พักพิง...',
		notFound: 'ไม่พบข้อมูลผู้พักพิงในระบบ',
		backHome: 'กลับหน้าหลัก',
		unspecified: 'ไม่ระบุ',
		defaultShelterName: 'ศูนย์พักพิงชั่วคราว',
		status: {
			active: { label: 'เข้าพักแล้ว (Active)', shortLabel: 'เข้าพักแล้ว' },
			room_confirmed: {
				label: 'ยืนยันถึงโซนแล้ว (Zone Arrival Confirmed)',
				shortLabel: 'ยืนยันถึงโซนแล้ว'
			},
			pre_registered: {
				label: 'ลงทะเบียนล่วงหน้า (Pre-registered)',
				shortLabel: 'ลงทะเบียนล่วงหน้า'
			},
			kiosk_registered: {
				label: 'ลงทะเบียนที่ตู้ (รอยืนยัน)',
				shortLabel: 'ที่ตู้ (รอยืนยัน)'
			},
			arriving: {
				label: 'รายงานตัวแล้ว · รอจัดโซน (Arriving)',
				shortLabel: 'รอจัดโซน'
			},
			temporary_leave: { label: 'ออกชั่วคราว (Temporary Leave)', shortLabel: 'ออกชั่วคราว' },
			transferred: { label: 'ย้ายศูนย์ (Transferred)', shortLabel: 'ย้ายศูนย์' },
			checked_out: { label: 'ออกจากศูนย์แล้ว', shortLabel: 'ออกจากศูนย์แล้ว' },
			deceased: { label: 'เสียชีวิต (Deceased)', shortLabel: 'เสียชีวิต' },
			cancelled: { label: 'ยกเลิกการลงทะเบียนล่วงหน้า', shortLabel: 'ยกเลิก' }
		} as Record<string, { label: string; shortLabel: string }>,
		movement: {
			check_in: 'เช็คอิน (Check-in)',
			check_out: 'ย้ายออก/กลับภูมิลำเนา (Checked-out)',
			confirm_room: 'ยืนยันถึงโซน (Zone Arrival Confirmation)',
			transfer_in: 'ย้ายเข้า (Transfer in)',
			transfer_out: 'ย้ายออก (Transfer out)',
			leave_temporary: 'ออกชั่วคราว (Temporary leave)',
			return_from_leave: 'กลับจากออกชั่วคราว (Return from leave)',
			mark_deceased: 'เสียชีวิต (Deceased)',
			zone_change: 'ย้ายโซน (Zone change)',
			revert_status: 'ปรับสถานะด้วยตนเอง (Status overridden)'
		} as Record<string, string>,
		auditLog: 'ประวัติการเข้า-ออกศูนย์ (Movement History)',
		updated: 'แก้ไขข้อมูลล่าสุด (Updated)',
		registered: 'ลงทะเบียนข้อมูล (Registered)',
		registeredBy: (by: string) => `โดย ${by}`,
		movementZone: (zone: string) => `โซน ${zone}`,
		loadMore: (remaining: number) => `โหลดเพิ่มเติม (${remaining} รายการ)`,
		noCurrentUser: 'ไม่พบผู้ใช้งานปัจจุบัน กรุณารอการยืนยันตัวตนแล้วลองใหม่',
		conflictReload: 'ข้อมูลนี้ถูกแก้ไขโดยผู้อื่น — โหลดหน้าใหม่แล้วลองอีกครั้ง',
		zoneMoved: (zone: string) => `ย้ายโซนเป็น ${zone} เรียบร้อย`,
		zoneMoveFailed: (detail: string) => `ไม่สามารถย้ายโซนได้: ${detail}`,
		checkInNeedsZone: 'การเช็คอินต้องระบุโซน',
		leaveNeedsReason: 'การออกชั่วคราวต้องระบุเหตุผล',
		revertNeedsReason: 'การเปลี่ยนสถานะด้วยตนเองต้องระบุเหตุผล',
		revertNeedsZone: 'การเปลี่ยนสถานะเป็นเข้าพักต้องระบุโซนก่อน',
		revertNotAllowed: 'เฉพาะผู้จัดการศูนย์หรือผู้ดูแลระบบเท่านั้นที่เปลี่ยนสถานะด้วยตนเองได้',
		statusUpdated: 'อัปเดตสถานะการพักพิงเรียบร้อย',
		statusUpdateFailed: (detail: string) => `ไม่สามารถอัปเดตสถานะได้: ${detail}`,
		noHouseholdForAddress: 'ไม่พบข้อมูลครอบครัวสำหรับบันทึกที่อยู่',
		addressSaved: 'แก้ไขที่อยู่ครอบครัวสำเร็จ',
		addressSaveFailed: (detail: string) => `ไม่สามารถบันทึกที่อยู่ได้: ${detail}`,
		noHouseholdForAssets: 'ไม่พบข้อมูลครอบครัวสำหรับบันทึกทรัพย์สิน',
		assetsSaved: 'แก้ไขข้อมูลทรัพย์สินและสัตว์เลี้ยงสำเร็จ',
		assetsSaveFailed: (detail: string) => `ไม่สามารถบันทึกข้อมูลได้: ${detail}`,
		personalSaved: 'บันทึกข้อมูลส่วนบุคคลเรียบร้อย',
		personalSaveFailed: (detail: string) => `ไม่สามารถบันทึกข้อมูลส่วนบุคคลได้: ${detail}`,
		emergencySaved: 'บันทึกข้อมูลติดต่อฉุกเฉินเรียบร้อย',
		emergencySaveFailed: (detail: string) => `ไม่สามารถบันทึกข้อมูลติดต่อฉุกเฉินได้: ${detail}`,
		healthSaved: 'บันทึกข้อมูลสุขภาพเรียบร้อย',
		healthPartiallySaved: (detail: string) =>
			`บันทึกข้อมูลสุขภาพได้บางส่วน กรุณารีเฟรชและตรวจสอบอีกครั้ง: ${detail}`,
		healthRolledBack: (detail: string) =>
			`ไม่สามารถบันทึกข้อมูลสุขภาพได้ ระบบคืนค่าการเปลี่ยนแปลงแล้ว: ${detail}`,
		photoSaved: 'บันทึกรูปโปรไฟล์เรียบร้อย',
		photoRemoved: 'ลบรูปโปรไฟล์แล้ว',
		photoSaveFailed: (detail: string) => `ไม่สามารถบันทึกรูปโปรไฟล์ได้: ${detail}`,
		householdSaved: 'บันทึกสังกัดครอบครัวเรียบร้อย',
		householdSaveFailed: (detail: string) => `ไม่สามารถบันทึกสังกัดครอบครัวได้: ${detail}`
	},
	page: {
		documentTitle: 'ข้อมูลผู้พักพิง · SmartShelter',
		back: 'ย้อนกลับ',
		heading: 'ข้อมูลผู้พักพิง'
	}
};

const en: typeof th = {
	personalCard: {
		title: 'Personal information',
		editAria: 'Edit personal information',
		fullName: 'Full name',
		nickname: 'Nickname',
		idDocument: 'ID document',
		documentNumber: 'ID card number',
		nationalIdNumber: 'National ID number',
		gender: 'Gender',
		age: 'Age',
		birthDate: 'Date of birth',
		nationality: 'Nationality',
		religion: 'Religion',
		phone: 'Phone',
		cardAddress: 'Address on ID card',
		unspecified: 'Not specified',
		noPhone: 'No contact number',
		ageYears: (years: number) => `${years} yrs`,
		beYear: (year: number) => `C.E. ${year - 543}`,
		documents: {
			national_id: 'National ID card',
			passport: 'Passport',
			pink_card: 'Pink card',
			other: 'Other document',
			anonymous: 'No ID card'
		},
		religions: {
			buddhist: 'Buddhist',
			muslim: 'Muslim',
			christian: 'Christian',
			other: 'Other'
		}
	},
	assetsCard: {
		title: 'Belongings brought',
		editAria: 'Edit belongings, vehicles and pets',
		noHousehold: 'No household data to show belongings for yet',
		noItems: 'None',
		vehicles: 'Vehicles',
		licensePlate: (plate: string) => `Plate: ${plate}`,
		pets: 'Pets',
		hasCage: 'Has a cage',
		valuables: 'Luggage / valuables',
		vehicleTypes: {
			car: 'Car',
			motorcycle: 'Motorcycle',
			other: 'Other'
		}
	},
	healthCard: {
		title: 'Health information',
		vulnerableTitle: 'Vulnerability and special needs',
		editAria: 'Edit health information',
		careTrack: 'Care track',
		fastTrack: 'Fast track (urgent / close follow-up)',
		normalTrack: 'Routine care (Normal)',
		infectionRisk: 'Infection risk',
		shouldIsolate: 'Should be isolated (surveillance symptoms present)',
		noInfectionRisk: 'No infection risk',
		generalSymptoms: 'General symptoms and observations',
		noSymptomsNoted: 'No symptoms recorded',
		ewar: 'Epidemiological surveillance symptoms (EWAR)',
		noEwar: 'No surveillance symptoms',
		conditions: 'Chronic conditions',
		noConditions: 'None',
		bloodGroup: 'Blood group',
		medications: 'Regular medications',
		allergies: 'Food and drug allergies',
		unspecified: 'Not specified',
		careNotes: 'Ongoing care notes',
		vulnerableGroups: 'Vulnerable groups',
		noVulnerableGroups: 'General (no vulnerable group)',
		specialNeeds: 'Special needs',
		noSpecialNeeds: 'No special needs'
	},
	householdCard: {
		title: 'Household / family',
		editAffiliationAria: 'Edit household affiliation',
		noHouseholdTitle: 'Not in a household yet',
		noHouseholdBody: 'This evacuee is not linked to a household record in the system yet',
		linkHousehold: 'Choose / link a household',
		householdName: 'Household name',
		roleHead: 'Role: head',
		roleMember: 'Role: member',
		housingType: 'Housing type',
		landmark: 'Nearby landmark',
		zoneCommunity: 'Zone / community',
		zone: (zone: string) => `Zone ${zone}`,
		community: (community: string) => `Community ${community}`,
		address: 'Household address',
		editAddress: 'Edit address',
		noAddress: 'No stored address',
		subdistrict: (value: string) => `${value} Subdistrict`,
		district: (value: string) => `${value} District`,
		province: (value: string) => `${value} Province`,
		notes: 'Household notes',
		householdStatus: {
			pre_registered: 'Pre-registered',
			arriving: 'On the way',
			checked_in: 'Checked in',
			checked_out: 'Checked out',
			cancelled: 'Cancelled',
			merged: 'Merged'
		}
	},
	emergencyCard: {
		title: 'Emergency contact',
		editAria: 'Edit emergency contact',
		contactName: 'Name',
		contactPhone: 'Phone',
		relation: 'Relationship',
		noContactName: 'No contact person specified',
		noPhone: 'Not specified'
	},
	zoneCard: {
		title: 'Zone and shelter location',
		editAria: 'Edit living zone',
		shelter: 'Shelter',
		livingZone: 'Zone',
		zone: (zone: string) => `Zone ${zone}`,
		since: 'Staying since'
	},
	header: {
		editPhotoAria: 'Edit profile photo',
		roleHead: 'Head of household',
		roleMember: 'Household member',
		gender: 'Gender',
		age: 'Age',
		phone: 'Phone',
		zone: 'Zone',
		household: 'Household',
		ageYears: (years: number) => `${years} yrs`,
		noPhone: 'No number',
		unspecified: 'Not specified',
		qr: 'Evacuee QR',
		actions: 'Actions',
		viewFull: 'View full record'
	},
	editShell: {
		close: 'Close',
		desc: {
			zone: 'Move within the current shelter',
			status: 'Choose the new stay status',
			assets: 'Pets, belongings and vehicles',
			address: 'Address of the household',
			health: 'Chronic conditions, medications, allergies and special needs',
			household: 'Members and head of household',
			emergency: 'People who can be reached in an emergency'
		}
	},
	photoModal: {
		title: 'Profile photo',
		description: (name: string) => `Change or remove the profile photo of ${name}`,
		upload: 'Upload from device',
		remove: 'Remove photo',
		hint: 'Use a straight-on photo with the face clearly visible. It is used to verify identity when collecting items and checking in.',
		badType: 'This file is not a supported image — use JPG, PNG, WebP or HEIC',
		tooLarge: 'The image is larger than 10 MB — pick a smaller one',
		saving: 'Saving photo…',
		removeConfirm: 'Remove this profile photo?',
		removeConfirmYes: 'Yes, remove it',
		removeCancel: 'Keep it',
		cropFrame: 'Position the photo: drag it or use the arrow keys',
		cropHint: 'Drag the photo to centre the face, then use the slider to zoom',
		cropZoom: 'Zoom photo',
		cropSave: 'Use this photo',
		cropBack: 'Back',
		unreadable: 'This image could not be opened — try a JPG or PNG file'
	},
	actionsSheet: {
		title: 'Actions',
		description: (name: string) => `Actions menu for evacuee profile ${name}`,
		zone: (zone: string) => `Zone ${zone}`,
		healthWatch: 'Health watch',
		close: 'Close',
		operations: 'Operations',
		changeZone: 'Change zone',
		changeStatus: 'Change status',
		viewFull: 'View full record'
	},
	headerCard: {
		illness: 'Illness / health watch',
		vulnerable: 'Vulnerable group',
		personalInfo: 'Personal information',
		changeZone: 'Change zone',
		printQr: 'Print QR',
		viewFullEdit: 'View full record / edit',
		noPhoto: 'No photo'
	},
	privacyCard: {
		title: 'Data consent (PDPA)',
		closedShowBlocked: 'This shelter is closed, so showing in relative search is unavailable',
		shelterLoadFailed:
			'Could not load the shelter, so showing in relative search is unavailable. Please refresh this page',
		closedHideWarning:
			'This shelter is closed. Once hidden, this person cannot be shown again until the shelter reopens',
		noCurrentUser: 'Current user not found',
		shownToast: 'Now shown in relative search',
		hiddenToast: 'Now hidden from relative search',
		saveFailed: 'Could not save',
		showTitle: 'Show in relative search?',
		hideTitle: 'Hide from relative search?',
		confirmDescription: 'Confirm that the person asked to change this setting themselves',
		consentChange: (mode: string) =>
			`On confirmation, this person's registration will change to "${mode}" without collecting health data`,
		cancel: 'Cancel',
		saving: 'Saving…',
		acknowledgeAndConfirm: 'The person acknowledges and confirms',
		confirm: 'Confirm'
	},
	tabs: {
		navAria: 'Evacuee information sections',
		menuAria: 'Evacuee information menu',
		backToMenu: 'Back to menu',
		emptyPanel: 'No data yet',
		metaLastEdited: (when: string) => `Last edited ${when}`,
		metaMembers: (count: number) => `${count} members`,
		menuAllergyBadge: (count: number) => `Allergies ${count}`,
		menuFamilySub: (count: number) =>
			`${count} ${count === 1 ? 'member' : 'members'} · Emergency contact`,
		metaCurrentShelterOnly: 'Current shelter only',
		general: {
			label: 'General',
			short: 'General',
			menuSub: 'Personal · zone · referrals',
			title: 'General information',
			desc: 'Personal details, living zone, referrals, belongings and change history'
		},
		health: {
			label: 'Health',
			short: 'Health',
			menuSub: 'Conditions · medication · allergies',
			title: 'Health information',
			desc: 'Chronic conditions, medications, allergies and special needs'
		},
		family: {
			label: 'Family and contacts',
			short: 'Family',
			menuSub: 'Household members · emergency contact',
			title: 'Family and contacts',
			desc: 'Household members, head of household, emergency contact and who lists this person as a contact'
		},
		food: {
			label: 'Meals',
			short: 'Meals',
			menuSub: 'Meal history',
			title: 'Meals',
			desc: "This person's full meal history, including meals collected on their behalf"
		},
		incidents: {
			label: 'Incident log',
			short: 'Incidents',
			menuSub: 'Incidents involving this person',
			title: 'Incident log',
			desc: 'Incidents reported through the incident system where this person is the reporter, victim or other party'
		},
		consent: {
			label: 'Consent',
			short: 'Consent',
			menuSub: 'Consent and privacy',
			title: 'Consent and privacy',
			desc: 'Data-use consent and visibility in relative search'
		}
	},
	view: {
		loading: 'Loading evacuee information...',
		notFound: 'Evacuee not found in the system',
		backHome: 'Back to home',
		unspecified: 'Not specified',
		defaultShelterName: 'Temporary shelter',
		status: {
			active: { label: 'Checked in / staying at the shelter', shortLabel: 'Checked in' },
			room_confirmed: { label: 'Zone arrival confirmed', shortLabel: 'Zone confirmed' },
			pre_registered: { label: 'Pre-registered', shortLabel: 'Pre-registered' },
			kiosk_registered: {
				label: 'Registered at kiosk (awaiting confirmation)',
				shortLabel: 'Kiosk (awaiting confirmation)'
			},
			arriving: {
				label: 'Awaiting admission (arriving / waiting)',
				shortLabel: 'Awaiting admission'
			},
			temporary_leave: { label: 'Temporary leave', shortLabel: 'Temporary leave' },
			transferred: {
				label: 'Referred / transferred to another shelter',
				shortLabel: 'Transferred'
			},
			checked_out: { label: 'Checked out', shortLabel: 'Checked out' },
			deceased: { label: 'Deceased', shortLabel: 'Deceased' },
			cancelled: { label: 'Pre-registration cancelled', shortLabel: 'Cancelled' }
		},
		movement: {
			check_in: 'Check-in',
			check_out: 'Moved out / returned home',
			confirm_room: 'Zone arrival confirmed',
			transfer_in: 'Transfer in',
			transfer_out: 'Transfer out',
			leave_temporary: 'Temporary leave',
			return_from_leave: 'Returned from leave',
			mark_deceased: 'Deceased',
			zone_change: 'Zone change',
			revert_status: 'Status overridden'
		},
		auditLog: 'Audit log',
		updated: 'Last updated',
		registered: 'Registered',
		registeredBy: (by: string) => `by ${by}`,
		movementZone: (zone: string) => `Zone ${zone}`,
		loadMore: (remaining: number) => `Load more (${remaining} items)`,
		noCurrentUser: 'Current user not found. Wait for sign-in to finish and try again',
		conflictReload: 'This record was changed by someone else — reload the page and try again',
		zoneMoved: (zone: string) => `Moved to zone ${zone}`,
		zoneMoveFailed: (detail: string) => `Could not change zone: ${detail}`,
		checkInNeedsZone: 'A zone is required to check in',
		leaveNeedsReason: 'A reason is required for temporary leave',
		revertNeedsReason: 'A reason is required to override the status',
		revertNeedsZone: 'A zone is required before setting an in-shelter status',
		revertNotAllowed: 'Only a shelter manager or system admin can override a status',
		statusUpdated: 'Stay status updated',
		statusUpdateFailed: (detail: string) => `Could not update status: ${detail}`,
		noHouseholdForAddress: 'No household found to save the address to',
		addressSaved: 'Household address updated',
		addressSaveFailed: (detail: string) => `Could not save the address: ${detail}`,
		noHouseholdForAssets: 'No household found to save belongings to',
		assetsSaved: 'Belongings and pets updated',
		assetsSaveFailed: (detail: string) => `Could not save: ${detail}`,
		personalSaved: 'Personal information saved',
		personalSaveFailed: (detail: string) => `Could not save personal information: ${detail}`,
		emergencySaved: 'Emergency contact saved',
		emergencySaveFailed: (detail: string) => `Could not save the emergency contact: ${detail}`,
		healthSaved: 'Health information saved',
		healthPartiallySaved: (detail: string) =>
			`Health information was only partly saved. Refresh and check again: ${detail}`,
		healthRolledBack: (detail: string) =>
			`Could not save health information. The changes were rolled back: ${detail}`,
		photoSaved: 'Profile photo saved',
		photoRemoved: 'Profile photo removed',
		photoSaveFailed: (detail: string) => `Could not save the profile photo: ${detail}`,
		householdSaved: 'Household affiliation saved',
		householdSaveFailed: (detail: string) => `Could not save the household affiliation: ${detail}`
	},
	page: {
		documentTitle: 'Evacuee information · SmartShelter',
		back: 'Back',
		heading: 'Evacuee information'
	}
};

export const EVACUEE_PROFILE_I18N = { th, en };
