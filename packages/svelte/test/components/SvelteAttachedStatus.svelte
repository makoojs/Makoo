<script lang="ts">
	import { useAttachedListener } from '../../src';

	let { id, name }: { id: string; name: string } = $props();
	const listener = useAttachedListener(() => name);
</script>

<p {id}>{listener.status}</p>
