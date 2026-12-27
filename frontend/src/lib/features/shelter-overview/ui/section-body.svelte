<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { SectionState } from '../application/overview.svelte';
	import { TEXT_LINK } from './styles';

	let {
		state,
		children,
		skeletonClass = 'h-24'
	}: {
		state: SectionState<T>;
		children: Snippet<[T]>;
		skeletonClass?: string;
	} = $props();
</script>

{#if state.status === 'loading'}
	<div aria-busy="true" class="mt-3">
		<span class="sr-only">กำลังโหลด</span>
		<Skeleton class="w-full {skeletonClass}" />
	</div>
{:else if state.status === 'error'}
	<div role="alert" class="mt-3 text-sm text-slate-700">
		<p>โหลดข้อมูลไม่สำเร็จ</p>
		<button type="button" class={TEXT_LINK} onclick={state.retry}>
			<RotateCw class="h-4 w-4" aria-hidden="true" />
			ลองใหม่
		</button>
	</div>
{:else}
	{@render children(state.data)}
{/if}
