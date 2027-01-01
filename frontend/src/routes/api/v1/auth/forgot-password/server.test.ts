import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from './$types';
import { ServiceError } from '$lib/server/couch-admin';
import { verifySecurityQuestionAndResetPassword } from '$lib/server/user-service';
import { POST } from './+server';

vi.mock('$lib/server/user-service', () => ({
	getSecurityQuestionChallenge: vi.fn(),
	verifySecurityQuestionAndResetPassword: vi.fn()
}));

const verify = vi.mocked(verifySecurityQuestionAndResetPassword);
const body = {
	phone: '0812345678',
	question_id: 'first_pet',
	answer: 'ข้าวปั้น',
	new_password: 'BrandNewPass123!'
};
const post = () =>
	POST({
		request: new Request('http://localhost/api/v1/auth/forgot-password', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	} as unknown as RequestEvent);

describe('POST /api/v1/auth/forgot-password (#1801)', () => {
	beforeEach(() => vi.clearAllMocks());

	it('answers 429 with a message the page can show while the account is paused', async () => {
		verify.mockRejectedValueOnce(new ServiceError('TOO_MANY_ATTEMPTS', 'กรุณาลองใหม่ภายหลัง'));
		const res = await post();
		expect(res.status).toBe(429);
		expect(await res.json()).toEqual({
			error: { code: 'TOO_MANY_ATTEMPTS', message: 'กรุณาลองใหม่ภายหลัง' }
		});
	});

	it('answers 422 for a wrong answer and 200 for a right one', async () => {
		verify.mockRejectedValueOnce(new ServiceError('VALIDATION', 'คำตอบความปลอดภัยไม่ถูกต้อง'));
		expect((await post()).status).toBe(422);
		expect((await post()).status).toBe(200);
	});
});
