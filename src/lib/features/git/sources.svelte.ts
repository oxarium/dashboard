import { installationsQuery, type RepositoryLink } from '#lib/features/compute/deploys-api.js';
import { safeInstallUrl } from '#lib/features/compute/install-url.js';
import { useShell } from '#lib/features/shell/context.svelte.js';
import { createQuery } from '@tanstack/svelte-query';

export type SourceKind = 'address' | 'github';

/**
 * Where a project's repository can come from on this server: by its address (`git`), through
 * the GitHub App (`github`), or both. GitHub comes first once somebody let the app in; an app
 * that nobody has registered is offered to those who can register it.
 */
export function useSources(
	input: () => { workspaceId: string; open: boolean; current: RepositoryLink | null }
) {
	const shell = useShell();
	const byAddress = $derived(shell.has('git'));
	const byApp = $derived(shell.has('github'));
	const installations = createQuery(() => ({
		...installationsQuery(input().workspaceId),
		enabled: input().open && byApp
	}));
	const accounts = $derived(installations.data?.configured ? installations.data.data : []);
	const offersApp = $derived(
		byApp && (!byAddress || shell.operator || installations.data?.configured === true)
	);
	const kinds = $derived<SourceKind[]>([
		...(offersApp ? (['github'] as const) : []),
		...(byAddress ? (['address'] as const) : [])
	]);
	let picked = $state<SourceKind>();
	const kind = $derived.by<SourceKind>(() => {
		if (picked && kinds.includes(picked)) return picked;
		const { current } = input();
		const usual = current ? current.provider === 'github' : accounts.length > 0;
		return (usual || !byAddress) && offersApp ? 'github' : 'address';
	});
	return {
		get kinds() {
			return kinds;
		},
		get kind() {
			return kind;
		},
		set kind(value: SourceKind) {
			picked = value;
		},
		get installations() {
			return installations;
		},
		get accounts() {
			return accounts;
		},
		/** Until it is known whether GitHub's app is there, nothing is shown that would move. */
		get loading() {
			return byApp && installations.isPending;
		},
		install() {
			if (!installations.data?.configured) return;
			const url = safeInstallUrl(installations.data.installUrl, location.origin);
			if (url) location.assign(url);
		}
	};
}
export type Sources = ReturnType<typeof useSources>;
