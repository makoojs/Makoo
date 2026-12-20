import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const assetDir = join(currentDir, '../assets');
const repoRoot = join(currentDir, '../../..');

export function resolveAssetRoot(): string {
	if (existsSync(assetDir)) return assetDir;
	throw new Error('[makoo] Template assets directory not found.');
}

function resolveRepoRoot(): string {
	if (existsSync(join(repoRoot, 'pnpm-workspace.yaml'))) return repoRoot;
	throw new Error('[makoo] Repository root not found.');
}

// Local dependency mode (MAKOO_DEBUG_LOCAL_DEPS): links the scaffold to this repository's packages.
export function resolveLocalPackagePath(packageName: string): string {
	return join(resolveRepoRoot(), 'packages', packageName).replace(/\\/g, '/');
}
