import { json } from '@sveltejs/kit';
import { ZodError } from 'zod';
import type { RequestHandler } from './$types';
import { authorizeSession, ServiceError, serviceOrHttpError } from '$lib/server/couch-admin';
import { parseAuditLogQuery, type AuditLogQuery } from '$lib/features/audit-log/server';
import { auditShelterScope } from '$lib/server/audit-log-scope';
import { queryAuditLog } from '$lib/server/audit-log-reader';
import { isCoordinatorVolunteerHistory } from '$lib/features/volunteers/server/volunteer-access-grant';

export const prerender = false;

export const GET: RequestHandler = async ({ request, url }) => {
	try {
		const caller = await authorizeSession(request.headers.get('cookie'));
		let query: AuditLogQuery;
		try {
			query = parseAuditLogQuery(url.searchParams);
		} catch (e) {
			if (e instanceof ZodError) {
				throw new ServiceError('VALIDATION', e.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง');
			}
			throw e;
		}
		// A coordinator reads the history of one volunteer's account at a time, never the log itself.
		const shelter_code = (await isCoordinatorVolunteerHistory(caller, query))
			? query.shelter_code
			: auditShelterScope(caller, query.shelter_code);
		const page = await queryAuditLog({ ...query, shelter_code });
		return json(page, { headers: { 'cache-control': 'no-store, max-age=0' } });
	} catch (e) {
		return serviceOrHttpError(e);
	}
};
