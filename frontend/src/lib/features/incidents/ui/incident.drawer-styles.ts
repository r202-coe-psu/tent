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
/** Read-only value (design `isRead`): grey fill, slate text. */
export const DRAWER_READONLY = 'bg-[#F1F5F9] text-[#475569]';
export const DRAWER_TEXTAREA =
	'min-h-24 rounded-[10px] border-[#CBD5E1] bg-white px-3 py-3 text-base leading-normal text-[#0F172A] shadow-none sm:min-h-[88px] sm:py-2.5 sm:text-[15px] md:text-[15px]';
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
