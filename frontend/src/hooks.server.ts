import type { Handle } from '@sveltejs/kit';
import { building } from '$app/environment';
import { env } from '$env/dynamic/public';
import { checkDeployProfile } from '$lib/server/edge-mode';
import { refuseAtEdge } from '$lib/server/gateway/central-only';
import { forwardToFastapi } from '$lib/server/gateway/forward';
import { checkModuleRoutes } from '$lib/server/gateway/module-routes';
import { runWithActorScope } from '$lib/server/request-actor';

// The build loads this file too, without the variables of the server it will run on.
if (!building) {
	checkModuleRoutes();
	checkDeployProfile();
}

/** Placeholder in src/app.html for the PSU cookie-consent site key. */
const PSU_CONSENT_KEY_PLACEHOLDER = '%psu.consent.key%';

/** JS string literal that is safe inside an inline <script> (empty key → `""`). */
function psuConsentKeyLiteral(): string {
	return JSON.stringify(env.PUBLIC_PSU_CONSENT_SITE_KEY ?? '').replace(/</g, '\\u003c');
}

/** First-party pages may request GPS; public distance filter depends on it. */
export const handle: Handle = async ({ event, resolve }) => {
	const response = await runWithActorScope(
		() =>
			refuseAtEdge(event) ??
			forwardToFastapi(event) ??
			resolve(event, {
				// Read at runtime so one image serves every deployment's consent key.
				transformPageChunk: ({ html }) =>
					html.replace(PSU_CONSENT_KEY_PLACEHOLDER, psuConsentKeyLiteral)
			})
	);
	response.headers.set('Permissions-Policy', 'geolocation=(self)');
	return response;
};
