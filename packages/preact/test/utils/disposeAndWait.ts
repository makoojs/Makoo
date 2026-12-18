import type { MakooRuntime } from '@makoojs/core';

/** Disposes the core and resolves once it emits `instance-disposed`, after every injection has settled. */
export function disposeAndWait(core: MakooRuntime): Promise<void> {
	return new Promise((resolve) => {
		core.observe((notice) => {
			if (notice.type === 'instance-disposed') resolve();
		});
		core.dispose();
	});
}
