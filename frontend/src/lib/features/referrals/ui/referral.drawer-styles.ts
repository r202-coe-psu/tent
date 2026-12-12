/**
 * Tailwind classes that port the inline styles of the evacuee-profile drawers (IncidentDrawer /
 * MobileIncident design). Mobile first: 48px / 16px controls, `sm:` = 44px / 15px in the sheet.
 */
export const DRAWER_LABEL = 'mb-1.5 block text-sm leading-normal font-semibold text-[#0F172A]';
export const DRAWER_REQ = 'text-[#DC2626]';
export const DRAWER_FIELD = 'space-y-0';
export const DRAWER_WIDE = 'sm:col-span-2';
export const DRAWER_HINT = 'mt-1.5 text-[13px] text-[#64748B]';

export const DRAWER_INPUT =
	'h-auto min-h-12 rounded-[10px] border-[#CBD5E1] bg-white px-3 py-3 text-base text-[#0F172A] shadow-none sm:min-h-11 sm:py-2.5 sm:text-[15px] md:text-[15px]';
// MobileReferral keeps the textarea at 88px (the incident drawer uses 96px on mobile).
export const DRAWER_TEXTAREA =
	'min-h-[88px] rounded-[10px] border-[#CBD5E1] bg-white px-3 py-3 text-base leading-normal text-[#0F172A] shadow-none sm:py-2.5 sm:text-[15px] md:text-[15px]';
export const DRAWER_SELECT =
	'h-auto min-h-12 rounded-[10px] border-[#CBD5E1] bg-white px-3 py-3 text-base text-[#0F172A] shadow-none data-[size=default]:h-auto sm:min-h-11 sm:py-2.5 sm:text-[15px]';
export const DRAWER_PICKER =
	'!h-12 rounded-[10px] border-[#CBD5E1] text-base text-[#0F172A] shadow-none sm:!h-11 sm:text-[15px]';

/** Group of fields: a white card on mobile, a bare 2-column grid in the sheet. */
export const DRAWER_GROUP = 'flex flex-col gap-2 sm:gap-3';
export const DRAWER_GROUP_TITLE =
	'm-0 text-[13px] font-bold tracking-[0.04em] text-[#64748B] max-sm:mx-1';
export const DRAWER_GROUP_BODY =
	'flex flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:grid sm:grid-cols-2 sm:gap-[14px] sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0';

export const DRAWER_BTN =
	'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] px-4 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7]';
export const DRAWER_BTN_SECONDARY = `${DRAWER_BTN} border border-[#CBD5E1] bg-white text-[#0F172A]`;

export const DRAWER_COMBO =
	'h-auto min-h-12 rounded-[10px] border-[#CBD5E1] bg-white py-3 text-base text-[#0F172A] md:h-auto md:text-[15px] sm:min-h-11 sm:py-2.5 sm:text-[15px]';

/** Referral fields: one column on mobile, two in the sheet. */
export const DRAWER_FIELDS = 'grid grid-cols-1 gap-[14px] sm:grid-cols-2';

export const DRAWER_BTN_PRIMARY = `${DRAWER_BTN} border border-[#0A2647] bg-[#0A2647] text-white`;

/** Evacuee-profile referral list (Tabs5 design): labels and inline chip colours. */
export const PROFILE_KIND_LABEL = {
	capacity: 'ส่งต่อเข้าพักศูนย์อื่น',
	resource: 'ส่งต่อทรัพยากร',
	'medical-emergency': 'ส่งต่อทางการแพทย์'
} as const;

export const PROFILE_STATUS = {
	draft: { label: 'ฉบับร่าง', style: 'border:1px solid #FDE68A;background:#FFFBEB;color:#78350F' },
	sent: {
		label: 'ส่งแล้ว รอตอบรับ',
		style: 'border:1px solid #BAE6FD;background:#F0F9FF;color:#0369A1'
	},
	accepted: {
		label: 'ตอบรับแล้ว',
		style: 'border:1px solid #A7F3D0;background:#ECFDF5;color:#064E3B'
	},
	rejected: {
		label: 'ปฏิเสธรับ',
		style: 'border:1px solid #FECDD3;background:#FFF1F2;color:#881337'
	},
	closed: { label: 'ปิดแล้ว', style: 'border:1px solid #E2E8F0;background:#F1F5F9;color:#475569' }
} as const;

export const PROFILE_URGENT_CHIP_STYLE =
	'border:1px solid #FECACA;background:#FEF2F2;color:#7F1D1D';

/** Type picker colours: [text, background, border] of the selected card. */
export const REFERRAL_TYPE_OPTIONS = [
	{
		type: 'capacity',
		label: 'ย้ายศูนย์พักพิง',
		sub: 'ส่งต่อเข้าพักศูนย์อื่น',
		color: '#0369A1',
		bg: '#F0F9FF'
	},
	{
		type: 'resource',
		label: 'ขอสนับสนุนทรัพยากร',
		sub: 'ส่งต่อไปหน่วยงาน',
		color: '#B45309',
		bg: '#FFFBEB'
	},
	{
		type: 'medical-emergency',
		label: 'ส่งต่อทางการแพทย์',
		sub: 'ฉุกเฉิน / โรงพยาบาล',
		color: '#B91C1C',
		bg: '#FEF2F2'
	}
] as const;

const COMPACT_DATE_TIME = new Intl.DateTimeFormat('th-TH', {
	timeZone: 'Asia/Bangkok',
	day: 'numeric',
	month: 'short',
	year: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

/** Design format "10 ธ.ค. 69 · 16:40" (Buddhist 2-digit year, Bangkok time). */
export function formatCompactDateTime(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	const parts = COMPACT_DATE_TIME.formatToParts(d);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((p) => p.type === type)?.value ?? '';
	return `${part('day')} ${part('month')} ${part('year')} · ${part('hour')}:${part('minute')}`;
}
