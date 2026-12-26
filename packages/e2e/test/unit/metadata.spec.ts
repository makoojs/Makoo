import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
	assertTargetMatches,
	parseUserscript,
	readUserscript,
	urlMatchesUserscript
} from '../../src/userscript/metadata.ts';
import { withTempDir } from '../utils/tempDir.ts';

const SAMPLE_SCRIPT = `// ==UserScript==
// @name:zh-CN  中文名
// @name        Makoo Demo Script
// @name        Duplicate Name Ignored
// @match       http://127.0.0.1/*
// @match       https://*.Example.com/app/*
// @match:foo   https://ignored.test/*
// @include     http://localhost:4173/special/*
// @grant       GM_getValue
// @grant       GM_setValue
// @run-at      document-idle
// ==/UserScript==

console.log('demo');
`;

test('parseUserscript extracts metadata fields, keeps the first @name, and ignores localized directives', () => {
	const parsed = parseUserscript(SAMPLE_SCRIPT, 'abc123');
	expect(parsed.name).toBe('Makoo Demo Script');
	expect(parsed.matches).toEqual(['http://127.0.0.1/*', 'https://*.Example.com/app/*']);
	expect(parsed.includes).toEqual(['http://localhost:4173/special/*']);
	expect(parsed.grants).toEqual(['GM_getValue', 'GM_setValue']);
	expect(parsed.runAt).toBe('document-idle');
	expect(parsed.sourceHash).toBe('abc123');
});

test('parseUserscript accepts tight delimiter spacing and CRLF line endings', () => {
	const crlfScript =
		'//==UserScript==\r\n// @name CRLF Script\r\n// @match http://127.0.0.1/*\r\n//==/UserScript==\r\n';
	const parsed = parseUserscript(crlfScript, 'h');
	expect(parsed.name).toBe('CRLF Script');
	expect(parsed.matches).toEqual(['http://127.0.0.1/*']);
});

test('parseUserscript throws install StageError when metadata block is missing or reversed', async () => {
	await expect(async () => parseUserscript('console.log(1);', 'h')).rejects.toMatchObject({
		name: 'StageError',
		stage: 'install',
		code: 'MAKOO_E2E_USERSCRIPT_METADATA_MISSING'
	});

	await expect(async () =>
		parseUserscript('// ==/UserScript==\n// @name Reversed\n// ==UserScript==', 'h')
	).rejects.toMatchObject({
		name: 'StageError',
		stage: 'install',
		code: 'MAKOO_E2E_USERSCRIPT_METADATA_MISSING'
	});
});

test('parseUserscript throws install StageError when @name is missing', async () => {
	await expect(async () =>
		parseUserscript(
			'// ==UserScript==\n// @name:zh-CN 仅本地化名\n// @match http://127.0.0.1/*\n// ==/UserScript==',
			'h'
		)
	).rejects.toMatchObject({
		name: 'StageError',
		stage: 'install',
		code: 'MAKOO_E2E_USERSCRIPT_NAME_MISSING'
	});
});

test('readUserscript computes SHA-256 content hash from disk', async () => {
	await withTempDir('makoo-e2e-meta-', async (dir) => {
		const file = path.join(dir, 'sample.user.js');
		await writeFile(file, SAMPLE_SCRIPT, 'utf8');

		const parsed = await readUserscript(file);
		const expectedHash = createHash('sha256').update(SAMPLE_SCRIPT).digest('hex');

		expect(parsed.sourceHash).toBe(expectedHash);
		expect(parsed.name).toBe('Makoo Demo Script');
	});
});

test('readUserscript wraps missing file errors in install StageError with cause', async () => {
	await withTempDir('makoo-e2e-meta-', async (dir) => {
		const missingFile = path.join(dir, 'missing.user.js');
		await expect(readUserscript(missingFile)).rejects.toMatchObject({
			name: 'StageError',
			stage: 'install',
			code: 'MAKOO_E2E_USERSCRIPT_READ_FAILED',
			details: { file: missingFile },
			cause: expect.objectContaining({ code: 'ENOENT' })
		});
	});
});

test('urlMatchesUserscript matches @match port-insensitively and host case-insensitively including wildcard subdomains', () => {
	const parsed = parseUserscript(SAMPLE_SCRIPT, 'h');

	expect(urlMatchesUserscript(parsed, new URL('http://127.0.0.1:43210/'))).toBe(true);
	expect(urlMatchesUserscript(parsed, new URL('http://127.0.0.1/page?x=1'))).toBe(true);
	expect(urlMatchesUserscript(parsed, new URL('https://127.0.0.1/'))).toBe(false);

	expect(urlMatchesUserscript(parsed, new URL('https://example.com/app/home'))).toBe(true);
	expect(urlMatchesUserscript(parsed, new URL('https://sub.example.com/app/123'))).toBe(true);
	expect(urlMatchesUserscript(parsed, new URL('https://sub.example.com/other'))).toBe(false);
});

test('urlMatchesUserscript restricts wildcard scheme *:// to http and https while supporting wildcard host, file:///*, and <all_urls>', () => {
	const wildcardScheme = parseUserscript(
		'// ==UserScript==\n// @name Wildcard\n// @match *://*/*\n// ==/UserScript==',
		'h'
	);
	expect(urlMatchesUserscript(wildcardScheme, new URL('http://any.test/a'))).toBe(true);
	expect(urlMatchesUserscript(wildcardScheme, new URL('https://any.test/a'))).toBe(true);
	expect(urlMatchesUserscript(wildcardScheme, new URL('chrome://extensions/'))).toBe(false);
	expect(urlMatchesUserscript(wildcardScheme, new URL('ftp://any.test/a'))).toBe(false);

	const fileRule = parseUserscript(
		'// ==UserScript==\n// @name LocalFile\n// @match file:///tmp/*\n// ==/UserScript==',
		'h'
	);
	expect(urlMatchesUserscript(fileRule, new URL('file:///tmp/demo.html'))).toBe(true);
	expect(urlMatchesUserscript(fileRule, new URL('file:///etc/hosts'))).toBe(false);

	const allUrls = parseUserscript(
		'// ==UserScript==\n// @name All\n// @match <all_urls>\n// ==/UserScript==',
		'h'
	);
	expect(urlMatchesUserscript(allUrls, new URL('https://any.test/path'))).toBe(true);
	expect(urlMatchesUserscript(allUrls, new URL('chrome://extensions/'))).toBe(false);
});

test('urlMatchesUserscript supports port-sensitive @include globs and regex literals', () => {
	const parsed = parseUserscript(
		`// ==UserScript==
// @name IncludeTest
// @include http://localhost:4173/special/*
// @include /^https?:\\/\\/127\\.0\\.0\\.1(:\\d+)?\\/regex\\/.*/i
// @include /[unterminated/
// ==/UserScript==`,
		'h'
	);

	expect(urlMatchesUserscript(parsed, new URL('http://localhost:4173/special/a'))).toBe(true);
	expect(urlMatchesUserscript(parsed, new URL('http://localhost:5173/special/a'))).toBe(false);
	expect(urlMatchesUserscript(parsed, new URL('http://127.0.0.1:8080/REGEX/item'))).toBe(true);
	expect(urlMatchesUserscript(parsed, new URL('http://127.0.0.1:8080/other'))).toBe(false);
});

test('assertTargetMatches succeeds when the target URL matches declared rules', () => {
	const parsed = parseUserscript(SAMPLE_SCRIPT, 'h');
	expect(() => assertTargetMatches(parsed, 'http://127.0.0.1:9999/test')).not.toThrow();
});

test('assertTargetMatches throws install StageError when target URL is not absolute', async () => {
	const parsed = parseUserscript(SAMPLE_SCRIPT, 'h');
	await expect(async () => assertTargetMatches(parsed, '/relative/path')).rejects.toMatchObject({
		name: 'StageError',
		stage: 'install',
		code: 'MAKOO_E2E_USERSCRIPT_TARGET_INVALID',
		details: { targetUrl: '/relative/path' }
	});
});

test('assertTargetMatches throws install StageError when script declares no @match or @include', async () => {
	const noRules = parseUserscript('// ==UserScript==\n// @name Empty\n// ==/UserScript==', 'h');
	await expect(async () =>
		assertTargetMatches(noRules, 'http://127.0.0.1/')
	).rejects.toMatchObject({
		name: 'StageError',
		stage: 'install',
		code: 'MAKOO_E2E_USERSCRIPT_RULES_MISSING',
		details: { name: 'Empty' }
	});
});

test('assertTargetMatches throws install StageError when target URL does not match any rule', async () => {
	const parsed = parseUserscript(SAMPLE_SCRIPT, 'h');
	await expect(async () =>
		assertTargetMatches(parsed, 'https://unmatched.example.org/')
	).rejects.toMatchObject({
		name: 'StageError',
		stage: 'install',
		code: 'MAKOO_E2E_USERSCRIPT_TARGET_MISMATCH',
		details: {
			name: 'Makoo Demo Script',
			targetUrl: 'https://unmatched.example.org/'
		}
	});
});
