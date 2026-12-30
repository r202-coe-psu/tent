import {
	consentDecisionSchemaFor,
	mintConsentStamp,
	SURFACE_CAPS,
	type BlockChannel,
	type ConsentDecision,
	type ConsentStamp,
	type SurfaceCaps
} from '../domain/consent';

export interface ConsentStaff {
	name: string;
	userId: string;
}

export interface ConsentBlockOptions {
	channel: BlockChannel;
	staff?: ConsentStaff | null;
	initialSearchVisible?: boolean;
}

export type ConsentMissing = 'main' | 'health';

export type ConsentGate =
	{ kind: 'decided'; decision: ConsentDecision } | { kind: `needs-${ConsentMissing}` };

export class ConsentBlockState {
	readonly channel: BlockChannel;
	readonly caps: SurfaceCaps;
	readonly staff: ConsentStaff | null;

	full = $state(false);
	health = $state(false);
	searchVisible = $state(true);
	verbal = $state(false);

	/** Reused while the choice is unchanged, so a retried save writes the same ref (and ids). */
	#stamp: { fingerprint: string; stamp: ConsentStamp } | null = null;

	constructor(options: ConsentBlockOptions) {
		this.channel = options.channel;
		this.caps = SURFACE_CAPS[options.channel];
		this.staff = options.staff ?? null;
		this.full = this.caps.defaults.full;
		this.health = this.caps.defaults.health;
		this.searchVisible = options.initialSearchVisible ?? this.caps.defaults.searchVisible;
	}

	get showsVerbal(): boolean {
		return this.caps.verbal && this.staff !== null;
	}

	/** The first required consent still unticked. C1 comes first because it locks the others. */
	get missing(): ConsentMissing | null {
		if (!this.full) return 'main';
		if (this.caps.healthRequired && !this.health) return 'health';
		return null;
	}

	get canConfirm(): boolean {
		return this.missing === null;
	}

	/** FR-17: ticks C1–C3; never C5, which only staff can attest. */
	acceptAll(): void {
		this.full = true;
		this.health = true;
		this.searchVisible = true;
	}

	confirm(now?: Date): ConsentGate {
		const missing = this.missing;
		if (missing) return { kind: `needs-${missing}` };
		const choice = {
			mode: 'full' as const,
			health: this.health,
			search_visible: this.searchVisible,
			guardian_for: [],
			verbal: this.showsVerbal && this.verbal
		};
		const fingerprint = JSON.stringify(choice);
		if (this.#stamp?.fingerprint !== fingerprint) {
			this.#stamp = { fingerprint, stamp: mintConsentStamp(now) };
		}
		return {
			kind: 'decided',
			decision: consentDecisionSchemaFor(this.channel).parse({ ...choice, ...this.#stamp.stamp })
		};
	}
}
