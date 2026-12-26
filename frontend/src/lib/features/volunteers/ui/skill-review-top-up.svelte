<script lang="ts">
	/**
	 * Progress strip on the `volunteer_skills` catalog page (CR-281 part E). A skill that becomes
	 * controlled needs a `pending` review entry on every volunteer who holds it, or they are missing
	 * from "รอตรวจอาสา". The host calls `afterSave()`; a run that did not finish leaves "เติมต่อ".
	 */
	import { untrack } from 'svelte';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { Button } from '$lib/components/ui/button/index.js';
	import { resolveShelterCode } from '$lib/db/shelter';
	import { useShelters } from '$lib/features/shelters';
	import { volunteerKeys } from '../application/queries';
	import { SkillReviewTopUpRun } from '../application/skill-review-top-up.svelte';

	let { scope }: { scope: 'shelter' | 'global' } = $props();

	const queryClient = useQueryClient();
	const sheltersQuery = useShelters();
	const shelterCode = $derived(scope === 'shelter' ? resolveShelterCode() : null);

	async function targetShelters(): Promise<readonly string[]> {
		if (scope === 'shelter') return shelterCode ? [shelterCode] : [];
		// The central catalog is in force in every shelter; each one's own switches are read per run.
		const shelters = sheltersQuery.data ?? (await sheltersQuery.refetch()).data;
		if (!shelters) throw new Error('อ่านรายชื่อศูนย์ไม่สำเร็จ');
		return shelters.map((shelter) => shelter.code);
	}
	// One run per shelter: switching shelters must not show the other one's progress.
	const run = $derived.by(() => {
		void shelterCode;
		return new SkillReviewTopUpRun(targetShelters);
	});

	$effect(() => {
		const current = run;
		untrack(() => void current.check());
	});

	async function fill() {
		const filled = await run.run();
		if (filled === null) {
			toast.error('เติมรายการรอตรวจทักษะให้อาสาไม่ครบ กด "เติมต่อ" เพื่อทำต่อ');
		} else if (filled > 0) {
			toast.success(`เติมรายการรอตรวจทักษะให้อาสา ${filled} คนแล้ว`);
		}
		void queryClient.invalidateQueries({ queryKey: volunteerKeys.all });
	}

	export function afterSave(): Promise<void> {
		return fill();
	}
</script>

{#if run.phase === 'running'}
	<p
		role="status"
		class="mb-3 flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900"
	>
		<LoaderCircle class="h-4 w-4 shrink-0 animate-spin" />
		กำลังเติมรายการรอตรวจทักษะ: เติมแล้ว {run.filled} จาก {run.total} คน กรุณาอย่าเพิ่งปิดหน้านี้
	</p>
{:else if run.phase === 'missing' || run.phase === 'failed'}
	<div
		role="alert"
		class="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
	>
		<div class="min-w-0">
			<p>
				{#if run.phase === 'missing'}
					มีอาสา {run.total} คนที่มีทักษะควบคุมแต่ยังไม่มีรายการรอตรวจ จึงยังไม่ขึ้นในกลุ่ม "รอตรวจอาสา"
				{:else}
					เติมรายการรอตรวจทักษะยังไม่ครบ: เติมแล้ว {run.filled} จาก {run.total} คน
				{/if}
			</p>
			{#if run.message}<p class="text-xs">{run.message}</p>{/if}
		</div>
		<Button size="sm" variant="outline" onclick={fill}>เติมต่อ</Button>
	</div>
{:else if run.phase === 'check_failed'}
	<div
		role="alert"
		class="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive"
	>
		<p>ตรวจไม่ได้ว่ามีอาสาที่ยังไม่มีรายการรอตรวจทักษะหรือไม่: {run.message}</p>
		<Button size="sm" variant="outline" onclick={() => run.check()}>ตรวจอีกครั้ง</Button>
	</div>
{/if}
