import { EXPIRING_SOON_DAYS } from '$lib/features/operations';
import type { StockCardKey, StockGroupKey } from '../domain/stock-status';

export const STOCK_GROUP_LABELS: Record<StockGroupKey, string> = { goods: 'ของใช้', food: 'อาหาร' };

export const STOCK_CARD_TEXT: Record<StockCardKey, { label: string; rule: string }> = {
	empty: { label: 'หมด', rule: 'ไม่มีของเหลือ' },
	low: { label: 'ใกล้หมด', rule: 'ถึงเกณฑ์สั่งเพิ่ม' },
	expired: { label: 'หมดอายุแล้ว', rule: 'ต้องคัดออก' },
	expiring: { label: 'ใกล้หมดอายุ', rule: `ภายใน ${EXPIRING_SOON_DAYS} วัน` },
	normal: { label: 'ปกติ', rule: 'พอใช้และไม่ใกล้หมดอายุ' }
};
