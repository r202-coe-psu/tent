export const PUBLIC_PRE_REGISTER_I18N = {
	th: {
		pageTitle: 'ลงทะเบียนล่วงหน้า | SmartShelter',
		backHome: 'กลับหน้าหลัก',
		tabTicket: 'ใบลงทะเบียน',
		tabNew: 'ลงทะเบียนใหม่',
		tabHistory: 'ใบลงทะเบียนของฉัน',
		heading: 'ลงทะเบียนล่วงหน้า',
		subheading: '',
		ticketsClaimedToast:
			'ใบลงทะเบียนได้รับการยืนยันเข้าศูนย์พักพิงแล้ว ระบบได้ลบข้อมูลออกจากอุปกรณ์',
		loadError: 'ไม่สามารถโหลดข้อมูลศูนย์พักพิงได้ กรุณาลองใหม่อีกครั้ง',
		verifiedToast: 'ยืนยันที่ศูนย์แล้ว ระบบได้ลบใบลงทะเบียนออกจากอุปกรณ์เรียบร้อย',
		registerAnother: 'ลงทะเบียนใหม่อีกครอบครัว',
		viewAllTickets: 'ดูใบลงทะเบียนทั้งหมดที่บันทึกไว้',
		loadingShelters: 'กำลังโหลดรายชื่อศูนย์พักพิง…'
	},
	en: {
		pageTitle: 'Pre-registration | SmartShelter',
		backHome: 'Back to home',
		tabTicket: 'Registration ticket',
		tabNew: 'New registration',
		tabHistory: 'My registrations',
		heading: 'Pre-registration',
		subheading:
			'Enter details for yourself and your family so the shelter can prepare space for you before you arrive.',
		ticketsClaimedToast:
			'Your registration was confirmed at the shelter, so it has been removed from this device.',
		loadError: 'Could not load shelters. Please try again.',
		verifiedToast: 'Confirmed at the shelter. The ticket has been removed from this device.',
		registerAnother: 'Register another family',
		viewAllTickets: 'View all saved registrations',
		loadingShelters: 'Loading shelters…'
	}
} as const;

export const PUBLIC_TICKET_HISTORY_I18N = {
	th: {
		ticketsClaimedToast:
			'ใบลงทะเบียนได้รับการยืนยันเข้าศูนย์พักพิงแล้ว ระบบได้ลบข้อมูลออกจากอุปกรณ์',
		confirmRemove: 'คุณต้องการลบใบลงทะเบียนนี้ออกจากเครื่องหรือไม่?',
		clearDevice: 'ล้างข้อมูลในเครื่องนี้',
		clearDeviceTitle: 'ลบใบลงทะเบียนทั้งหมดออกจากเครื่องนี้?',
		clearDeviceDesc:
			'ใบลงทะเบียนทุกใบในเครื่องนี้จะถูกลบและกู้คืนไม่ได้ ถ้ายังไม่ได้เข้าศูนย์ ให้จดหรือบันทึกรหัสไว้ก่อน',
		clearDeviceCancel: 'ยกเลิก',
		clearDeviceConfirm: 'ลบทั้งหมด',
		clearedDeviceToast: 'ลบใบลงทะเบียนทั้งหมดออกจากเครื่องนี้แล้ว',
		confirmVerified:
			'คุณได้นำใบลงทะเบียนนี้ไปรายงานตัวยืนยันเข้าพักที่ศูนย์แล้วใช่หรือไม่?\n\nระบบจะลบใบลงทะเบียนนี้ออกจากอุปกรณ์',
		verifiedToast: 'ยืนยันที่ศูนย์แล้ว ระบบได้ลบใบลงทะเบียนนี้ออกจากอุปกรณ์เรียบร้อย',
		statusVerified:
			'ใบลงทะเบียนนี้ได้รับการยืนยันเข้าศูนย์พักพิงแล้ว ระบบได้ลบข้อมูลออกจากอุปกรณ์เรียบร้อย',
		statusNotFound: 'ยังไม่พบใบลงทะเบียนนี้ในระบบ กรุณาแสดง QR ให้เจ้าหน้าที่ของศูนย์',
		statusPending: 'ใบลงทะเบียนนี้ยังอยู่ระหว่างรอการยืนยันเข้าพักที่ศูนย์',
		statusCheckFailed: 'ไม่สามารถตรวจสอบสถานะได้ในขณะนี้',
		backToList: 'กลับไปยังรายการใบลงทะเบียนทั้งหมด',
		title: 'ใบลงทะเบียนของฉัน',
		subtitle: 'แตะเพื่อเปิด QR แสดงเจ้าหน้าที่',
		newBooking: 'ลงทะเบียนใหม่',
		emptyTitle: 'ยังไม่มีใบลงทะเบียน',
		emptyDesc: 'เมื่อลงทะเบียนสำเร็จ QR จะถูกบันทึกที่นี่',
		startBooking: 'ลงทะเบียนเลย',
		unassignedBadge: 'ยังไม่ระบุศูนย์',
		unassignedShelter: 'ไม่ระบุศูนย์พักพิง',
		memberCount: (count: number) => `${count} คน`,
		checkStatusTitle: 'ตรวจสอบว่าใบลงทะเบียนได้รับการยืนยันที่ศูนย์แล้วหรือยัง',
		checkStatus: 'ตรวจสถานะ',
		markVerifiedTitle: 'ยืนยันว่านำใบลงทะเบียนไปใช้งานแล้ว และลบออกจากอุปกรณ์',
		markVerified: 'ยืนยันแล้ว',
		removeAria: 'ลบใบลงทะเบียน'
	},
	en: {
		ticketsClaimedToast:
			'Your registration was confirmed at the shelter, so it has been removed from this device.',
		confirmRemove: 'Remove this registration ticket from this device?',
		clearDevice: 'Clear this device',
		clearDeviceTitle: 'Remove every registration ticket from this device?',
		clearDeviceDesc:
			'Every ticket on this device will be removed and cannot be restored. If you have not checked in yet, note down the codes first.',
		clearDeviceCancel: 'Cancel',
		clearDeviceConfirm: 'Remove all',
		clearedDeviceToast: 'All registration tickets were removed from this device',
		confirmVerified:
			'Have you already used this ticket to check in at the shelter?\n\nThe ticket will be removed from this device.',
		verifiedToast: 'Confirmed at the shelter. The ticket has been removed from this device.',
		statusVerified:
			'This registration was confirmed at the shelter, so it has been removed from this device.',
		statusNotFound:
			'This registration was not found in the system yet. Please show the QR code to the shelter staff.',
		statusPending: 'This registration is still waiting to be confirmed at the shelter.',
		statusCheckFailed: 'Could not check the status right now.',
		backToList: 'Back to all registration tickets',
		title: 'My registration tickets',
		subtitle: 'Tap to open the QR for staff',
		newBooking: 'New registration',
		emptyTitle: 'No registration tickets yet',
		emptyDesc: 'After you register, the QR is saved here.',
		startBooking: 'Register now',
		unassignedBadge: 'No shelter yet',
		unassignedShelter: 'No shelter selected',
		memberCount: (count: number) => `${count} ${count === 1 ? 'person' : 'people'}`,
		checkStatusTitle: 'Check whether this ticket has been confirmed at the shelter',
		checkStatus: 'Check status',
		markVerifiedTitle: 'Mark this ticket as used and remove it from this device',
		markVerified: 'Confirmed',
		removeAria: 'Remove registration ticket'
	}
} as const;
