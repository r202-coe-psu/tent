<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import Plus from '@lucide/svelte/icons/plus';
	import Users from '@lucide/svelte/icons/users';
	import { tick, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import { PUBLIC_BOOKING_FORM_I18N, REGISTRATION_WIZARD_I18N } from '$lib/constants/i18n';
	import {
		blankUnifiedMember,
		type MemberPhotoUploadMode,
		type UnifiedMemberWithMeta,
		type UnifiedRegistrationChannel
	} from '../../domain/unified-registration';
	import type { ThaiDAutofillProfile } from '../../domain/thaid-profile';
	import { applyThaidProfileToMember } from '../../domain/thaid-autofill';
	import {
		evacueeAgeYears,
		formatPersonName,
		STATUS_LABELS,
		type Evacuee
	} from '../../domain/people';
	import UnifiedRegistrationMemberCard from './unified-registration-member-card.svelte';
	import UnifiedRegistrationSection from './unified-registration-section.svelte';
	import ThaidMemberScanDialog from './thaid-member-scan-dialog.svelte';
	import RegistrationWizardMemberList from './registration-wizard-member-list.svelte';

	let {
		members = $bindable<UnifiedMemberWithMeta[]>(),
		memberFieldErrors = {},
		membersError = null,
		validationSeq = 0,
		firstErrorMember = null,
		pending = false,
		mode = 'create',
		channel = 'onsite',
		memberPhotoUpload = 'none',
		shelterCode = '',
		membersSectionDesc,
		isJoiningExistingHousehold = false,
		existingMemberCount = null,
		primaryContactPhone = null,
		thaidEnabled = false,
		existingMembers = [],
		variant = 'section',
		editingIndex = null,
		flagged = new Set<number>(),
		incomplete = new Set<number>(),
		stacked = false,
		pageOpen = $bindable(false),
		onbeginedit,
		onremove,
		onDirty
	}: {
		members: UnifiedMemberWithMeta[];
		memberFieldErrors?: Record<number, Record<string, string>>;
		/** Batch-level error (more than 20 members) — shown under the section header. */
		membersError?: string | null;
		/** Bumped on every failed submit so cards can re-open collapsed sections holding an error. */
		validationSeq?: number;
		/** Member card holding the first error of the last failed submit. */
		firstErrorMember?: number | null;
		pending?: boolean;
		mode?: 'create' | 'report-in';
		channel?: UnifiedRegistrationChannel;
		memberPhotoUpload?: MemberPhotoUploadMode;
		shelterCode?: string;
		membersSectionDesc: string;
		isJoiningExistingHousehold?: boolean;
		/** Count of people already in the household being joined (from match chip). */
		existingMemberCount?: number | null;
		primaryContactPhone?: string | null;
		thaidEnabled?: boolean;
		/** Joining a family: its current members, shown read-only before the new cards. */
		existingMembers?: readonly Evacuee[];
		variant?: 'section' | 'wizard';
		editingIndex?: number | null;
		flagged?: ReadonlySet<number>;
		incomplete?: ReadonlySet<number>;
		/** Wizard below `lg`: list and editor are separate pages. */
		stacked?: boolean;
		/** Stacked wizard: the editor page is showing (the wizard footer reads it). */
		pageOpen?: boolean;
		onbeginedit?: (index: number, isNew: boolean) => void;
		onremove?: (index: number) => void;
		onDirty?: () => void;
	} = $props();

	const t = $derived(getTranslation(PUBLIC_BOOKING_FORM_I18N, langState.current));
	const tw = $derived(getTranslation(REGISTRATION_WIZARD_I18N, langState.current));
	const wizardTitle = $derived(
		channel !== 'public'
			? tw.stepMembers
			: isJoiningExistingHousehold
				? tw.membersTitleJoin
				: tw.membersTitlePublic
	);
	/** Onsite shows the step name alone (#1659 feedback); public keeps its guidance line. */
	const wizardDescription = $derived(
		channel !== 'public'
			? null
			: isJoiningExistingHousehold
				? t.sectionMembersDescJoin
				: tw.membersDescPublic
	);
	const OPEN_PARTS_KEY = 'tent.registration.memberParts';
	function readOpenParts(): string[] {
		try {
			const raw = localStorage.getItem(OPEN_PARTS_KEY);
			const parsed: unknown = raw ? JSON.parse(raw) : [];
			return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
		} catch {
			return [];
		}
	}
	let openParts = $state<string[]>(untrack(() => (variant === 'wizard' ? readOpenParts() : [])));
	$effect(() => {
		if (variant !== 'wizard') return;
		const value = JSON.stringify(openParts);
		try {
			localStorage.setItem(OPEN_PARTS_KEY, value);
		} catch {
			return;
		}
	});
	const editingMember = $derived(
		variant === 'wizard' && editingIndex !== null ? (members[editingIndex] ?? null) : null
	);
	/** Stacked (below `lg`): the wizard shows a list page and a nested editor page. */
	const showMemberPage = $derived(
		variant === 'wizard' && stacked && pageOpen && editingMember !== null
	);

	async function setMemberPage(open: boolean) {
		pageOpen = open;
		if (!stacked) return;
		await tick();
		document.getElementById('unified-members')?.scrollIntoView({ block: 'start' });
	}

	function openMember(index: number) {
		onbeginedit?.(index, false);
		void setMemberPage(true);
	}
	const MEMBERS_ERROR_ID = 'members-limit-error';
	/** Members already in the joined family — new cards are numbered after them. */
	const existingTotal = $derived(existingMembers.length || (existingMemberCount ?? 0));

	const sectionTitle = $derived(
		isJoiningExistingHousehold ? t.sectionMembersJoin : t.sectionMembers
	);
	const sectionDescription = $derived(
		isJoiningExistingHousehold ? t.sectionMembersDescJoin : membersSectionDesc
	);
	const addMemberLabel = $derived(isJoiningExistingHousehold ? t.addMemberJoin : t.addMember);

	// Onsite lists the joined family's members; public only knows how many (from the match chip).
	const knownExistingCount = $derived(existingTotal);

	const membersBadges = $derived.by(() => {
		const unit = t.memberCountUnit ? ` ${t.memberCountUnit}` : '';
		if (isJoiningExistingHousehold) {
			const badges: Array<{ text: string; tone?: 'primary' | 'muted' }> = [];
			if (knownExistingCount > 0) {
				badges.push({
					text: `${t.memberBadgeExisting} ${knownExistingCount}${unit}`,
					tone: 'muted'
				});
			}
			badges.push({
				text: `${t.memberBadgeAddingMore} ${members.length}${unit}`,
				tone: 'primary'
			});
			return badges;
		}
		return [{ text: `${members.length}${unit}`, tone: 'primary' as const }];
	});

	/** Station 1: large families switch member cards via tabs instead of one long scroll. */
	const MEMBER_TABS_MIN = 3;
	const useMemberTabs = $derived(channel === 'onsite' && members.length >= MEMBER_TABS_MIN);

	// Manual tab choice is pinned to the submit it was made after: a new failed submit
	// (new `validationSeq`) jumps to the member with the first error.
	let pickedTab = $state(0);
	let pickedAtSeq = $state(0);
	const activeMemberTab = $derived.by(() => {
		const wanted =
			firstErrorMember !== null && pickedAtSeq !== validationSeq ? firstErrorMember : pickedTab;
		return Math.min(Math.max(wanted, 0), Math.max(members.length - 1, 0));
	});

	function selectMemberTab(index: number) {
		pickedTab = index;
		pickedAtSeq = validationSeq;
	}

	function memberTabLabel(member: UnifiedMemberWithMeta, index: number): string {
		const name = [member.first_name, member.last_name].filter(Boolean).join(' ').trim();
		if (name) return name;
		if (index === 0 && !isJoiningExistingHousehold) return t.primaryContact;
		return `${t.memberNum} ${existingTotal + index + 1}`;
	}

	function hasMemberErrors(index: number): boolean {
		return Object.values(memberFieldErrors[index] ?? {}).some(Boolean);
	}

	function addMember() {
		if (pending) return;
		const newMember: UnifiedMemberWithMeta = {
			...blankUnifiedMember(),
			reporting_in: true
		};
		members = [...members, newMember];
		onDirty?.();
		if (variant === 'wizard') {
			onbeginedit?.(members.length - 1, true);
			void setMemberPage(true);
			return;
		}
		selectMemberTab(members.length - 1);
		void revealMember(members.length - 1);
	}

	/** Bring the new member's card into view and put the cursor in its first text field. */
	async function revealMember(index: number) {
		await tick();
		const card = document.getElementById(
			useMemberTabs ? `member-panel-${index}` : `member-card-${index}`
		);
		if (!card) return;
		card.scrollIntoView({ behavior: 'smooth', block: 'start' });
		card
			.querySelector<HTMLInputElement>(
				'input:not([type="file"]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"])'
			)
			?.focus({ preventScroll: true });
	}

	function removeMember(index: number) {
		if (pending) return;
		if (mode === 'report-in') {
			if (members[index]?._id) return;
		} else {
			if (index === 0 || members.length <= 1) return;
		}
		members = members.filter((_, i) => i !== index);
		onDirty?.();
	}

	let scanDialogOpen = $state(false);
	let targetMemberIndex = $state<number | null>(null);

	function handleAddMemberViaThaiD() {
		if (pending) return;
		const newMember: UnifiedMemberWithMeta = {
			...blankUnifiedMember(),
			reporting_in: true
		};
		members = [...members, newMember];
		targetMemberIndex = members.length - 1;
		scanDialogOpen = true;
		onDirty?.();
		if (variant === 'wizard') {
			onbeginedit?.(members.length - 1, true);
			void setMemberPage(true);
		}
	}

	function handleOpenScanForMember(index: number) {
		if (pending) return;
		targetMemberIndex = index;
		scanDialogOpen = true;
	}

	function handleMemberScanned(profile: ThaiDAutofillProfile) {
		const target = targetMemberIndex;
		if (target === null || !members[target]) return;
		const filled = applyThaidProfileToMember(members[target], profile);
		members = members.map((m, i) => (i === target ? filled : m));
		onDirty?.();
		toast.success(t.thaidFetchedToast(formatPersonName(filled) || t.thaidScanMemberN(target + 1)));
	}
</script>

{#snippet existingMembersInfo()}
	{#if existingMembers.length > 0}
		<section
			aria-labelledby="existing-members-title"
			class="mb-4 space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3"
		>
			<h3 id="existing-members-title" class="text-sm font-semibold text-foreground">
				{t.onsiteExistingMembersTitle(existingMembers.length)}
			</h3>
			<ul class="grid gap-2 sm:grid-cols-2">
				{#each existingMembers as existing, i (existing._id)}
					{@const age = evacueeAgeYears(existing)}
					<li class="rounded-lg border border-border/60 bg-card p-2.5 text-xs">
						<div class="flex items-start justify-between gap-2">
							<p class="font-semibold text-foreground">
								{i + 1}. {formatPersonName(existing)}
								{#if existing.nickname}
									<span class="font-normal text-muted-foreground">({existing.nickname})</span>
								{/if}
							</p>
							<span
								class="shrink-0 rounded-full bg-muted px-2 py-0.5 text-2xs text-muted-foreground"
							>
								{STATUS_LABELS[existing.current_stay.status] ?? existing.current_stay.status}
							</span>
						</div>
						<p class="mt-1 text-muted-foreground">
							{existing.gender === 'male'
								? t.genderMale
								: existing.gender === 'female'
									? t.genderFemale
									: t.genderUnspecified}
							{#if age != null}· {t.ageYears(age)}{/if}
							{#if (existing.vulnerable_groups?.length ?? 0) > 0}
								· {t.vulnerableCount(existing.vulnerable_groups.length)}
							{/if}
						</p>
					</li>
				{/each}
			</ul>
			<p class="text-2xs text-muted-foreground">
				{t.onsiteExistingMembersHint}
			</p>
		</section>
		<h3 class="mb-2 text-sm font-semibold text-foreground">{t.newMembersTitle}</h3>
	{/if}

	{#if isJoiningExistingHousehold && existingMembers.length === 0 && knownExistingCount > 0}
		<div
			class="mb-3 rounded-xl border border-border/70 bg-muted/30 p-3 sm:p-3.5"
			role="status"
			aria-live="polite"
		>
			<p class="text-sm font-semibold text-foreground">
				{t.existingMembersCount(knownExistingCount)}
			</p>
			<p class="mt-1 text-xs leading-relaxed text-muted-foreground">{t.existingMembersHint}</p>
		</div>
	{/if}
{/snippet}

{#snippet wizardEditor()}
	{#key editingMember?.form_key ?? editingIndex}
		<UnifiedRegistrationMemberCard
			bind:member={
				() => members[editingIndex!]!,
				(v) => {
					members[editingIndex!] = v;
					members = [...members];
				}
			}
			index={editingIndex!}
			canRemove={mode === 'report-in' ? !members[editingIndex!]?._id : editingIndex! > 0}
			{mode}
			onReportingInChange={(reportingIn) => {
				if (members[editingIndex!]) {
					members[editingIndex!].reporting_in = reportingIn;
					members = [...members];
					onDirty?.();
				}
			}}
			disabled={pending}
			photoUpload={memberPhotoUpload}
			shelterCode={shelterCode.trim()}
			{channel}
			excludeIds={members.map((m) => m._id).filter((id): id is string => Boolean(id))}
			fieldErrors={memberFieldErrors[editingIndex!]}
			{validationSeq}
			{isJoiningExistingHousehold}
			numberOffset={existingTotal}
			primaryContactPhone={isJoiningExistingHousehold
				? primaryContactPhone
				: (members[0]?.phone ?? null)}
			layout="chips"
			positionLabel=""
			bind:openParts
			onRemove={() => {
				onremove?.(editingIndex!);
				void setMemberPage(false);
			}}
			onScanThaiD={thaidEnabled ? () => handleOpenScanForMember(editingIndex!) : undefined}
		/>
	{/key}
{/snippet}

{#snippet wizardHeader()}
	<div class="flex items-start justify-between gap-3">
		<div>
			<h2 class="text-xl font-bold text-slate-900 sm:text-2xl">{wizardTitle}</h2>
			{#if wizardDescription}
				<p class="mt-1 text-base text-slate-600">{wizardDescription}</p>
			{/if}
		</div>
		<span
			class="inline-flex shrink-0 items-center rounded-full border border-domain-registration-border bg-domain-registration-subtle px-2.5 py-0.5 text-xs font-semibold text-domain-registration-text tabular-nums"
		>
			{tw.peopleCount(existingTotal + members.length)}
		</span>
	</div>
{/snippet}

{#snippet wizardExtras()}
	{#if channel === 'public' && thaidEnabled}
		<Button
			type="button"
			variant="outline"
			disabled={pending}
			onclick={handleAddMemberViaThaiD}
			class="min-h-11 w-full gap-2 rounded-xl text-sm font-semibold"
		>
			<img src="/thaid-logo.png" alt="" class="size-5 rounded object-contain" />
			<span>{t.thaidAddMember}</span>
		</Button>
	{/if}
{/snippet}

{#snippet wizardList()}
	<RegistrationWizardMemberList
		{members}
		editingIndex={stacked ? null : editingIndex}
		numberOffset={existingTotal}
		{flagged}
		{incomplete}
		isJoining={isJoiningExistingHousehold}
		disabled={pending}
		onedit={openMember}
	/>
{/snippet}

{#snippet wizardAddButton()}
	<Button
		type="button"
		variant="outline"
		disabled={pending}
		onclick={addMember}
		aria-invalid={membersError ? true : undefined}
		aria-describedby={membersError ? MEMBERS_ERROR_ID : undefined}
		class="min-h-11 w-full gap-1.5 rounded-xl border-dashed text-sm font-semibold"
	>
		<Plus class="size-4" aria-hidden="true" />
		{addMemberLabel}
	</Button>
{/snippet}

{#if variant === 'wizard' && showMemberPage}
	<div
		id="unified-members"
		class="flex scroll-mt-[calc(var(--registration-sticky-top,0px)+1rem)] flex-col gap-4"
	>
		<button
			type="button"
			onclick={() => setMemberPage(false)}
			class="inline-flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-md pr-3 text-sm font-semibold text-slate-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
		>
			<ChevronLeft class="size-4" aria-hidden="true" />
			{tw.backToMemberList}
		</button>
		{@render wizardEditor()}
	</div>
{:else if variant === 'wizard'}
	<div
		id="unified-members"
		class="scroll-mt-[calc(var(--registration-sticky-top,0px)+1rem)] space-y-4"
	>
		{@render wizardHeader()}
		{@render existingMembersInfo()}
		{#if membersError}
			<p id={MEMBERS_ERROR_ID} class="text-sm font-medium text-destructive">{membersError}</p>
		{/if}
		<div class="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
			<div class="space-y-2">
				{@render wizardList()}
				{@render wizardAddButton()}
				{@render wizardExtras()}
			</div>
			{#if !stacked}
				<div class="min-w-0">
					{#if editingMember && editingIndex !== null}
						{@render wizardEditor()}
					{:else}
						<p
							class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600"
						>
							{tw.selectMemberHint}
						</p>
					{/if}
				</div>
			{/if}
		</div>
	</div>
{:else}
	<UnifiedRegistrationSection
		id="unified-members"
		title={sectionTitle}
		description={sectionDescription}
		badges={membersBadges}
		icon={Users}
		bodyClass="none"
		tone="teal"
	>
		{@render existingMembersInfo()}
		{#if membersError}
			<p id={MEMBERS_ERROR_ID} class="mb-3 text-sm font-medium text-destructive">{membersError}</p>
		{/if}

		{#if useMemberTabs}
			<div
				role="tablist"
				aria-label={t.memberTabsAria}
				class="mb-4 flex flex-wrap gap-1.5 border-b border-slate-200 pb-2 sm:flex-nowrap sm:overflow-x-auto"
			>
				{#each members as member, index (member._id ?? index)}
					{@const selected = index === activeMemberTab}
					<button
						type="button"
						role="tab"
						id="member-tab-{index}"
						aria-selected={selected}
						aria-controls="member-panel-{index}"
						onclick={() => selectMemberTab(index)}
						class="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none {selected
							? 'border-[#0A2647] bg-[#0A2647] text-white'
							: 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}"
					>
						<span class="tabular-nums">{index + 1}.</span>
						<span class="max-w-40 text-left break-words sm:truncate"
							>{memberTabLabel(member, index)}</span
						>
						{#if hasMemberErrors(index)}
							<span
								class="rounded-full border border-red-200 bg-red-50 px-1.5 text-xs font-semibold text-red-900"
								>{t.memberHasErrors}</span
							>
						{/if}
					</button>
				{/each}
			</div>
		{/if}

		<div class="space-y-4">
			{#each [...members.keys()] as index (index)}
				<!-- Hidden (not unmounted) so every card keeps its state while switching tabs -->
				<div
					id={useMemberTabs ? `member-panel-${index}` : `member-card-${index}`}
					data-registration-item={channel === 'public' && existingTotal + members.length > 1
						? 'member'
						: undefined}
					data-registration-index={existingTotal + index + 1}
					data-registration-total={existingTotal + members.length}
					role={useMemberTabs ? 'tabpanel' : undefined}
					aria-labelledby={useMemberTabs ? `member-tab-${index}` : undefined}
					class={useMemberTabs && index !== activeMemberTab ? 'hidden' : undefined}
				>
					<UnifiedRegistrationMemberCard
						bind:member={
							() => members[index]!,
							(v) => {
								members[index] = v;
								members = [...members];
							}
						}
						{index}
						canRemove={mode === 'report-in' ? !members[index]?._id : index > 0}
						{mode}
						onReportingInChange={(reportingIn) => {
							if (members[index]) {
								members[index].reporting_in = reportingIn;
								members = [...members];
								onDirty?.();
							}
						}}
						disabled={pending}
						photoUpload={memberPhotoUpload}
						shelterCode={shelterCode.trim()}
						{channel}
						excludeIds={members.map((m) => m._id).filter((id): id is string => Boolean(id))}
						fieldErrors={memberFieldErrors[index]}
						{validationSeq}
						{isJoiningExistingHousehold}
						numberOffset={existingTotal}
						sequenceTotal={channel === 'public' ? existingTotal + members.length : undefined}
						primaryContactPhone={isJoiningExistingHousehold
							? primaryContactPhone
							: (members[0]?.phone ?? null)}
						onRemove={() => removeMember(index)}
						onScanThaiD={thaidEnabled ? () => handleOpenScanForMember(index) : undefined}
					/>
				</div>
			{/each}
		</div>

		<!-- Below the last member, so adding the next person never needs a scroll back up -->
		<div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
			{#if channel === 'public' && thaidEnabled}
				<Button
					type="button"
					variant="outline"
					disabled={pending}
					onclick={handleAddMemberViaThaiD}
					class="h-11 w-full gap-2 rounded-xl border-primary/30 text-sm font-semibold text-primary hover:bg-primary/10 sm:w-auto"
				>
					<img src="/thaid-logo.png" alt="" class="size-5 rounded object-contain" />
					<span>{t.thaidAddMember}</span>
				</Button>
			{/if}
			<Button
				type="button"
				variant="outline"
				disabled={pending}
				onclick={addMember}
				aria-invalid={membersError ? true : undefined}
				aria-describedby={membersError ? MEMBERS_ERROR_ID : undefined}
				class="h-11 w-full gap-1.5 rounded-xl border-transparent bg-[#0284C7] text-sm font-semibold text-white shadow-2xs hover:bg-[#0369A1] hover:text-white focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 sm:w-auto"
			>
				<Plus class="size-4" />
				{addMemberLabel}
			</Button>
		</div>
	</UnifiedRegistrationSection>
{/if}

{#if thaidEnabled}
	<ThaidMemberScanDialog
		bind:open={scanDialogOpen}
		memberLabel={targetMemberIndex !== null
			? t.thaidScanMemberN(targetMemberIndex + 1)
			: t.thaidScanFamilyMember}
		onscanned={handleMemberScanned}
	/>
{/if}
