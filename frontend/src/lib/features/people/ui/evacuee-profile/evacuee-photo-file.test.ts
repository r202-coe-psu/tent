import { describe, expect, it } from 'vitest';
import { PROFILE_PHOTO_MAX_BYTES, profilePhotoProblem } from './evacuee-photo-file';

describe('profilePhotoProblem', () => {
	it.each(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'IMAGE/HEIF'])(
		'accepts %s',
		(type) => expect(profilePhotoProblem({ type, size: 1000 })).toBeNull()
	);

	it.each(['image/svg+xml', 'application/pdf', ''])('rejects type %s', (type) =>
		expect(profilePhotoProblem({ type, size: 1000 })).toBe('type')
	);

	it('rejects files over 10 MB', () => {
		expect(profilePhotoProblem({ type: 'image/jpeg', size: PROFILE_PHOTO_MAX_BYTES + 1 })).toBe(
			'size'
		);
		expect(profilePhotoProblem({ type: 'image/jpeg', size: PROFILE_PHOTO_MAX_BYTES })).toBeNull();
	});
});
