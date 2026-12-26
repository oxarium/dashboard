<script lang="ts" module>
	// The restore window and its dialog come after the list, in a chunk of their own.
	const BACKUPS = () => import('#lib/features/databases/BackupsView.svelte');
</script>

<script lang="ts">
	import type { Project } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Lazy from '#lib/components/common/Lazy.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AppLogo from '#lib/features/apps/AppLogo.svelte';
	import { appsDatabaseQuery } from '#lib/features/apps/api.js';
	import DatabaseFrame from '#lib/features/databases/DatabaseFrame.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';

	/**
	 * The one Postgres that all apps of the workspace share: which app takes how much of it, and
	 * its backups. The apps' own pages say how to sign in to them; nobody works in it by hand.
	 */
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const query = createQuery(() => ({
		...appsDatabaseQuery(ws.id),
		enabled: shell.has('apps')
	}));
	const apps = $derived(
		[...(query.data?.apps ?? [])].sort((a, b) => (b.bytes_used ?? 0) - (a.bytes_used ?? 0))
	);
	// Only for the logos: the list itself says who is in the database.
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws.id),
		enabled: shell.has('apps')
	}));
	const logos = $derived(
		new Map(
			(projects.data?.pages ?? [])
				.flatMap((page) => page.data)
				.map((project: Project) => [project.id, project.app?.logo_url ?? null])
		)
	);
</script>

{#if !shell.has('apps')}
	<PillarUnavailable name={m.nav_apps()} />
{:else}
	<DatabaseFrame
		name={m.apps_postgres()}
		db={query.data?.database}
		pending={query.isPending}
		error={query.error}
		retry={() => query.refetch()}
		scope={{
			production: true,
			label: ws.name,
			envName: undefined,
			variablesHref: undefined,
			base: to.appsDatabase(ws.slug),
			restoreNote: m.apps_postgres_restore()
		}}
	>
		{#snippet empty()}
			<Card title={m.nav_apps()} class="max-w-2xl">
				<EmptyState icon="database" title={m.apps_postgres_empty()}>
					{#snippet action()}
						<Button variant="outline" href={to.apps(ws.slug)}>{m.apps_notice_go()}</Button>
					{/snippet}
				</EmptyState>
			</Card>
		{/snippet}

		<div class="grid gap-6">
			<Card title={m.nav_apps()} count={formatNumber(apps.length)} flush>
				{#if apps.length === 0}
					<p class="px-5 py-4 text-sm text-gray-11">{m.apps_postgres_empty()}</p>
				{:else}
					<ul class="rows" data-testid="apps-database">
						{#each apps as one (`${one.project_id}/${one.service}`)}
							<li class="row relative min-h-13 text-sm hover:bg-gray-2">
								<AppLogo
									name={one.project_name}
									src={logos.get(one.project_id) ?? null}
									seed={one.project_id}
									class="size-7 p-1 text-sm"
								/>
								<a
									href={to.project(ws.slug, one.project_id)}
									class="min-w-0 flex-1 truncate font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
								>
									{one.project_name}
								</a>
								{#if one.bytes_used != null}
									<span class="text-gray-11 tabular-nums">{bytes(one.bytes_used)}</span>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</Card>
			<Lazy load={BACKUPS}>
				{#snippet children(View)}<View />{/snippet}
			</Lazy>
		</div>
	</DatabaseFrame>
{/if}
