<script lang="ts">
	import { untrack } from 'svelte';

	let { useHook }: { useHook: () => unknown } = $props();
	untrack(() => useHook());
</script>
