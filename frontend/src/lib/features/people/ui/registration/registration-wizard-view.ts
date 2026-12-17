import type { RegistrationWizardStepId } from '../../domain/registration-wizard';

export type WizardRailStep = {
	id: RegistrationWizardStepId;
	label: string;
	summary: string | null;
	status: 'done' | 'current' | 'todo';
	hasErrors: boolean;
	enabled: boolean;
};

export type WizardSummaryItem = {
	id: RegistrationWizardStepId;
	label: string;
	value: string | null;
};
