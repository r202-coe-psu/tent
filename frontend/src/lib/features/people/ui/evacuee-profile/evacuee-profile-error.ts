import { ConflictError, errorMessage, isPouchError } from '$lib/utils/errors';

/**
 * Text for a failed profile save in a toast. A stale `_rev` (409) becomes the localized "reload and
 * retry" hint instead of the raw English CouchDB message.
 */
export function profileErrorDetail(err: unknown, conflictText: string): string {
	if (err instanceof ConflictError || isPouchError(err, 409)) return conflictText;
	return errorMessage(err);
}
