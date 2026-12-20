<script lang="ts">
	import { onDestroy } from 'svelte';

	let { failure }: { failure: Error } = $props();

	onDestroy(() => {
		throw failure;
	});
</script>

<p>destroy thrower</p>
