<script lang="ts">
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import { onMount, tick, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { env } from '$env/dynamic/public';
	import { Button } from '$lib/components/ui/button/index.js';
	import type { PublicShelterCardModel } from '$lib/features/public-portal';
	import {
		useCreateBooking,
		useCreateUnassignedRegistration,
		useShelterPolicy
	} from '../application/queries';
	import type { ShelterSummary } from '$lib/features/shelters';
	import type { BookingTicket } from '../application/booking-store.svelte';
	import { saveTicketToStorage } from '../data/ticket-storage';
	import TicketRetentionNotice from './ticket-retention-notice.svelte';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { PUBLIC_BOOKING_FORM_I18N, REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import { buildDisclaimerGroups } from '$lib/features/people/domain/disclaimer';
	import type { ConsentAcknowledgement } from '$lib/features/consent';
	import { UNASSIGNED_SHELTER_CODE } from '../domain/booking';
	import {
		PUBLIC_PRE_REGISTER_DRAFT_KEY,
		UnifiedRegistrationForm,
		localizeRegistrationMessage,
		validateShelterChoice,
		type RegistrationConsent,
		type RegistrationConsentConfig,
		type RegistrationWizardStepId,
		type ShelterChoice,
		type UnifiedRegistrationInput
	} from '$lib/features/people';
	import PreRegisterShelterStep from './pre-register-shelter-step.svelte';
	import { isShelterFull as shelterIsFull } from '../domain/shelter-picker';
	import { fetchRecaptchaEnabled } from '$lib/api/recaptcha-status';
	import { ensureRecaptchaLoaded } from '$lib/api/recaptcha-script';
	import {
		isJoinSelectionInvalidError,
		isNetworkError,
		PublicApiError
	} from '../data/public-register.api';

	interface Props {
		shelters: (PublicShelterCardModel & { available: number | null })[];
		lockedShelterCode?: string;
		initialShelterCode?: string;
		onbooked: (ticket: BookingTicket) => void;
	}

	let { shelters, lockedShelterCode = '', initialShelterCode = '', onbooked }: Props = $props();

	let t = $derived(getTranslation(PUBLIC_BOOKING_FORM_I18N, langState.current));
	const tw = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	type ShelterOption = PublicShelterCardModel & { available: number | null };

	const consentConfig: RegistrationConsentConfig = { channel: 'web', staff: null };

	const createBooking = useCreateBooking();
	const createUnassignedRegistration = useCreateUnassignedRegistration();
	const siteKey = env.PUBLIC_RECAPTCHA_SITE_KEY || '';
	let captchaEnabled = $state(false);
	/** Bumped on join-token/target API failures so UnifiedRegistrationForm clears the chip. */
	let joinResetKey = $state(0);

	function resolveInitialShelter(): string {
		if (lockedShelterCode) return lockedShelterCode;
		if (initialShelterCode) return initialShelterCode;
		if (typeof sessionStorage !== 'undefined') {
			try {
				const stored = sessionStorage.getItem('pre_register_shelter');
				if (stored) return stored;
			} catch {
				// ignore storage exceptions
				return '';
			}
		}
		return UNASSIGNED_SHELTER_CODE;
	}

	let selectedShelterCode = $state(untrack(() => resolveInitialShelter()));
	let disclaimerAcknowledged = $state(false);
	let shelterChoice = $state<ShelterChoice>(
		untrack(() => (selectedShelterCode === UNASSIGNED_SHELTER_CODE ? 'unassigned' : 'specific'))
	);
	let pickedShelter = $state<ShelterOption | null>(null);
	let shelterStepError = $state(false);
	let capacityRefused = $state(false);
	let requestedStep = $state<RegistrationWizardStepId | null>(null);

	function updateShelterSelection(code: string) {
		selectedShelterCode = code;
		disclaimerAcknowledged = false;
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			if (code) {
				url.searchParams.set('shelter', code);
			} else {
				url.searchParams.delete('shelter');
			}
			replaceState(resolve((url.pathname + url.search) as '/'), {});
			try {
				if (code) {
					sessionStorage.setItem('pre_register_shelter', code);
				} else {
					sessionStorage.removeItem('pre_register_shelter');
				}
			} catch {
				// ignore storage exceptions
			}
		}
	}

	const isUnassigned = $derived(selectedShelterCode === UNASSIGNED_SHELTER_CODE);
	const bookable = $derived(
		shelters.filter((s) => s.status !== 'CLOSED' && s.accepts_pre_registration === true)
	);
	const selected = $derived(
		shelters.find((s) => s.code === selectedShelterCode) ??
			(pickedShelter?.code === selectedShelterCode ? pickedShelter : null)
	);
	/** Shelters the server already refused as full this session (CAPACITY_EXCEEDED on submit). */
	let refusedFullCodes = $state<string[]>([]);
	/** Full = status FULL, no places left, or the server just refused it — booking would be refused. */
	function isShelterFull(s: { code: string; status?: string; available: number | null }): boolean {
		return shelterIsFull(s, refusedFullCodes);
	}
	const selectedIsFull = $derived(selected !== null && !isUnassigned && isShelterFull(selected));
	const selectedIsBookable = $derived(
		isUnassigned ||
			bookable.some((s) => s.code === selectedShelterCode) ||
			(pickedShelter?.code === selectedShelterCode && pickedShelter.accepts_pre_registration)
	);
	const hasShelter = $derived(selected !== null && selectedIsBookable && !selectedIsFull);
	const shelterStepValid = $derived(
		shelterChoice === 'unassigned' ? isUnassigned : !isUnassigned && hasShelter
	);
	const shelterUnavailableNotice = $derived(
		isUnassigned || !selected
			? null
			: !selectedIsBookable
				? t.shelterNotBookable
				: selectedIsFull
					? t.shelterFullWarning
					: null
	);
	const shelterSummary = $derived(
		isUnassigned ? tw.shelterOptUnassigned : (selected?.name ?? null)
	);

	function pickShelter(shelter: ShelterOption) {
		pickedShelter = shelter;
		shelterStepError = false;
		capacityRefused = false;
		updateShelterSelection(shelter.code);
	}

	function useCentralQueue() {
		shelterChoice = 'unassigned';
		shelterStepError = false;
		capacityRefused = false;
		updateShelterSelection(UNASSIGNED_SHELTER_CODE);
	}

	function clearShelterSelection() {
		pickedShelter = null;
		capacityRefused = false;
		updateShelterSelection('');
	}

	function chooseOtherShelter() {
		shelterChoice = 'specific';
		capacityRefused = false;
		requestedStep = 'shelter';
	}

	function shelterStepCanContinue(): boolean {
		const code = shelterChoice === 'specific' && !isUnassigned ? selectedShelterCode : '';
		const error = validateShelterChoice(shelterChoice, code);
		const ok = !error && (isUnassigned || hasShelter);
		shelterStepError = !ok;
		return ok;
	}

	const shelterPolicyQuery = useShelterPolicy(() => selected?.code ?? '');
	const shelterPolicy = $derived(shelterPolicyQuery.data);

	/** FR-22: group A — shelter safety conditions only (central queue has no acknowledgement row). */
	function consentAcknowledgement(
		household: UnifiedRegistrationInput['household']
	): ConsentAcknowledgement | undefined {
		if (isUnassigned) return undefined;
		const groups = buildDisclaimerGroups({
			assetDescription: household.assets?.description ?? '',
			petCount: (household.pets ?? []).length,
			vehicleCount: (household.vehicles ?? []).length,
			shelter: shelterPolicy as unknown as ShelterSummary,
			language: langState.current
		});
		if (groups.length === 0) return undefined;
		return {
			checked: disclaimerAcknowledged,
			onchange: (value: boolean) => (disclaimerAcknowledged = value),
			text: t.shelterSafetyAck,
			needMessage: t.shelterDisclaimerRequired,
			conditions: { title: t.shelterSafetyTitle, groups }
		};
	}

	onMount(() => {
		void fetchRecaptchaEnabled().then((enabled) => {
			captchaEnabled = enabled;
		});
		if (selectedShelterCode && typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			if (url.searchParams.get('shelter') !== selectedShelterCode) {
				url.searchParams.set('shelter', selectedShelterCode);
				// The router is not ready during the first mount — wait a tick before shallow routing.
				void tick().then(() => replaceState(resolve((url.pathname + url.search) as '/'), {}));
			}
		}
	});

	async function captchaToken(): Promise<string | null> {
		const injected = (window as unknown as { __captchaToken?: string }).__captchaToken || '';
		if (injected) return injected;
		if (!captchaEnabled) return '';
		// The form may have mounted while reCAPTCHA was off (no script tag) — load it now.
		await ensureRecaptchaLoaded(siteKey);
		const win = window;
		if (win.grecaptcha) {
			try {
				const action = isUnassigned ? 'unassigned_register' : 'register';
				if (win.grecaptcha.enterprise) {
					await new Promise<void>((resolve) => win.grecaptcha!.enterprise!.ready(() => resolve()));
					return await win.grecaptcha.enterprise.execute(siteKey, { action });
				}
				if (win.grecaptcha.execute) {
					return await win.grecaptcha.execute(siteKey, { action });
				}
			} catch {
				// ignore reCAPTCHA execution failure
				return null;
			}
		}
		return '';
	}

	let isSubmitting = $state(false);

	/**
	 * One human-readable sentence per failed submit. Only `PublicApiError` carries copy that was
	 * mapped from a server code; anything else (a stray `TypeError`, ...) gets the generic fallback
	 * instead of leaking a raw browser message.
	 */
	function submitErrorMessage(err: unknown): string {
		if (isNetworkError(err)) return t.networkError;
		if (err instanceof PublicApiError && err.message) {
			return localizeRegistrationMessage(err.message, langState.current);
		}
		return t.bookingErrorFallback;
	}

	async function handleUnifiedSubmit(
		unifiedInput: UnifiedRegistrationInput,
		meta?: { consent: RegistrationConsent | null }
	) {
		const registrationConsent = meta?.consent;
		if (!registrationConsent) throw new Error('consent block was not confirmed');
		const consentBody = {
			consent: registrationConsent.decision,
			consent_member_keys: [...registrationConsent.memberKeys]
		};
		if (!isUnassigned && (!selectedIsBookable || selectedIsFull)) {
			const err = selectedIsFull ? t.shelterFullWarning : t.shelterNotBookable;
			toast.error(err);
			throw new Error(err);
		}
		if (!isUnassigned) {
			const groups = buildDisclaimerGroups({
				assetDescription: unifiedInput.household.assets?.description ?? '',
				petCount: (unifiedInput.household.pets ?? []).length,
				vehicleCount: (unifiedInput.household.vehicles ?? []).length,
				shelter: shelterPolicy as unknown as ShelterSummary
			});
			if (groups.length > 0 && !disclaimerAcknowledged) {
				const err = t.shelterDisclaimerRequired;
				toast.error(err);
				throw new Error(err);
			}
		}

		isSubmitting = true;
		try {
			const enabled = await fetchRecaptchaEnabled();
			captchaEnabled = enabled;
			const token = await captchaToken();
			if (enabled && !token) {
				// Not toasted here — the catch block below raises the single toast for this error.
				throw new PublicApiError('CAPTCHA_CLIENT_FAILED', t.recaptchaError);
			}

			const head = unifiedInput.members[0];

			if (isUnassigned) {
				// Single path: pass UnifiedRegistrationInput through BFF → Mongo executor (#255).
				const res = await createUnassignedRegistration.mutateAsync({
					...unifiedInput,
					...consentBody,
					...(token ? { captchaToken: token } : {})
				});

				toast.success(t.registerSuccess);
				const ticket: BookingTicket = {
					code: res.id,
					shelter_code: UNASSIGNED_SHELTER_CODE,
					shelter_name: t.unassignedShelterName,
					first_name: head.first_name,
					last_name: head.last_name ?? '',
					status: res.status,
					booked_at: res.created_at,
					type: 'unassigned_queue',
					member_count: res.members?.length ?? unifiedInput.members.length
				};
				saveTicketToStorage(ticket);
				if (typeof sessionStorage !== 'undefined') {
					try {
						sessionStorage.removeItem('pre_register_shelter');
					} catch {
						// ignore storage exceptions
					}
				}
				onbooked(ticket);
				return;
			}

			const res = await createBooking.mutateAsync({
				...unifiedInput,
				...consentBody,
				shelter_code: selectedShelterCode,
				...(token ? { captchaToken: token } : {}),
				disclaimerAcknowledged
			});

			toast.success(t.bookingSuccess);
			const ticket: BookingTicket = {
				code: res.code,
				shelter_code: res.shelter_code,
				shelter_name: selected?.name ?? res.shelter_name ?? res.shelter_code,
				first_name: head.first_name,
				last_name: head.last_name ?? '',
				status: res.status,
				booked_at: res.booked_at,
				type: 'shelter_booking',
				member_count: unifiedInput.members.length
			};
			saveTicketToStorage(ticket);
			if (typeof sessionStorage !== 'undefined') {
				try {
					sessionStorage.removeItem('pre_register_shelter');
				} catch {
					// ignore storage exceptions
				}
			}
			onbooked(ticket);
		} catch (err) {
			if (err instanceof PublicApiError && err.code === 'CAPACITY_EXCEEDED' && selected) {
				refusedFullCodes = [...refusedFullCodes, selected.code];
				capacityRefused = true;
			} else {
				toast.error(submitErrorMessage(err));
			}
			if (isJoinSelectionInvalidError(err)) {
				joinResetKey += 1;
			}
			throw err;
		} finally {
			isSubmitting = false;
		}
	}
</script>

<svelte:head>
	{#if captchaEnabled}
		<script
			src="https://www.google.com/recaptcha/enterprise.js?render={siteKey}"
			async
			defer
		></script>
	{/if}
</svelte:head>

<div class="unified-reg-bleed">
	<UnifiedRegistrationForm
		wizard
		channel="public"
		draftKey={PUBLIC_PRE_REGISTER_DRAFT_KEY}
		includeVehiclesAssets={false}
		pending={isSubmitting}
		enableUnassignedPhoto={isUnassigned}
		shelterCode={isUnassigned ? '' : selectedShelterCode}
		shelterName={selected?.name ?? (isUnassigned ? t.unassignedShelterName : selectedShelterCode)}
		petsNotAllowed={!isUnassigned && shelterPolicy?.feature_flags?.allow_pets === false}
		bookableShelterCodes={bookable.map((s) => s.code)}
		{joinResetKey}
		consent={consentConfig}
		{consentAcknowledgement}
		{shelterSummary}
		{shelterStepValid}
		onShelterStepNext={shelterStepCanContinue}
		bind:requestedStep
		onsubmit={handleUnifiedSubmit}
		onselectshelter={(code, name) => {
			if (code && selectedShelterCode !== code) {
				shelterChoice = 'specific';
				updateShelterSelection(code);
				toast.success(t.shelterChangedToast(name || code));
			}
		}}
		submitLabel={t.submitRegistration}
	>
		{#snippet shelterStep()}
			<PreRegisterShelterStep
				bind:choice={shelterChoice}
				selected={isUnassigned || shelterUnavailableNotice ? null : selected}
				unavailableNotice={shelterUnavailableNotice}
				locked={Boolean(lockedShelterCode)}
				showRequiredError={shelterStepError}
				{refusedFullCodes}
				onpick={pickShelter}
				onunassigned={useCentralQueue}
				onclear={clearShelterSelection}
			/>
			<!--
				Before booking: the ticket stays on this device for 30 days only (#1516). Below the
				choices, so on a phone they are not pushed off the first screen.
			-->
			<TicketRetentionNotice class="mt-5" />
		{/snippet}
		{#snippet reviewTop()}
			{#if capacityRefused}
				<div
					class="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-900"
					role="alert"
					data-testid="capacity-exceeded-alert"
				>
					<p class="flex items-start gap-2 text-base font-semibold">
						<AlertTriangle class="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden="true" />
						{tw.capacityExceededTitle}
					</p>
					<p class="text-sm">{tw.capacityExceededBody}</p>
					<div class="flex flex-wrap gap-2">
						<Button type="button" class="min-h-11" onclick={useCentralQueue}>
							{tw.useQueueInstead}
						</Button>
						<Button
							type="button"
							variant="outline"
							class="min-h-11 border-red-200 bg-white text-red-900 hover:bg-red-100"
							onclick={chooseOtherShelter}
						>
							{tw.chooseOtherShelter}
						</Button>
					</div>
				</div>
			{/if}
		{/snippet}
		{#if captchaEnabled}
			<p class="text-center text-xs text-muted-foreground">{t.recaptchaBranding}</p>
		{/if}
	</UnifiedRegistrationForm>
</div>
