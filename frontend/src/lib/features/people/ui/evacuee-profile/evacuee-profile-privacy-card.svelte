<script lang="ts">
	import { toast } from 'svelte-sonner';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { CONSENT_BLOCK_I18N, ConsentRecord } from '$lib/features/consent';
	import type { AuthorContext } from '$lib/db/model';
	import { getTranslation } from '$lib/utils/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { EVACUEE_PROFILE_I18N } from '../_constants/evacuee-profile.i18n';
	import EvacueeProfileCard from './evacuee-profile-card.svelte';
	import { formatPersonName, type Evacuee } from '../../domain/people';
	import { canShowInSearch, showingNeedsFullNotice } from '../../domain/search-visibility';
	import { useSetSearchVisibility } from '../../application/queries';

	let {
		evacuee,
		householdMembers = [],
		profileHref,
		readonly,
		shelterStatus,
		shelterLoadFailed = false,
		getAuthorContext
	}: {
		evacuee: Evacuee;
		/** The consent giver is always in the same household. */
		householdMembers?: readonly Evacuee[];
		/** Profile URL of another evacuee, on the same surface as this page. */
		profileHref: (evacueeId: string) => string;
		readonly: boolean;
		/** The shelter's operation status; `undefined` while it loads or when loading failed. */
		shelterStatus: string | null | undefined;
		/** Explains a switch blocked because the shelter could not be read. */
		shelterLoadFailed?: boolean;
		getAuthorContext: () => AuthorContext;
	} = $props();

	const t = $derived(getTranslation(EVACUEE_PROFILE_I18N, langState.current).privacyCard);
	const consent = $derived(getTranslation(CONSENT_BLOCK_I18N, langState.current));
	const mutation = useSetSearchVisibility();

	const giver = $derived(
		householdMembers.find((member) => member._id === evacuee.consent?.giver_evacuee_id)
	);
	const consentedFor = $derived(
		householdMembers.filter(
			(member) => member._id !== evacuee._id && member.consent?.giver_evacuee_id === evacuee._id
		)
	);
	const toPerson = (person: Evacuee) => ({
		id: person._id,
		name: formatPersonName(person),
		href: profileHref(person._id)
	});
	const visible = $derived(!evacuee.privacy?.search_excluded);
	const closed = $derived(shelterStatus === 'closed');
	const showBlocked = $derived(!visible && !canShowInSearch(shelterStatus));
	let pending = $state<boolean | null>(null);
	const dialogOpen = $derived(pending !== null);
	const needsNotice = $derived(pending !== null && showingNeedsFullNotice(evacuee, pending));

	function confirm() {
		if (pending === null) return;
		const next = pending;
		let ctx: AuthorContext;
		try {
			ctx = getAuthorContext();
		} catch (err) {
			toast.error(err instanceof Error ? err.message : t.noCurrentUser);
			return;
		}
		mutation.mutate(
			{ evacueeId: evacuee._id, visible: next, ctx },
			{
				onSuccess: () => {
					toast.success(next ? t.shownToast : t.hiddenToast);
					pending = null;
				},
				onError: (err) => {
					toast.error(err instanceof Error ? err.message : t.saveFailed);
				}
			}
		);
	}
</script>

<EvacueeProfileCard title={t.title} icon={ShieldCheck} tab="consent">
	<ConsentRecord
		consent={evacuee.consent ?? null}
		searchExcluded={!visible}
		giver={giver && toPerson(giver)}
		consentedFor={consentedFor.map(toPerson)}
	>
		{#snippet searchControl()}
			<Switch
				aria-label={consent.summary.search}
				class="after:-inset-y-3.5"
				disabled={readonly || mutation.isPending || showBlocked}
				bind:checked={() => visible, (next) => (pending = next)}
			/>
		{/snippet}
	</ConsentRecord>
	{#if closed && !visible}
		<p class="mt-3 text-sm text-slate-500">{t.closedShowBlocked}</p>
	{:else if showBlocked && shelterLoadFailed}
		<p class="mt-3 text-sm text-slate-500">{t.shelterLoadFailed}</p>
	{/if}
</EvacueeProfileCard>

<AlertDialog.Root
	bind:open={() => dialogOpen, (open) => !open && !mutation.isPending && (pending = null)}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				{pending ? t.showTitle : t.hideTitle}
			</AlertDialog.Title>
			<AlertDialog.Description>
				{t.confirmDescription}
			</AlertDialog.Description>
		</AlertDialog.Header>
		{#if closed && pending === false}
			<div
				class="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900"
			>
				<TriangleAlert class="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
				<p>{t.closedHideWarning}</p>
			</div>
		{/if}
		{#if needsNotice}
			<div class="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
				<p class="font-semibold text-slate-900">{consent.heading}</p>
				<p class="text-slate-700">{consent.main.full}</p>
				<p class="text-slate-700">{consent.search.full}</p>
				<p class="text-slate-500">
					{t.consentChange(consent.summary.modeFull)}
				</p>
			</div>
		{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={mutation.isPending}>{t.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action
				onclick={(e) => {
					e.preventDefault();
					confirm();
				}}
				disabled={mutation.isPending}
			>
				{mutation.isPending ? t.saving : needsNotice ? t.acknowledgeAndConfirm : t.confirm}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
