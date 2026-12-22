export const PUBLIC_BOOKING_I18N = {
	th: {
		modalTitleTicket: 'ใบลงทะเบียนล่วงหน้า',
		modalTitleBook: 'ลงทะเบียนล่วงหน้าเข้าศูนย์พักพิง',
		modalDescTicket: 'กรุณาบันทึกหรือดาวน์โหลดใบลงทะเบียนนี้ไว้',
		modalDescBook:
			'ส่งข้อมูลไว้ก่อนเดินทาง ลดเวลารอที่หน้าศูนย์ และช่วยให้ศูนย์เตรียมอาหารและเครื่องนอนได้ตรงจำนวน',
		loadError: 'โหลดรายชื่อศูนย์พักพิงไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
		loadingShelters: 'กำลังโหลดรายชื่อศูนย์พักพิง…'
	},
	en: {
		modalTitleTicket: 'Pre-registration Ticket',
		modalTitleBook: 'Shelter Pre-registration',
		modalDescTicket: 'Please save or download this ticket',
		modalDescBook:
			'Send your details before traveling to reduce wait times and help the shelter prepare enough food and bedding',
		loadError: 'Failed to load shelters. Please try again.',
		loadingShelters: 'Loading shelters...'
	}
} as const;
