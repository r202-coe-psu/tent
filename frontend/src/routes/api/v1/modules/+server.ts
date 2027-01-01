import type { RequestHandler } from './$types';
import { forwardToStaff } from '$lib/server/gateway/forward';

export const prerender = false;

/** Which modules this deployment offers (FR-13). FastAPI checks the session and answers. */
export const GET: RequestHandler = (event) => forwardToStaff(event, 'modules', '/api/v1/modules');
