import { coreErrors } from '../error/coreErrors';
import type { MountAdapter } from './types';

/** Written by makoo() on exported components at build time; the key is shared with @makoojs/cli. */
const adapterTagKey = Symbol.for('makoo.adapter');

export type UnresolvedAdapterTag =
	| {
			readonly status: 'ambiguous';
			readonly frameworks: readonly string[];
			readonly file: string;
	  }
	| { readonly status: 'unsupported'; readonly framework: string; readonly file: string }
	| {
			readonly status: 'not-installed';
			readonly framework: string;
			readonly package: string;
			readonly file: string;
	  };

export type AdapterTag =
	| {
			readonly status: 'resolved';
			readonly framework: string;
			readonly file: string;
			readonly adapter: MountAdapter;
	  }
	| UnresolvedAdapterTag;

/** The declared `adapter`, or else the one makoo() tagged on `component`. */
export function resolveAdapter<TComponent, TProps>(declaration: {
	readonly name: string;
	readonly adapter?: MountAdapter<TComponent, TProps>;
	readonly component: unknown;
}): MountAdapter<TComponent, TProps> {
	if (declaration.adapter) return declaration.adapter;
	const tag = (declaration.component as { [adapterTagKey]?: AdapterTag } | null | undefined)?.[
		adapterTagKey
	];
	if (tag?.status === 'resolved') return tag.adapter as MountAdapter<TComponent, TProps>;
	throw coreErrors.createThrowable('MAKOO_ADAPTER_UNRESOLVED', {
		details: { name: declaration.name, ...(tag ?? { status: 'untagged' }) }
	});
}
