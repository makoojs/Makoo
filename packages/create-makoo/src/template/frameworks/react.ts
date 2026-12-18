import { ansi } from '../../terminal';
import { helloWorldStyle } from '../helloWorldStyle';
import type { FrameworkTemplate, InitData, Variant } from '../types';

export const reactTemplate: FrameworkTemplate = {
	color: ansi.cyan,
	dependencies: {
		react: '^19.3.1',
		'react-dom': '^19.3.1'
	},
	devDependencies: {
		esbuild: '^0.28.2',
		vite: '^8.4.3',
		'@vitejs/plugin-react': '^6.3.1'
	},
	tsDevDependencies: {
		typescript: '^6.0.3',
		'@types/node': '^26.6.12',
		'@types/react': '^19.3.3',
		'@types/react-dom': '^19.3.0'
	},
	typeCheck: 'tsc -b',
	vitePlugin: {
		import: "import react from '@vitejs/plugin-react';",
		call: 'react()'
	},
	dedupe: ['react', 'react-dom'],
	externalGlobals: {
		cliImports: [],
		code: `        // Uses the third-party umd-react package because React 19 and related
        // react-dom packages no longer ship official UMD builds. That package
        // squishes ReactDOM and ReactDOMClient back into the same ReactDOM
        // global for backward compatibility, so react-dom/client also resolves
        // to the ReactDOM UMD build here. If you want to use React, prefer
        // React 18 or a third-party UMD package.
        build: {
          externalGlobals: {
            react: [
              'React',
              () => 'https://unpkg.com/umd-react/dist/react.production.min.js'
            ],
            'react-dom': [
              'ReactDOM',
              () => 'https://unpkg.com/umd-react/dist/react-dom.production.min.js'
            ],
            'react-dom/client': [
              'ReactDOM',
              () => 'https://unpkg.com/umd-react/dist/react-dom.production.min.js'
            ]
          }
        },`
	},
	appFile: (variant: Variant) => `App.${variant === 'ts' ? 'tsx' : 'jsx'}`,
	injectionFiles: reactInjectionFiles,
	logo: 'react.svg',
	tsconfig: {
		appInclude: ['env.d.ts', 'src/**/*.ts', 'src/**/*.tsx'],
		appCompilerOptions: {
			jsx: 'react-jsx'
		}
	}
};

function reactInjectionFiles(data: InitData): Record<string, string> {
	return {
		[reactTemplate.appFile(data.variant)]: `import { useState } from 'react';
import './style.css';
import makooLogo from '../../../assets/makoo-icon.png';
import reactLogo from '../../../assets/react.svg';

export default function App() {
  const [count, setCount] = useState(0);

  return (
    <section className="makoo-hello-world">
      <div className="hero">
        <img src={reactLogo} className="logo logo-framework" alt="React logo" />
        <span className="hero-plus">+</span>
        <img src={makooLogo} className="logo logo-makoo" alt="Makoo logo" />
      </div>

      <div className="content">
        <h1>Makoo</h1>
        <p>
          Edit <code>${reactTemplate.appFile(data.variant)}</code> and save to test HMR.
        </p>
      </div>

      <button type="button" className="counter" onClick={() => setCount((value) => value + 1)}>
        count is {count}
      </button>
    </section>
  );
}
`,
		'style.css': helloWorldStyle({
			logoSize: '88px',
			gradient: '#61dafb, #2563eb',
			shadow: 'rgba(37, 99, 235, 0.22)',
			hoverShadow: 'rgba(37, 99, 235, 0.28)'
		})
	};
}
