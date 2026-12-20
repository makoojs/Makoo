<script lang="ts">
	import { useAttachedListener, useListener } from '../../src';

	let {
		initialAttachedName,
		initialStandaloneName,
		switchAttachedTo = 'mute',
		switchStandaloneTo = 'early'
	}: {
		initialAttachedName?: string;
		initialStandaloneName?: string;
		switchAttachedTo?: string;
		switchStandaloneTo?: string;
	} = $props();
	let attachedName = $state('play');
	let standaloneName = $state('late');

	const attached = useAttachedListener(() => initialAttachedName ?? attachedName);
	const listener = useListener(() => initialStandaloneName ?? standaloneName);
</script>

<p id="attached">{attached.name}:{attached.status}</p>
<p id="standalone">{listener.name}:{listener.status}</p>
<button
	id="switch"
	type="button"
	onclick={() => {
		attachedName = switchAttachedTo;
		standaloneName = switchStandaloneTo;
	}}
>
	switch
</button>
<button id="stop" type="button" onclick={() => listener.stop()}>stop</button>
