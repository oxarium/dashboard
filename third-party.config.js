// Third-party notices for the dashboard as it ships: the npm packages whose code ends up in the
// browser bundle, read from the client build's own module graph (not from package.json, which
// also lists build tools that never reach the browser). `vite build` writes them to
// `build/THIRD-PARTY-NOTICES.txt`, and fails if a bundled package has a licence outside ALLOWED.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Licences the dashboard may ship (SPDX ids). Anything else fails the build until it is reviewed. */
const ALLOWED = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD']);

/** Packages whose package.json has no `license` field, with the licence their LICENSE file states. */
const REVIEWED = new Map([['svelte-toolbelt', 'MIT']]);

/**
 * Code that is in the bundle without a `node_modules` module id: Tailwind's generated CSS
 * (preflight) and Paraglide's compiled messages and runtime.
 */
const GENERATED = ['tailwindcss', '@inlang/paraglide-js'];

/**
 * The package directory of a module id inside `node_modules`, or null.
 * @param {string} id
 */
function packageDir(id) {
	const at = id.lastIndexOf('/node_modules/');
	if (at < 0) return null;
	const rest = id.slice(at + '/node_modules/'.length).split('/');
	const name = rest[0]?.startsWith('@') ? rest.slice(0, 2).join('/') : rest[0];
	return name ? id.slice(0, at) + '/node_modules/' + name : null;
}

/** @param {string} dir */
function licenceText(dir) {
	const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|-|$)/i.test(f));
	return file ? readFileSync(join(dir, file), 'utf8').trim() : null;
}

/**
 * @param {string} root the dashboard's directory
 * @returns {import('vite').Plugin}
 */
export function thirdPartyNotices(root) {
	return {
		name: 'oxarium:third-party-notices',
		apply: 'build',
		applyToEnvironment: (environment) => environment.name === 'client',
		generateBundle(_options, bundle) {
			/** @type {Set<string>} */
			const dirs = new Set(GENERATED.map((name) => join(root, 'node_modules', name)));
			for (const chunk of Object.values(bundle)) {
				if (chunk.type !== 'chunk') continue;
				for (const id of Object.keys(chunk.modules)) {
					const dir = packageDir(id.replace(/\?.*$/, ''));
					if (dir) dirs.add(dir);
				}
			}
			/** @type {Map<string, string>} */
			const entries = new Map();
			for (const dir of dirs) {
				if (!existsSync(join(dir, 'package.json'))) continue;
				/** @type {{ name: string, version: string, license?: unknown }} */
				const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
				/** @type {string} */
				const licence =
					typeof pkg.license === 'string' ? pkg.license : (REVIEWED.get(pkg.name) ?? '');
				const ids = licence.replace(/[()]/g, '').split(/\s+OR\s+/);
				if (!ids.some((id) => ALLOWED.has(id))) {
					this.error(`${pkg.name}@${pkg.version} is licensed "${licence}", which is not allowed`);
				}
				const text = licenceText(dir) ?? `${licence} (the package has no licence file)`;
				entries.set(
					`${pkg.name}@${pkg.version}`,
					`${pkg.name} ${pkg.version} (${licence})\n\n${text}`
				);
			}
			const body = [...entries.keys()]
				.sort()
				.map((key) => entries.get(key))
				.join(`\n\n${'-'.repeat(72)}\n\n`);
			this.emitFile({
				type: 'asset',
				fileName: 'THIRD-PARTY-NOTICES.txt',
				source:
					'The Oxarium dashboard includes the following third-party software.\n\n' +
					`${'='.repeat(72)}\n\n${body}\n`
			});
		}
	};
}
