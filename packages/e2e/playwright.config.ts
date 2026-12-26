import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: './test',
	fullyParallel: true,
	retries: 0,
	reporter: 'list',
	projects: [
		{
			name: 'unit',
			testMatch: /unit\/.*\.spec\.ts$/
		}
	]
});
