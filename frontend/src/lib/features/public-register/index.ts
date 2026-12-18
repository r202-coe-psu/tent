/**
 * Public booking (จองเข้าศูนย์ผ่านเว็บ) — CR-070 / T-71.
 *
 * The only entry point other code may import. Server code that needs the pure
 * domain must use `$lib/features/public-register/server` instead, so Svelte
 * components stay out of the SSR module graph.
 */

// ui
export { default as BookingForm } from './ui/booking-form.svelte';
export { default as BookingModal } from './ui/booking-modal.svelte';
export { default as BookingTicket } from './ui/booking-ticket.svelte';
export { default as BookingTicketView } from './ui/booking-ticket.svelte';
export { default as TicketHistory } from './ui/ticket-history.svelte';

// application
export {
	getBookingStore,
	setBookingStore,
	type BookingStep,
	type BookingStore,
	type BookingTicket as BookingTicketModel
} from './application/booking-store.svelte';
export {
	publicRegisterKeys,
	useBookingDistricts,
	useBookingLookup,
	useBookingProvinces,
	useBookingSubdistricts,
	useCreateBooking,
	useCreateUnassignedRegistration
} from './application/queries';

export { syncStoredTicketStatuses, type TicketSyncResult } from './application/ticket-sync';

// data
export {
	createBooking,
	createUnassignedRegistration,
	matchResidence,
	fetchDistricts,
	fetchProvinces,
	fetchSubdistricts,
	lookupBooking,
	checkTicketStatus,
	uploadShelterBookingPhoto,
	uploadUnassignedPhoto,
	type BookingTicketResponse,
	type TicketStatusResult,
	type PublicSubdistrict,
	type ResidenceMatchChip,
	type ResidenceMatchRequest,
	type ShelterBookingPhotoUploadResponse,
	type UnassignedPhotoUploadResponse,
	type UnassignedRegistrationResponse
} from './data/public-register.api';
export {
	getStoredTickets,
	getLatestStoredTicket,
	saveTicketToStorage,
	removeStoredTicket,
	clearStoredTickets,
	pruneExpiredTickets
} from './data/ticket-storage';

// domain
export {
	bookingCodeFrom,
	bookingGenderSchema,
	bookingNationalIdSchema,
	bookingPhoneSchema,
	bookingShelterCodeSchema,
	UNASSIGNED_SHELTER_CODE,
	evacueeIdFromBookingCode,
	householdLabelFrom,
	isCaptchaKeyConfigured,
	publicBookingAddressSchema,
	publicBookingErrorMessage,
	publicBookingInputSchema,
	publicBookingLookupSchema,
	publicBookingMemberSchema,
	publicBookingPetSchema,
	publicBookingPetSpeciesSchema,
	publicBookingVehicleSchema,
	publicBookingVehicleTypeSchema,
	toEvacueeInputs,
	toHouseholdInput
} from './domain/booking';

export type {
	PublicBookingAddress,
	PublicBookingErrorCode,
	PublicBookingInput,
	PublicBookingLookupInput,
	PublicBookingMember
} from './domain/booking';

export { maskedMemberName } from './domain/residence-mask';

export {
	toUnassignedRegistrationPayload,
	unassignedRegistrationErrorMessage,
	unassignedRegistrationInputSchema,
	publicUnassignedRegistrationRequestSchema
} from './domain/unassigned-registration';

export type {
	UnassignedRegistrationErrorCode,
	UnassignedRegistrationInput,
	UnassignedRegistrationPayload,
	PublicUnassignedRegistrationRequest
} from './domain/unassigned-registration';
