import { COMMIT_SHA, IMAGE_DIGEST, type DeploySource } from './definitions-api';

export type SourceError = 'required' | 'ref_invalid' | 'image_invalid';

/**
 * What a branch-or-commit field means: forty hex characters are a commit, anything else a
 * branch name. Git refuses spaces, `..`, a leading `-` and a few characters in names.
 */
export function gitSource(ref: string): DeploySource | SourceError {
	const value = ref.trim();
	// The production branch, whatever it is called.
	if (!value) return { type: 'git' };
	if (COMMIT_SHA.test(value)) return { type: 'git', sha: value };
	if (value.length > 255 || /[\s~^:?*[\\]|\.\.|^-|\/$|\.lock$/.test(value)) return 'ref_invalid';
	return { type: 'git', branch: value };
}

/**
 * Images by service name. Empty fields are services this deployment leaves as they are; a
 * tag instead of a digest is refused per field, because a tag can move after an approval.
 */
export function imagesSource(
	images: Record<string, string>
): DeploySource | { fields: Record<string, SourceError> } {
	const fields: Record<string, SourceError> = {};
	const chosen: Record<string, string> = {};
	for (const [service, raw] of Object.entries(images)) {
		const image = raw.trim();
		if (!image) continue;
		if (IMAGE_DIGEST.test(image) && image.length <= 512) chosen[service] = image;
		else fields[service] = 'image_invalid';
	}
	if (Object.keys(fields).length) return { fields };
	if (Object.keys(chosen).length === 0)
		return { fields: Object.fromEntries(Object.keys(images).map((s) => [s, 'required'])) };
	return { type: 'images', images: chosen };
}
