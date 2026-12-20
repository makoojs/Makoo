export const ansi = {
	reset: '\x1B[0m',
	bold: '\x1B[1m',
	cyan: '\x1B[36m',
	green: '\x1B[32m',
	dim: '\x1B[2m',
	red: '\x1B[31m',
	magenta: '\x1B[35m',
	blue: '\x1B[34m',
	yellow: '\x1B[33m'
} as const;

export const colorize = (value: string, ...codes: string[]): string => {
	return `${codes.join('')}${value}${ansi.reset}`;
};
