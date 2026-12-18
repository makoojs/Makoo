import { defineProject } from 'vitest/config';

export default defineProject({
	root: import.meta.dirname,
	test: {
		name: 'create-makoo',
		environment: 'jsdom',
		include: ['test/**/*.test.ts']
	}
});
