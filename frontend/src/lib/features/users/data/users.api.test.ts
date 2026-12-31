import { beforeEach, describe, expect, it, vi } from 'vitest';

const serviceFetch = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/service', () => ({ serviceFetch }));

import {
	adminResetPassword,
	createUser,
	deleteUser,
	getStaffCard,
	listUsers,
	rotateStaffCard,
	unlinkGoogleMfa,
	unlinkThaidMfa,
	updateUser
} from './users.api';

// The BFF checks the manager role in `?shelter_code=` and a manager of several shelters must name
// one (#477), so every users call carries the shelter the caller works in.
describe('users api names the shelter it works in (#477)', () => {
	beforeEach(() => {
		serviceFetch.mockReset().mockResolvedValue({ ok: true });
	});

	const created = { name: 'staff01', password: 'x', display_name: 'S', roles: ['shelter:SH002'] };

	it('lists with ?shelter_code=', async () => {
		await listUsers('SH002');
		expect(serviceFetch).toHaveBeenCalledWith('/api/v1/users?shelter_code=SH002');
	});

	it('creates and updates with ?shelter_code=, keeping the body free of it', async () => {
		await createUser(created, 'SH002');
		expect(serviceFetch).toHaveBeenLastCalledWith(
			'/api/v1/users?shelter_code=SH002',
			expect.objectContaining({ method: 'POST', body: JSON.stringify(created) })
		);
		await updateUser('staff01', { display_name: 'T' }, 'SH002');
		expect(serviceFetch).toHaveBeenLastCalledWith(
			'/api/v1/users?shelter_code=SH002',
			expect.objectContaining({
				method: 'PUT',
				body: JSON.stringify({ name: 'staff01', display_name: 'T' })
			})
		);
	});

	it('deletes with the name and ?shelter_code=, the reason in the body', async () => {
		await deleteUser('staff 01', 'ลาออกจากศูนย์', 'SH002');
		expect(serviceFetch).toHaveBeenCalledWith('/api/v1/users?name=staff+01&shelter_code=SH002', {
			method: 'DELETE',
			body: JSON.stringify({ reason: 'ลาออกจากศูนย์' })
		});
	});

	it('sends no shelter_code for a system admin, who names none', async () => {
		await listUsers();
		expect(serviceFetch).toHaveBeenLastCalledWith('/api/v1/users');
		await listUsers(null);
		expect(serviceFetch).toHaveBeenLastCalledWith('/api/v1/users');
		await deleteUser('a', 'ลาออกจากศูนย์');
		expect(serviceFetch).toHaveBeenLastCalledWith('/api/v1/users?name=a', {
			method: 'DELETE',
			body: JSON.stringify({ reason: 'ลาออกจากศูนย์' })
		});
	});
});

// CR-276 FR-13 (#1560): the per-user actions of the users page name the same shelter.
describe('per-user actions name the shelter they work in (CR-276 FR-13)', () => {
	beforeEach(() => {
		serviceFetch.mockReset().mockResolvedValue({ ok: true });
	});

	it.each([
		[
			'adminResetPassword',
			() => adminResetPassword('staff01', 'SH002'),
			'/api/v1/users/reset-password?shelter_code=SH002'
		],
		[
			'getStaffCard',
			() => getStaffCard('staff 01', 'SH002'),
			'/api/v1/users/staff-card?name=staff+01&shelter_code=SH002'
		],
		[
			'rotateStaffCard',
			() => rotateStaffCard('staff01', 'SH002'),
			'/api/v1/users/staff-card/rotate?shelter_code=SH002'
		],
		[
			'unlinkGoogleMfa',
			() => unlinkGoogleMfa('staff01', 'SH002'),
			'/api/v1/auth/oauth/google/unlink?shelter_code=SH002'
		],
		[
			'unlinkThaidMfa',
			() => unlinkThaidMfa('staff01', 'SH002'),
			'/api/v1/auth/oauth/thaid/unlink?shelter_code=SH002'
		]
	])('%s sends ?shelter_code=', async (_label, act, url) => {
		await act();
		expect(serviceFetch.mock.calls[0][0]).toBe(url);
	});

	it('sends none for a system admin, and none for a self-unlink', async () => {
		await adminResetPassword('staff01');
		expect(serviceFetch.mock.calls[0][0]).toBe('/api/v1/users/reset-password');
		await getStaffCard('staff01', null);
		expect(serviceFetch.mock.calls[1][0]).toBe('/api/v1/users/staff-card?name=staff01');
		await unlinkGoogleMfa(undefined, 'SH002');
		expect(serviceFetch.mock.calls[2]).toEqual([
			'/api/v1/auth/oauth/google/unlink',
			{ method: 'POST', body: '{}' }
		]);
	});
});
