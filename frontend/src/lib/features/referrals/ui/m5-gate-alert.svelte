<script lang="ts">
	import { IntegrationGateAlert, type M5State } from '$lib/features/integrations';
	import { M5_GATE_MESSAGES } from './referral.m5.ui';

	let {
		state,
		checking = false,
		onRetry
	}: {
		state: Exclude<M5State, 'ready'>;
		checking?: boolean;
		onRetry: () => void;
	} = $props();

	// CR-274 D-5b: only the send is off — drafts still save, and the tracking channel is the fallback.
	const description =
		'ส่งเข้าระบบส่งต่อผู้ป่วยไม่ได้ในตอนนี้ บันทึกร่างไว้ก่อนได้ หรือประสานโรงพยาบาลเองแล้วเลือกช่องทาง "บันทึกติดตาม (ประสานเอง)"';
</script>

<IntegrationGateAlert title={M5_GATE_MESSAGES[state]} {description} {checking} {onRetry} />
