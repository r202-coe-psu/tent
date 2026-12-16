<script lang="ts">
	/** Test-only stand-in for the map: shows whether the page locked it. */
	let { disabled = false }: { disabled?: boolean } = $props();
</script>

<div data-testid="map-probe" data-disabled={String(disabled)}></div>
