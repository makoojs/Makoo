/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte({ compilerOptions: { runes: true }, configFile: false })],
  resolve: {
    alias: [
      { find: '@makoojs/core', replacement: resolve(import.meta.dirname, 'packages/core/src/index.ts') },
      { find: '@makoojs/vue', replacement: resolve(import.meta.dirname, 'packages/vue/src/index.ts') },
      { find: '@makoojs/react', replacement: resolve(import.meta.dirname, 'packages/react/src/index.ts') },
      { find: '@makoojs/preact', replacement: resolve(import.meta.dirname, 'packages/preact/src/index.ts') },
      { find: '@makoojs/cli', replacement: resolve(import.meta.dirname, 'packages/cli/src/index.ts') },
      { find: /^@makoojs\/svelte$/, replacement: resolve(import.meta.dirname, 'packages/svelte/src/index.ts') },
      {
        find: /^svelte$/,
        replacement: resolve(import.meta.dirname, 'packages/svelte/node_modules/svelte/src/index-client.js'),
      },
      {
        find: /^svelte\/reactivity$/,
        replacement: resolve(import.meta.dirname, 'packages/svelte/node_modules/svelte/src/reactivity/index-client.js'),
      },
      {
        find: /^svelte\/internal\/client$/,
        replacement: resolve(import.meta.dirname, 'packages/svelte/node_modules/svelte/src/internal/client/index.js'),
      },
      {
        find: /^svelte\/internal\/disclose-version$/,
        replacement: resolve(import.meta.dirname, 'packages/svelte/node_modules/svelte/src/internal/disclose-version.js'),
      },
      {
        find: /^svelte\/internal\/init-operations$/,
        replacement: resolve(import.meta.dirname, 'packages/svelte/node_modules/svelte/src/internal/init-operations.js'),
      },
    ],
  },
  test: {
    silent: true,
    environment: 'jsdom',
    include: ['./packages/*/test/**/*.test.ts'],
    coverage: {
      exclude: ['**/dist/**', '**/test/**','.github'],
    },
  },
})
