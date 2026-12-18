<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Mail from '@lucide/svelte/icons/mail';
	import {
		PUBLIC_COOKIE_I18N,
		PUBLIC_FOOTER_I18N,
		PUBLIC_POLICY_I18N,
		PUBLIC_TERM_I18N
	} from '$lib/constants/i18n';
	import { langState } from '$lib/states/i18n.svelte';
	import { getTranslation } from '$lib/utils/i18n';
	import type { PublicFooterLogo } from '$lib/features/public-portal';

	export interface PublicFooterConfig {
		line_oa_url?: string;
		facebook_url?: string;
		footer_logos?: PublicFooterLogo[];
	}

	interface Props {
		configData?: PublicFooterConfig;
		/** Partner-logo band shows on the public home page only (#1730). */
		showPartners?: boolean;
	}

	let { configData, showPartners = false }: Props = $props();

	const pageConfig = $derived(page.data?.configData as PublicFooterConfig | undefined);

	const effectiveConfig = $derived<PublicFooterConfig>({
		line_oa_url: configData?.line_oa_url || pageConfig?.line_oa_url || '',
		facebook_url: configData?.facebook_url || pageConfig?.facebook_url || '',
		footer_logos: configData?.footer_logos ?? pageConfig?.footer_logos ?? []
	});

	const footerLogos = $derived(showPartners ? (effectiveConfig.footer_logos ?? []) : []);
	const logoAlt = (logo: PublicFooterLogo) =>
		langState.current === 'en' && logo.alt_en ? logo.alt_en : logo.alt_th;
	// #1730: primary = 2×6 grid (the BFF already caps it at 12); secondary = scrolling strip.
	const primaryLogos = $derived(footerLogos.filter((logo) => logo.tier !== 'secondary'));
	const secondaryLogos = $derived(footerLogos.filter((logo) => logo.tier === 'secondary'));

	let stripWidth = $state(0);
	let setWidth = $state(0);
	/**
	 * Always scrolling (#1730). The track shifts by one set per loop, so it needs enough copies
	 * after the first to keep the strip full — a few logos get repeated to fill a wide screen.
	 */
	const marquee = $derived(stripWidth > 0 && setWidth > 0);
	const MARQUEE_PX_PER_SECOND = 50;
	const marqueeCopies = $derived(
		Array.from(
			{ length: marquee ? Math.max(1, Math.ceil(stripWidth / setWidth)) : 0 },
			(_, i) => `copy-${i}`
		)
	);
	const marqueeSeconds = $derived(setWidth / MARQUEE_PX_PER_SECOND);

	const hasLineOa = $derived(Boolean(effectiveConfig.line_oa_url?.trim()));
	const hasFacebook = $derived(Boolean(effectiveConfig.facebook_url?.trim()));
	const hasOnlineChannels = $derived(hasLineOa || hasFacebook);

	const t = $derived(getTranslation(PUBLIC_FOOTER_I18N, langState.current));
	const termT = $derived(getTranslation(PUBLIC_TERM_I18N, langState.current));
	const cookieT = $derived(getTranslation(PUBLIC_COOKIE_I18N, langState.current));
	const policyT = $derived(getTranslation(PUBLIC_POLICY_I18N, langState.current));
</script>

<!-- Partner Logos (config:public_portal.footer_logos) — light band above the footer, home page only -->
{#snippet logoCard(logo: PublicFooterLogo)}
	{@const alt = logoAlt(logo)}
	{#snippet logoImage()}
		<img
			src={logo.image_url}
			{alt}
			title={alt}
			loading="lazy"
			class="h-12 w-auto max-w-full object-contain"
		/>
	{/snippet}
	{#if logo.link_url}
		<a
			href={logo.link_url}
			target="_blank"
			rel="noopener noreferrer"
			class="flex h-20 w-full items-center justify-center rounded-xl border border-slate-200/80 bg-white px-3 py-3 shadow-2xs transition-colors hover:border-slate-300 hover:shadow-xs focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 focus-visible:outline-none"
		>
			{@render logoImage()}
			<span class="sr-only">
				({langState.current === 'en' ? 'opens in new tab' : 'เปิดในหน้าต่างใหม่'})</span
			>
		</a>
	{:else}
		<div
			class="flex h-20 w-full items-center justify-center rounded-xl border border-slate-200/80 bg-white px-3 py-3 shadow-2xs"
		>
			{@render logoImage()}
		</div>
	{/if}
{/snippet}

{#snippet stripSet(duplicate: boolean)}
	<ul
		class={['flex shrink-0 gap-3 pr-3 sm:gap-4 sm:pr-4', duplicate && 'marquee-duplicate']}
		aria-hidden={duplicate ? 'true' : undefined}
		inert={duplicate}
	>
		{#each secondaryLogos as logo (logo.id)}
			<li class="w-40 shrink-0">{@render logoCard(logo)}</li>
		{/each}
	</ul>
{/snippet}

{#if footerLogos.length > 0}
	<section
		id="partners"
		aria-labelledby="footer-partners-heading"
		class="scroll-mt-16 border-t border-slate-200/80 bg-[#F8FAFC]"
	>
		<div class="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
			<h2 id="footer-partners-heading" class="text-center text-sm font-semibold text-slate-500">
				{t.partners}
			</h2>
			{#if primaryLogos.length > 0}
				<!-- Primary: equal columns, 6 per row on wide screens (#1730) -->
				<ul
					class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-6"
				>
					{#each primaryLogos as logo (logo.id)}
						<li>{@render logoCard(logo)}</li>
					{/each}
				</ul>
			{/if}
			{#if secondaryLogos.length > 0}
				<!-- Secondary: always auto-scrolling; pauses on hover/focus, still under reduced motion -->
				<h3
					id="footer-project-partners-heading"
					class="mt-6 text-center text-sm font-semibold text-slate-500 sm:mt-8"
				>
					{t.projectPartners}
				</h3>
				<div
					role="group"
					aria-labelledby="footer-project-partners-heading"
					class={['marquee mt-4 overflow-hidden py-1', marquee && 'marquee-active']}
					bind:clientWidth={stripWidth}
					data-testid="footer-partners-strip"
				>
					<div
						class={['flex w-max', marquee ? 'marquee-track' : 'mx-auto']}
						style:--marquee-duration="{marqueeSeconds}s"
						style:--marquee-shift="{setWidth}px"
					>
						<div class="flex shrink-0" bind:clientWidth={setWidth}>
							{@render stripSet(false)}
						</div>
						{#each marqueeCopies as copy (copy)}
							{@render stripSet(true)}
						{/each}
					</div>
				</div>
			{/if}
		</div>
	</section>
{/if}

<footer class="border-t border-[#0A2647] bg-[#0A2647] text-white antialiased">
	<div class="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
		<div class="grid grid-cols-1 gap-8 md:grid-cols-12">
			<!-- Column 1: Platform Branding -->
			<div class="space-y-3 {hasOnlineChannels ? 'md:col-span-5' : 'md:col-span-7'}">
				<div class="flex items-center gap-2.5">
					<img
						src="/logo.png"
						alt="PSU Smart Shelter"
						class="h-8 w-8 shrink-0 rounded-lg object-contain"
					/>
					<h3 class="text-sm font-bold text-white">Smart Shelter Platform</h3>
				</div>
				<div class="flex items-center gap-2 text-xs text-white/80">
					<Mail class="h-3.5 w-3.5 shrink-0 text-white/60" />
					<a
						href="mailto:Thanathip.l@psu.ac.th"
						class="transition-colors hover:text-white hover:underline"
					>
						Thanathip.l@psu.ac.th
					</a>
				</div>
				<p class="text-xs text-white/60">{t.tagline}</p>
			</div>

			<!-- Column 2: Emergency Numbers -->
			<div class="space-y-3 {hasOnlineChannels ? 'md:col-span-4' : 'md:col-span-5'}">
				<h4 class="text-xs font-semibold text-white/80">{t.emergencyNumbers}</h4>
				<div class="space-y-2 text-xs">
					<div
						class="flex items-center justify-between border-b border-white/10 pb-2 text-white/90"
					>
						<div class="flex items-center gap-2">
							<span class="text-xs select-none">🚨</span>
							<span>{t.disasterWarning}</span>
						</div>
						<a href="tel:1784" class="font-mono font-bold text-white hover:underline">1784</a>
					</div>
					<div class="flex items-center justify-between pt-0.5 text-white/90">
						<div class="flex items-center gap-2">
							<span class="text-xs select-none">🚑</span>
							<span>{t.rescueHotline}</span>
						</div>
						<a href="tel:1669" class="font-mono font-bold text-white hover:underline">1669</a>
					</div>
				</div>
			</div>

			<!-- Column 3: Fast Online Channels -->
			{#if hasOnlineChannels}
				<div class="space-y-3 md:col-span-3">
					<h4 class="text-xs font-semibold text-white/80">{t.onlineChannels}</h4>
					<div class="space-y-2">
						{#if hasLineOa}
							<a
								href={effectiveConfig.line_oa_url}
								target="_blank"
								rel="noopener noreferrer"
								class="flex items-center justify-between rounded-lg border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/15"
							>
								<div class="flex items-center gap-2">
									<span class="h-2 w-2 rounded-full bg-emerald-400"></span>
									<span>{t.lineOa}</span>
								</div>
								<ExternalLink class="h-3.5 w-3.5 text-slate-400" />
							</a>
						{/if}
						{#if hasFacebook}
							<a
								href={effectiveConfig.facebook_url}
								target="_blank"
								rel="noopener noreferrer"
								class="flex items-center justify-between rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/15"
							>
								<div class="flex items-center gap-2">
									<span class="h-2 w-2 rounded-full bg-sky-400"></span>
									<span>{t.facebook}</span>
								</div>
								<ExternalLink class="h-3.5 w-3.5 text-slate-400" />
							</a>
						{/if}
					</div>
				</div>
			{/if}
		</div>

		<!-- Bottom Copyright Bar -->
		<div class="mt-8 border-t border-white/10 pt-6 text-center text-xs text-white/60">
			<p>
				{t.copyright}
			</p>
			<p class="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
				<a
					href={resolve('/policy')}
					class="underline-offset-2 transition-colors hover:text-white hover:underline"
				>
					{policyT.footerLink}
				</a>
				<span class="text-white/30" aria-hidden="true">·</span>
				<a
					href={resolve('/term')}
					class="underline-offset-2 transition-colors hover:text-white hover:underline"
				>
					{termT.footerLink}
				</a>
				<span class="text-white/30" aria-hidden="true">·</span>
				<a
					href={resolve('/cookie')}
					class="underline-offset-2 transition-colors hover:text-white hover:underline"
				>
					{cookieT.footerLink}
				</a>
			</p>
		</div>
	</div>
</footer>

<style>
	.marquee-active {
		mask-image: linear-gradient(
			to right,
			transparent,
			black 2rem,
			black calc(100% - 2rem),
			transparent
		);
	}
	.marquee-track {
		animation: footer-marquee var(--marquee-duration) linear infinite;
	}
	.marquee:hover .marquee-track,
	.marquee:focus-within .marquee-track {
		animation-play-state: paused;
	}
	@keyframes footer-marquee {
		to {
			transform: translateX(calc(-1 * var(--marquee-shift)));
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.marquee-active {
			overflow-x: auto;
		}
		.marquee-track {
			animation: none;
		}
		.marquee-track :global(.marquee-duplicate) {
			display: none;
		}
	}
</style>
