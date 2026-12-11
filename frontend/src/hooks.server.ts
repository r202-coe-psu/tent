import type { Handle } from '@sveltejs/kit';
import { env } from '$env/dynamic/public';
import { runWithActorScope } from '$lib/server/request-actor';

/** Placeholder in src/app.html for the PSU cookie-consent site key. */
const PSU_CONSENT_KEY_PLACEHOLDER = '%psu.consent.key%';

/** JS string literal that is safe inside an inline <script> (empty key → `""`). */
function psuConsentKeyLiteral(): string {
	return JSON.stringify(env.PUBLIC_PSU_CONSENT_SITE_KEY ?? '').replace(/</g, '\\u003c');
}

/** First-party pages may request GPS; public distance filter depends on it. */
export const handle: Handle = async ({ event, resolve }) => {
	const response = await runWithActorScope(() =>
		resolve(event, {
			// Read at runtime so one image serves every deployment's consent key.
			transformPageChunk: ({ html }) =>
				html.replace(PSU_CONSENT_KEY_PLACEHOLDER, psuConsentKeyLiteral)
		})
	);
	response.headers.set('Permissions-Policy', 'geolocation=(self)');
	return response;
};
