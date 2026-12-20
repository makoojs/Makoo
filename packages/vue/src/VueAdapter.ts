import { coreErrors, type MountAdapter } from '@makoojs/core';
import { type App, type Component, createApp } from 'vue';
import { componentContextKey } from './composables';
import { vueErrors } from './error';
import { VuePlugin } from './VuePlugin';

/** The Vue app created for one component mount. */
export type VueMountHandle = App<Element>;
/** Any Vue component accepted by `createApp`. */
export type VueMountComponent = Component;
/** Root props passed to the component as-is; reactive values keep Vue reactivity. */
export type VueMountProps = Record<string, unknown>;

/** The Vue component adapter. */
export type VueMountAdapter = MountAdapter<VueMountComponent, VueMountProps, VueMountHandle>;

/** First error raised while the adapter mounts or unmounts an app; present only during that call. */
const lifecycleErrorsByApp = new WeakMap<App<Element>, unknown[]>();

/**
 * The shared Vue component adapter. Each mount creates its own Vue app, installs the plugins
 * registered with {@link VuePlugin}, and makes the Makoo composables available inside it.
 *
 * @example
 * ```ts
 * makoo.apply([inject({ name: 'app', injectAt: '#app', adapter: vueAdapter, component: App })]);
 * ```
 */
export const vueAdapter: VueMountAdapter = {
	async mount({ component, props, injection, container, listener }) {
		const app = createApp(component, props ?? null);
		app.provide(componentContextKey, { injection, listener });
		for (const plugin of VuePlugin.getPlugins()) app.use(plugin);

		const pluginErrorHandler = app.config.errorHandler;
		app.config.errorHandler = (error, instance, info) => {
			const lifecycleErrors = lifecycleErrorsByApp.get(app);
			if (lifecycleErrors?.length === 0) lifecycleErrors.push(error);
			else if (pluginErrorHandler) pluginErrorHandler(error, instance, info);
			// @ts-expect-error -- process.env.NODE_ENV is replaced by the consumer's bundler
			else if (process.env.NODE_ENV === 'production') console.error(error);
			else reportError(error);
		};

		const mountErrors: unknown[] = [];
		lifecycleErrorsByApp.set(app, mountErrors);
		try {
			app.mount(container);
		} catch (cause) {
			lifecycleErrorsByApp.delete(app);
			// Vue has no way to unmount a tree whose mount threw past the error handler.
			throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
				details: { name: injection.name },
				cause,
				errors: [vueErrors.createRecorded('MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED')]
			});
		}
		if (mountErrors.length === 0) {
			lifecycleErrorsByApp.delete(app);
			return app;
		}

		const cleanupErrors: unknown[] = [];
		lifecycleErrorsByApp.set(app, cleanupErrors);
		try {
			app.unmount();
		} catch (error) {
			cleanupErrors.push(error);
		}
		lifecycleErrorsByApp.delete(app);
		if (cleanupErrors.length > 0) {
			throw coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
				details: { name: injection.name },
				cause: mountErrors[0],
				errors: [cleanupErrors[0]]
			});
		}
		throw mountErrors[0];
	},
	async unmount(app) {
		const unmountErrors: unknown[] = [];
		lifecycleErrorsByApp.set(app, unmountErrors);
		try {
			app.unmount();
		} finally {
			lifecycleErrorsByApp.delete(app);
		}
		if (unmountErrors.length > 0) throw unmountErrors[0];
	}
};
