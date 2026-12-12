/** Where "Install the GitHub App" may lead: GitHub itself, or this origin (the mock). */
export function safeInstallUrl(url: string, origin: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	if (parsed.protocol === 'https:' && parsed.hostname === 'github.com') return parsed.href;
	return parsed.origin === origin ? parsed.href : null;
}
