import { REGISTERED_VIA_LABELS_TH } from '../../domain/people-value-labels';

const th = {
	unspecified: 'ไม่ระบุ',
	via: REGISTERED_VIA_LABELS_TH as Record<string, string>
};

const en: typeof th = {
	unspecified: 'Not specified',
	via: {
		kiosk: 'Kiosk',
		web: 'Online (Web)',
		staff: 'Staff desk',
		backoffice: 'Backoffice',
		import: 'File import',
		paper: 'Paper form',
		app: 'Application',
		api: 'EOC booking'
	}
};

export const SHARED_BADGES_I18N = { th, en };
