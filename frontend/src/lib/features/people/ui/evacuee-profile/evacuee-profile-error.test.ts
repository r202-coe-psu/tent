import { describe, expect, it } from 'vitest';
import { ConflictError, NetworkError } from '$lib/utils/errors';
import { profileErrorDetail } from './evacuee-profile-error';

const CONFLICT = 'ข้อมูลถูกแก้ไขโดยผู้อื่น — โหลดหน้าใหม่แล้วลองอีกครั้ง';

describe('profileErrorDetail', () => {
	it('tells staff to reload on a document conflict', () => {
		expect(profileErrorDetail(new ConflictError('evacuee:1'), CONFLICT)).toBe(CONFLICT);
	});

	it('treats a bare HTTP 409 the same way', () => {
		expect(
			profileErrorDetail(
				Object.assign(new Error('Document update conflict'), { status: 409 }),
				CONFLICT
			)
		).toBe(CONFLICT);
	});

	it('falls back to the shared error message for everything else', () => {
		expect(profileErrorDetail(new NetworkError(), CONFLICT)).toBe('No connection');
		expect(profileErrorDetail(new Error('boom'), CONFLICT)).toBe('boom');
	});
});
