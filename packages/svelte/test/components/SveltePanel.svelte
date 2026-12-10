<script lang="ts">
	import type { MountedInjection } from '@makoojs/core';
	import { untrack } from 'svelte';
	import {
		type SvelteListener,
		useAttachedListener,
		useInjection,
		useListener
	} from '../../src';

	let {
		title,
		attachedName,
		secondAttachedName,
		standaloneName,
		removeComponent,
		reportInjection,
		reportListener
	}: {
		title?: string;
		attachedName?: string;
		secondAttachedName?: string;
		standaloneName?: string;
		removeComponent?: boolean;
		reportInjection?: (injection: MountedInjection) => void;
		reportListener?: (listener: SvelteListener) => void;
	} = $props();

	const injection = useInjection();
	untrack(() => reportInjection?.(injection));
	const attached = untrack(() =>
		attachedName === undefined ? undefined : useAttachedListener(attachedName)
	);
	const secondAttached = untrack(() =>
		secondAttachedName === undefined ? undefined : useAttachedListener(secondAttachedName)
	);
	const listener = untrack(() =>
		standaloneName === undefined ? undefined : useListener(standaloneName)
	);
	if (listener !== undefined) untrack(() => reportListener?.(listener));
</script>

{#if title !== undefined}
	<p id="title">{title}</p>
{/if}

{#if attached !== undefined}
	<p id="attached">{attached.status}</p>
{/if}

{#if secondAttached !== undefined}
	<p id="second-attached">{secondAttached.status}</p>
{/if}

{#if listener !== undefined}
	<p id="standalone">{listener.status}:{listener.lastError?.code ?? 'none'}</p>
{/if}

<button type="button" onclick={injection.stop}>stop</button>

{#if removeComponent && injection.kind === 'component'}
	<button type="button" onclick={injection.remove}>remove</button>
{/if}
