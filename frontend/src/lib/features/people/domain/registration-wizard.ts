import type { RegistrationErrorEntry } from './registration-validation';
import type { UnifiedRegistrationChannel } from './unified-registration';

export const REGISTRATION_WIZARD_STEP_IDS = [
	'shelter',
	'contact',
	'address',
	'members',
	'pets',
	'vehicles',
	'review'
] as const;

export type RegistrationWizardStepId = (typeof REGISTRATION_WIZARD_STEP_IDS)[number];

const STEPS_BY_CHANNEL: Record<UnifiedRegistrationChannel, readonly RegistrationWizardStepId[]> = {
	public: ['shelter', 'contact', 'address', 'members', 'pets', 'review'],
	onsite: ['contact', 'address', 'members', 'pets', 'vehicles', 'review']
};

const CONTACT_MEMBER_FIELDS: ReadonlySet<string> = new Set([
	'first_name',
	'last_name',
	'nickname',
	'phone',
	'gender',
	'birth_year',
	'age',
	'person_id',
	'country',
	'religion',
	'religion_other',
	'photo'
]);

export interface RegistrationWizardState {
	step: RegistrationWizardStepId;
	reached: RegistrationWizardStepId;
	returnToReview: boolean;
}

export interface RegistrationWizardProgress {
	current: number;
	total: number;
}

export type ShelterChoice = 'unassigned' | 'specific';

export type ShelterChoiceError = 'shelter_required';

export function isRegistrationWizardStepId(value: unknown): value is RegistrationWizardStepId {
	return (
		typeof value === 'string' && (REGISTRATION_WIZARD_STEP_IDS as readonly string[]).includes(value)
	);
}

export function registrationWizardSteps(
	channel: UnifiedRegistrationChannel
): readonly RegistrationWizardStepId[] {
	return STEPS_BY_CHANNEL[channel];
}

export function registrationWizardStepIndex(
	channel: UnifiedRegistrationChannel,
	step: RegistrationWizardStepId
): number {
	return STEPS_BY_CHANNEL[channel].indexOf(step);
}

export function registrationWizardProgress(
	channel: UnifiedRegistrationChannel,
	step: RegistrationWizardStepId
): RegistrationWizardProgress {
	const steps = STEPS_BY_CHANNEL[channel];
	return { current: Math.max(steps.indexOf(step), 0) + 1, total: steps.length };
}

export function initialRegistrationWizardState(
	channel: UnifiedRegistrationChannel,
	restoredStep?: RegistrationWizardStepId | null
): RegistrationWizardState {
	const steps = STEPS_BY_CHANNEL[channel];
	const step = restoredStep && steps.includes(restoredStep) ? restoredStep : steps[0];
	return { step, reached: step, returnToReview: false };
}

function furthest(
	channel: UnifiedRegistrationChannel,
	a: RegistrationWizardStepId,
	b: RegistrationWizardStepId
): RegistrationWizardStepId {
	return registrationWizardStepIndex(channel, a) >= registrationWizardStepIndex(channel, b) ? a : b;
}

function moveTo(
	state: RegistrationWizardState,
	channel: UnifiedRegistrationChannel,
	step: RegistrationWizardStepId
): RegistrationWizardState {
	return { step, reached: furthest(channel, state.reached, step), returnToReview: false };
}

export function goToNextRegistrationStep(
	state: RegistrationWizardState,
	channel: UnifiedRegistrationChannel
): RegistrationWizardState {
	if (state.returnToReview) return moveTo(state, channel, 'review');
	const steps = STEPS_BY_CHANNEL[channel];
	const next = steps[registrationWizardStepIndex(channel, state.step) + 1];
	return next ? moveTo(state, channel, next) : state;
}

export function goToPreviousRegistrationStep(
	state: RegistrationWizardState,
	channel: UnifiedRegistrationChannel
): RegistrationWizardState {
	const steps = STEPS_BY_CHANNEL[channel];
	const previous = steps[registrationWizardStepIndex(channel, state.step) - 1];
	return previous ? moveTo(state, channel, previous) : state;
}

/**
 * Back is always open. Forward only to a step already reached, and only while every step before
 * it still passes: a step emptied after leaving it must be fixed before anything past it.
 */
export function canJumpToRegistrationStep(
	state: RegistrationWizardState,
	channel: UnifiedRegistrationChannel,
	target: RegistrationWizardStepId,
	invalidSteps: ReadonlySet<RegistrationWizardStepId> = new Set()
): boolean {
	const index = registrationWizardStepIndex(channel, target);
	if (index < 0) return false;
	if (index <= registrationWizardStepIndex(channel, state.step)) return true;
	if (index > registrationWizardStepIndex(channel, state.reached)) return false;
	return STEPS_BY_CHANNEL[channel].slice(0, index).every((step) => !invalidSteps.has(step));
}

export function jumpToRegistrationStep(
	state: RegistrationWizardState,
	channel: UnifiedRegistrationChannel,
	target: RegistrationWizardStepId,
	invalidSteps: ReadonlySet<RegistrationWizardStepId> = new Set()
): RegistrationWizardState {
	return canJumpToRegistrationStep(state, channel, target, invalidSteps)
		? moveTo(state, channel, target)
		: state;
}

export function editRegistrationStepFromReview(
	state: RegistrationWizardState,
	channel: UnifiedRegistrationChannel,
	target: RegistrationWizardStepId
): RegistrationWizardState {
	if (target === 'review' || registrationWizardStepIndex(channel, target) < 0) return state;
	return { ...moveTo(state, channel, target), returnToReview: true };
}

export function registrationStepForEntry(
	entry: Pick<RegistrationErrorEntry, 'path'>,
	channel: UnifiedRegistrationChannel
): RegistrationWizardStepId {
	const [root, a, b] = entry.path;
	if (root === 'members') {
		if (a === 0 && typeof b === 'string' && CONTACT_MEMBER_FIELDS.has(b)) return 'contact';
		return 'members';
	}
	if (root === 'household') {
		if (a === 'pets') return 'pets';
		if (a === 'vehicles' || a === 'assets') return channel === 'onsite' ? 'vehicles' : 'review';
		return 'address';
	}
	if (root === 'household_decision') return 'address';
	if (root === 'reporting_in') return 'members';
	return 'review';
}

export function registrationEntriesForStep<T extends Pick<RegistrationErrorEntry, 'path'>>(
	entries: readonly T[],
	step: RegistrationWizardStepId,
	channel: UnifiedRegistrationChannel
): T[] {
	return entries.filter((entry) => registrationStepForEntry(entry, channel) === step);
}

/** Leaving the members step also checks the primary contact: their card can be edited there too. */
export function registrationEntriesToLeaveStep<T extends Pick<RegistrationErrorEntry, 'path'>>(
	entries: readonly T[],
	step: RegistrationWizardStepId,
	channel: UnifiedRegistrationChannel
): T[] {
	return entries.filter(
		(entry) =>
			registrationStepForEntry(entry, channel) === step ||
			(step === 'members' && entry.path[0] === 'members')
	);
}

export function registrationStepsWithErrors(
	entries: readonly Pick<RegistrationErrorEntry, 'path'>[],
	channel: UnifiedRegistrationChannel
): RegistrationWizardStepId[] {
	const flagged = new Set(entries.map((entry) => registrationStepForEntry(entry, channel)));
	return STEPS_BY_CHANNEL[channel].filter((step) => flagged.has(step));
}

export function countRegistrationFieldsToFix(
	entries: readonly Pick<RegistrationErrorEntry, 'key'>[]
): number {
	return new Set(entries.map((entry) => entry.key)).size;
}

function indexesUnder(
	entries: readonly Pick<RegistrationErrorEntry, 'path'>[],
	matches: (path: readonly PropertyKey[]) => PropertyKey | undefined
): Set<number> {
	const indexes = new Set<number>();
	for (const { path } of entries) {
		const index = matches(path);
		if (typeof index === 'number') indexes.add(index);
	}
	return indexes;
}

export function memberIndexesWithErrors(
	entries: readonly Pick<RegistrationErrorEntry, 'path'>[]
): Set<number> {
	return indexesUnder(entries, ([root, index]) => (root === 'members' ? index : undefined));
}

export function petIndexesWithErrors(
	entries: readonly Pick<RegistrationErrorEntry, 'path'>[]
): Set<number> {
	return indexesUnder(entries, ([root, field, index]) =>
		root === 'household' && field === 'pets' ? index : undefined
	);
}

export function validateShelterChoice(
	choice: ShelterChoice,
	shelterCode: string | null | undefined
): ShelterChoiceError | null {
	if (choice === 'specific' && !shelterCode?.trim()) return 'shelter_required';
	return null;
}
