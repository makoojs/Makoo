import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    silent: true,
    projects: ['packages/*/vitest.config.ts'],
    coverage: {
      exclude: ['**/dist/**', '**/test/**', '.github']
    },
  }
})
