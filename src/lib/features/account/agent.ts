import { m } from '#lib/paraglide/messages.js';

const BROWSERS: [RegExp, string][] = [
	[/Edg\//, 'Edge'],
	[/OPR\//, 'Opera'],
	[/Firefox\//, 'Firefox'],
	[/Chrome\//, 'Chrome'],
	[/Safari\//, 'Safari'],
	[/curl\//i, 'curl']
];

const SYSTEMS: [RegExp, string][] = [
	[/Windows/, 'Windows'],
	[/iPhone|iPad/, 'iOS'],
	[/Mac OS X|Macintosh/, 'macOS'],
	[/Android/, 'Android'],
	[/Linux/, 'Linux']
];

/** "Firefox on Linux" from a user agent string; rendered as text only. */
export function describeAgent(userAgent: string | null | undefined): string {
	if (!userAgent) return m.sessions_unknown_device();
	const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1];
	const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
	if (browser && system) return m.sessions_device({ browser, system });
	return browser ?? system ?? userAgent.slice(0, 60);
}
