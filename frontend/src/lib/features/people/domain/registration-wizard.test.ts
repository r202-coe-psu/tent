import { describe, expect, it } from 'vitest';
import {
	canJumpToRegistrationStep,
	countRegistrationFieldsToFix,
	editRegistrationStepFromReview,
	goToNextRegistrationStep,
	goToPreviousRegistrationStep,
	initialRegistrationWizardState,
	isRegistrationWizardStepId,
	jumpToRegistrationStep,
	memberIndexesWithErrors,
	petIndexesWithErrors,
	registrationEntriesForStep,
	registrationEntriesToLeaveStep,
	registrationStepForEntry,
	registrationStepsWithErrors,
	registrationWizardProgress,
	registrationWizardSteps,
	validateShelterChoice,
	type RegistrationWizardState
} from './registration-wizard';
import type { RegistrationErrorEntry } from './registration-validation';

const entry = (path: PropertyKey[], key = path.join('.')): RegistrationErrorEntry => ({
	path,
	key,
	message: 'x'
});

describe('registrationWizardSteps', () => {
	it('public runs shelter → contact → address → members → pets → review', () => {
		expect(registrationWizardSteps('public')).toEqual([
			'shelter',
			'contact',
			'address',
			'members',
			'pets',
			'review'
		]);
	});

	it('onsite has no shelter step and adds vehicles before review', () => {
		expect(registrationWizardSteps('onsite')).toEqual([
			'contact',
			'address',
			'members',
			'pets',
			'vehicles',
			'review'
		]);
	});

	it('both channels have six steps', () => {
		expect(registrationWizardProgress('public', 'contact')).toEqual({ current: 2, total: 6 });
		expect(registrationWizardProgress('onsite', 'contact')).toEqual({ current: 1, total: 6 });
	});
});

describe('isRegistrationWizardStepId', () => {
	it('accepts known steps and rejects anything else', () => {
		expect(isRegistrationWizardStepId('members')).toBe(true);
		expect(isRegistrationWizardStepId('done')).toBe(false);
		expect(isRegistrationWizardStepId(3)).toBe(false);
	});
});

describe('initialRegistrationWizardState', () => {
	it('starts at the first step of the channel', () => {
		expect(initialRegistrationWizardState('public')).toEqual({
			step: 'shelter',
			reached: 'shelter',
			returnToReview: false
		});
		expect(initialRegistrationWizardState('onsite').step).toBe('contact');
	});

	it('resumes a restored step and counts it as reached', () => {
		expect(initialRegistrationWizardState('public', 'address')).toEqual({
			step: 'address',
			reached: 'address',
			returnToReview: false
		});
	});

	it('ignores a restored step the channel does not have', () => {
		expect(initialRegistrationWizardState('public', 'vehicles').step).toBe('shelter');
		expect(initialRegistrationWizardState('onsite', 'shelter').step).toBe('contact');
	});
});

describe('goToNextRegistrationStep / goToPreviousRegistrationStep', () => {
	it('moves forward and records the furthest step reached', () => {
		const next = goToNextRegistrationStep(initialRegistrationWizardState('public'), 'public');
		expect(next).toEqual({ step: 'contact', reached: 'contact', returnToReview: false });
	});

	it('stays on review when there is no next step', () => {
		const review = initialRegistrationWizardState('public', 'review');
		expect(goToNextRegistrationStep(review, 'public')).toBe(review);
	});

	it('going back keeps the furthest step reached', () => {
		const state: RegistrationWizardState = {
			step: 'members',
			reached: 'pets',
			returnToReview: false
		};
		expect(goToPreviousRegistrationStep(state, 'public')).toEqual({
			step: 'address',
			reached: 'pets',
			returnToReview: false
		});
	});

	it('stays on the first step when going back from it', () => {
		const first = initialRegistrationWizardState('onsite');
		expect(goToPreviousRegistrationStep(first, 'onsite')).toBe(first);
	});

	it('returns to review after a step opened from review', () => {
		const review = initialRegistrationWizardState('public', 'review');
		const editing = editRegistrationStepFromReview(review, 'public', 'address');
		expect(editing).toEqual({ step: 'address', reached: 'review', returnToReview: true });
		expect(goToNextRegistrationStep(editing, 'public')).toEqual({
			step: 'review',
			reached: 'review',
			returnToReview: false
		});
	});
});

describe('editRegistrationStepFromReview', () => {
	it('does nothing for review itself or a step the channel lacks', () => {
		const review = initialRegistrationWizardState('public', 'review');
		expect(editRegistrationStepFromReview(review, 'public', 'review')).toBe(review);
		expect(editRegistrationStepFromReview(review, 'public', 'vehicles')).toBe(review);
	});
});

describe('canJumpToRegistrationStep / jumpToRegistrationStep', () => {
	const state: RegistrationWizardState = {
		step: 'address',
		reached: 'address',
		returnToReview: false
	};

	it('public may only jump to steps already reached', () => {
		expect(canJumpToRegistrationStep(state, 'public', 'shelter')).toBe(true);
		expect(canJumpToRegistrationStep(state, 'public', 'address')).toBe(true);
		expect(canJumpToRegistrationStep(state, 'public', 'members')).toBe(false);
		expect(jumpToRegistrationStep(state, 'public', 'review')).toBe(state);
	});

	it('onsite may not skip ahead past steps it has not reached (#1659)', () => {
		const onsite = initialRegistrationWizardState('onsite');
		expect(jumpToRegistrationStep(onsite, 'onsite', 'review')).toBe(onsite);
		expect(canJumpToRegistrationStep(onsite, 'onsite', 'shelter')).toBe(false);
	});

	it('blocks forward jumps behind a step that no longer passes, never backward ones', () => {
		const back: RegistrationWizardState = {
			step: 'contact',
			reached: 'review',
			returnToReview: false
		};
		const invalid = new Set(['contact'] as const);
		expect(canJumpToRegistrationStep(back, 'onsite', 'address', invalid)).toBe(false);
		expect(canJumpToRegistrationStep(back, 'onsite', 'review', invalid)).toBe(false);
		expect(canJumpToRegistrationStep(back, 'onsite', 'address')).toBe(true);

		const later: RegistrationWizardState = { ...back, step: 'pets' };
		expect(canJumpToRegistrationStep(later, 'onsite', 'contact', invalid)).toBe(true);
		expect(canJumpToRegistrationStep(later, 'onsite', 'vehicles', invalid)).toBe(false);
	});

	it('a jump leaves the return-to-review mode', () => {
		const editing = editRegistrationStepFromReview(
			initialRegistrationWizardState('public', 'review'),
			'public',
			'address'
		);
		expect(jumpToRegistrationStep(editing, 'public', 'members').returnToReview).toBe(false);
	});
});

describe('registrationStepForEntry', () => {
	it('puts the primary contact identity fields on the contact step', () => {
		for (const field of ['first_name', 'phone', 'person_id', 'country', 'birth_year']) {
			expect(registrationStepForEntry(entry(['members', 0, field]), 'public')).toBe('contact');
		}
	});

	it('puts the primary contact care fields and other members on the members step', () => {
		expect(registrationStepForEntry(entry(['members', 0, 'vulnerable_groups']), 'public')).toBe(
			'members'
		);
		expect(
			registrationStepForEntry(entry(['members', 0, 'emergency_contact', 'phone']), 'onsite')
		).toBe('members');
		expect(registrationStepForEntry(entry(['members', 2, 'first_name']), 'public')).toBe('members');
		expect(registrationStepForEntry(entry(['members']), 'public')).toBe('members');
		expect(registrationStepForEntry(entry(['reporting_in']), 'onsite')).toBe('members');
	});

	it('maps household fields to address, pets and vehicles', () => {
		expect(registrationStepForEntry(entry(['household', 'address_no']), 'public')).toBe('address');
		expect(registrationStepForEntry(entry(['household_decision']), 'onsite')).toBe('address');
		expect(registrationStepForEntry(entry(['household', 'pets', 1, 'notes']), 'public')).toBe(
			'pets'
		);
		expect(registrationStepForEntry(entry(['household', 'vehicles', 0]), 'onsite')).toBe(
			'vehicles'
		);
		expect(registrationStepForEntry(entry(['household', 'assets']), 'onsite')).toBe('vehicles');
	});

	it('sends anything without a step of its own to review', () => {
		expect(registrationStepForEntry(entry(['household', 'vehicles', 0]), 'public')).toBe('review');
		expect(registrationStepForEntry(entry(['join_match_token']), 'public')).toBe('review');
	});
});

describe('step-scoped errors', () => {
	const entries = [
		entry(['members', 0, 'phone']),
		entry(['members', 1, 'first_name']),
		entry(['members', 1, 'country']),
		entry(['household', 'pets', 2, 'notes']),
		entry(['household', 'province'])
	];

	it('registrationEntriesForStep keeps only the step’s entries', () => {
		expect(registrationEntriesForStep(entries, 'members', 'public').map((e) => e.key)).toEqual([
			'members.1.first_name',
			'members.1.country'
		]);
	});

	it('registrationEntriesToLeaveStep also checks the primary contact when leaving members', () => {
		expect(registrationEntriesToLeaveStep(entries, 'members', 'public').map((e) => e.key)).toEqual([
			'members.0.phone',
			'members.1.first_name',
			'members.1.country'
		]);
		expect(registrationEntriesToLeaveStep(entries, 'address', 'public').map((e) => e.key)).toEqual([
			'household.province'
		]);
	});

	it('registrationStepsWithErrors lists flagged steps in step order', () => {
		expect(registrationStepsWithErrors(entries, 'public')).toEqual([
			'contact',
			'address',
			'members',
			'pets'
		]);
		expect(registrationStepsWithErrors([], 'onsite')).toEqual([]);
	});

	it('countRegistrationFieldsToFix counts each field once', () => {
		expect(
			countRegistrationFieldsToFix([
				entry(['members', 0, 'phone']),
				{ ...entry(['members', 0, 'phone']), message: 'y' },
				entry(['household', 'province'])
			])
		).toBe(2);
	});

	it('memberIndexesWithErrors and petIndexesWithErrors flag rows', () => {
		expect([...memberIndexesWithErrors(entries)].sort()).toEqual([0, 1]);
		expect([...petIndexesWithErrors(entries)]).toEqual([2]);
	});
});

describe('validateShelterChoice', () => {
	it('the central queue needs no shelter', () => {
		expect(validateShelterChoice('unassigned', '')).toBeNull();
	});

	it('a specific shelter must be picked', () => {
		expect(validateShelterChoice('specific', '  ')).toBe('shelter_required');
		expect(validateShelterChoice('specific', null)).toBe('shelter_required');
		expect(validateShelterChoice('specific', 'SH001')).toBeNull();
	});
});
