// Checks of the start form before anything is sent, with the contract's rules. A message never
// repeats what was typed: the connection string holds a password, the token is one.
import { m } from '#lib/paraglide/messages.js';
import type { ImportRequest } from './api';

export const DATABASE_URL_MAX = 2000;
export const CA_MAX = 16 * 1024;
const NAME = /^[A-Za-z0-9._-]+$/;

export type StartInput = {
	supabase: boolean;
	databaseUrl: string;
	caCertificate: string;
	vercel: boolean;
	token: string;
	project: string;
	teamId: string;
	requestCutover: boolean;
};

/** Field errors keyed like the API's (`supabase.database_url`), empty when the input is fine. */
export function checkStart(input: StartInput): Record<string, string> {
	const errors: Record<string, string> = {};
	if (!input.supabase && !input.vercel) errors.sources = m.import_sources_required();
	if (input.supabase) {
		const url = databaseUrlProblem(input.databaseUrl.trim());
		if (url) errors['supabase.database_url'] = url;
		const ca = input.caCertificate.trim();
		if (ca && ca.length > CA_MAX) errors['supabase.ca_certificate'] = m.import_ca_too_long();
		else if (ca && !ca.includes('-----BEGIN CERTIFICATE-----'))
			errors['supabase.ca_certificate'] = m.import_ca_invalid();
	}
	if (input.vercel) {
		const token = input.token.trim();
		if (!token) errors['vercel.token'] = m.field_required();
		else if (token.length < 8 || token.length > 256 || !NAME.test(token))
			errors['vercel.token'] = m.import_token_invalid();
		const project = input.project.trim();
		if (!project) errors['vercel.project'] = m.field_required();
		else if (project.length > 100 || !NAME.test(project))
			errors['vercel.project'] = m.import_name_invalid();
		const team = input.teamId.trim();
		if (team && (team.length > 100 || !NAME.test(team)))
			errors['vercel.team_id'] = m.import_name_invalid();
	}
	return errors;
}

/** Why a connection string cannot be right, or `undefined`. */
export function databaseUrlProblem(url: string): string | undefined {
	if (!url) return m.field_required();
	if (url.length > DATABASE_URL_MAX) return m.import_url_too_long();
	const rest = /^postgres(?:ql)?:\/\/(.*)$/s.exec(url)?.[1];
	if (rest === undefined) return m.import_url_scheme();
	const authority = rest.split(/[/?]/, 1)[0] ?? '';
	const at = authority.lastIndexOf('@');
	const userinfo = at === -1 ? '' : authority.slice(0, at);
	const host = at === -1 ? '' : authority.slice(at + 1);
	if (!userinfo.includes(':') || userinfo.startsWith(':') || userinfo.endsWith(':') || !host)
		return m.import_url_parts();
	const mode = /[?&]sslmode=([^&]*)/.exec(rest)?.[1];
	if (mode !== undefined && !['require', 'verify-ca', 'verify-full', 'disable'].includes(mode))
		return m.import_url_sslmode();
	return undefined;
}

/** The request body: only the sources chosen, trimmed, optional fields left out when empty. */
export function startBody(input: StartInput): ImportRequest {
	const ca = input.caCertificate.trim();
	const team = input.teamId.trim();
	return {
		...(input.supabase
			? {
					supabase: {
						database_url: input.databaseUrl.trim(),
						...(ca ? { ca_certificate: ca } : {})
					}
				}
			: {}),
		...(input.vercel
			? {
					vercel: {
						token: input.token.trim(),
						project: input.project.trim(),
						...(team ? { team_id: team } : {})
					}
				}
			: {}),
		request_cutover: input.requestCutover
	};
}
