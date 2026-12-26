import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { e2eErrors } from '../error/e2eErrors.ts';

export type UserscriptRunAt =
	| 'document-start'
	| 'document-body'
	| 'document-end'
	| 'document-idle'
	| 'context-menu'
	| (string & {});

export interface ParsedUserscript {
	name: string;
	matches: string[];
	includes: string[];
	grants: string[];
	runAt: UserscriptRunAt | null;
	sourceHash: string;
	raw: string;
}

const META_START_RE = /^\/\/\s*==UserScript==\s*$/;
const META_END_RE = /^\/\/\s*==\/UserScript==\s*$/;
const META_LINE_RE = /^\/\/\s*@(\S+)\s+(.+?)\s*$/;
const REGEX_LITERAL_RE = /^\/(.+)\/([dgimsuvy]*)$/;

export function parseUserscript(raw: string, sourceHash: string): ParsedUserscript {
	const lines = raw.split(/\r?\n/);
	const startIndex = lines.findIndex((line) => META_START_RE.test(line));
	const endIndex = lines.findIndex((line) => META_END_RE.test(line));
	if (startIndex === -1 || endIndex === -1 || endIndex < startIndex) {
		throw e2eErrors.createInstall('MAKOO_E2E_USERSCRIPT_METADATA_MISSING');
	}

	const matches: string[] = [];
	const includes: string[] = [];
	const grants: string[] = [];
	let name = '';
	let runAt: UserscriptRunAt | null = null;

	for (let i = startIndex + 1; i < endIndex; i += 1) {
		const meta = lines[i].match(META_LINE_RE);
		if (!meta) continue;
		const [, key, value] = meta;
		if (key === 'name' && !name) name = value;
		if (key === 'match') matches.push(value);
		if (key === 'include') includes.push(value);
		if (key === 'grant') grants.push(value);
		if (key === 'run-at') runAt = value;
	}

	if (!name) {
		throw e2eErrors.createInstall('MAKOO_E2E_USERSCRIPT_NAME_MISSING');
	}
	return { name, matches, includes, grants, runAt, sourceHash, raw };
}

export async function readUserscript(file: string): Promise<ParsedUserscript> {
	let raw: string;
	try {
		raw = await readFile(file, 'utf8');
	} catch (error) {
		throw e2eErrors.createInstall('MAKOO_E2E_USERSCRIPT_READ_FAILED', {
			details: { file },
			cause: error
		});
	}
	const sourceHash = createHash('sha256').update(raw).digest('hex');
	return parseUserscript(raw, sourceHash);
}

/**
 * Chrome match patterns have no port field; a matching host hits every port.
 * @include remains a glob or regex literal, so any port written there is significant.
 */
export function urlMatchesUserscript(script: ParsedUserscript, target: URL): boolean {
	if (script.matches.some((pattern) => matchPattern(pattern, target))) return true;
	if (script.includes.some((pattern) => includePattern(pattern, target))) return true;
	return false;
}

export function assertTargetMatches(script: ParsedUserscript, targetUrl: string): void {
	let target: URL;
	try {
		target = new URL(targetUrl);
	} catch (error) {
		throw e2eErrors.createInstall('MAKOO_E2E_USERSCRIPT_TARGET_INVALID', {
			details: { targetUrl },
			cause: error
		});
	}
	if (script.matches.length === 0 && script.includes.length === 0) {
		throw e2eErrors.createInstall('MAKOO_E2E_USERSCRIPT_RULES_MISSING', {
			details: { name: script.name }
		});
	}
	if (!urlMatchesUserscript(script, target)) {
		throw e2eErrors.createInstall('MAKOO_E2E_USERSCRIPT_TARGET_MISMATCH', {
			details: {
				name: script.name,
				targetUrl: target.href,
				matches: script.matches,
				includes: script.includes
			}
		});
	}
}

function matchPattern(pattern: string, target: URL): boolean {
	if (pattern === '<all_urls>') {
		return ['http:', 'https:', 'file:', 'ftp:'].includes(target.protocol);
	}
	if (pattern.startsWith('file://')) {
		const fileParsed = pattern.match(/^file:\/\/(\/.*)$/);
		if (!fileParsed || target.protocol !== 'file:') return false;
		return wildcardMatches(fileParsed[1], `${target.pathname}${target.search}`);
	}
	const parsed = pattern.match(/^(\*|http|https|ftp):\/\/(\*|\*\.[^/*]+|[^/*]+)(\/.*)$/);
	if (!parsed) return false;
	const [, scheme, host, patternPath] = parsed;
	if (scheme === '*') {
		if (target.protocol !== 'http:' && target.protocol !== 'https:') return false;
	} else if (`${scheme}:` !== target.protocol) {
		return false;
	}
	if (!hostMatches(host, target.hostname)) return false;
	return wildcardMatches(patternPath, `${target.pathname}${target.search}`);
}

function hostMatches(patternHost: string, hostname: string): boolean {
	if (patternHost === '*') return true;
	const normalizedPattern = patternHost.toLowerCase();
	const normalizedHost = hostname.toLowerCase();
	if (normalizedPattern.startsWith('*.')) {
		const rest = normalizedPattern.slice(2);
		return normalizedHost === rest || normalizedHost.endsWith(`.${rest}`);
	}
	return normalizedPattern === normalizedHost;
}

function includePattern(pattern: string, target: URL): boolean {
	const regexLiteral = pattern.match(REGEX_LITERAL_RE);
	if (regexLiteral) {
		try {
			const [, source, flags] = regexLiteral;
			return new RegExp(source, flags).test(target.href);
		} catch {
			return false;
		}
	}
	return wildcardMatches(pattern, target.href);
}

function wildcardMatches(pattern: string, input: string): boolean {
	const regex = new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.*')}$`);
	return regex.test(input);
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
