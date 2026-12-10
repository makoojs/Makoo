<script lang="ts">
	import { useAttachedListener } from '../../src';

	const listener = useAttachedListener('play');
</script>

<p>{listener.status}</p>
