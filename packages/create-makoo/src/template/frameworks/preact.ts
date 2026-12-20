import { ansi } from '../../terminal';
import { helloWorldStyle } from '../helloWorldStyle';
import type { FrameworkTemplate, InitData, Variant } from '../types';

export const preactTemplate: FrameworkTemplate = {
	color: ansi.magenta,
	dependencies: {
		preact: '^11.3.0'
	},
	devDependencies: {
		esbuild: '^0.28.2',
		vite: '^8.4.3',
		'@preact/preset-vite': '^2.10.6'
	},
	tsDevDependencies: {
		typescript: '^6.0.3',
		'@types/node': '^26.6.12'
	},
	typeCheck: 'tsc -b',
	vitePlugin: {
		import: "import preact from '@preact/preset-vite';",
		call: 'preact()'
	},
	dedupe: ['preact'],
	appFile: (variant: Variant) => `App.${variant === 'ts' ? 'tsx' : 'jsx'}`,
	injectionFiles: preactInjectionFiles,
	logo: 'preact.svg',
	tsconfig: {
		appInclude: ['env.d.ts', 'src/**/*.ts', 'src/**/*.tsx'],
		appCompilerOptions: {
			jsx: 'react-jsx',
			jsxImportSource: 'preact'
		}
	}
};

function preactInjectionFiles(data: InitData): Record<string, string> {
	return {
		[preactTemplate.appFile(data.variant)]: `import { useState } from 'preact/hooks';
import './style.css';
import makooLogo from '../../../assets/makoo-icon.png';
import preactLogo from '../../../assets/preact.svg';

export default function App() {
  const [count, setCount] = useState(0);

  return (
    <section class="makoo-hello-world">
      <div class="hero">
        <img src={preactLogo} class="logo logo-framework" alt="Preact logo" />
        <span class="hero-plus">+</span>
        <img src={makooLogo} class="logo logo-makoo" alt="Makoo logo" />
      </div>

      <div class="content">
        <h1>Makoo</h1>
        <p>
          Edit <code>${preactTemplate.appFile(data.variant)}</code> and save to test HMR.
        </p>
      </div>

      <button type="button" class="counter" onClick={() => setCount((value) => value + 1)}>
        count is {count}
      </button>
    </section>
  );
}
`,
		'style.css': helloWorldStyle({
			logoSize: '88px',
			gradient: '#673ab8, #3c1f7a',
			shadow: 'rgba(103, 58, 184, 0.24)',
			hoverShadow: 'rgba(103, 58, 184, 0.3)'
		})
	};
}
